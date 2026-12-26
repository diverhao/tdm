/**
 * Reads the records of an EPICS database (.db, .template) text.
 *
 * It walks through the text once. Everything other than record(...) {...} is skipped.
 */
export class DbParser {
    private readonly _text: string;
    private _index: number = 0;

    constructor(text: string) {
        this._text = text;
    }

    /**
     * @returns one object for each record, with its type in RTYP, its name in NAME, and all its fields.
     */
    parse = (): Record<string, string>[] => {
        const result: Record<string, string>[] = [];
        while (this.skipBlanks()) {
            if (this.current() === `"`) {
                this.readQuoted();
                continue;
            }
            const keyword = this.readWord();
            if (keyword === "") {
                this._index++;
                continue;
            }
            const args = this.readArguments();
            if ((keyword === "record" || keyword === "grecord") && args !== undefined) {
                const fields = this.readRecordBody();
                if (args.length === 2) {
                    result.push({ RTYP: args[0], NAME: args[1], ...fields });
                }
            }
        }
        return result;
    };

    /**
     * Read {field(NAME, value) ...}. Other entries, e.g. info() and alias(), are skipped. The body is optional.
     */
    private readRecordBody = () => {
        const fields: Record<string, string> = {};
        this.skipBlanks();
        if (this.current() !== "{") {
            return fields;
        }
        this._index++;
        while (this.skipBlanks()) {
            if (this.current() === "}") {
                this._index++;
                break;
            }
            const keyword = this.readWord();
            if (keyword === "") {
                this._index++;
                continue;
            }
            const args = this.readArguments();
            if (keyword === "field" && args?.length === 2) {
                fields[args[0]] = args[1];
            }
        }
        return fields;
    };

    private current = () => {
        return this._text[this._index];
    };

    /**
     * Move to the next character that is not a white space or in a comment.
     *
     * @returns false at the end of the text
     */
    private skipBlanks = (): boolean => {
        while (this._index < this._text.length) {
            if (this.current() === "#") {
                this.skipLine();
            } else if (/\s/.test(this.current())) {
                this._index++;
            } else {
                return true;
            }
        }
        return false;
    };

    private skipLine = () => {
        const end = this._text.indexOf("\n", this._index);
        this._index = end === -1 ? this._text.length : end;
    };

    private readWord = (): string => {
        const start = this._index;
        while (/\w/.test(this.current() ?? "")) {
            this._index++;
        }
        return this._text.substring(start, this._index);
    };

    /**
     * Read "(a)" or "(a, b)". Only the first comma separates, all others belong to b.
     *
     * @returns undefined if there is no bracket
     */
    private readArguments = (): string[] | undefined => {
        this.skipBlanks();
        if (this.current() !== "(") {
            return undefined;
        }
        this._index++;
        const result = [this.readArgument(true)];
        if (this.current() === ",") {
            this._index++;
            result.push(this.readArgument(false));
        }
        if (this.current() === ")") {
            this._index++;
        }
        return result;
    };

    /**
     * Read a quoted text, or a bare one: a macro such as $(P)A, or a JSON link such as {pva:{pv:"x"}},
     * which may extend over several lines and is returned as one line.
     */
    private readArgument = (stopAtComma: boolean): string => {
        this.skipBlanks();
        if (this.current() === `"`) {
            const quoted = this.readQuoted();
            this.skipBlanks();
            return quoted.trim();
        }
        let result = "";
        let depth = 0;
        while (this._index < this._text.length) {
            const char = this.current();
            if (char === `"`) {
                // a string in a JSON link stays as it is
                const start = this._index;
                this.readQuoted();
                result += this._text.substring(start, this._index);
                continue;
            }
            if (char === "#") {
                this.skipLine();
                continue;
            }
            if (char === "\n" || char === "\r") {
                this._index++;
                continue;
            }
            if (depth === 0 && (char === ")" || (char === "," && stopAtComma))) {
                break;
            }
            if ("([{".includes(char)) {
                depth++;
            } else if (")]}".includes(char)) {
                depth--;
            }
            result += char;
            this._index++;
        }
        return result.trim();
    };

    /**
     * Read "..." without the quotes. It ends at the end of the line at the latest.
     */
    private readQuoted = (): string => {
        let result = "";
        this._index++;
        while (this._index < this._text.length && this.current() !== "\n") {
            const char = this.current();
            const next = this._text[this._index + 1];
            if (char === `"`) {
                this._index++;
                break;
            }
            if (char === "$" && (next === "(" || next === "{")) {
                result += this.readMacro();
            } else if (char === "\\" && (next === `"` || next === "\\")) {
                result += next;
                this._index += 2;
            } else {
                result += char;
                this._index++;
            }
        }
        return result;
    };

    /**
     * Read $(NAME) or $(NAME="default") inside a quoted text, where the inner quotes do not end the text.
     */
    private readMacro = (): string => {
        let result = "$";
        let depth = 0;
        this._index++;
        do {
            const char = this.current();
            if (char === "(" || char === "{") {
                depth++;
            } else if (char === ")" || char === "}") {
                depth--;
            }
            if (char !== `"`) {
                result += char;
            }
            this._index++;
        } while (depth > 0 && this._index < this._text.length && this.current() !== "\n");
        return result;
    };
}
