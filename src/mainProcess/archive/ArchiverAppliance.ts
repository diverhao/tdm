import { Log } from "../../common/Log";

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
     * Convert the reply to [times, values]. Samples that are not numbers are skipped.
     *
     * @throws when there are samples but none of them is a number, e.g. for a string PV.
     */
    convertArchiveData = (archiveData: type_ArchiverApplianceData): [number[], number[]] => {
        const data = archiveData["data"];
        const times: number[] = [];
        const values: number[] = [];
        let skipped = 0;
        for (const element of data) {
            const time = element["secs"] * 1000 + element['nanos'] / 1000000;
            const value = element["val"];
            if (Number.isFinite(value)) {
                times.push(time);
                values.push(value as number);
            } else if (Array.isArray(value) && value.length === 5) {
                // [mean, std, min, max, count]
                const [average, , min, max] = value;
                if (Number.isFinite(min) && Number.isFinite(max) && Number.isFinite(average)) {
                    times.push(time, time, time);
                    values.push(min, max, average);
                } else {
                    skipped++;
                }
            } else {
                skipped++;
            }
        }

        if (skipped > 0) {
            if (values.length === 0) {
                throw new Error("Archiver data type error: no sample is a number");
            }
            Log.info("Skipped", skipped, "of", data.length, "archived samples that are not numbers");
        }

        return [times, values];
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
