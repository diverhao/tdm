import type { EpicsDate } from "../../../common/EpicsDate";

export type type_PvMonitorLine = {
    time: string;
    contents: string;
};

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

/** The logged values of the PV, oldest first. */
export class PvMonitorLog {
    private readonly lines: type_PvMonitorLine[] = [];
    private textLength = 0;
    /** A cached sample may still be on its way as the first monitor update. */
    private firstSample?: type_PvMonitorSample;

    constructor(lines: type_PvMonitorLine[]) {
        lines.forEach(this.append);
    }

    append = (line: type_PvMonitorLine) => {
        this.lines.push(line);
        this.textLength += line.contents.length;
    };

    getLines = (): readonly type_PvMonitorLine[] => {
        return this.lines;
    };

    /** Retain the source and precise time only until we can rule out a replay. Exports keep the two visible fields. */
    record = (sample: type_PvMonitorSample, value: unknown, initial = false) => {
        // Two different string arrays can have the same comma-separated text.
        const contents = Array.isArray(value) && value.every(item => typeof item === "string") ? JSON.stringify(value) : `${value}`;
        const first = this.firstSample;
        this.firstSample = initial && sample.subMillisecond !== undefined ? sample : undefined;
        if (first && first.channelName === sample.channelName && sample.subMillisecond !== undefined
            && compareSampleTimes(first, sample) === 0 && this.lines[0]?.contents === contents) {
            return;
        }
        this.append({ time: `${sample.time}`, contents });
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
            this.textLength -= this.lines[count].contents.length;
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

    /** The lines with these numbers. Numbers without a line are left out. */
    pick = (lineIndices: number[]): type_PvMonitorLine[] => {
        return lineIndices.map(index => this.lines[index]).filter(line => line !== undefined);
    };
}

/** The buffer limit typed by the user, or undefined if it is not a whole number above 0. */
export function parseMaxLineNum(text: string): number | undefined {
    const value = text.trim() === "" ? NaN : Number(text);
    return Number.isInteger(value) && value >= 1 ? value : undefined;
}
