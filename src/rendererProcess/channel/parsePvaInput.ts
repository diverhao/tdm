import type { PvaFieldType, type_IaValue, type_pva_value } from "../../common/Epics";
import { checkUnderflow, parseNumberWithUnit } from "./parseNumberText";
import { PVA_ARRAY_BITS, signedPvaIntegerSize } from "./signedIntegerSize";
import type { type_numberBase } from "./type_inputOptions";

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
export function parsePvaInput(input: type_IaValue, type: PvaFieldType, unit: string, numberBase?: type_numberBase): type_pva_value {
    if (!isWritablePvaType(type)) throw new Error(`TDM cannot write to a field of the PVA type ${type.typeIndex}`);
    const target = { type, unit, numberBase };
    const index = typeNumber(type);
    const arrayKind = index === BOUNDED_STRING ? 0 : index & PVA_ARRAY_BITS;
    if (arrayKind === 0) {
        const elements = [input].flat();
        if (elements.length !== 1) throw new Error("the PV has space for one value, not for an array");
        return parseElement(elements[0], index, target);
    }

    const elements = typeof input !== "string" ? [input].flat() : input.trim() === "" ? [] : input.split(",");
    const size = type.size ?? NaN;
    if ((arrayKind === FIXED_ARRAY && elements.length !== size) || (arrayKind === BOUNDED_ARRAY && !(elements.length <= size))) {
        throw new Error(`the PV has space for ${type.size} elements, not for ${elements.length}`);
    }
    // all elements get the same type
    return elements.map(element => parseElement(element, index & ~PVA_ARRAY_BITS, target)) as number[];
}

/** The field and how the text for it is read. */
type PvaTarget = { type: PvaFieldType, unit: string, numberBase?: type_numberBase };

function parseElement(input: string | number, index: number, { type, unit, numberBase }: PvaTarget): number | string | boolean {
    if (index === STRING) return String(input);
    if (index === BOUNDED_STRING) return parseBoundedString(String(input), type);
    // the code of a sequencer may also pass a real boolean
    if (index === BOOLEAN && /^\s*(true|false)\s*$/i.test(String(input))) {
        return String(input).trim().toLowerCase() === "true";
    }

    const value = typeof input === "number" ? input : parseNumberWithUnit(input, unit, {
        integerSize: signedPvaIntegerSize(type), isFloat32: index === FLOAT32, numberBase,
    });
    if (index === BOOLEAN && Number.isFinite(value)) return value !== 0; // shown as 1 or 0
    if (index === FLOAT64 && Number.isFinite(value)) return value;
    checkUnderflow(input, value, index === FLOAT32);
    if (index === FLOAT32 && Math.abs(value) <= 3.4028234663852886e38) return value;
    const range = INTEGER_RANGES.get(index) ?? LONG_RANGES.get(index);
    if (range && value >= range[0] && value <= range[1]) {
        if (INTEGER_RANGES.has(index)) return Math.trunc(value);
        if (Number.isInteger(value)) return value;
        throw new Error(`${input} is not a whole number`);
    }
    throw new Error(`${input} is not in the range of the PV${range ? `, ${range[0]} to ${range[1]}` : ""}`);
}

function parseBoundedString(text: string, type: PvaFieldType): string {
    const size = new TextEncoder().encode(text).length;
    if (!(size <= (type.size ?? NaN))) {
        throw new Error(`the text has ${size} bytes, but the PV has space for ${type.size}`);
    }
    return text;
}
