import type { PvaFieldType } from "../../../common/Epics";
import { Log } from "../../../common/Log";

/** Type codes of the scalars. The arrays of them have the same code plus one of the array bits. */
const scalarTypeNames: Record<number, string | undefined> = {
    0x00: "boolean",
    0x20: "byte",
    0x21: "short",
    0x22: "int",
    0x23: "long",
    0x24: "ubyte",
    0x25: "ushort",
    0x26: "uint",
    0x27: "ulong",
    0x42: "float",
    0x43: "double",
    0x60: "string",
};

/** The name of a scalar type or an array of scalars, or undefined for any other type. */
const getPlainTypeName = ({ typeIndex, size }: PvaFieldType): string | undefined => {
    if (typeIndex === "0x83") {
        return `string(length<=${size})`;
    }
    if (typeIndex === undefined) {
        return undefined;
    }
    const typeCode = Number(typeIndex);
    const scalarTypeName = scalarTypeNames[typeCode & ~0x18];
    if (scalarTypeName === undefined) {
        return undefined;
    }
    switch (typeCode & 0x18) {
        case 0x08: return `${scalarTypeName}[]`;
        case 0x10: return `${scalarTypeName}[length<=${size}]`;
        case 0x18: return `${scalarTypeName}[${size}]`;
        default: return scalarTypeName;
    }
};

/**
 * Merge the PVA type and pva data
 *
 * @param key The name of the field
 * @returns the data in which each field has its type in front of its name, and the same for the key
 */
export const mergePvaTypeAndData = (type: PvaFieldType | undefined, key: string | undefined, data: any): { key?: string, data: any } => {

    if (type?.typeIndex === undefined) {
        // the first value can arrive before the type
        return { key, data };
    }

    const plainTypeName = getPlainTypeName(type);
    if (plainTypeName !== undefined) {
        return key === undefined ? { data } : { key: `${plainTypeName} ${key}`, data };
    }

    const name = type.name;
    const fields = type.fields ?? {};
    /** Elements that are null have no data. */
    const mergeElements = (elementType: PvaFieldType) => {
        return Array.isArray(data) ? data.map(element => mergePvaTypeAndData(elementType, name, element).data) : [];
    };

    switch (type.typeIndex) {
        case "0x80": {
            // struct
            const struct: Record<string, any> = {};
            for (const [fieldName, fieldData] of Object.entries(data ?? {})) {
                const field = mergePvaTypeAndData(fields[fieldName], fieldName, fieldData);
                struct[field.key ?? fieldName] = field.data;
            }
            return { key: `struct ${name} ${key}`, data: struct };
        }
        case "0x81": {
            // union, its data is empty if no choice is selected
            const index = data?.index;
            const [choiceName, choiceType] = Object.entries(fields)[index] ?? [];
            if (choiceType === undefined || data.value === undefined) {
                return { key: `${key} [union ${name}]`, data: "" };
            }
            const choice = mergePvaTypeAndData(choiceType, `${key} [union ${name}.${choiceName}]`, data.value);
            return { key: choice.key, data: { index: index, value: choice.data } };
        }
        case "0x82":
            // any, the data has its own type
            return mergePvaTypeAndData(data?.type, `any ${key}`, data?.value ?? "");
        case "0x88":
        case "0x88a":
            return { key: `struct[] ${name} ${key}`, data: mergeElements({ ...type, typeIndex: "0x80" }) };
        case "0x89":
        case "0x89a":
            return { key: `union[] ${name} ${key}`, data: mergeElements({ ...type, typeIndex: "0x81" }) };
        case "0x8a":
            return { key: `any[] ${key}`, data: mergeElements({ typeIndex: "0x82" }) };
        default:
            Log.error("Unknown PVA type", type.typeIndex);
            return { key: key, data: data };
    }
}
