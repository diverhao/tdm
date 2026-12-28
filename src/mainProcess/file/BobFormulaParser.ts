import type { type_phoebusFunction } from "../../common/phoebusFunctions";
import {
    addTerms, andTerms, chooseIfFinite, chooseTerm, compareTerms, constantTerm, divideNumbers, functionTerm, multiplyTerms, negateNumber, notTerm,
    numberPvTerm, orTerms, raiseTerm, type_comparison, type_term,
} from "./bobTerms";
import { getSeverityPvName } from "./getSeverityPvName";

/** Functions of one number that have the same name in mathjs */
const sameFunctions = ["abs", "atan", "ceil", "cos", "cosh", "exp", "expm1", "floor", "sin", "sinh", "tan", "tanh"];
/** The same, but some numbers have no result */
const partialFunctions = ["acos", "asin", "log", "log10", "sqrt"];
const bitFunctions = ["bitAND", "bitOR", "bitXOR", "bitLeftShift", "bitRightShift"] satisfies type_phoebusFunction[];

const phoebusTerm = (name: type_phoebusFunction, ...operands: type_term[]) => functionTerm(name, "number", ...operands);

/** With a whole number as exponent the result is never complex. */
const raiseNumber = (a: type_term, b: type_term) => (Number.isInteger(b.constant) ? raiseTerm(a, b) : phoebusTerm("realOrNaN", raiseTerm(a, b)));

/** A formula compares only numbers, a rule also texts. The text "5" counts as 5 here, and one that is no number as NaN. */
const compareAsNumbers = (a: type_term, operator: type_comparison, b: type_term) => (
    a.type === "text" || b.type === "text" ? compareTerms(phoebusTerm("compareNumbers", a, b), operator, constantTerm(0)) : compareTerms(a, operator, b)
);

const tokenPattern = /\s*(`[^`]*`|'[^']*'|"(?:\\.|[^"\\])*"|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_][\w:]*|&&|\|\||==|!=|<=|>=|\S)/gy;

/**
 * Translates the formula of a PV like =`PV1` + 5 * `PV2` to a calculation in TDM: [PV1] + 5 * [PV2]
 *
 * The grammar is the one of the class Formula in Phoebus. It has less levels of precedence than other languages.
 */
export class BobFormulaParser {
    private readonly tokens: string[];
    private position = 0;

    private constructor(formula: string) {
        this.tokens = [...formula.trim().matchAll(tokenPattern)].map(([, token]) => token);
    }

    /**
     * @param formula without the "=" or "eq://" at its beginning
     *
     * @throws if this is not a formula, or if mathjs cannot calculate it
     */
    static convert = (formula: string): string => {
        const parser = new BobFormulaParser(formula);
        const term = parser.parseLogic();
        if (parser.position < parser.tokens.length) throw new Error(`"${parser.tokens[parser.position]}" is not expected here`);
        // a calculation in TDM must have something in brackets, which can also be a number
        if (term.constant !== undefined && term.type !== "text") return `[${Number(term.constant)}]`;
        return term.text.includes("[") ? term.text : `[1] ? (${term.text}) : 0`;
    };

    private take = <T extends string>(...texts: T[]): T | undefined => {
        const found = texts.find((text) => text === this.tokens[this.position]);
        if (found !== undefined) this.position++;
        return found;
    };

    private expect = (text: string) => {
        if (this.take(text) === undefined) throw new Error(`"${text}" is missing`);
    };

    // ------------------------- the grammar, weakest operators first -------------------------

    private parseLogic = (): type_term => {
        let result = this.parseComparison();
        for (let operator = this.take("&&", "&", "||", "|", "?"); operator !== undefined; operator = this.take("&&", "&", "||", "|", "?")) {
            const operand = this.parseComparison();
            if (operator === "?") {
                this.expect(":");
                result = chooseIfFinite(result, chooseTerm(result, operand, this.parseLogic()));
            } else {
                // two terms give a boolean value here, not one of them
                const isBoth = operator === "&&" || operator === "&";
                const [a, b] = [notTerm(notTerm(result)), notTerm(notTerm(operand))];
                result = isBoth ? andTerms(a, b) : orTerms(a, b);
            }
        }
        return result;
    };

    private parseChain = <T extends string>(parseOperand: () => type_term, operators: T[], combine: (a: type_term, operator: T, b: type_term) => type_term) => {
        let result = parseOperand();
        for (let operator = this.take(...operators); operator !== undefined; operator = this.take(...operators)) {
            result = combine(result, operator, parseOperand());
        }
        return result;
    };

    private parseComparison = () => this.parseChain<type_comparison>(this.parseSum, ["==", "!=", "<=", ">=", "<", ">"], compareAsNumbers);
    private parseSum = () => this.parseChain(this.parseProduct, ["+", "-"], addTerms);
    private parseProduct = () => this.parseChain(this.parseSign, ["^", "*", "/"], (a, operator, b) => (
        operator === "^" ? raiseNumber(a, b) : operator === "*" ? multiplyTerms(a, b) : divideNumbers(a, b)
    ));

    private parseSign = (): type_term => {
        if (this.take("!") !== undefined) return notTerm(this.parseSign());
        return this.take("-") === undefined ? this.parseValue() : negateNumber(this.parseValue());
    };

    private parseValue = (): type_term => {
        const token = this.tokens[this.position++];
        if (token === undefined) {
            throw new Error("the formula is not complete");
        } else if (token === "(") {
            const term = this.parseLogic();
            this.expect(")");
            return term;
        } else if (token.startsWith('"')) {
            return constantTerm(token.slice(1, -1).replaceAll("\\", ""));
        } else if (/^[\d.]/.test(token) && Number.isFinite(Number(token))) {
            return constantTerm(Number(token), "number");
        } else if (/^[`']/.test(token)) {
            return numberPvTerm(this.checkPvName(token.slice(1, -1)), 0);
        } else if (!/^\w/.test(token)) {
            throw new Error(`"${token}" is not expected here`);
        } else if (this.take("(") !== undefined) {
            return this.callFunction(token, this.parseArguments());
        }
        return token === "PI" || token === "E" ? { ...constantTerm(Math[token]), constant: undefined } : numberPvTerm(this.checkPvName(token), 0);
    };

    private parseArguments = (): type_term[] => {
        const result = [this.parseLogic()];
        while (this.take(",") !== undefined) result.push(this.parseLogic());
        this.expect(")");
        return result;
    };

    /** TDM does not calculate with local PVs. */
    private checkPvName = (pvName: string): string => {
        if (/^(loc|sim|sys|eq):\/\/|[[\]]/.test(pvName)) throw new Error(`"${pvName}" cannot be used in a calculation`);
        return pvName;
    };

    private callFunction = (name: string, operands: type_term[]): type_term => {
        const [first, second] = operands;
        if (operands.length === 1) {
            if (name === "round") return phoebusTerm("roundHalfUp", first);
            if (sameFunctions.includes(name)) return functionTerm(name, "number", first);
            if (name === "bitNOT") return phoebusTerm("bitXOR", first, constantTerm(-1));
            if (name === "toDegrees") return multiplyTerms(first, constantTerm(180 / Math.PI));
            if (name === "toRadians") return multiplyTerms(first, constantTerm(Math.PI / 180));
            if (partialFunctions.includes(name)) return phoebusTerm("realOrNaN", functionTerm(name, "number", first));
        }
        if (operands.length >= 2 && ["min", "max"].includes(name.toLowerCase())) return phoebusTerm(name.toLowerCase() === "min" ? "firstMin" : "firstMax", ...operands);
        if (operands.length === 2) {
            if (name === "pow") return raiseNumber(first, second);
            if (name === "atan2" || name === "hypot") return functionTerm(name, "number", first, second);
            const bitFunction = bitFunctions.find((bitName) => bitName === name);
            if (bitFunction !== undefined) return phoebusTerm(bitFunction, first, second);
        }
        if (name === "highestSeverity" && operands.every(({ pv }) => pv !== undefined)) {
            const severities = operands.map(({ text }) => numberPvTerm(getSeverityPvName(text.slice(1, -1)) ?? "0", 0));
            return severities.length === 1 ? severities[0] : functionTerm("max", "number", ...severities);
        }
        throw new Error(`the function "${name}" is not known`);
    };
}
