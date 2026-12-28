import {
    addTerms, andTerms, calculatedPvTerm, chooseTerm, combineBits, compareTerms, constantTerm, divideTerms, functionTerm, invertBits, macroTerm, multiplyTerms,
    negateNumber, notTerm, numberPvTerm, orTerms, raiseTerm, shiftBits, textPvTerm, truthOf, type_comparison, type_term,
} from "./bobTerms";
import { getSeverityPvName } from "./getSeverityPvName";

type type_token = { kind: "macro" | "number" | "text" | "name" | "operator" | "end"; text: string };

const tokenPatterns: [type_token["kind"], RegExp][] = [
    // it can have a default value, which can be another macro: $(LIMIT=5), $(LIMIT=$(MAX=5))
    ["macro", /\$\([\w.-]+(=([^(){}$"'[\]]|\$\([^(){}$"'[\]]*\))*)?\)|\$\{[\w.-]+(=[^(){}$"'[\]]*)?\}/y],
    ["number", /0[xX][\da-fA-F]+[lL]?|0[bB][01]+[lL]?|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?[lL]?/y],
    ["text", /[uU]?("(\\.|[^"\\])*"|'(\\.|[^'\\])*')/y],
    ["name", /[A-Za-z_]\w*/y],
    ["operator", /\*\*|\/\/|<<|>>|<=|>=|==|!=|<>|[-+*/%&|^~<>()[\],]/y],
];

/** A value of a PV in an expression, for example pvInt0. Longer names come first. */
const pvVariable = /^(pvLegacySev|pvSev|pvStr|pvInt|pv)(\d+)$/;

/**
 * Translates the expression of a rule from Python to mathjs.
 *
 * Phoebus writes a Python script for each rule. Before that it replaces what is only known in JavaScript, because
 * older displays have expressions in JavaScript. The names pv0, pvInt0, pvStr0 and so on are the values of the PVs.
 */
export class BobExpressionParser {
    private readonly tokens: type_token[];
    private position = 0;

    /**
     * @param pvNames the PVs of the rule as they are written in TDM. A name with brackets is a calculation, see convertBobPvName()
     */
    private constructor(expression: string, private readonly pvNames: string[]) {
        this.tokens = BobExpressionParser.split(BobExpressionParser.toPython(expression));
    }

    /**
     * @throws if this is not a valid expression in Phoebus, or if mathjs cannot calculate it. The message tells why.
     *         It is a TypeError, RangeError or ReferenceError if Python would only notice it during the calculation.
     */
    static parse = (expression: string, pvNames: string[]): type_term => {
        const parser = new BobExpressionParser(expression, pvNames);
        const term = parser.parseChoice();
        if (parser.present.kind !== "end") parser.failAtToken();
        return term;
    };

    // ------------------------- text to tokens -------------------------

    /**
     * The same replacements as in RuleToScript.javascriptToPythonLogic() of Phoebus. Texts in quotes and macros do not change.
     */
    private static toPython = (expression: string): string => {
        const replacements: Record<string, string> = { true: "True", false: "False", "&&": " and ", "||": " or ", "!": " not ", "=": "==", "Math.": "" };
        return expression.replace(
            /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'|\$\((?:[^()]|\([^()]*\))*\)|\$\{[^{}]*\}|true|false|&&|\|\||!=|!|==|(?<![<>])=|Math\./g,
            (found) => replacements[found] ?? found,
        );
    };

    private static split = (text: string): type_token[] => {
        const tokens: type_token[] = [];
        for (let rest = text.trimStart(); rest !== "";) {
            const token = tokenPatterns
                .map(([kind, pattern]) => {
                    pattern.lastIndex = 0;
                    return { kind, text: pattern.exec(rest)?.[0] ?? "" };
                })
                .find((candidate) => candidate.text !== "");
            if (token === undefined) throw new Error(`"${rest.charAt(0)}" is not allowed here`);
            tokens.push(token);
            rest = rest.slice(token.text.length).trimStart();
        }
        return [...tokens, { kind: "end", text: "the end" }];
    };

    // ------------------------- tokens -------------------------

    private get present(): type_token {
        return this.tokens[this.position];
    }

    /** Go to the next token if the present one is one of these operators or words. */
    private take = <T extends string>(...texts: T[]): T | undefined => {
        const { kind, text } = this.present;
        const found = kind === "operator" || kind === "name" ? texts.find((candidate) => candidate === text) : undefined;
        if (found !== undefined) this.position++;
        return found;
    };

    private expect = (text: string) => {
        if (this.take(text) === undefined) this.failAtToken();
    };

    private failAtToken = (): never => {
        throw new Error(`"${this.present.text}" is not expected here`);
    };

    // ------------------------- the grammar of Python, weakest operators first -------------------------

    private parseChoice = (): type_term => {
        const value = this.parseOr();
        if (this.take("if") === undefined) return value;
        const condition = this.parseOr();
        this.expect("else");
        return chooseTerm(condition, value, this.parseChoice());
    };

    /** a op b op c, from left to right */
    private parseChain = <T extends string>(parseOperand: () => type_term, operators: T[], combine: (a: type_term, operator: T, b: type_term) => type_term) => {
        let result = parseOperand();
        for (let operator = this.take(...operators); operator !== undefined; operator = this.take(...operators)) {
            result = combine(result, operator, parseOperand());
        }
        return result;
    };

    private parseOr = () => this.parseChain(this.parseAnd, ["or"], (a, _, b) => orTerms(a, b));
    private parseAnd = () => this.parseChain(this.parseNot, ["and"], (a, _, b) => andTerms(a, b));
    private parseNot = (): type_term => (this.take("not") === undefined ? this.parseComparison() : notTerm(this.parseNot()));

    /** "a < b < c" is "a < b and b < c" */
    private parseComparison = (): type_term => {
        let left = this.parseBitOr();
        let result: type_term | undefined;
        for (let operator = this.takeComparison(); operator !== undefined; operator = this.takeComparison()) {
            let comparison: type_term;
            if (operator === "in" || operator === "not in") {
                const isListed = this.parseList().map((item) => compareTerms(left, "==", item)).reduce(orTerms, constantTerm(false));
                comparison = operator === "in" ? isListed : notTerm(isListed);
            } else {
                const right = this.parseBitOr();
                comparison = compareTerms(left, operator, right);
                left = right;
            }
            result = result === undefined ? comparison : andTerms(result, comparison);
        }
        return result ?? left;
    };

    private takeComparison = (): type_comparison | "in" | "not in" | undefined => {
        if (this.take("not") !== undefined) {
            this.expect("in");
            return "not in";
        }
        const operator = this.take("==", "!=", "<>", "<=", ">=", "<", ">", "in");
        return operator === "<>" ? "!=" : operator;
    };

    private parseList = (): type_term[] => {
        const end = this.take("(") !== undefined ? ")" : "]";
        if (end === "]") this.expect("[");
        return this.parseItems(end);
    };

    private parseItems = (end: string): type_term[] => {
        const items: type_term[] = [];
        while (this.take(end) === undefined) {
            items.push(this.parseChoice());
            if (this.take(",") === undefined) {
                this.expect(end);
                break;
            }
        }
        return items;
    };

    private parseBitOr = () => this.parseChain(this.parseBitXor, ["|"], combineBits);
    private parseBitXor = () => this.parseChain(this.parseBitAnd, ["^"], combineBits);
    private parseBitAnd = () => this.parseChain(this.parseShift, ["&"], combineBits);
    private parseShift = () => this.parseChain(this.parseSum, ["<<", ">>"], shiftBits);
    private parseSum = () => this.parseChain(this.parseProduct, ["+", "-"], addTerms);
    private parseProduct = () => this.parseChain(this.parseSign, ["*", "//", "/", "%"], (a, operator, b) => (
        operator === "*" ? multiplyTerms(a, b) : divideTerms(a, operator, b)
    ));

    private parseSign = (): type_term => {
        const operator = this.take("-", "+", "~");
        if (operator === undefined) return this.parsePower();
        const operand = this.parseSign();
        return operator === "~" ? invertBits(operand) : operator === "-" ? negateNumber(operand) : negateNumber(negateNumber(operand));
    };

    private parsePower = (): type_term => {
        const base = this.parseAtom();
        return this.take("**") === undefined ? base : raiseTerm(base, this.parseSign());
    };

    private parseAtom = (): type_term => {
        if (this.take("(") !== undefined) {
            const term = this.parseChoice();
            this.expect(")");
            return term;
        }
        const { kind, text } = this.present;
        if (kind === "operator" || kind === "end") this.failAtToken();
        this.position++;
        switch (kind) {
            case "macro": return macroTerm(text);
            case "number": return this.parseNumber(text);
            case "text": return this.parseText(text);
            default: return this.take("(") === undefined ? this.parseVariable(text) : this.callFunction(text, this.parseItems(")"));
        }
    };

    // ------------------------- values -------------------------

    private parseNumber = (token: string): type_term => {
        const text = token.replace(/[lL]$/, "");
        // Python 2 reads 010 as an octal number
        const value = /^0\d+$/.test(text) ? parseInt(text, 8) : Number(text);
        if (Number.isNaN(value) || (/^0\d+$/.test(text) && /[89]/.test(text))) throw new Error(`"${token}" is not a number`);
        return constantTerm(value, /^(0[xXbB][\da-fA-F]+|\d+)$/.test(text) ? "integer" : "number");
    };

    private parseText = (token: string): type_term => {
        const content = token.replace(/^[uU]/, "").slice(1, -1);
        if (content.includes("$")) throw new Error(`the macro in ${token} is not known`);
        const characters: Record<string, string> = { n: "\n", t: "\t", "\\": "\\", "'": "'", '"': '"' };
        return constantTerm(content.replace(/\\(.)/gs, (escaped, character) => characters[character] ?? escaped));
    };

    private parseVariable = (name: string): type_term => {
        if (name === "True" || name === "False") return constantTerm(name === "True");
        const [, kind, index] = pvVariable.exec(name) ?? [];
        const pv = Number(index);
        const pvName = this.pvNames[pv];
        if (kind === undefined || pvName === undefined) throw new ReferenceError(`"${name}" is not known`);
        if (pvName.includes("[")) {
            if (kind !== "pv" && kind !== "pvInt") throw new Error(`"${name}" is a calculated PV`);
            return kind === "pv" ? calculatedPvTerm(pvName) : functionTerm("fix", "integer", calculatedPvTerm(pvName));
        }
        switch (kind) {
            case "pvStr": return textPvTerm(pvName, pv);
            case "pvInt": return functionTerm("fix", "integer", numberPvTerm(pvName, pv));
            case "pvSev": return this.severityOf(pvName, pv);
            case "pvLegacySev": return this.legacySeverityOf(this.severityOf(pvName, pv));
            default: return numberPvTerm(pvName, pv);
        }
    };

    /** 0 is no alarm, 1 is minor, 2 is major and 3 is invalid, in Phoebus and in TDM. */
    private severityOf = (pvName: string, pv: number): type_term => {
        const severityPvName = getSeverityPvName(pvName);
        return severityPvName === undefined ? constantTerm(0) : numberPvTerm(severityPvName, pv, "integer");
    };

    /** The old numbers: 1 is major, 2 is minor and -1 is invalid. The latter is also "undefined", the number 4 of PVA. */
    private legacySeverityOf = (severity: type_term): type_term => {
        const isEqualTo = (value: number) => compareTerms(severity, "==", constantTerm(value));
        return [[1, 2], [2, 1], [3, -1], [4, -1]].reduceRight(
            (otherwise, [value, legacyValue]) => chooseTerm(isEqualTo(value), constantTerm(legacyValue), otherwise),
            constantTerm(0),
        );
    };

    private callFunction = (name: string, operands: type_term[]): type_term => {
        const [first, second] = operands;
        const types = operands.map(({ type }) => type);
        const areNumbers = types.length > 0 && !types.includes("text");
        const numberType = types.includes("number") ? "number" : "integer";
        if (["min", "max"].includes(name) && areNumbers && operands.length > 1) return functionTerm(name, numberType, ...operands);
        if (name === "pow" && operands.length === 2) return raiseTerm(first, second);
        if (name === "round" && areNumbers && operands.length <= 2) return functionTerm("round", "number", ...operands);
        if (operands.length === 1) {
            if (name === "len" && first.type === "text") return { ...functionTerm("count", "integer", first), fails: new Set(), isFalse: new Set() };
            if (name === "abs" && areNumbers) return functionTerm("abs", numberType, first);
            if (name === "int" && areNumbers) return numberType === "integer" ? first : functionTerm("fix", "integer", first);
            if (name === "float" && areNumbers) return { ...first, type: "number" };
            if (name === "bool") return truthOf(first);
            if (name === "str" && first.type === "text") return first;
        }
        throw new Error(`"${name}(${types.join(", ")})" is not known`);
    };
}
