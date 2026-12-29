import { Channel_DBR_TYPE, ChannelProtocol, type PvaFieldType } from "../../common/Epics";
import type { RendererChannel } from "./ChannelsManager";

// Size in bits of the signed integers, whose top bit makes them negative. The functions for the size return
// undefined for the other types.

const signedCaTypes: Partial<Record<Channel_DBR_TYPE, number>> = {
    [Channel_DBR_TYPE.DBR_CHAR]: 8,
    [Channel_DBR_TYPE.DBR_INT]: 16,
    [Channel_DBR_TYPE.DBR_LONG]: 32,
};
const signedPvaTypes: Partial<Record<number, number>> = { 0x20: 8, 0x21: 16, 0x22: 32, 0x23: 64 };
const unsignedPvaTypes = [0x24, 0x25, 0x26, 0x27];

/** These bits of a PVA type tell the kind of an array, the others are the type of its elements. */
export const PVA_ARRAY_BITS = 0x18;

export const signedCaIntegerSize = (type: Channel_DBR_TYPE): number | undefined => signedCaTypes[type];

/** For an array the size of its elements. */
export const signedPvaIntegerSize = (type: PvaFieldType | undefined): number | undefined => {
    return signedPvaTypes[Number(type?.typeIndex) & ~PVA_ARRAY_BITS];
};

export const signedIntegerSize = (channel: RendererChannel): number | undefined => {
    if (channel.protocol === ChannelProtocol.CA) {
        return signedCaIntegerSize(channel.getValueType());
    }
    if (channel.protocol === ChannelProtocol.PVA) {
        return signedPvaIntegerSize(channel.getPvaFieldType(channel.getValuePvRequest()));
    }
    return undefined;
};

/** Whether a number loses its decimals when it is written to this PV. */
export const hasIntegerType = (channel: RendererChannel): boolean => {
    return signedIntegerSize(channel) !== undefined || (channel.protocol === ChannelProtocol.PVA
        && unsignedPvaTypes.includes(Number(channel.getPvaFieldType(channel.getValuePvRequest())?.typeIndex) & ~PVA_ARRAY_BITS));
};
