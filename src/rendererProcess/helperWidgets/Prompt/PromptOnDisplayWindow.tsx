import { g_widgets1, liquidGlassStyle, liquidGlassStyleDark } from "../../global/GlobalVariables";
import { Prompt } from "./Prompt"
import { rgbaStrToRgbaArray } from "../../../common/GlobalMethods";

export class PromptOnDisplayWindow extends Prompt {
    /** A dark display needs a bright prompt. */
    getBackgroundStyle = () => {
        // there is no Canvas before the first display is loaded
        const canvas = g_widgets1?.getWidget("Canvas");
        if (canvas?.getWidgetKey() === "Canvas") {
            const backgroundColor = canvas.getStyle()["backgroundColor"];
            if (typeof backgroundColor === "string") {
                const [r, g, b] = rgbaStrToRgbaArray(backgroundColor);
                if (r + g + b < 180) {
                    return liquidGlassStyle;
                }
            }
        }
        return liquidGlassStyleDark;
    }
}
