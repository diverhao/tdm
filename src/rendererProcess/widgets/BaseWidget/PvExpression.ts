import { isNumericText } from "../../../common/Epics";
import { phoebusFunctions } from "../../../common/phoebusFunctions";
import { lazyIntegerMath, lazyMathjs } from "../../lazy/lazyLibraries";

/** A text with PV names in square brackets, for example `sin([val1]) > 99 * [val2]` */
export type type_pv_expression = {
    /**
     * PV names in the order of the brackets, one for each bracket: a name can occur more than once
     */
    pvNames: string[];
    /**
     * The pieces of the text. A number stands for the PV name with this index.
     *
     * The example above gives [`sin(`, 0, `) > 99 * `, 1, ``]
     */
    parts: (string | number)[];
};

/**
 * Break the text to pieces. A text with unbalanced brackets gives an empty expression.
 *
 * A PV name can have brackets, too: `[wf.VAL[2:5]]` are some elements of a waveform.
 */
export function parsePvExpression(text: string): type_pv_expression {
    const pvNames: string[] = [];
    const parts: (string | number)[] = [];
    let pvName = "";
    let rest = "";
    let depth = 0;

    for (const c of text) {
        if (c === "[" && depth++ === 0) {
            if (rest !== "") {
                parts.push(rest);
                rest = "";
            }
        } else if (c === "]" && --depth === 0) {
            parts.push(pvNames.length);
            pvNames.push(pvName);
            pvName = "";
        } else if (depth < 0) {
            break;
        } else if (depth > 0) {
            pvName += c;
        } else {
            rest += c;
        }
    }
    if (depth !== 0) {
        return { pvNames: [], parts: [] };
    }
    parts.push(rest);
    return { pvNames, parts };
}

/** Whether a quoted string is still open at the end of the text. */
function endsInsideQuotes(text: string): boolean {
    return /["']/.test(text.replace(/"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/g, ""));
}

/**
 * A PV value as an operand of an expression. A text is only a number, true or false if all of it is, otherwise it is
 * compared as a text: the state "pi" of a PV is not a number.
 */
function toOperand(value: unknown): string {
    if (Array.isArray(value)) {
        // The elements are the arguments of a function, as in "max([wf])". An empty waveform is like a PV without a value:
        // with nothing in its place "[wf] - 8" would be the number -8.
        return value.length === 0 ? "(undefined)" : value.map((element) => (typeof element === "string" ? toOperand(element) : `${element}`)).join();
    }
    const text = `${value}`;
    const isText = typeof value === "string" && text.trim() !== "" && !isNumericText(text) && !/^\s*(true|false)\s*$/.test(text);
    // [x]^2 with x = -3 is (-3)^2, and 2[x] with x = 7 is 2(7), not 27
    return isText ? JSON.stringify(text) : `(${text})`;
}

/** The only element of a waveform counts like the value of a scalar PV. */
const toSingleValue = (value: unknown): unknown => Array.isArray(value) && value.length === 1 ? value[0] : value;

/** The indices of the PV names that stand in quotes, as in `equalText("[val1]", "On")`. */
export function findQuotedPvs(parts: (string | number)[]): Set<number> {
    const result = new Set<number>();
    let text = "";
    for (const part of parts) {
        if (typeof part === "string") {
            text += part;
        } else if (endsInsideQuotes(text)) {
            result.add(part);
        }
    }
    return result;
}

/** Whether an expression asks for a missing value, as in `[val1] == undefined`. */
export const asksForMissingValue = (parts: (string | number)[]): boolean => {
    return parts.some((part) => typeof part === "string" && /\bundefined\b/.test(part));
};

/**
 * Add a PV value to the end of an expression that is being filled in.
 */
export function appendPvValue(expression: string, value: unknown): string {
    if (endsInsideQuotes(expression)) {
        // a quotation mark or backslash in the value belongs to the text
        return expression + `${value}`.replace(/[\\"']/g, "\\$&");
    }
    // the exponent in "1e[x]" is a part of the number
    return expression + (/\d\.?e[-+]?$/i.test(expression) ? `${value}` : toOperand(value));
}

type type_compiled_expression = { evaluate: (scope: Record<string, unknown>) => unknown };

/** mathjs has complex numbers, for example as the root of -1. They are objects of its own class. */
export const isComplexNumber = (value: unknown): value is { re: number; im: number } => {
    return typeof value === "object" && value !== null && "isComplex" in value && value.isComplex === true;
};

/** Whether a result means true or false: a finite number other than 0 is true. Undefined for anything else. */
export const toBoolean = (result: unknown): boolean | undefined => {
    return typeof result === "boolean" || Number.isFinite(result) ? Boolean(result) : undefined;
};

/** The expressions that are parsed already, undefined for one that needs the text of its values */
const compiledExpressions = new WeakMap<(string | number)[], type_compiled_expression | undefined>();

/**
 * The same by their text with variables. The thousands of rules on a large display often have only some different
 * expressions, apart from the PV names.
 */
const compiledTexts = new Map<string, type_compiled_expression | undefined>();
// far more than a display has. A window can show one display after the other for months.
const maxCompiledTexts = 1000;

// what may stand before and after a PV name for which a variable gives the same result as the number itself
const operatorBefore = /(^|[-+*/^%=<>!&|(,?:])\s*$|\b(and|or|xor|not|mod)\s+$/;
const operatorAfter = /^\s*($|[-+*/^%=<>!&|),?:])|^\s+(and|or|xor|mod)\b/;
// "[x] = 1" is an error, but with a variable it would be an assignment
const assignment = /[^=!<>]=(?!=)/;

/**
 * The expression with a variable for each PV name.
 *
 * @returns undefined if this could give another result than the text with the values, for example for a name in quotes
 */
function insertVariables(parts: (string | number)[]): string | undefined {
    let text = "";
    for (const [index, part] of parts.entries()) {
        if (typeof part === "string") {
            text += part;
            continue;
        }
        const next = parts[index + 1];
        if (!operatorBefore.test(text) || typeof next !== "string" || !operatorAfter.test(next) || endsInsideQuotes(text)) {
            return undefined;
        }
        text += `(pv${part}_)`;
    }
    return assignment.test(` ${text}`) ? undefined : text;
}

/** Undefined for an expression that needs the text of its values. */
function compilePvExpression(parts: (string | number)[]): type_compiled_expression | undefined {
    const text = insertVariables(parts);
    if (text === undefined) {
        return undefined;
    }
    if (!compiledTexts.has(text)) {
        if (compiledTexts.size >= maxCompiledTexts) {
            compiledTexts.clear();
        }
        compiledTexts.set(text, compileText(text));
    }
    return compiledTexts.get(text);
}

function compileText(text: string): type_compiled_expression | undefined {
    try {
        return lazyMathjs().compile(text);
    } catch {
        return undefined;
    }
}

/** A 64-bit integer that a number cannot hold. It arrives as text, see stringifyChannelData(). */
const isLargeInteger = (value: unknown) => typeof value === "string" && /^-?\d{16,20}$/.test(value) && !Number.isSafeInteger(Number(value));

const toInteger = (value: unknown) => Number.isSafeInteger(value) || (typeof value === "string" && /^-?\d+$/.test(value)) ? BigInt(value as string) : value;

/**
 * Everything but sums, products, remainders and comparisons of integers. A quotient would lose its fraction, a power can
 * have millions of digits, and most functions calculate with floating point numbers anyway.
 */
const otherCalculation = /[/^|~"']|<<|>>|!(?!=)|\b(?!(and|or|xor|not|mod|bitAnd|abs|min|max|true|false|undefined|pv\d+_)\b)[a-z_]/i;

/**
 * Calculate with all digits of large integers. As floating point numbers two neighbors would be equal and an odd one even.
 *
 * @returns undefined if this is not possible, for example because one of the other values has a fraction
 */
function calculateIntegers(parts: (string | number)[], values: unknown[]): unknown {
    const text = insertVariables(parts);
    if (text === undefined || otherCalculation.test(text) || values.some(Array.isArray)) {
        return undefined;
    }
    try {
        const result: unknown = lazyIntegerMath().integerMath.evaluate(text, Object.fromEntries(values.map((value, index) => [`pv${index}_`, toInteger(value)])));
        return typeof result === "bigint" ? Number(result) : result;
    } catch {
        return undefined;
    }
}

/**
 * Replace the PV names by their values and let mathjs calculate the result. It throws what mathjs throws.
 *
 * The value of a PV without a value is inserted as "undefined". In this way we can write a rule like
 * "[val0a] == undefined" to determine if this channel exists, then apply the rule, e.g. hiding the widget.
 *
 * @param pvNames the names after the expansion of macros, one for each bracket
 * @param getValue is also given the index of the bracket
 */
export function evaluatePvExpression(parts: (string | number)[], pvNames: string[], getValue: (pvName: string, index: number) => unknown): unknown {
    // most rules set a plain number
    const textWithoutPv = pvNames.length === 0 ? parts.join("") : "";
    if (isNumericText(textWithoutPv)) {
        return Number(textWithoutPv);
    }

    // in some cases the name is just a number
    const values = pvNames.map((pvName, index) => isNumericText(pvName) ? Number(pvName) : toSingleValue(getValue(pvName, index)));

    // an expression is calculated for each new value of its PVs, and to parse it takes most of the time
    if (values.every((value) => typeof value === "number" || value === undefined)) {
        if (!compiledExpressions.has(parts)) {
            compiledExpressions.set(parts, compilePvExpression(parts));
        }
        const compiled = compiledExpressions.get(parts);
        if (compiled !== undefined) {
            return compiled.evaluate({ ...phoebusFunctions, ...Object.fromEntries(values.map((value, index) => [`pv${index}_`, value])) });
        }
    }

    const integerResult = values.some(isLargeInteger) ? calculateIntegers(parts, values) : undefined;
    if (integerResult !== undefined) {
        return integerResult;
    }

    // The PV of an empty waveform is there and has no alarm, so nobody would see that "[wf] != 5" is true without a value.
    const isEmptyOperand = (value: unknown, index: number) => Array.isArray(value) && value.length === 0 && !findQuotedPvs(parts).has(index);
    if (values.some(isEmptyOperand) && !asksForMissingValue(parts)) {
        throw new Error("a waveform in it is empty");
    }

    let text = "";
    for (const part of parts) {
        text = typeof part === "string" ? text + part : appendPvValue(text, values[part]);
    }
    // a copy, because an assignment in the expression would change it
    return lazyMathjs().evaluate(text, { ...phoebusFunctions });
}
