import { g_widgets1 } from "../../global/GlobalVariables";
import type { IpcManagerOnDisplayWindow } from "../../windows/DisplayWindow/IpcManagerOnDisplayWindow";

type type_confirm_settings = {
    confirmOnWrite?: boolean;
    confirmOnWriteUsePassword?: boolean;
    confirmOnWritePassword?: string;
};

/**
 * Run an action that changes something outside of the display. If the settings of the widget ask for it, the
 * user must confirm it or type the password first.
 *
 * @param message Tells the user what the action does.
 */
export const confirmAction = (
    ipcManager: IpcManagerOnDisplayWindow,
    settings: type_confirm_settings,
    message: string,
    action: () => void
) => {
    if (settings.confirmOnWrite !== true) {
        action();
        return;
    }

    const widgets = g_widgets1;
    const runConfirmedAction = () => {
        // the display may be edited or replaced since the question was asked
        if (g_widgets1 !== widgets || g_widgets1.isEditing()) {
            return;
        }
        if (!ipcManager.isConnected()) {
            ipcManager.showError(["The connection with TDM main service is lost, so nothing was done."]);
            return;
        }
        action();
    };

    if (settings.confirmOnWriteUsePassword === true) {
        ipcManager.handleDialogShowInputBox({
            info: {
                command: "write-pv-confirmation-with-password",
                humanReadableMessages: [message, "A password is required."],
                buttons: [
                    {
                        text: "OK",
                        handleClick: (dialogInputText?: string) => {
                            if (dialogInputText === settings.confirmOnWritePassword) {
                                runConfirmedAction();
                            } else {
                                showWrongPassword(ipcManager);
                            }
                        },
                    },
                ],
                defaultInputText: "",
                attachment: undefined,
            },
        });
        return;
    }

    ipcManager.handleDialogShowMessageBox({
        info: {
            command: "write-pv-confirmation-without-password",
            humanReadableMessages: [message, "Are you sure to continue?"],
            buttons: [
                { text: "Yes", handleClick: runConfirmedAction },
                { text: "No", handleClick: () => { } },
            ],
            messageType: "info",
            rawMessages: [],
            attachment: undefined,
        },
    });
};

const showWrongPassword = (ipcManager: IpcManagerOnDisplayWindow) => {
    ipcManager.handleDialogShowMessageBox({
        info: {
            command: "write-pv-confirmation-wit-password-failed",
            humanReadableMessages: ["Wrong password."],
            buttons: [{ text: "OK", handleClick: () => { } }],
            messageType: "error",
            rawMessages: [],
            attachment: undefined,
        },
    });
};
