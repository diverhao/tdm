import type { EpicsDate } from "../../../common/EpicsDate";

export type type_PvMonitorLine = {
    time: string;
    contents: string;
};

/** On the screen a waveform of texts looks as in other widgets. Its exact elements are only for Copy and Save. */
type type_logLine = type_PvMonitorLine & { exactContents?: string };

const toExportedLine = ({ time, contents, exactContents }: type_logLine): type_PvMonitorLine => ({ time, contents: exactContents ?? contents });

/** The date used for display has millisecond precision. Keep the finer part of a sample's time for comparisons. */
export type type_PvMonitorSample = {
    channelName: string;
    time: EpicsDate;
    /** Nanoseconds within the millisecond, or undefined for a PV without a time stamp. */
    subMillisecond: number | undefined;
};

export function compareSampleTimes(a: type_PvMonitorSample, b: type_PvMonitorSample): number {
    return a.time.getUnixTimeMs() - b.time.getUnixTimeMs() || (a.subMillisecond ?? 0) - (b.subMillisecond ?? 0);
}

/** The number of characters in all lines. 5000 lines of a waveform with 20,000 points would need 2 GB. */
const maxTextLength = 50_000_000;

const calcTextLength = ({ contents, exactContents }: type_logLine) => contents.length + (exactContents?.length ?? 0);

/** The logged values of the PV, oldest first. */
export class PvMonitorLog {
    private readonly lines: type_logLine[] = [];
    private textLength = 0;
    /** A cached sample may still be on its way as the first monitor update. */
    private firstSample?: type_PvMonitorSample;

    constructor(lines: type_PvMonitorLine[]) {
        lines.forEach(this.append);
    }

    append = (line: type_logLine) => {
        this.lines.push(line);
        this.textLength += calcTextLength(line);
    };

    /** All lines for Copy and Save */
    exportLines = (): type_PvMonitorLine[] => {
        return this.lines.map(toExportedLine);
    };

    getLines = (): readonly type_PvMonitorLine[] => {
        return this.lines;
    };

    /** Retain the source and precise time only until we can rule out a replay. Exports keep the two visible fields. */
    record = (sample: type_PvMonitorSample, value: unknown, initial = false) => {
        const contents = `${value}`;
        // Two different string arrays can have the same comma-separated text.
        const isTextArray = Array.isArray(value) && value.length > 0 && value.every(item => typeof item === "string");
        const exactContents = isTextArray ? JSON.stringify(value) : undefined;
        const first = this.firstSample;
        this.firstSample = initial && sample.subMillisecond !== undefined ? sample : undefined;
        if (first && first.channelName === sample.channelName && sample.subMillisecond !== undefined
            && compareSampleTimes(first, sample) === 0 && this.lines[0]?.contents === contents && this.lines[0].exactContents === exactContents) {
            return;
        }
        this.append(exactContents === undefined ? { time: `${sample.time}`, contents } : { time: `${sample.time}`, contents, exactContents });
    };

    /** Add a line without a time stamp, for the reader. */
    addNote = (contents: string) => {
        this.firstSample = undefined;
        this.append({ time: "", contents });
    };

    /**
     * Remove the oldest lines that are too many, or whose texts need too much memory. The newest line always stays.
     *
     * @returns the number of removed lines
     */
    trim = (maxLineNum: number): number => {
        // the number in a file is not checked, it can be negative
        const extraLineCount = this.lines.length - Math.max(0, Math.trunc(maxLineNum));
        let count = 0;
        while (count < extraLineCount || (this.textLength > maxTextLength && count < this.lines.length - 1)) {
            this.textLength -= calcTextLength(this.lines[count]);
            count++;
        }
        this.lines.splice(0, count);
        return count;
    };

    clear = () => {
        this.lines.length = 0;
        this.textLength = 0;
        this.firstSample = undefined;
    };

    /** The lines with these numbers for Copy and Save. Numbers without a line are left out. */
    pick = (lineIndices: number[]): type_PvMonitorLine[] => {
        return lineIndices.map(index => this.lines[index]).filter(line => line !== undefined).map(toExportedLine);
    };
}

/** The buffer limit typed by the user, or undefined if it is not a whole number above 0. */
export function parseMaxLineNum(text: string): number | undefined {
    const value = text.trim() === "" ? NaN : Number(text);
    return Number.isInteger(value) && value >= 1 ? value : undefined;
}
