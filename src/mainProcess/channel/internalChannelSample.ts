import { isIaValue } from "../../common/Epics";
import type { type_IaValue, type_local_channel_data } from "../../common/Epics";
import { EpicsDate } from "../../common/EpicsDate";

/** A local or global enum stores its numeric index. */
export function internalChannelSample(value: type_IaValue, enumChoices: string[]): type_local_channel_data | undefined {
    if (!isIaValue(value)) return undefined;
    if (enumChoices.length && (typeof value !== "number" || !Number.isInteger(value)
        || value < 0 || value >= enumChoices.length)) return undefined;
    const ms = EpicsDate.fromNow().getEpicsTimeMs();
    return {
        value,
        enumChoices,
        secondsSinceEpoch: Math.floor(ms / 1000),
        nanoSeconds: (ms % 1000) * 1e6,
    };
}
