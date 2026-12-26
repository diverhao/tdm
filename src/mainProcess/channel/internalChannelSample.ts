import { isIaValue } from "../../common/Epics";
import type { type_IaValue, type_local_channel_data } from "../../common/Epics";
import { EpicsDate } from "../../common/EpicsDate";

/** Whether the elements are texts. An empty array is what it was before. */
function isTextArray({ value, isEmptyTextArray }: type_local_channel_data): boolean {
    return Array.isArray(value) && (value.length === 0 ? isEmptyTextArray === true : typeof value[0] === "string");
}

/**
 * A local or global enum stores its numeric index.
 *
 * @param previous the sample that this one replaces
 */
export function internalChannelSample(
    value: type_IaValue, enumChoices: string[], previous?: type_local_channel_data,
): type_local_channel_data | undefined {
    if (!isIaValue(value)) return undefined;
    if (enumChoices.length && (typeof value !== "number" || !Number.isInteger(value)
        || value < 0 || value >= enumChoices.length)) return undefined;
    const ms = EpicsDate.fromNow().getEpicsTimeMs();
    const isEmptyTextArray = Array.isArray(value) && value.length === 0 && previous !== undefined && isTextArray(previous);
    return {
        value,
        ...(isEmptyTextArray ? { isEmptyTextArray } : {}),
        enumChoices,
        secondsSinceEpoch: Math.floor(ms / 1000),
        nanoSeconds: (ms % 1000) * 1e6,
    };
}
