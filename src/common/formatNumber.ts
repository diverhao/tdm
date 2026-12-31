import { formatBinary } from "./binary";
import { formatHexadecimal } from "./hexadecimal";

/** toFixed() and toExponential() throw outside of 0 to 100, but a PREC field can hold any 16-bit number. */
const limitDigits = (digits: number): number => {
    return Math.min(Math.max(Math.trunc(digits) || 0, 0), 100);
};

/**
 * The text of a number in one of the formats that a widget offers. Any other format counts as "default".
 *
 * @param digits minimum width after 0x for hexadecimal and after 0b for binary, otherwise the number of decimal places.
 * Without a setting, these two are unpadded and decimal numbers use 0 places for integers or 2 for fractions.
 * @param integerSize size in bits if the PV has a signed integer type, used by "hexadecimal"
 */
export function formatNumber(value: number, format: string, digits: number | undefined, integerSize?: number): string {
    if (format === "hexadecimal") {
        return formatHexadecimal(value, integerSize, limitDigits(digits ?? 0));
    }
    if (format === "binary") {
        return formatBinary(value, limitDigits(digits ?? 0));
    }
    const fractionDigits = limitDigits(digits ?? (Number.isInteger(value) ? 0 : 2));
    switch (format) {
        case "exponential":
            return value.toExponential(fractionDigits);
        case "string":
            // the number is a character code
            // MacOS ignores the non-displayable characters, but Linux shows rectangle for these characters
            return value >= 32 && value <= 126 ? String.fromCharCode(value) : "";
        default:
            return value.toFixed(fractionDigits);
    }
}
