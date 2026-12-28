import type { RendererChannel } from "./ChannelsManager";
import { PvaChannel } from "./PvaChannel";
import { PVA_ARRAY_BITS } from "./signedIntegerSize";

/** Whether the values are 64-bit integers. If one of them does not fit into a number, all of them arrive as text. */
export const hasLongIntegers = (channel: RendererChannel | undefined): boolean => {
    if (!(channel instanceof PvaChannel)) {
        return false;
    }
    const elementType = Number(channel.getPvaFieldType(channel.getValuePvRequest())?.typeIndex) & ~PVA_ARRAY_BITS;
    return elementType === 0x23 || elementType === 0x27;
};
