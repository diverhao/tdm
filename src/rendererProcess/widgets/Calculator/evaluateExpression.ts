import { lazyMathjs } from "../../lazy/lazyLibraries";

/** Replace the names and signs on the keys of the calculator with those that mathjs knows. */
const toMathjsExpression = (inputLine: string): string => {
    return inputLine
        .replaceAll("\u00F7", "/") // division sign
        .replaceAll("\u00D7", "*") // multiplication sign
        // the spaces keep it apart from a digit or a letter behind it, like in "\u03C0e"
        .replaceAll("\u03C0", " pi ")
        .replaceAll("\u2212", "-") // minus sign
        // behind a number, "e" begins an exponent only if another number follows. Otherwise it is Euler's number, as in 2e+pi.
        .replace(/(?<![a-z_][\w.]*)(?<=[\d.])e(?![a-z_]|[+-]?\d)/gi, " e ")
        .replaceAll("arcsin", "asin")
        .replaceAll("arccos", "acos")
        .replaceAll("arctan", "atan")
        .replaceAll("log\u2091", "log")
        .replaceAll("log\u2081\u2080", "log10")
        .replaceAll("log\u2082", "log2");
};

/** Calculate what was typed into the calculator. It throws if the result is not a real number. */
export const evaluateExpression = (inputLine: string): number => {
    const result = lazyMathjs().evaluate(toMathjsExpression(inputLine));
    if (typeof result !== "number" || !Number.isFinite(result)) {
        throw new Error(`Parse error: ${inputLine}`);
    }
    return result;
};
