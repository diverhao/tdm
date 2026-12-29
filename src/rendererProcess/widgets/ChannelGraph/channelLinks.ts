import { isNumericText, type type_IaValue } from "../../../common/Epics";

const maxArrayElements = 5;
const maxTextLength = 200;

/**
 * Whether a link points to a PV. Constants ("0.5", "[1, 2]"), hardware addresses ("@dev3 c5 s7", "#C0 S1")
 * and JSON links do not. dbParseLink() of EPICS base makes the same distinction.
 */
export const isPvLink = (linkValue: string): boolean => {
    const target = linkValue.trim().split(" ")[0];
    return target !== "" && !isNumericText(target) && !/^[@#{[]/.test(target);
}

/** A slash begins a field path only for PVA. A CA record can have slashes in its name. */
export const getBaseName = (linkValue: string, isPva = linkValue.trim().startsWith("pva://")): string => {
    const name = linkValue.trim().split(" ")[0].split(".")[0];
    const path = isPva ? name.indexOf("/", name.startsWith("pva://") ? "pva://".length : 0) : -1;
    return path < 0 ? name : name.slice(0, path);
}

/**
 * What the graph shows for the value of a link field. A link to a PV leads to the node of the record, the other
 * ones have a node of their own with the whole text.
 */
export const describeLink = (fieldName: string, linkValue: string, isPv: boolean, isPva?: boolean) => {
    if (!isPv) {
        return { nodeName: linkValue, isPv: false, edgeLabel: `${fieldName}: ${linkValue}` };
    }
    const nodeName = getBaseName(linkValue, isPva);
    // "pv1.VAL3 NPP NMS" -> ".VAL3 NPP NMS", and "pv1 NPP NMS" -> ".VAL NPP NMS"
    const rest = linkValue.trim().slice(nodeName.length);
    const field = rest.startsWith(".") || rest.startsWith("/") ? rest : ".VAL" + rest;
    return { nodeName, isPv: true, edgeLabel: `${fieldName}: ${field}` };
}

/** The value in one short line, an array can have a million elements. */
export const formatNodeValue = (value: type_IaValue): string => {
    const isLongArray = Array.isArray(value) && value.length > maxArrayElements;
    const text = `${isLongArray ? value.slice(0, maxArrayElements) : value}`;
    const shortText = text.length > maxTextLength ? text.slice(0, maxTextLength) + "..." : text;
    return isLongArray ? `${shortText},... (${value.length} elements)` : shortText;
}
