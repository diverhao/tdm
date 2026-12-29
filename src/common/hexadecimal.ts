/** A negative number is shown with at least this many bits, as registers are usually written. */
const MIN_PATTERN_SIZE = 32;

const patternSize = (integerSize: number): number => Math.max(integerSize, MIN_PATTERN_SIZE);

/**
 * The hexadecimal text of a number, without its fraction. {@link parseHexadecimal} gives the same integer back.
 *
 * A negative number of a signed integer PV is shown as its bit pattern, -1 is 0xffffffff. Any other negative
 * number has a minus sign: for a floating point PV 0xffffffff is the number 4294967295.
 *
 * @param integerSize size in bits if the PV has a signed integer type, otherwise undefined
 * @param minimumDigits pad with zeros after 0x up to this many digits, preserving all significant digits
 */
export function formatHexadecimal(value: number, integerSize?: number, minimumDigits = 0): string {
    if (!Number.isFinite(value)) return `${value}`;
    const integer = Math.trunc(value);
    const bits = integerSize === undefined ? undefined : patternSize(integerSize);
    const asPattern = integer < 0 && bits !== undefined && integer >= -(2 ** (bits - 1));
    const magnitude = asPattern ? BigInt.asUintN(bits, BigInt(integer)) : Math.abs(integer);
    const prefix = integer < 0 && !asPattern ? "-0x" : "0x";
    return prefix + magnitude.toString(16).padStart(minimumDigits, "0");
}

/** Also with a sign after the prefix or with a fraction: 0x1f, -0x1f, 0x-1f, 0x1.8 */
const HEXADECIMAL = /^(?:[+-]?0x|0x[+-])([0-9a-f]+)(?:\.([0-9a-f]+))?(?=\s|$)/i;

/**
 * Read the hexadecimal number at the start of a text.
 *
 * @param integerSize size in bits if the PV has a signed integer type. Then a number without a sign may be the
 * bit pattern of a negative one. A pattern that has more bits than the type stays the large number that it is.
 * @returns the number and its length in the text, or undefined if there is none
 */
export function parseHexadecimal(text: string, integerSize?: number): { value: number, length: number } | undefined {
    const match = HEXADECIMAL.exec(text);
    if (!match) return undefined;
    const [matched, digits, fraction = ""] = match;
    if (integerSize !== undefined && fraction === "" && !/[+-]/.test(matched)) {
        const pattern = BigInt(`0x${digits}`);
        const size = patternSize(integerSize);
        const isPattern = BigInt.asUintN(size, pattern) === pattern;
        return { value: Number(isPattern ? BigInt.asIntN(size, pattern) : pattern), length: matched.length };
    }
    const fractionValue = [...fraction].reduceRight((sum, digit) => (sum + parseInt(digit, 16)) / 16, 0);
    const value = parseInt(digits, 16) + fractionValue;
    return { value: matched.includes("-") ? -value : value, length: matched.length };
}
