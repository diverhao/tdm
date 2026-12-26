import { parseHexadecimal } from "../../common/hexadecimal";

/** It does not match the 0 of a wrong hexadecimal number, such as "0xg", or of a binary or octal one, "0b101" and "0o17". */
const DECIMAL = /^[+-]?(?!0x|0b[01]|0o[0-7])(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i;

/** Read the number at the start of a text. NaN means that there is none. */
function readNumber(text: string, integerSize?: number): { value: number, rest: string } {
    const input = text.trim();
    const hexadecimal = parseHexadecimal(input, integerSize);
    if (hexadecimal) {
        return { value: hexadecimal.value, rest: input.slice(hexadecimal.length).trim() };
    }
    const decimal = DECIMAL.exec(input)?.[0] ?? "";
    return { value: decimal === "" ? NaN : Number(decimal), rest: input.slice(decimal.length).trim() };
}

/**
 * The number that is the whole text, for example "5.00" or "0x1f".
 *
 * @throws when the text is anything else than one finite number
 */
export function parseNumberText(text: string): number {
    const { value, rest } = readNumber(text);
    if (rest === "" && Number.isFinite(value)) return value;
    throw new Error(`Cannot read "${text}" as a number`);
}

/**
 * The number in a text that may end with a unit, for example "5.00 mm" as a text entry shows it.
 *
 * The unit is not checked, a person may write it in another way than the PV. But when digits, a point or a comma
 * follow, as in "1 000", "1'000" or "1.2.3", the first number is not what was meant.
 *
 * @param unit unit of the PV, it may itself start with a digit, for example "1/s"
 * @param integerSize size in bits if the PV has a signed integer type, see parseHexadecimal()
 * @throws when the text does not start with a finite number, or when it continues like a number
 */
export function parseNumberWithUnit(text: string, unit: string, integerSize?: number): number {
    const { value, rest } = readNumber(text, integerSize);
    if (Number.isFinite(value) && (rest === unit.trim() || !/^([.,]|['’_]?\d)/.test(rest))) return value;
    throw new Error(`Cannot read "${text}" as a number`);
}
