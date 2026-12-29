const HEADER_SIZE = 16;

/** Commands of the Channel Access messages that are used by the tools CA Snooper and Casw. */
export const CA_PROTO_SEARCH = 0x06;
export const CA_PROTO_RSRV_IS_UP = 0x0d;
export const CA_PROTO_REPEATER_CONFIRM = 0x11;
export const CA_PROTO_REPEATER_REGISTER = 0x18;

export type type_caMessage = {
    command: number,
    dataCount: number,
    parameter1: number,
    parameter2: number,
    payload: Buffer,
};

/**
 * Split a UDP packet into its Channel Access messages.
 *
 * Any program can send a packet to our port. What follows after the last complete message is ignored.
 */
export const decodeCaMessages = (packet: Buffer): type_caMessage[] => {
    const messages: type_caMessage[] = [];
    let offset = 0;
    while (offset + HEADER_SIZE <= packet.length) {
        const payloadOffset = offset + HEADER_SIZE;
        const payloadSize = packet.readUInt16BE(offset + 2);
        if (payloadOffset + payloadSize > packet.length) {
            break;
        }
        messages.push({
            command: packet.readUInt16BE(offset),
            dataCount: packet.readUInt16BE(offset + 6),
            parameter1: packet.readUInt32BE(offset + 8),
            parameter2: packet.readUInt32BE(offset + 12),
            payload: packet.subarray(payloadOffset, payloadOffset + payloadSize),
        });
        // the payload is padded to a multiple of 8 bytes
        offset = payloadOffset + Math.ceil(payloadSize / 8) * 8;
    }
    return messages;
};
