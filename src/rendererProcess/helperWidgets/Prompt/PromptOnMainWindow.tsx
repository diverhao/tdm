import { Prompt } from "./Prompt"
import { liquidGlassStyleDark } from "../../global/GlobalVariables";

export class PromptOnMainWindow extends Prompt {
    getBackgroundStyle = () => {
        return liquidGlassStyleDark;
    };
}
