import { parseBinary } from "../../common/binary";
import { parseHexadecimal } from "../../common/hexadecimal";
import type { type_numberBase } from "./type_inputOptions";

/** It does not match the 0 of a wrong hexadecimal number, such as "0xg", or of a binary or octal one, "0b101" and "0o17". */
const DECIMAL = /^([+-]?(?!0x|0b[01]|0o[0-7])(?:\d+\.?\d*|\.\d+))(?:e[+-]?\d+)?/i;

export type type_numberOptions = {
    /** Size in bits if the PV has a signed integer type, see parseHexadecimal() and parseBinary(). */
    integerSize?: number;
    /** The PV holds 32-bit floating point numbers. */
    isFloat32?: boolean;
    numberBase?: type_numberBase;
};

/** Read the number at the start of a text. NaN means that there is none. */
function readNumber(text: string, { integerSize, isFloat32, numberBase }: type_numberOptions): { value: number, rest: string } {
    let input = text.trim();
    if (numberBase === 2) return readBinary(input, integerSize);
    if (numberBase === 16) input = input.replace(/^([+-]?)([0-9a-f]+)(?=\s|$)/i, (_, sign, digits) => `${sign}0x${digits}`);
    const hexadecimal = parseHexadecimal(input, integerSize);
    if (hexadecimal) {
        const { value, length } = hexadecimal;
        const number = input.slice(0, length);
        if (value === 0 && /[1-9a-f]/i.test(number.replace(/0x/i, ""))) throw tooSmall(number);
        checkUnderflow(number, value, isFloat32);
        // the bit pattern of a negative number is not rounded
        if (integerSize === undefined) checkRounding(number, value);
        return { value, rest: input.slice(length).trim() };
    }
    const [decimal, digits] = (numberBase === 16 ? null : DECIMAL.exec(input)) ?? ["", ""];
    const value = decimal === "" ? NaN : Number(decimal);
    if (value === 0 && /[1-9]/.test(digits)) throw tooSmall(decimal);
    checkUnderflow(decimal, value, isFloat32);
    checkRounding(decimal, value);
    return { value, rest: input.slice(decimal.length).trim() };
}

function readBinary(input: string, integerSize?: number): { value: number, rest: string } {
    const binary = parseBinary(input, integerSize);
    if (!binary) return { value: NaN, rest: input };
    const value = Number(binary.value);
    if (Number.isFinite(value) && BigInt(value) !== binary.value) throw tooManyDigits(input.slice(0, binary.length), value);
    return { value, rest: input.slice(binary.length).trim() };
}

const tooManyDigits = (number: string, value: number) => new Error(`${number} has too many digits, it would become ${BigInt(value)}`);
const tooSmall = (number: string | number) => new Error(`${number} is too small for the PV, it would become 0`);

/** @throws when a PV with 32-bit floating point numbers would get 0 instead of the number */
export function checkUnderflow(number: string | number, value: number, isFloat32 = false): void {
    if (isFloat32 && value !== 0 && Math.fround(value) === 0) throw tooSmall(number);
}

/**
 * A 64-bit floating point number does not hold each whole number with more than 15 digits.
 *
 * @throws when the text is a whole number, and the value is another one
 */
function checkRounding(text: string, value: number): void {
    if (!Number.isFinite(value)) return;
    const wholeNumber = readWholeNumber(text, value);
    if (wholeNumber !== undefined && wholeNumber !== BigInt(Math.abs(value))) {
        throw tooManyDigits(text, value);
    }
}

const trimZeros = (digits: string) => digits.replace(/^0+|0+$/g, "");

/** The number without its sign, undefined if it has a fraction or the same digits as the value. */
function readWholeNumber(text: string, value: number): bigint | undefined {
    const digits = text.replace(/[+-]|\.0*$/g, "");
    if (/^(0x[0-9a-f]+|\d+)$/i.test(digits)) return BigInt(digits);
    const [, whole, fraction = "", exponent] = /^[+-]?(\d*)\.?(\d*)e([+-]?\d+)$/i.exec(text) ?? [];
    const significand = `${whole}${fraction}`;
    // 1e23 is not exact, but it is shown as 1e23 again
    if (exponent === undefined || trimZeros(significand) === trimZeros(value.toExponential().replace(/e.*|\D/g, ""))) return undefined;
    const shift = Number(exponent) - fraction.length;
    if (shift >= 0) return BigInt(significand) * 10n ** BigInt(shift);
    return /[1-9]/.test(significand.slice(shift)) ? undefined : BigInt(significand.slice(0, shift));
}

/**
 * The number that is the whole text, for example "5.00" or "0x1f", or "0b101" if the base is 2.
 *
 * @throws when the text is anything else than one finite number
 */
export function parseNumberText(text: string, numberBase?: type_numberBase): number {
    return parseNumberWithUnit(text, "", { numberBase });
}

/**
 * The number in a text that may end with the unit of the PV, for example "5.00 mm" as a text entry shows it.
 *
 * Anything else behind the number is refused, also another unit: "3e-" is not 3, and "75 cm" is not 75 mm.
 *
 * @param unit unit of the PV, it may itself look like a part of a number, for example "1/s"
 * @throws when the text is not a finite number, or when the PV would get another number than the text says
 */
export function parseNumberWithUnit(text: string, unit: string, options: type_numberOptions = {}): number {
    const { value, rest } = readNumber(text, options);
    const pvUnit = unit.trim();
    if (Number.isFinite(value) && (rest === "" || rest === pvUnit)) return value;
    const kind = options.numberBase === 2 ? "binary " : options.numberBase === 16 ? "hexadecimal " : "";
    throw new Error(`"${text}" is not a ${kind}number${pvUnit === "" ? "" : ` in ${pvUnit}`}`);
}
