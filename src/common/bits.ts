/**
 * Bit number `bit` of an integer, or undefined for NaN and Infinity.
 *
 * `>>` works on 32 bits only and counts the shift modulo 32. This is right up to 2^53, and a negative
 * number has the bits of its two's complement form, as in a signed status word.
 */
export function getBit(value: number, bit: number): number | undefined {
    if (!Number.isFinite(value)) {
        return undefined;
    }
    const shifted = Math.floor(Math.trunc(value) / 2 ** bit);
    return ((shifted % 2) + 2) % 2;
}

/**
 * The integer with bit number `bit` set to `bitValue` (0 or 1), all other bits as they are.
 *
 * @param signedSize Size in bits if the number has a signed type. The top bit makes such a number negative. A floating-point
 * number can also hold a signed 32-bit word: it is one if it is negative, but not if it needs more bits.
 */
export function setBit(value: number, bit: number, bitValue: number, signedSize?: number): number {
    const integer = Math.trunc(value);
    if (getBit(integer, bit) === bitValue) {
        return integer;
    }
    const result = bitValue === 1 ? integer + 2 ** bit : integer - 2 ** bit;
    const size = signedSize ?? (integer < 0 ? 32 : undefined);
    if (size === undefined || bit >= size || integer < -(2 ** (size - 1)) || integer >= 2 ** (size - 1)) {
        return result;
    }
    const range = 2 ** size;
    return result - range * Math.floor(result / range + 0.5);
}

/** The bit that a control changes, see setBit() */
export type type_bitChange = { bit: number, signedSize?: number };
