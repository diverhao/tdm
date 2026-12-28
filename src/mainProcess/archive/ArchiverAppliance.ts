import { calcTimeMs } from "../../common/EpicsDate";
import { Log } from "../../common/Log";
import { arrangeSamples, type type_archivedSample } from "./arrangeSamples";

export type type_ArchiverApplianceDataElement = {
    secs: number;
    // one sample, or [mean, std, min, max, count] of the samples in one time bin
    val: number | number[];
    nanos: number;
    severity: number;
    status: number;
    fields?: Record<string, string>;
};

export type type_ArchiverApplianceData = {
    meta?: {
        name: string;
        [key: string]: string;
    };
    data: type_ArchiverApplianceDataElement[];
};

/**
 * type guard for received data
 */
export const verifyArchiverApplianceData = (archiveData: unknown): archiveData is type_ArchiverApplianceData => {
    return typeof archiveData === "object" && archiveData !== null && Array.isArray((archiveData as { data?: unknown }).data);
};

/**
 * Bring the address of an appliance to the form "http(s)://host:port/retrieval".
 *
 * An address without a scheme uses http. A blank address gives an empty string.
 */
export const normalizeRetrievalUrl = (retrievalUrl: string): string => {
    let url = retrievalUrl.trim();
    if (url === "") {
        return url;
    }
    if (!/^https?:\/\//i.test(url)) {
        url = "http://" + url;
    }
    return url.replace(/\/+$/, "");
};

/** Whether a sample can be the statistics of a time bin: [mean, std, min, max, count] with numbers for the three that are drawn. */
const isBin = (value: number | number[]): value is number[] => {
    return Array.isArray(value) && value.length === 5 && [value[0], value[2], value[3]].every(Number.isFinite);
};

/** An array PV can have 5 elements, too, but they hardly ever fit together like the statistics of a time bin. */
const isConsistentBin = ([average, deviation, min, max, count]: number[]): boolean => {
    const rounding = 1e-6 * Math.max(Math.abs(min), Math.abs(max));
    // the deviation of a single sample may be missing
    const isDeviationWrong = deviation < 0 || deviation > max - min + rounding;
    return min <= max && average >= min - rounding && average <= max + rounding && !isDeviationWrong
        && Number.isInteger(count) && count > 0;
};

export class ArchiverAppliance {
    // e.g. http://mpex-ics-srv004.ornl.gov:17668/retrieval
    private readonly _retrievalUrl: string;

    // timeout 30 seconds
    readonly fetchTimeOutMs = 30000;

    constructor(retrievalUrl: string) {
        this._retrievalUrl = normalizeRetrievalUrl(retrievalUrl);
    }

    getRetrievalUrl() {
        return this._retrievalUrl;
    }

    requestArchiveData = async (channelName: string, startTime: number, endTime: number, optimize: boolean): Promise<[number[], number[]] | undefined> => {
        try {
            const archiveData = await this.fetchData(channelName, startTime, endTime, optimize);
            if (archiveData === undefined) {
                Log.error("Failed to fetch archive data for", channelName, "from", this.getRetrievalUrl());
                return undefined;
            }
            return this.convertArchiveData(archiveData);
        } catch (e) {
            Log.error("Failed to request archive data for", channelName, e);
            return undefined;
        }
    }

    /**
     * Convert the reply to [times, values]. A sample that is not a number becomes NaN: the value is not known from then on,
     * so that the trace has a gap until the next number.
     *
     * @throws when there are samples but none of them is a number, e.g. for a string or an array PV.
     */
    convertArchiveData = (archiveData: type_ArchiverApplianceData): [number[], number[]] => {
        const data = archiveData["data"];
        const samples: type_archivedSample[] = [];
        // all arrays in a reply are of the same kind, so one that cannot be a time bin shows that the PV is an array
        const areArraysBins = data.every(({ val }) => !Array.isArray(val) || (val.length === 5 && (!isBin(val) || isConsistentBin(val))));
        let unusable = 0;
        for (const element of data) {
            // null, which parseReply() also makes of NaN, would count as the time 0
            const time = element["secs"] === null ? NaN : calcTimeMs(element["secs"], element['nanos']);
            const value = element["val"];
            if (Number.isFinite(value)) {
                samples.push([time, value as number]);
            } else if (areArraysBins && isBin(value)) {
                const [average, , min, max] = value;
                samples.push([time, min, max, average]);
            } else {
                samples.push([time, NaN]);
                unusable++;
            }
        }

        if (unusable > 0) {
            if (unusable === data.length) {
                throw new Error("Archiver data type error: no sample is a number");
            }
            Log.info(unusable, "of", data.length, "archived samples are not numbers");
        }

        return arrangeSamples(samples);
    }

    fetchData = async (channelName: string, from: number, to: number, optmized: boolean): Promise<type_ArchiverApplianceData | undefined> => {
        const params = new URLSearchParams({
            pv: optmized === true ? `optimized_3000(${channelName})` : channelName,
            from: new Date(from).toISOString(),
            to: new Date(to).toISOString(),
        });
        const url = `${this.getRetrievalUrl()}/data/getData.json?${params.toString()}`;

        // the time limit covers the whole reply, the server may stall after it has sent the headers
        const controller = new AbortController();
        const timeout = setTimeout(() => {
            controller.abort();
        }, this.fetchTimeOutMs);

        let response: Response;
        let bodyText: string;
        try {
            response = await fetch(url, { signal: controller.signal });
            bodyText = await response.text();
        } catch (error) {
            throw new Error(`Network error while contacting Archiver Appliance: ${String(error)}`);
        } finally {
            clearTimeout(timeout);
        }

        if (!response.ok) {
            throw new Error(
                `Archiver request failed: ${response.status} ${response.statusText}\n${bodyText}`
            );
        }

        const reply = this.parseReply(bodyText);
        if (Array.isArray(reply) && reply.length === 0) {
            // the channel is not archived
            return undefined;
        }
        const result = Array.isArray(reply) ? reply[0] : undefined;
        if (!verifyArchiverApplianceData(result)) {
            throw new Error(`Archiver returned a wrong type JSON response:\n${bodyText.slice(0, 500)}`);
        }
        return result;
    }

    private parseReply = (bodyText: string): unknown => {
        try {
            return JSON.parse(bodyText);
        } catch {
            // NaN and Infinity are not JSON, but a server may write them for a sample
            const text = bodyText.replace(/([:,[]\s*)(?:NaN|-?Infinity)(?=\s*[,\]}])/g, "$1null");
            try {
                return JSON.parse(text);
            } catch {
                throw new Error(`Archiver returned non-JSON response:\n${bodyText.slice(0, 500)}`);
            }
        }
    }
}
