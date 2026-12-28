import { getBit } from "./bits";

/** A PV without a value is undefined, and the elements of a waveform are more than `count` values. */
const toNumbers = (name: string, values: unknown[], count: number): number[] => {
    if (values.length !== count || values.includes(undefined)) throw new TypeError(`${name} needs ${count} numbers`);
    // an empty text is no number in Java
    return values.map((value) => (value === "" ? NaN : Number(value)));
};

/** The largest number of the type long in Java */
const maxLong = 2n ** 63n - 1n;

/** Like Phoebus, calculate with integers of 64 bits. A number that is no such integer gives NaN. */
const calculateBits = (name: string, calculate: (a: bigint, b: bigint) => bigint) => (...values: unknown[]): number => {
    const numbers = toNumbers(name, values, 2);
    if (!numbers.every((value) => Number.isInteger(value) && Math.abs(value) <= 2 ** 63)) return NaN;
    const [a, b] = numbers.map(BigInt).map((value) => (value > maxLong ? maxLong : value));
    return Number(BigInt.asIntN(64, calculate(a, b)));
};

/**
 * Functions for the rules and formulas of .bob files, where mathjs calculates something else than Phoebus. The converter
 * writes their names, and the widgets add them to mathjs. Most of them throw if a PV has no value.
 */
export const phoebusFunctions = {
    // mathjs only knows 32 bits. Java shifts by the lowest 6 bits of the second number.
    bitAND: calculateBits("bitAND", (a, b) => a & b),
    bitOR: calculateBits("bitOR", (a, b) => a | b),
    bitXOR: calculateBits("bitXOR", (a, b) => a ^ b),
    bitLeftShift: calculateBits("bitLeftShift", (a, b) => a << (b & 63n)),
    bitRightShift: calculateBits("bitRightShift", (a, b) => a >> (b & 63n)),
    /**
     * A bit of the whole part of a number, as an LED finds it. A large display has thousands of LEDs, so this does not throw
     * without a value, which takes much longer. The result is undefined then.
     */
    bitOf: (...values: unknown[]): number | undefined => (
        values.length === 2 && values[0] !== undefined ? getBit(Number(values[0]), Number(values[1])) : undefined
    ),
    /** -1 if a < b, 0 if a == b, 1 if a > b. For mathjs two numbers are equal if only their 13th digit differs. */
    compareNumbers: (...values: unknown[]): number => {
        const [a, b] = toNumbers("compareNumbers", values, 2);
        return a < b ? -1 : a > b ? 1 : a === b ? 0 : NaN;
    },
    /** -1.5 becomes -1, mathjs makes -2 of it. */
    roundHalfUp: (...values: unknown[]): number => Math.round(toNumbers("roundHalfUp", values, 1)[0]),
    /** The smallest or largest number. One that is NaN does not count, unless it is the first one. */
    firstMin: (...values: unknown[]): number => toNumbers("firstMin", values, values.length).reduce((result, value) => value < result ? value : result),
    firstMax: (...values: unknown[]): number => toNumbers("firstMax", values, values.length).reduce((result, value) => value > result ? value : result),
    /** mathjs gives a complex number for the root or logarithm of a negative one. */
    realOrNaN: (value: unknown): unknown => (typeof value === "object" && value !== null ? NaN : value),
};

export type type_phoebusFunction = keyof typeof phoebusFunctions;
