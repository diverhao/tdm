import type { type_bitChange } from "../../common/bits";

/** How the text for a PV is read. */
export type type_inputOptions = {
    /** The widget shows hexadecimal numbers, so the text "10" is sixteen. */
    isHexadecimal?: boolean;
    /** A program writes, it gets no message: a text that is too long for the PV is cut, as caput does, and not refused. */
    mayCutText?: boolean;
    /** The value is the present word with this bit changed. The main process may know a newer word. */
    bitChange?: type_bitChange;
};
