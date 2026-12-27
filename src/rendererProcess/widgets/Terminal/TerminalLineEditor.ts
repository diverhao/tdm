/** The part of the xterm terminal that the input line is drawn on. */
type type_Terminal_screen = {
    readonly cols: number;
    write: (text: string) => void;
};

/** Move the cursor up ("A") or to the right ("C"). The terminal would take a count of 0 as 1. */
const moveCursor = (direction: "A" | "C", count: number) => count > 0 ? `\x1b[${count}${direction}` : "";

/**
 * The input line of the Terminal: its text, the cursor, the history of lines and how they are drawn. <br>
 *
 * The line can be longer than the window is wide. Then it continues in the next rows, so the position of the
 * cursor in the text is kept here and not read from the screen.
 */
export class TerminalLineEditor {
    private readonly screen: type_Terminal_screen;
    /** The prompt may change, bc has its own. */
    private readonly getPrompt: () => string;

    private line = "";
    /** Index in the line. A typed character is inserted here. */
    private cursor = 0;
    /** How many rows the cursor on the screen is below the row that starts with the prompt. */
    private cursorRow = 0;

    private readonly history: string[] = [];
    private readonly historySize = 1000;
    /** 0: the new line, 1: the last line in the history, 2: the line before, ... */
    private historyOffset = 0;

    constructor(screen: type_Terminal_screen, getPrompt: () => string) {
        this.screen = screen;
        this.getPrompt = getPrompt;
    }

    getLine = () => {
        return this.line;
    };

    // --------------------------- keys -------------------------------

    /** Handle a key that edits the line. All other keys are ignored. */
    handleKey = (key: string) => {
        switch (key) {
            case "\x01": // Ctrl-a
                this.moveTo(0);
                break;
            case "\x05": // Ctrl-e
                this.moveTo(this.line.length);
                break;
            case "\x1B[D": // left arrow
            case "\x02": // Ctrl-b
                this.moveTo(this.cursor - 1);
                break;
            case "\x1B[C": // right arrow
            case "\x06": // Ctrl-f
                this.moveTo(this.cursor + 1);
                break;
            case "\x1B[A": // up arrow
                this.showHistory(this.historyOffset + 1);
                break;
            case "\x1B[B": // down arrow
                this.showHistory(this.historyOffset - 1);
                break;
            case "\x7f": // backspace
                if (this.cursor > 0) {
                    this.line = this.line.slice(0, this.cursor - 1) + this.line.slice(this.cursor);
                    this.cursor--;
                    this.draw();
                }
                break;
            default:
                // Latin, Greek and Cyrillic letters and signs such as "°", each of them takes one cell on the screen
                if (/^[\x20-\x7e\xa0-\u02ff\u0370-\u0482\u048a-\u0556\u1e00-\u1fff\u20a0-\u20bf\u2100-\u22ff]/.test(key)) {
                    this.line = this.line.slice(0, this.cursor) + key + this.line.slice(this.cursor);
                    this.cursor += key.length;
                    this.draw();
                }
        }
    };

    private moveTo = (cursor: number) => {
        if (cursor !== this.cursor && cursor >= 0 && cursor <= this.line.length) {
            this.cursor = cursor;
            this.draw();
        }
    };

    private showHistory = (offset: number) => {
        if (offset < 0 || offset > this.history.length) {
            return;
        }
        this.historyOffset = offset;
        this.line = this.history[this.history.length - offset] ?? "";
        this.cursor = this.line.length;
        this.draw();
    };

    // ------------------------ line and history ----------------------

    /** Add text to the end of the line without drawing it. */
    append = (text: string) => {
        this.line += text;
        this.cursor = this.line.length;
    };

    addHistory = (line: string) => {
        this.history.push(line);
        if (this.history.length > this.historySize) {
            this.history.shift();
        }
    };

    /** The line is complete: remember it in the history, start a new one, and go to the next row of the screen. */
    takeLine = () => {
        const line = this.line;
        this.addHistory(line);
        this.dropLine();
        this.screen.write("\r\n");
        return line;
    };

    /** Start with a new, empty line. The old text stays on the screen. */
    dropLine = () => {
        this.moveTo(this.line.length);
        this.line = "";
        this.cursor = 0;
        this.cursorRow = 0;
        this.historyOffset = 0;
    };

    // ----------------------------- draw -----------------------------

    /** Go to the row below the line to write something there. The line is kept for the next prompt. */
    leaveLine = () => {
        this.moveTo(this.line.length);
        this.screen.write("\r\n");
        this.cursorRow = 0;
    };

    /** Something else was written, and the cursor is now at the start of an empty row. */
    startInNewRow = () => {
        this.cursorRow = 0;
    };

    /** Draw the prompt and the line over the present ones. */
    draw = () => {
        const { cols } = this.screen;
        const prompt = this.getPrompt();
        const cursorCell = prompt.length + this.cursor;
        const endCell = prompt.length + this.line.length;
        const cursorRow = Math.floor(cursorCell / cols);

        // (1) go to the row of the prompt and clear everything from there
        // (2) prompt and line
        // (3) behind the last column, the cursor goes to the next row only when something is written there
        // (4) go back to the cursor position
        this.screen.write(
            `${moveCursor("A", this.cursorRow)}\r\x1b[J`
            + `${prompt}${this.line}`
            + (endCell % cols === 0 ? " " : "")
            + `${moveCursor("A", Math.floor(endCell / cols) - cursorRow)}\r${moveCursor("C", cursorCell % cols)}`
        );
        this.cursorRow = cursorRow;
    };
}
