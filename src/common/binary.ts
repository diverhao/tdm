/** A negative number is shown as the bits of a 64-bit integer, whatever the type of the PV is, as in Phoebus. */
const PATTERN_SIZE = 64;
/** The bits of a negative number can be typed with this many digits, too, if the PV has a signed integer type. */
const MIN_PATTERN_SIZE = 32;

/**
 * The binary text of a number, without its fraction. {@link parseBinary} gives the same integer back.
 *
 * @param minimumDigits pad with zeros after 0b up to this many digits, preserving all significant digits
 */
export function formatBinary(value: number, minimumDigits = 0): string {
    if (!Number.isFinite(value)) return `${value}`;
    const integer = Math.trunc(value);
    if (integer < 0 && integer >= -(2 ** (PATTERN_SIZE - 1))) {
        return `0b${BigInt.asUintN(PATTERN_SIZE, BigInt(integer)).toString(2)}`;
    }
    const digits = Math.abs(integer).toString(2);
    // without a zero in front, a positive number with 64 digits would look like a negative one
    const width = Math.max(minimumDigits, digits.length === PATTERN_SIZE ? PATTERN_SIZE + 1 : 0);
    return `${integer < 0 ? "-0b" : "0b"}${digits.padStart(width, "0")}`;
}

/** With or without 0b, the sign can be on both sides of it: 101, 0b101, -101, 0b-101, -0b101 */
const BINARY = /^(?:([+-])?(?:0b)?|0b([+-]))([01]+)(?=\s|$)/i;

/**
 * Read the binary number at the start of a text.
 *
 * @param integerSize size in bits if the PV has a signed integer type. Then a number without a sign may be the bit
 * pattern of a negative one, see parseHexadecimal(). For the other types only a pattern of 64 digits is one.
 * @returns the number and its length in the text, or undefined if there is none
 */
export function parseBinary(text: string, integerSize?: number): { value: bigint, length: number } | undefined {
    const match = BINARY.exec(text);
    if (!match) return undefined;
    const [{ length }, signBefore, signAfter, digits] = match;
    const number = BigInt(`0b${digits}`);
    const sign = signBefore ?? signAfter;
    if (sign !== undefined) return { value: sign === "-" ? -number : number, length };

    const typeSize = integerSize && Math.max(integerSize, MIN_PATTERN_SIZE);
    const isTypePattern = typeSize !== undefined && BigInt.asUintN(typeSize, number) === number;
    const size = isTypePattern ? typeSize : digits.length === PATTERN_SIZE ? PATTERN_SIZE : undefined;
    return { value: size === undefined ? number : BigInt.asIntN(size, number), length };
}
