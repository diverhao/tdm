import { Channel_DBR_TYPE, ChannelProtocol } from "../../common/Epics";
import type { RendererChannel } from "./ChannelsManager";

/** A PV that can hold a text as an array of characters, for example a waveform record with FTVL "CHAR". */
type type_characterArray = {
    /** Largest number of characters, undefined if the server does not tell it. */
    size: number | undefined;
    /** The characters are numbers from -128 to 127, not from 0 to 255. */
    isSigned: boolean;
    /** Each write must have all characters. */
    isFixedSize?: boolean;
};

const PVA_INT8_ARRAY = 0x28;
const PVA_UINT8_ARRAY = 0x2c;
const PVA_BOUNDED_INT8_ARRAY = 0x30;
const PVA_BOUNDED_UINT8_ARRAY = 0x34;
const PVA_FIXED_INT8_ARRAY = 0x38;
const PVA_FIXED_UINT8_ARRAY = 0x3c;

/** Undefined if the value of the PV is anything else than an array of characters. */
export function findCharacterArray(channel: RendererChannel): type_characterArray | undefined {
    if (channel.protocol === ChannelProtocol.CA) {
        const size = channel.getValueCount();
        return channel.getValueType() === Channel_DBR_TYPE.DBR_CHAR && size > 1 ? { size, isSigned: true } : undefined;
    }
    if (channel.protocol === ChannelProtocol.PVA) {
        const type = channel.getPvaFieldType(channel.getValuePvRequest());
        switch (Number(type?.typeIndex)) {
            case PVA_INT8_ARRAY: return { size: undefined, isSigned: true };
            case PVA_UINT8_ARRAY: return { size: undefined, isSigned: false };
            case PVA_BOUNDED_INT8_ARRAY: return { size: type?.size, isSigned: true };
            case PVA_BOUNDED_UINT8_ARRAY: return { size: type?.size, isSigned: false };
            case PVA_FIXED_INT8_ARRAY: return { size: type?.size, isSigned: true, isFixedSize: true };
            case PVA_FIXED_UINT8_ARRAY: return { size: type?.size, isSigned: false, isFixedSize: true };
        }
    }
    return undefined;
}

/** This byte never occurs in UTF-8. */
const NO_CHARACTER = 0xff;

const toByte = (character: number): number => character >= -128 && character <= 255 ? character & 0xff : NO_CHARACTER;

/**
 * The text in an array of characters. It ends at the first 0, what follows is left over from an older, longer text.
 * A number that is not a part of a character, for example 1000 in an array of LONG, becomes U+FFFD.
 */
export function decodeText(characters: readonly number[]): string {
    const end = characters.indexOf(0);
    const bytes = Uint8Array.from(end === -1 ? characters : characters.slice(0, end), toByte);
    return new TextDecoder().decode(bytes);
}

/** The characters for a text: UTF-8 and a final 0. */
export function encodeText(text: string, isSigned: boolean): number[] {
    const bytes = [...new TextEncoder().encode(text), 0];
    return isSigned ? bytes.map(byte => byte > 127 ? byte - 256 : byte) : bytes;
}
