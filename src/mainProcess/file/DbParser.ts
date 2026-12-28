/** What a backslash and one of these characters mean in the value of a field */
const escapedCharacters: Record<string, string> = { a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", 0: "\0" };

/**
 * Reads the records of an EPICS database (.db, .template) text.
 *
 * It walks through the text once. Everything other than record(...) {...} is skipped.
 */
export class DbParser {
    private readonly _text: string;
    private _index: number = 0;
    /** The records by their names */
    private readonly _records = new Map<string, Record<string, string>>();
    /** The records by their other names. A name is either here or in the records, not in both. */
    private readonly _aliases = new Map<string, Record<string, string>>();
    /** The calls of alias() for a record that was not there yet */
    private readonly _earlyAliases: [name: string, alias: string][] = [];

    constructor(text: string) {
        this._text = text;
    }

    /**
     * @returns one object for each record, with its type in RTYP, its name in NAME, and all its fields.
     */
    parse = (): Record<string, string>[] => {
        while (this.skipBlanks()) {
            if (this.isQuote()) {
                this.readQuoted();
                continue;
            }
            const keyword = this.readWord();
            if (keyword === "") {
                this._index++;
                continue;
            }
            const isRecord = keyword === "record" || keyword === "grecord";
            const args = this.readArguments(!isRecord);
            if (isRecord && args !== undefined) {
                const { fields, aliases } = this.readRecordBody();
                if (args.length === 2) {
                    this.addRecord(args[0], args[1], fields);
                    aliases.forEach(alias => this.addAlias(args[1], alias));
                }
            } else if (keyword === "alias" && args?.length === 2) {
                this.addAlias(args[0], args[1]);
            }
        }
        this._earlyAliases.splice(0).forEach(([name, alias]) => this.addAlias(name, alias));
        return [...this._records.values()];
    };

    /**
     * @returns the same as parse(), and one more object for each alias: the record under its other name.
     */
    parseWithAliases = (): Record<string, string>[] => {
        this.parse();
        const aliases = [...this._aliases].map(([alias, record]) => ({ ...record, NAME: alias }));
        return [...this._records.values(), ...aliases];
    };

    /**
     * A record can be there several times, also under an alias. EPICS base takes them in this order: one with the same type,
     * or with "*" for the type, changes the fields of the first one. "#" deletes the record with all its aliases, or only
     * the alias if this is the name of one. One with another type is an error.
     */
    private addRecord = (type: string, name: string, fields: Record<string, string>) => {
        const record = this.findRecord(name);
        if (type === "#") {
            const isRecord = this._records.delete(name);
            for (const [alias, other] of this._aliases) {
                if (alias === name || (isRecord && other === record)) {
                    this._aliases.delete(alias);
                }
            }
        } else if (record === undefined) {
            this._records.set(name, { RTYP: type, NAME: name, ...fields });
        } else if (type === "*" || type === record["RTYP"]) {
            Object.assign(record, fields);
        }
    };

    /**
     * As in EPICS base, the record must be there already and the alias must not. The name can be an alias, too.
     *
     * The record can also come from a file that the IOC has loaded before. If this file adds fields to it later, they are
     * all that is known about it.
     */
    private addAlias = (name: string, alias: string) => {
        const record = this.findRecord(name);
        if (record === undefined) {
            this._earlyAliases.push([name, alias]);
        } else if (this.findRecord(alias) === undefined) {
            this._aliases.set(alias, record);
        }
    };

    private findRecord = (name: string) => {
        return this._records.get(name) ?? this._aliases.get(name);
    };

    /**
     * Read {field(NAME, value) alias(name) ...}. Other entries, e.g. info(), are skipped. The body is optional.
     */
    private readRecordBody = (): { fields: Record<string, string>, aliases: string[] } => {
        const fields: Record<string, string> = {};
        const aliases: string[] = [];
        this.skipBlanks();
        if (this.current() !== "{") {
            return { fields, aliases };
        }
        this._index++;
        while (this.skipBlanks()) {
            if (this.current() === "}") {
                this._index++;
                break;
            }
            const start = this._index;
            const keyword = this.readWord();
            if (keyword === "") {
                this._index++;
                continue;
            }
            const args = this.readArguments(true, keyword === "field");
            if ((keyword === "record" || keyword === "grecord") && args !== undefined) {
                // the closing bracket is missing, this is the next record
                this._index = start;
                break;
            }
            // the head of the record tells its name and its type, EPICS base refuses these two fields
            if (keyword === "field" && args?.length === 2 && args[0] !== "NAME" && args[0] !== "RTYP") {
                fields[args[0]] = args[1];
            } else if (keyword === "alias" && args?.length === 1) {
                aliases.push(args[0]);
            }
        }
        return { fields, aliases };
    };

    private isQuote = () => {
        return this.current() === `"` || this.current() === "'";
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
     * @param hasLists whether b can be a list such as [1, 2]. In the name of a record "[" is an ordinary character.
     * @param isField whether b is the value of a field
     *
     * @returns undefined if there is no bracket
     */
    private readArguments = (hasLists: boolean, isField: boolean = false): string[] | undefined => {
        this.skipBlanks();
        if (this.current() !== "(") {
            return undefined;
        }
        this._index++;
        const result = [this.readArgument(true, hasLists)];
        if (this.current() === ",") {
            this._index++;
            result.push(this.readArgument(false, hasLists, isField));
        }
        if (this.current() === ")") {
            this._index++;
        }
        return result;
    };

    /**
     * Read a quoted text, or a bare one: a macro such as $(P)A, or a JSON link such as {pva:{pv:"x"}},
     * which may extend over several lines and is returned as one line. The quoted value of a field keeps its blanks.
     */
    private readArgument = (stopAtComma: boolean, hasLists: boolean, isFieldValue: boolean = false): string => {
        this.skipBlanks();
        if (this.isQuote()) {
            const quoted = this.readQuoted(isFieldValue);
            this.skipBlanks();
            return isFieldValue ? quoted : quoted.trim();
        }
        let result = "";
        let depth = 0;
        while (this._index < this._text.length) {
            const char = this.current();
            if (this.isQuote()) {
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
            if ("({".includes(char) || (hasLists && char === "[")) {
                depth++;
            } else if (")}".includes(char) || (hasLists && char === "]")) {
                depth--;
            }
            result += char;
            this._index++;
        }
        return result.trim();
    };

    /**
     * Read "..." or '...' without the quotes. It ends at the end of the line at the latest.
     */
    private readQuoted = (isFieldValue: boolean = false): string => {
        let result = "";
        const quote = this.current();
        this._index++;
        while (this._index < this._text.length && this.current() !== "\n") {
            const char = this.current();
            const next = this._text[this._index + 1];
            if (char === quote) {
                this._index++;
                break;
            }
            if (char === "$" && (next === "(" || next === "{")) {
                result += this.readMacro();
            } else if (isFieldValue && char === "\\") {
                result += this.readEscape();
            } else if (char === "\\" && (next === quote || next === `"` || next === "\\")) {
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
     * Read a backslash and what belongs to it in the value of a field, in the same way as dbTranslateEscape() of EPICS base.
     */
    private readEscape = (): string => {
        const pattern = /\\(?:x([\da-fA-F]{0,2})|(.?))/y;
        pattern.lastIndex = this._index;
        const [text = "", hexDigits, character = ""] = pattern.exec(this._text) ?? [];
        this._index += text.length;
        if (hexDigits !== undefined) {
            return hexDigits === "" ? "" : String.fromCharCode(parseInt(hexDigits, 16));
        }
        return escapedCharacters[character] ?? character;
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
