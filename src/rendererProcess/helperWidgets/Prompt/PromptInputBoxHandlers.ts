import { type_DialogInputBox } from "../../../common/types/IpcEventArgType";
import type { Prompt } from "./Prompt";

/**
 * Shows the input boxes. The main process, which cannot send functions, asks only for a file path.
 * The buttons of all other boxes have their functions already.
 */
export class PromptInputBoxHandlers {
    private readonly _prompt: Prompt;
    private _filePathQuestion: type_DialogInputBox | undefined = undefined;

    constructor(prompt: Prompt) {
        this._prompt = prompt;
    }

    /**
     * @param sendFilePath sends the answer for the file path to the main process
     */
    showInputBox = (info: type_DialogInputBox, sendFilePath: (filePath: string) => void) => {
        if (info.command !== "input-file-path") {
            this._prompt.createElement("dialog-input-box", info);
            return;
        }

        // The main process waits for an answer, an empty path means that the user cancelled. It ends an older
        // question itself when it asks again, an answer to the older one would end the new one.
        const answer = (filePath: string = "") => {
            if (this._filePathQuestion === info) {
                this._filePathQuestion = undefined;
                sendFilePath(filePath);
            }
        };
        this._filePathQuestion = info;
        this._prompt.createElement("dialog-input-box", {
            ...info,
            // OK and Cancel
            buttons: info.buttons?.map((button, index) => ({ ...button, handleClick: index === 0 ? answer : () => answer() })),
            onDismiss: () => answer(),
        });
    }
}
