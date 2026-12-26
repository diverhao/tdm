import type { Prompt } from "../helperWidgets/Prompt/Prompt";

/**
 * The message box that tells that the main process cannot be reached. <br>
 *
 * The user may be answering another prompt when the connection is lost, so this message never
 * replaces or removes a prompt that is not its own. It waits until that prompt is closed.
 */
export class LostConnectionMessage {
    private _element: HTMLElement | null = null;

    show = (prompt: Prompt, message: string) => {
        const presentElement = document.getElementById(prompt.getId());
        if (presentElement !== null) {
            if (presentElement !== this._element) {
                prompt.setNext(() => this.show(prompt, message));
            }
            return;
        }
        prompt.createElement("dialog-message-box", {
            messageType: "error",
            humanReadableMessages: [message],
            rawMessages: [],
        });
        this._element = document.getElementById(prompt.getId());
    };

    remove = (prompt: Prompt) => {
        prompt.setNext(undefined);
        if (this._element !== null && document.getElementById(prompt.getId()) === this._element) {
            prompt.removeElement();
        }
        this._element = null;
    };
}
