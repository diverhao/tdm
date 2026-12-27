import { Channel_DBR_TYPE } from "../../common/Epics";
import type { type_dbr_value, type_IaValue } from "../../common/Epics";
import { parseEnumInput } from "./parseEnumInput";
import { checkUnderflow, parseNumberWithUnit } from "./parseNumberText";
import { signedCaIntegerSize } from "./signedIntegerSize";
import type { type_inputOptions } from "./type_inputOptions";

/** What the server told about the channel. */
type CaTarget = {
    type: Channel_DBR_TYPE;
    count: number;
    labels: string[];
    unit: string;
} & type_inputOptions;

/** Lowest and highest value of each numeric type. A DBR_CHAR is read as -128 to 127, 255 is another way to write -1. */
const NUMBER_RANGES: Partial<Record<Channel_DBR_TYPE, [number, number]>> = {
    [Channel_DBR_TYPE.DBR_INT]: [-32768, 32767],
    [Channel_DBR_TYPE.DBR_FLOAT]: [-3.4028234663852886e38, 3.4028234663852886e38],
    [Channel_DBR_TYPE.DBR_CHAR]: [-128, 255],
    [Channel_DBR_TYPE.DBR_LONG]: [-2147483648, 2147483647],
    [Channel_DBR_TYPE.DBR_DOUBLE]: [-Number.MAX_VALUE, Number.MAX_VALUE],
};

/** An mbbo record may have states without a label or none at all, so only the 16 bits of a DBR_ENUM limit the index. */
const ENUM_SIZE = 65536;

/** A DBR_STRING has 40 bytes, the last one is always 0. */
const STRING_BYTES = 39;

/**
 * Turn what an operator chose into the value to write to a CA channel.
 *
 * Integers are truncated toward zero, as the IOC does. A text with commas gives the elements of an array.
 *
 * @throws when the input does not fit the channel, so that nothing is written
 */
export function parseCaInput(input: type_IaValue, target: CaTarget): type_dbr_value {
    const { type, count, labels, isHexadecimal } = target;
    if (type === Channel_DBR_TYPE.NOT_AVAILABLE || type > Channel_DBR_TYPE.DBR_CTRL_DOUBLE) {
        throw new Error("the type of the PV is not known");
    }
    const baseType: Channel_DBR_TYPE = type % 7;
    if (baseType === Channel_DBR_TYPE.DBR_STRING) return parseString(input, target);

    const parseElement = (element: string | number) => baseType === Channel_DBR_TYPE.DBR_ENUM
        ? parseEnumInput(element, labels, ENUM_SIZE, isHexadecimal)
        : parseNumber(element, baseType, target);
    // A label may contain a comma, so only the text for an array is split.
    const elements = typeof input === "string" && count > 1 ? input.split(",") : [input].flat();
    if (elements.length === 0 || elements.length > count) {
        throw new Error(`the PV has space for ${count} elements, not for ${elements.length}`);
    }
    const values = elements.map(parseElement);
    return values.length === 1 ? values[0] : values;
}

function parseNumber(input: string | number, type: Channel_DBR_TYPE, { unit, isHexadecimal }: CaTarget): number {
    const range = NUMBER_RANGES[type];
    if (!range) throw new Error(`Unknown DBR type ${type}`);
    const isFloat32 = type === Channel_DBR_TYPE.DBR_FLOAT;
    const value = typeof input === "number" ? input : parseNumberWithUnit(input, unit, {
        integerSize: signedCaIntegerSize(type), isFloat32, isHexadecimal,
    });
    // NaN is not in the range either
    if (!(value >= range[0] && value <= range[1])) {
        throw new Error(`${input} is not in the range of the PV, ${range[0]} to ${range[1]}`);
    }
    checkUnderflow(input, value, isFloat32);
    const isFloatingPoint = type === Channel_DBR_TYPE.DBR_FLOAT || type === Channel_DBR_TYPE.DBR_DOUBLE;
    return isFloatingPoint ? value : Math.trunc(value);
}

function parseString(input: type_IaValue, { count, mayCutText }: CaTarget): string {
    const [text, ...others] = [input].flat();
    // An array of strings is shown with commas. Written as one string, it would replace the whole array.
    if (text === undefined || others.length > 0 || (count > 1 && String(text).includes(","))) {
        throw new Error("writing an array of texts is not supported");
    }
    const size = new TextEncoder().encode(String(text)).length;
    if (size <= STRING_BYTES) return String(text);
    if (!mayCutText) throw new Error(`the text has ${size} bytes, but the PV has space for ${STRING_BYTES}`);
    // encodeInto() stops before a character that does not fit
    const { read } = new TextEncoder().encodeInto(String(text), new Uint8Array(STRING_BYTES));
    return String(text).slice(0, read);
}
