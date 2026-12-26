import { formatHexadecimal } from "./hexadecimal";

/** toFixed() and toExponential() throw outside of 0 to 100, but a PREC field can hold any 16-bit number. */
const limitDigits = (digits: number): number => {
    return Math.min(Math.max(Math.trunc(digits) || 0, 0), 100);
};

/**
 * The text of a number in one of the formats that a widget offers. Any other format counts as "default".
 *
 * @param digits number of digits after the decimal point, used by "default", "decimal" and "exponential".
 * Undefined if nothing tells it: then an integer has none and any other number has 2.
 * @param integerSize size in bits if the PV has a signed integer type, used by "hexadecimal"
 */
export function formatNumber(value: number, format: string, digits: number | undefined, integerSize?: number): string {
    const fractionDigits = limitDigits(digits ?? (Number.isInteger(value) ? 0 : 2));
    switch (format) {
        case "exponential":
            return value.toExponential(fractionDigits);
        case "hexadecimal":
            return formatHexadecimal(value, integerSize);
        case "string":
            // the number is a character code
            // MacOS ignores the non-displayable characters, but Linux shows rectangle for these characters
            return value >= 32 && value <= 126 ? String.fromCharCode(value) : "";
        default:
            return value.toFixed(fractionDigits);
    }
}
