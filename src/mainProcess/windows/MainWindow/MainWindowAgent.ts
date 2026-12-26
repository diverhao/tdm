import { WebContents, BrowserWindow } from "electron";
import { WindowAgentsManager } from "../WindowAgentsManager";
import { IpcMainProcToMainWin } from "../../../common/types/IpcEventArgType";
import { MainWindowIpc } from "./MainWindowIpc";
import { MainWindowFile } from "./MainWindowFile";
import { MainWindowLifeCycleManager } from "./MainWindowLifeCycleManager";
import { MainWindowUtilities } from "./MainWindowUtilities";
import type { type_processUsage } from "../../mainProcess/processUsage";

/**
 * Represents the main window in the main process. <br>
 *
 * Its ID is always "0". Each TDM program can have at most one main window.
 */
export class MainWindowAgent {
    private readonly _id = "0";
    private readonly _windowAgentsManager: WindowAgentsManager;
    private readonly _mainWindowIpc: MainWindowIpc;
    private readonly _mainWindowFile: MainWindowFile;
    private readonly _mainWindowLifeCycleManager: MainWindowLifeCycleManager;
    private readonly _mainWindowUtilities: MainWindowUtilities;

    constructor(windowAgentsManager: WindowAgentsManager) {
        this._windowAgentsManager = windowAgentsManager;
        this._mainWindowIpc = new MainWindowIpc(this);
        this._mainWindowFile = new MainWindowFile(this);
        this._mainWindowLifeCycleManager = new MainWindowLifeCycleManager(this);
        this._mainWindowUtilities = new MainWindowUtilities(this);
    }

    // ------------------- GUI (BrowserWindow) -------------------

    /**
     * Create the GUI window. <br>
     * 
     * @returns {Promise<void>} until the GUI window is created and the html file is loaded.
     */
    createBrowserWindow = async () => {
        await this.getMainWindowLifeCycleManager().createBrowserWindow();
    };

    get loadURLPromise(): Promise<void> | undefined {
        return this.getMainWindowLifeCycleManager().getLoadURLPromise();
    }

    /**
     * Focus to the main window. The BrowserWindow must exist.
     */
    focus = () => {
        this.getMainWindowLifeCycleManager().focus();
    };

    close = () => {
        this.getMainWindowLifeCycleManager().close();
    };

    generateWindowTitle = () => {
        return this.getMainWindowUtilities().generateWindowTitle();
    };

    setTitle = (newTitle: string) => {
        this.getMainWindowUtilities().setTitle(newTitle);
    };

    getTitle = () => {
        return this.getMainWindowUtilities().getTitle();
    };

    getTdlFileName = () => {
        return this.getMainWindowUtilities().getTdlFileName();
    };

    // -------------------- messages and menus --------------------

    showError = (humanReadableMessages: string[], rawMessages: string[] = []): void => {
        this.getMainWindowUtilities().showError(humanReadableMessages, rawMessages);
    };

    showInputBox = (info: IpcMainProcToMainWin["dialog-show-input-box"]["info"]): void => {
        this.getMainWindowUtilities().showInputBox(info);
    };

    showAboutTdm = () => {
        this.getMainWindowUtilities().showAboutTdm();
    };

    showContextMenu = (menu: ("copy" | "cut" | "paste")[]) => {
        this.getMainWindowUtilities().showContextMenu(menu);
    };

    // --------------------------- IPC ---------------------------

    /**
     * Send data to the page of the main window. <br>
     *
     * @param {string} channel Event name
     * @param arg Data of the event
     */
    sendFromMainProcess = <T extends keyof IpcMainProcToMainWin>(channel: T, arg: IpcMainProcToMainWin[T]): void => {
        this.getMainWindowIpc().sendFromMainProcess(channel, arg);
    };

    // ----------------------- process info -----------------------

    getProcessInfo = async (withThumbnail: boolean, pid: number, usage: type_processUsage) => {
        return await this.getMainWindowUtilities().getProcessInfo(withThumbnail, pid, usage);
    };

    // ------------------------- getters -------------------------

    getId = (): string => {
        return this._id;
    };

    getWindowAgentsManager = () => {
        return this._windowAgentsManager;
    };

    getBrowserWindow = (): BrowserWindow | undefined => {
        return this.getMainWindowLifeCycleManager().getBrowserWindow();
    };

    /**
     * Get WebContents for this window <br>
     *
     * @returns {WebContents | undefined} `undefined` if the BrowserWindow or WebContents does not exist.
     */
    getWebContents = (): WebContents | undefined => {
        return this.getMainWindowLifeCycleManager().getWebContents();
    };

    getMainWindowIpc = () => {
        return this._mainWindowIpc;
    };

    getMainWindowFile = () => {
        return this._mainWindowFile;
    };

    getMainWindowLifeCycleManager = () => {
        return this._mainWindowLifeCycleManager;
    };

    getMainWindowUtilities = () => {
        return this._mainWindowUtilities;
    };
}
