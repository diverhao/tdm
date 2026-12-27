import { BrowserWindow, dialog } from "electron";
import { Log } from "../../common/Log";

/**
 * Ask before a window closes whose page cannot ask by itself, because it hangs or has no connection.
 *
 * @returns whether the user gives up the changes in this window
 */
export async function askToDiscardChanges(browserWindow: BrowserWindow): Promise<boolean> {
    try {
        const { response } = await dialog.showMessageBox(browserWindow, {
            type: "warning",
            message: "This window does not respond.",
            detail: "Changes that are not saved will be lost if you close it.",
            buttons: ["Don't Save", "Cancel"],
            defaultId: 1,
            cancelId: 1,
        });
        return response === 0;
    } catch (e) {
        Log.error(e);
        return false;
    }
}
