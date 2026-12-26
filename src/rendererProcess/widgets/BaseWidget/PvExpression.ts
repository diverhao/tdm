import { isNumericText } from "../../../common/Epics";
import { phoebusFunctions } from "../../../common/phoebusFunctions";
import { lazyMathjs } from "../../lazy/lazyLibraries";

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
 */
export function parsePvExpression(text: string): type_pv_expression {
    const pvNames: string[] = [];
    const parts: (string | number)[] = [];
    let inside = false;
    let pvName = "";
    let rest = "";
    let bracketCount = 0;

    for (const c of text) {
        if (c === "[") {
            bracketCount++;
            inside = true;
            if (rest !== "") {
                parts.push(rest);
                rest = "";
            }
        } else if (c === "]") {
            bracketCount--;
            inside = false;
            parts.push(pvNames.length);
            pvNames.push(pvName);
            pvName = "";
        } else if (inside) {
            pvName += c;
        } else {
            rest += c;
        }
    }
    if (bracketCount !== 0) {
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
 * Add a PV value to the end of an expression that is being filled in.
 */
export function appendPvValue(expression: string, value: unknown): string {
    // [x]^2 with x = -3 is (-3)^2, not -3^2
    const needsParentheses = typeof value === "number" && value < 0 && !endsInsideQuotes(expression);
    return expression + (needsParentheses ? `(${value})` : `${value}`);
}

type type_compiled_expression = { evaluate: (scope: Record<string, unknown>) => unknown };

/** mathjs has complex numbers, for example as the root of -1. They are objects of its own class. */
export const isComplexNumber = (value: unknown): value is { re: number; im: number } => {
    return typeof value === "object" && value !== null && "isComplex" in value && value.isComplex === true;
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
 * Parse an expression with a variable for each PV name.
 *
 * @returns undefined if this could give another result than the text with the values, for example for a name in quotes
 */
function compilePvExpression(parts: (string | number)[]): type_compiled_expression | undefined {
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
    if (assignment.test(` ${text}`)) {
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

/**
 * Replace the PV names by their values and let mathjs calculate the result. It throws what mathjs throws.
 *
 * The value of a PV without a value is inserted as "undefined". In this way we can write a rule like
 * "[val0a] == undefined" to determine if this channel exists, then apply the rule, e.g. hiding the widget.
 *
 * @param pvNames the names after the expansion of macros, one for each bracket
 */
export function evaluatePvExpression(parts: (string | number)[], pvNames: string[], getValue: (pvName: string) => unknown): unknown {
    // in some cases the name is just a number
    const values = pvNames.map((pvName) => isNumericText(pvName) ? Number(pvName) : getValue(pvName));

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

    let text = "";
    for (const part of parts) {
        text = typeof part === "string" ? text + part : appendPvValue(text, values[part]);
    }
    // a copy, because an assignment in the expression would change it
    return lazyMathjs().evaluate(text, { ...phoebusFunctions });
}
