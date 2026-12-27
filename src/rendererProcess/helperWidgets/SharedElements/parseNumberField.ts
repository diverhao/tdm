import { isNumericText } from "../../../common/Epics";

/**
 * Read a number that the user has typed. parseFloat() would take the beginning of a text such as "135x4" or "1e".
 *
 * @returns NaN if the text is empty, not completely a number, or not finite
 */
export const parseNumberField = (text: string): number => {
    const value = isNumericText(text) ? Number(text) : NaN;
    return Number.isFinite(value) ? value : NaN;
};
