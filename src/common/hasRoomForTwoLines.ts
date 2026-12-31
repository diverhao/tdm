/** The distance of two lines, in units of the font size */
const lineHeight = 1.15;

/** The size must be the one before the rotation, as in a TDL. */
export const hasRoomForTwoLines = ({ height, fontSize }: { height: number, fontSize: number }): boolean => height >= 2 * lineHeight * fontSize;
