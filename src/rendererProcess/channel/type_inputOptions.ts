import type { type_bitChange } from "../../common/bits";

/** The widget shows binary or hexadecimal numbers. A text without 0b or 0x is one, too: "10" is two or sixteen. */
export type type_numberBase = 2 | 16;

/** How the text for a PV is read. */
export type type_inputOptions = {
    /** Not set if the widget shows decimal numbers. */
    numberBase?: type_numberBase;
    /** A program writes, it gets no message: a text that is too long for the PV is cut, as caput does, and not refused. */
    mayCutText?: boolean;
    /** The value is the present word with this bit changed. The main process may know a newer word. */
    bitChange?: type_bitChange;
};
