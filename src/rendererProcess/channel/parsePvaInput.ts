import type { PvaFieldType, type_IaValue, type_pva_value } from "../../common/Epics";
import { parseNumberWithUnit } from "./parseNumberText";
import { PVA_ARRAY_BITS, signedPvaIntegerSize } from "./signedIntegerSize";

/** An array type has the index of its element type plus 0x08 (variable size), 0x10 (bounded) or 0x18 (fixed). */
const BOUNDED_ARRAY = 0x10;
const FIXED_ARRAY = 0x18;

const BOOLEAN = 0x00;
const FLOAT32 = 0x42;
const FLOAT64 = 0x43;
const STRING = 0x60;
const BOUNDED_STRING = 0x83;

const INTEGER_RANGES = new Map<number, [number, number]>([
    [0x20, [-128, 127]],
    [0x21, [-32768, 32767]],
    [0x22, [-2147483648, 2147483647]],
    [0x24, [0, 255]],
    [0x25, [0, 65535]],
    [0x26, [0, 4294967295]],
]);
/** Larger 64-bit integers are not exact in JavaScript. */
const LONG_RANGES = new Map<number, [number, number]>([
    [0x23, [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]],
    [0x27, [0, Number.MAX_SAFE_INTEGER]],
]);

const typeNumber = (type: PvaFieldType | undefined) => type?.typeIndex === undefined ? NaN : Number(type.typeIndex);

/** Whether parsePvaInput() can write to a field of this type. */
export function isWritablePvaType(type: PvaFieldType | undefined): boolean {
    const index = typeNumber(type);
    if (index === STRING || index === BOUNDED_STRING) return true;
    const element = index & ~PVA_ARRAY_BITS;
    return !Number.isNaN(index) && (element === BOOLEAN || element === FLOAT32 || element === FLOAT64
        || INTEGER_RANGES.has(element) || LONG_RANGES.has(element));
}

/**
 * Turn what an operator chose into the value to write to a PVA field that is not an enum.
 *
 * Integers up to 32 bits are truncated toward zero. A text with commas gives the elements of an array.
 *
 * @throws when the input does not fit the field, so that nothing is written
 */
export function parsePvaInput(input: type_IaValue, type: PvaFieldType, unit: string): type_pva_value {
    if (!isWritablePvaType(type)) throw new Error(`Cannot write to a field of the PVA type ${type.typeIndex}`);
    const index = typeNumber(type);
    const arrayKind = index === BOUNDED_STRING ? 0 : index & PVA_ARRAY_BITS;
    if (arrayKind === 0) {
        const elements = [input].flat();
        if (elements.length !== 1) throw new Error("Cannot write an array to a scalar field");
        return parseElement(elements[0], index, type, unit);
    }

    const elements = typeof input !== "string" ? [input].flat() : input.trim() === "" ? [] : input.split(",");
    const size = type.size ?? NaN;
    if ((arrayKind === FIXED_ARRAY && elements.length !== size) || (arrayKind === BOUNDED_ARRAY && !(elements.length <= size))) {
        throw new Error(`Cannot write ${elements.length} elements to an array field of the size ${type.size}`);
    }
    // all elements get the same type
    return elements.map(element => parseElement(element, index & ~PVA_ARRAY_BITS, type, unit)) as number[];
}

function parseElement(input: string | number, index: number, type: PvaFieldType, unit: string): number | string | boolean {
    if (index === STRING) return String(input);
    if (index === BOUNDED_STRING) return parseBoundedString(String(input), type);
    // the code of a sequencer may also pass a real boolean
    if (index === BOOLEAN && /^\s*(true|false)\s*$/i.test(String(input))) {
        return String(input).trim().toLowerCase() === "true";
    }

    const value = typeof input === "number" ? input : parseNumberWithUnit(input, unit, signedPvaIntegerSize(type));
    if (index === BOOLEAN && Number.isFinite(value)) return value !== 0; // shown as 1 or 0
    if (index === FLOAT64 && Number.isFinite(value)) return value;
    if (index === FLOAT32 && Math.abs(value) <= 3.4028234663852886e38) return value;
    const long = LONG_RANGES.get(index);
    if (long && Number.isInteger(value) && value >= long[0] && value <= long[1]) return value;
    const integer = INTEGER_RANGES.get(index);
    if (integer && value >= integer[0] && value <= integer[1]) return Math.trunc(value);
    throw new Error(`Cannot write ${input} to a field of the PVA type ${type.typeIndex}`);
}

function parseBoundedString(text: string, type: PvaFieldType): string {
    if (!(new TextEncoder().encode(text).length <= (type.size ?? NaN))) {
        throw new Error(`The text is longer than ${type.size} bytes`);
    }
    return text;
}
