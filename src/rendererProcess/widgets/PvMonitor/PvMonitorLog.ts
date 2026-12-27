export type type_PvMonitorLine = {
    time: string;
    contents: string;
};

/** The number of characters in all lines. 5000 lines of a waveform with 20,000 points would need 2 GB. */
const maxTextLength = 50_000_000;

/** The logged values of the PV, oldest first. */
export class PvMonitorLog {
    private readonly lines: type_PvMonitorLine[] = [];
    private textLength = 0;
    /** The line from start(), until the first sample arrives. */
    private firstLine: type_PvMonitorLine | undefined = undefined;

    constructor(lines: type_PvMonitorLine[]) {
        lines.forEach(line => this.add(line));
    }

    private add = (line: type_PvMonitorLine) => {
        this.lines.push(line);
        this.textLength += line.contents.length;
    };

    getLines = (): readonly type_PvMonitorLine[] => {
        return this.lines;
    };

    /** Begin the empty log with the value that the PV has now. */
    start = (line: type_PvMonitorLine) => {
        this.add(line);
        this.firstLine = line;
    };

    /** Add a sample, unless it is the one with which the log began: it can still arrive after that. */
    append = (line: type_PvMonitorLine) => {
        const isRepeated = this.firstLine?.time === line.time && this.firstLine.contents === line.contents;
        this.firstLine = undefined;
        if (!isRepeated) {
            this.add(line);
        }
    };

    /** Add a line without a time stamp, for the reader. */
    addNote = (contents: string) => {
        this.add({ time: "", contents });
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
        this.firstLine = undefined;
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
