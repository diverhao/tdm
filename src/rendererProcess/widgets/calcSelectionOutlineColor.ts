import { colorSumChange } from "../../common/GlobalVariables";
import { rgbaStrToRgbaArray } from "../../common/GlobalMethods";

/** The outline of a selected square LED has to stand out from the line of the LED. */
export const calcSelectionOutlineColor = (lineColor: string): string => {
    const [red, green, blue] = rgbaStrToRgbaArray(lineColor);
    // the same limit as for the preset colors of the color picker
    return red + green + blue > colorSumChange ? "rgba(30, 30, 30, 1)" : "rgba(230,230,230,1)";
};
