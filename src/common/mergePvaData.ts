import type { PvaFieldType } from "./Epics";

const isStructure = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value) && !ArrayBuffer.isView(value);

/**
 * Put a PVA update, which holds only the changed fields, into the data received so far.
 *
 * Neither argument is changed. Arrays are replaced as a whole, and so are unions and "any" fields: the server
 * always sends all of them, and the old and the new selection may have no field in common.
 *
 * @param type type of the data, undefined if it is not known (yet)
 */
export function mergePvaData(type: PvaFieldType | undefined, data: unknown, update: unknown): unknown {
    const isUnion = type?.typeIndex === "0x81" || type?.typeIndex === "0x82";
    if (isUnion || !isStructure(data) || !isStructure(update)) return update;
    const merged = { ...data };
    for (const [field, value] of Object.entries(update)) {
        merged[field] = mergePvaData(type?.fields?.[field], data[field], value);
    }
    return merged;
}
