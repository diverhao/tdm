import type { type_phoebusFunction } from "../../common/phoebusFunctions";

/**
 * The pieces of an expression that is written for mathjs, as the rules of TDM need it.
 *
 * Python, in which the rules of Phoebus are written, and mathjs differ in the precedence of their operators, in what
 * counts as true and in how they compare texts. These functions put a term together so that mathjs calculates what
 * Python would. They throw a TypeError or a RangeError where Python has an error as soon as it calculates the term.
 */

/** A number without a fraction is an "integer", in the same way as in Python: 7 / 2 is 3, but 7.0 / 2 is 3.5. */
export type type_termType = "boolean" | "integer" | "number" | "text";

export type type_term = {
    /** what mathjs calculates, with the PV names in square brackets */
    text: string;
    type: type_termType;
    /** how strongly the outermost operator binds, see `level` */
    level: number;
    /** the value of a term without PVs */
    constant?: boolean | number | string;
    /** the PV whose value this term is */
    pv?: number;
    /** mathjs throws if one of these PVs has no value */
    fails: Set<number>;
    /** mathjs throws, or the result is false, if one of these PVs has no value */
    isFalse: Set<number>;
    /** the opposite, if it can be written without "not" */
    opposite?: () => type_term;
    /** whether Python counts it as true, if this does not follow from its value: "a and b" is a or b */
    truth?: () => type_term;
    /** only for texts: the same without quotes, or undefined if it cannot be written in this way */
    plainText?: string;
};

/** The precedence of the operators in mathjs */
const level = { choice: 0, or: 1, and: 2, comparison: 3, sum: 4, product: 5, sign: 6, power: 7, atom: 8 };

const none: Set<number> = new Set();

const union = (...sets: Set<number>[]) => new Set(sets.flatMap((set) => [...set]));
const common = (a: Set<number>, b: Set<number>) => new Set([...a].filter((pv) => b.has(pv)));

const inParentheses = (term: type_term, lowestLevel: number) => (term.level >= lowestLevel ? term.text : `(${term.text})`);

/** The PVs without which an operator cannot be calculated: mathjs does not calculate with "undefined". */
const neededPvs = (terms: type_term[]) => union(...terms.map(({ fails, pv }) => (pv === undefined ? fails : union(fails, new Set([pv])))));

const calculation = (text: string, type: type_termType, termLevel: number, operands: type_term[]): type_term => {
    const fails = neededPvs(operands);
    return { text, type, level: termLevel, fails, isFalse: fails };
};

// ------------------------- values -------------------------

/** Brackets would start a PV name. */
const quote = (text: string) => JSON.stringify(text).replaceAll("[", "\\u005b").replaceAll("]", "\\u005d");

export const constantTerm = (value: boolean | number | string, type?: type_termType): type_term => {
    const isText = typeof value === "string";
    return {
        text: isText ? quote(value) : `${value}`,
        type: type ?? (isText ? "text" : typeof value === "boolean" ? "boolean" : Number.isInteger(value) ? "integer" : "number"),
        level: typeof value === "number" && value < 0 ? level.sign : level.atom,
        constant: value,
        fails: none,
        isFalse: none,
        plainText: isText && !/[[\]]/.test(value) ? value : undefined,
    };
};

export const numberPvTerm = (name: string, pv: number, type: "integer" | "number" = "number"): type_term => (
    { text: `[${name}]`, type, level: level.atom, pv, fails: none, isFalse: none }
);

export const textPvTerm = (name: string, pv: number): type_term => (
    { text: `"[${name}]"`, type: "text", level: level.atom, pv, fails: none, isFalse: none, plainText: `[${name}]` }
);

/** The value of a calculated PV, for example "[A] + [B]". TDM has no such PV, so the calculation is written in its place. */
export const calculatedPvTerm = (calculation: string): type_term => (
    { text: `(${calculation})`, type: "number", level: level.atom, fails: none, isFalse: none }
);

/** A number whose value is known when the display is opened. TDM reads a number in brackets as this number. */
export const macroTerm = (macro: string): type_term => ({ text: `[${macro}]`, type: "number", level: level.atom, fails: none, isFalse: none });

// ------------------------- numbers -------------------------

const isNumeric = ({ type }: type_term) => type !== "text";
const isWhole = ({ type }: type_term) => type === "integer" || type === "boolean";
const commonType = (...terms: type_term[]) => (terms.every(isWhole) ? "integer" : "number");

const requireNumbers = (operator: string, ...terms: type_term[]) => {
    if (!terms.every(isNumeric)) throw new TypeError(`"${operator}" needs numbers`);
};
const requireIntegers = (operator: string, ...terms: type_term[]) => {
    if (!terms.every(isWhole)) throw new TypeError(`"${operator}" needs integers, for example pvInt0 instead of pv0`);
};

export const functionTerm = (name: string, type: type_termType, ...operands: type_term[]) => (
    calculation(`${name}(${operands.map(({ text }) => text).join(", ")})`, type, level.atom, operands)
);

export const addTerms = (a: type_term, operator: "+" | "-", b: type_term): type_term => {
    if (operator === "+" && a.type === "text" && b.type === "text") return joinTexts(a, b);
    requireNumbers(operator, a, b);
    return calculation(`${inParentheses(a, level.sum)} ${operator} ${inParentheses(b, level.product)}`, commonType(a, b), level.sum, [a, b]);
};

const isQuotedText = ({ text, level: ownLevel }: type_term) => ownLevel === level.atom && text.startsWith('"');

const joinTexts = (a: type_term, b: type_term): type_term => {
    const plainText = a.plainText === undefined || b.plainText === undefined ? undefined : a.plainText + b.plainText;
    if (typeof a.constant === "string" && typeof b.constant === "string") return constantTerm(a.constant + b.constant);
    // a choice between two texts has more than one pair of quotes
    const text = isQuotedText(a) && isQuotedText(b) ? a.text.slice(0, -1) + b.text.slice(1) : `concat(${a.text}, ${b.text})`;
    return { text, type: "text", level: level.atom, fails: none, isFalse: none, plainText };
};

export const multiplyTerms = (a: type_term, b: type_term): type_term => {
    requireNumbers("*", a, b);
    return calculation(`${inParentheses(a, level.product)} * ${inParentheses(b, level.sign)}`, commonType(a, b), level.product, [a, b]);
};

export const divideNumbers = (a: type_term, b: type_term): type_term => {
    return calculation(`${inParentheses(a, level.product)} / ${inParentheses(b, level.sign)}`, "number", level.product, [a, b]);
};

/** Python does not divide by 0, mathjs gives Infinity. */
const divisor = (term: type_term): type_term => {
    if (term.constant === undefined) {
        return calculation(`(${inParentheses(term, level.sum)} == 0 ? undefined : ${term.text})`, term.type, level.atom, [term]);
    }
    if (Number(term.constant) === 0) throw new RangeError("division by 0");
    return term;
};

export const divideTerms = (a: type_term, operator: "/" | "//" | "%", b: type_term): type_term => {
    requireNumbers(operator, a, b);
    if (operator === "%") return functionTerm("mod", commonType(a, b), a, divisor(b));
    const quotient = divideNumbers(a, divisor(b));
    // integers are divided without a rest
    return operator === "//" || commonType(a, b) === "integer" ? functionTerm("floor", commonType(a, b), quotient) : quotient;
};

export const raiseTerm = (a: type_term, b: type_term): type_term => {
    requireNumbers("**", a, b);
    const type = commonType(a, b) === "integer" && Number(b.constant) >= 0 ? "integer" : "number";
    return calculation(`${inParentheses(a, level.atom)} ^ ${inParentheses(b, level.atom)}`, type, level.power, [a, b]);
};

export const negateNumber = (term: type_term): type_term => {
    requireNumbers("-", term);
    if (term.constant !== undefined) return constantTerm(-Number(term.constant), commonType(term));
    return calculation(`-${inParentheses(term, level.power)}`, commonType(term), level.sign, [term]);
};

/** All bits the other way round */
export const invertBits = (term: type_term): type_term => {
    requireIntegers("~", term);
    return addTerms(negateNumber(term), "-", constantTerm(1));
};

export const shiftBits = (a: type_term, operator: "<<" | ">>", b: type_term): type_term => {
    requireIntegers(operator, a, b);
    if (Number(b.constant) < 0) throw new RangeError("negative shift");
    // the operators of mathjs only know 32 bits
    const factor = b.constant === undefined ? raiseTerm(constantTerm(2), b) : constantTerm(2 ** Number(b.constant));
    return operator === "<<" ? { ...multiplyTerms(a, factor), type: "integer" } : divideTerms(a, "//", { ...factor, type: "integer" });
};

/** mathjs only looks at the lowest bit if one of two values is true or false. */
const toInteger = (term: type_term): type_term => (term.type === "boolean" ? chooseTerm(term, constantTerm(1), constantTerm(0)) : term);

export const combineBits = (a: type_term, operator: "&" | "|" | "^", b: type_term): type_term => {
    if (a.type === "boolean" && b.type === "boolean") {
        return operator === "&" ? andTerms(a, b) : operator === "|" ? orTerms(a, b) : compareTerms(a, "!=", b);
    }
    requireIntegers(operator, a, b);
    const constants = [a, b].flatMap(({ constant }) => (constant === undefined ? [] : [Number(constant)]));
    if (constants.some((mask) => Math.abs(mask) >= 2 ** 63)) throw new Error("more than 64 bits");
    if (operator === "&" && constants.some((mask) => mask >= 0 && mask < 2 ** 31)) {
        // mathjs does not always look at the second value, and does not fail if the first one is missing
        return { ...functionTerm("bitAnd", "integer", toInteger(a), toInteger(b)), fails: a.fails, isFalse: a.fails };
    }
    // mathjs only knows 32 bits, and the highest one is the sign. That is enough for the masks above.
    const name = ({ "&": "bitAND", "|": "bitOR", "^": "bitXOR" } satisfies Record<string, type_phoebusFunction>)[operator];
    return functionTerm(name, "integer", toInteger(a), toInteger(b));
};

// ------------------------- comparisons -------------------------

export type type_comparison = "==" | "!=" | "<" | "<=" | ">" | ">=";

const compareConstants = (a: number | string, operator: type_comparison, b: number | string) => {
    switch (operator) {
        case "==": return a === b;
        case "!=": return a !== b;
        case "<": return a < b;
        case "<=": return a <= b;
        case ">": return a > b;
        case ">=": return a >= b;
    }
};

/** A choice between two PVs can also give a missing value. */
const canBeMissing = (term: type_term) => term.pv !== undefined || term.level === level.choice;

/** For mathjs two numbers are equal if only their 13th digit differs. No other integer comes that close to one of these. */
const isShortConstant = ({ constant }: type_term) => {
    const value = Number(constant);
    return constant !== undefined && Math.abs(value) < 1e11 && Number(value.toPrecision(11)) === value;
};

export const compareTerms = (a: type_term, operator: type_comparison, b: type_term): type_term => {
    if (isNumeric(a) !== isNumeric(b)) {
        // a number is never equal to a text, and less than any text
        return constantTerm(isNumeric(a) ? ["!=", "<", "<="].includes(operator) : ["!=", ">", ">="].includes(operator));
    }
    if (a.constant !== undefined && b.constant !== undefined) {
        const [left, right] = isNumeric(a) ? [Number(a.constant), Number(b.constant)] : [`${a.constant}`, `${b.constant}`];
        return constantTerm(compareConstants(left, operator, right));
    }
    if (isNumeric(a) && !isShortConstant(a) && !isShortConstant(b)) {
        return compareTerms(functionTerm("compareNumbers" satisfies type_phoebusFunction, "integer", a, b), operator, constantTerm(0));
    }
    if (operator !== "==" && operator !== "!=") {
        const [left, right] = isNumeric(a) ? [a, b] : [{ ...functionTerm("compareText", "integer", a, b), fails: none, isFalse: none }, constantTerm(0)];
        return calculation(`${inParentheses(left, level.sum)} ${operator} ${inParentheses(right, level.sum)}`, "boolean", level.comparison, [left, right]);
    }

    const fails = isNumeric(a) ? union(a.fails, b.fails) : none;
    // a missing value is only equal to another missing value
    const missing = canBeMissing(a) && canBeMissing(b) ? none : new Set([a.pv, b.pv].filter((pv) => pv !== undefined));
    const isEqual = operator === "==";
    const text = isNumeric(a)
        ? `${inParentheses(a, level.sum)} ${operator} ${inParentheses(b, level.sum)}`
        : `${isEqual ? "" : "not "}equalText(${a.text}, ${b.text})`;
    return {
        text,
        type: "boolean",
        level: isNumeric(a) ? level.comparison : level.sign,
        fails,
        isFalse: isEqual ? union(fails, missing) : fails,
        opposite: () => compareTerms(a, isEqual ? "!=" : "==", b),
    };
};

// ------------------------- logic -------------------------

/** Whether Python counts the value as true: numbers other than 0, also NaN, and texts that are not empty */
export const truthOf = (term: type_term): type_term => {
    if (term.type === "boolean") return term;
    if (term.truth !== undefined) return term.truth();
    return compareTerms(term, "!=", constantTerm(term.type === "text" ? "" : 0));
};

export const notTerm = (term: type_term): type_term => {
    const condition = truthOf(term);
    if (condition.constant !== undefined) return constantTerm(!condition.constant);
    if (condition.opposite !== undefined) return condition.opposite();
    return {
        text: `not ${inParentheses(condition, level.atom)}`,
        type: "boolean",
        level: level.sign,
        fails: condition.fails,
        isFalse: condition.fails,
        opposite: () => condition,
    };
};

/** The value of "and" and "or" in Python. It cannot be calculated if one is a number and the other a text, only if it is true. */
const chooseValue = (condition: type_term, a: type_term, b: type_term): type_term => {
    if (isNumeric(a) !== isNumeric(b)) return { text: "undefined", type: "text", level: level.atom, fails: none, isFalse: none };
    return chooseTerm(condition, a, b);
};

export const andTerms = (a: type_term, b: type_term): type_term => {
    if (a.type !== "boolean" || b.type !== "boolean") {
        return { ...chooseValue(a, b, a), truth: () => andTerms(truthOf(a), truthOf(b)) };
    }
    if (a.constant === true || b.constant === false || a.text === b.text) return b;
    if (a.constant === false || b.constant === true) return a;
    return {
        text: `${inParentheses(a, level.and)} and ${inParentheses(b, level.and)}`,
        type: "boolean",
        level: level.and,
        fails: a.fails,
        isFalse: union(a.fails, a.isFalse, b.fails, b.isFalse),
    };
};

export const orTerms = (a: type_term, b: type_term): type_term => {
    if (a.type !== "boolean" || b.type !== "boolean") {
        return { ...chooseValue(a, a, b), truth: () => orTerms(truthOf(a), truthOf(b)) };
    }
    if (a.constant === true || b.constant === false || a.text === b.text) return a;
    if (a.constant === false || b.constant === true) return b;
    return {
        text: `${inParentheses(a, level.or)} or ${inParentheses(b, level.or)}`,
        type: "boolean",
        level: level.or,
        fails: a.fails,
        isFalse: union(a.fails, common(a.isFalse, union(b.fails, b.isFalse))),
    };
};

/** One of two values, "a if condition else b" in Python */
export const chooseTerm = (condition: type_term, a: type_term, b: type_term): type_term => {
    const test = truthOf(condition);
    if (test.constant !== undefined) return test.constant ? a : b;
    if (a.type === "boolean" && b.type === "boolean") {
        if (a.constant === true) return orTerms(test, b);
        if (a.constant === false) return andTerms(notTerm(test), b);
        if (b.constant === true) return orTerms(notTerm(test), a);
        if (b.constant === false) return andTerms(test, a);
    }
    if (isNumeric(a) !== isNumeric(b)) throw new Error("a value that is a number or a text");
    return {
        text: `${inParentheses(test, level.or)} ? ${inParentheses(a, level.or)} : ${b.text}`,
        type: a.type === b.type ? a.type : commonType(a, b),
        level: level.choice,
        fails: union(test.fails, common(a.fails, b.fails)),
        isFalse: union(test.fails, common(union(a.fails, a.isFalse), union(b.fails, b.isFalse))),
        truth: () => chooseTerm(test, truthOf(a), truthOf(b)),
    };
};

/** In a formula of Phoebus, a condition that is NaN or infinite is the result instead of one of the two values. */
export const chooseIfFinite = (condition: type_term, choice: type_term): type_term => {
    if (condition.type === "boolean" || condition.constant !== undefined) return choice;
    const text = `abs(${condition.text}) < Infinity ? (${choice.text}) : (${condition.text})`;
    return { text, type: choice.type, level: level.choice, fails: condition.fails, isFalse: condition.isFalse };
};

/** How a PV is used. The value of a text PV must be in quotes. This works for all PVs, but not in a comparison with a number. */
export type type_pvUse = "number" | "text";

/** A PV has a value that can be compared. In quotes this is the name of its state, so a state without a name has none. */
export const isKnownTerm = (name: string, pv: number, use: type_pvUse): type_term => name.includes("[") ? ({
    text: [...name.matchAll(/\[([^\]]*)\]/g)].map(([pvInside]) => `${pvInside} != undefined`).join(" and "),
    type: "boolean",
    level: level.and,
    fails: none,
    isFalse: new Set([pv]),
}) : ({
    text: {
        number: `[${name}] != undefined`,
        text: `not equalText("[${name}]", "undefined")`,
    }[use],
    type: "boolean",
    level: use === "number" ? level.comparison : level.sign,
    fails: none,
    isFalse: new Set([pv]),
});
