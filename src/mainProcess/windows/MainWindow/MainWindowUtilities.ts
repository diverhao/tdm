import { BrowserWindow, Menu } from "electron";
import type { type_processUsage } from "../../mainProcess/processUsage";
import { IpcMainProcToMainWin, type_process_info } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { generateAboutInfo } from "../../global/GlobalMethods";
import { withTimeLimit } from "../../global/withTimeLimit";
import { capturePage } from "../capturePage";
import { MainWindowAgent } from "./MainWindowAgent";

type type_DialogShowMessageBoxInfo = IpcMainProcToMainWin["dialog-show-message-box"]["info"];
type type_DialogShowInputBoxInfo = IpcMainProcToMainWin["dialog-show-input-box"]["info"];

export class MainWindowUtilities {
    private readonly _mainWindowAgent: MainWindowAgent;

    constructor(mainWindowAgent: MainWindowAgent) {
        this._mainWindowAgent = mainWindowAgent;
    }

    // ----------------------- window title -----------------------

    generateWindowTitle = () => {
        const mainWindowAgent = this.getMainWindowAgent();
        let windowTitle = "TDM Main Window";

        const selectedProfile = mainWindowAgent.getWindowAgentsManager().getMainProcess().getProfiles().getSelectedProfile();
        if (selectedProfile !== undefined) {
            windowTitle = `${windowTitle} -- ${selectedProfile.getName()}`;
        }

        return windowTitle;
    };

    setTitle = (newTitle: string) => {
        const browserWindow = this.getMainWindowAgent().getBrowserWindow();
        if (browserWindow !== undefined) {
            browserWindow.setTitle(newTitle);
        }
    };

    getTitle = () => {
        const browserWindow = this.getMainWindowAgent().getBrowserWindow();
        if (browserWindow !== undefined) {
            return browserWindow.getTitle();
        }
        return "";
    };

    /** The main window has no file, this name stands for it in the lists of windows. */
    getTdlFileName = () => {
        return "Main Window";
    };

    // -------------------- messages and menus --------------------

    private showNotification = (info: type_DialogShowMessageBoxInfo): void => {
        this.getMainWindowAgent().sendFromMainProcess("dialog-show-message-box", {
            info: info,
        });
    };

    showError = (humanReadableMessages: string[], rawMessages: string[] = []): void => {
        this.showNotification({
            messageType: "error",
            humanReadableMessages,
            rawMessages,
        });
    };

    showInputBox = (info: type_DialogShowInputBoxInfo): void => {
        this.getMainWindowAgent().sendFromMainProcess("dialog-show-input-box", {
            info: info,
        });
    };

    showAboutTdm = () => {
        const mainWindowAgent = this.getMainWindowAgent();
        if (mainWindowAgent.getWindowAgentsManager().getMainProcess().getMainProcessMode() === "desktop") {
            mainWindowAgent.sendFromMainProcess("show-about-tdm", {
                info: generateAboutInfo(),
            });
        }
    };

    showContextMenu = (menu: ("copy" | "cut" | "paste")[]) => {
        const contextMenuTemplate: (Electron.MenuItem | Electron.MenuItemConstructorOptions)[] = [];
        if (menu.includes("copy")) {
            contextMenuTemplate.push({
                label: "Copy",
                accelerator: "CmdOrCtrl+c",
                role: "copy",
            });
        }
        if (menu.includes("cut")) {
            contextMenuTemplate.push({
                label: "Cut",
                accelerator: "CmdOrCtrl+x",
                role: "cut",
            });
        }
        if (menu.includes("paste")) {
            contextMenuTemplate.push({
                label: "Paste",
                accelerator: "CmdOrCtrl+v",
                role: "paste",
            });
        }
        const contextMenu = Menu.buildFromTemplate(contextMenuTemplate);
        contextMenu.popup();
    };

    // ----------------------- process info -----------------------

    getProcessInfo = async (withThumbnail: boolean, pid: number, usage: type_processUsage): Promise<type_process_info> => {
        const mainWindowAgent = this.getMainWindowAgent();

        let thumbnail = "";
        if (withThumbnail === true) {
            thumbnail = await this.takeThumbnail();
        }

        return {
            "Type": "Main Window",
            "Window ID": mainWindowAgent.getId(),
            "Visible": "Yes",
            "TDL file name": "Not available",
            "Window name": this.generateWindowTitle(),
            "Editable": "No",
            "Uptime [second]": usage["Uptime [s]"],
            "Process ID": pid,
            "CPU usage [%]": usage["CPU usage [%]"],
            "Memory usage [MB]": usage["Memory usage [MB]"],
            "Thumbnail": thumbnail,
            "Script": "",
            "Script PID": "N/A",
        };
    };

    private takeThumbnail = async () => {
        let thumbnail = "";
        const browserWindow = this.getMainWindowAgent().getBrowserWindow();
        try {
            if (browserWindow instanceof BrowserWindow) {
                // the graphics process may hang, the process list must not wait for it
                const image = await withTimeLimit(capturePage(browserWindow), 2000, "The thumbnail");
                const { width, height } = image.getSize();
                const resizedImage = image.resize(height > width ? { height: 100 } : { width: 100 });
                thumbnail = `data:image/png;base64,${resizedImage.toPNG().toString("base64")}`;
            }
        } catch (e) {
            // there is no picture of a window that was closed in the meantime
            if (browserWindow?.isDestroyed() === false) {
                Log.error(e);
            }
        }
        return thumbnail;
    };

    // ------------------------- getters -------------------------

    getMainWindowAgent = () => {
        return this._mainWindowAgent;
    };
}
