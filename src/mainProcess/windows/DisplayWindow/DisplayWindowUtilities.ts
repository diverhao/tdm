import { app, BrowserWindow, ClipboardItem, Menu, clipboard, screen, desktopCapturer } from "electron";
import * as fs from "fs";
import * as path from "path";
import { homedir } from "os";
import type { type_processUsage } from "../../mainProcess/processUsage";
import { generateAboutInfo, getCurrentDateTimeStr } from "../../global/GlobalMethods";
import { withTimeLimit } from "../../global/withTimeLimit";
import { Log } from "../../../common/Log";
import { ContextMenuDesktop } from "./ContextMenuDesktop";
import { DisplayWindowAgent } from "./DisplayWindowAgent";
import { capturePage } from "../capturePage";
import { IpcMainProcToDispWin, type_process_info } from "../../../common/types/IpcEventArgType";
import { v4 as uuidv4 } from "uuid";
import { type_macros_tdl } from "../../../common/types/type_widget_tdl";

type type_DialogShowMessageBoxInfo = IpcMainProcToDispWin["dialog-show-message-box"]["info"];
type type_DialogShowInputBoxInfo = IpcMainProcToDispWin["dialog-show-input-box"]["info"];

const PDF_TIME_LIMIT_MS = 30000;
const THUMBNAIL_INTERVAL_MS = 5000;
const THUMBNAIL_SIZE = 100;
/** A thumbnail that takes longer is lost, for example because the graphics process hangs. */
const THUMBNAIL_TIME_LIMIT_MS = 60000;
/** The process list does not wait longer for a thumbnail. */
const PROCESS_INFO_TIME_LIMIT_MS = 2000;

export class DisplayWindowUtilities {

    private readonly _displayWindowAgent: DisplayWindowAgent;
    private readonly _contextMenu: ContextMenuDesktop;
    private _takeThumbnailInterval: NodeJS.Timeout | undefined = undefined;
    private _thumbnail = "";
    private _thumbnailTime = 0;
    // the display in the picture, see DisplayWindowLifeCycleManager.getTdlUpdateId()
    private _thumbnailUpdateId: number | undefined = undefined;
    // when the picture was requested that the graphics process has not delivered yet, on the clock of performance.now()
    private _thumbnailRequestTime: number | undefined = undefined;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
        this._contextMenu = new ContextMenuDesktop(displayWindowAgent);
    }

    // ------------------------- messages -------------------------

    private showNotification = (info: type_DialogShowMessageBoxInfo): void => {
        this.getDisplayWindowAgent().sendFromMainProcess("dialog-show-message-box", {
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

    showInfo = (humanReadableMessages: string[]): void => {
        this.showNotification({
            messageType: "info",
            humanReadableMessages,
            rawMessages: [],
        });
    };

    showInputBox = (info: type_DialogShowInputBoxInfo): void => {
        this.getDisplayWindowAgent().sendFromMainProcess("dialog-show-input-box", {
            info: info,
        });
    };

    showAboutTdm = () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        if (displayWindowAgent.getWindowAgentsManager().getMainProcess().getMainProcessMode() === "desktop") {
            displayWindowAgent.sendFromMainProcess("show-about-tdm",
                {
                    info: generateAboutInfo()
                }
            );
        }
    };

    // ----------------------- context menu -----------------------

    showContextMenu = (mode: string, widgetKeys: string[], options: Record<string, any>) => {
        Menu.buildFromTemplate(this._contextMenu.getTemplate(mode, widgetKeys, options)).popup();
    };

    showContextMenuSidebar = (options: Record<string, any>) => {
        const hasSelection = options["hasSelection"];
        const contextMenuTemplate: Electron.MenuItemConstructorOptions[] = [
            { label: "Paste", accelerator: "CmdOrCtrl+v", role: "paste" },
        ];
        if (process.platform !== "darwin" || hasSelection) {
            contextMenuTemplate.unshift(
                { label: "Copy", accelerator: "CmdOrCtrl+c", role: "copy", enabled: hasSelection },
                { label: "Cut", accelerator: "CmdOrCtrl+x", role: "cut", enabled: hasSelection },
            );
        }
        Menu.buildFromTemplate(contextMenuTemplate).popup();
    };

    // --------------------------- zoom ---------------------------

    getZoomFactor = (): number => {
        const browserWindow = this.getDisplayWindowAgent().getBrowserWindow();
        if (browserWindow instanceof BrowserWindow) {
            return browserWindow.webContents.getZoomFactor();
        }
        return 1;
    };

    setZoomFactor = (level: number) => {
        const browserWindow = this.getDisplayWindowAgent().getBrowserWindow();
        if (browserWindow instanceof BrowserWindow) {
            browserWindow.webContents.setZoomFactor(level);
        }
    };

    // -------------------------- print --------------------------

    printToPdf = async () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const browserWindow = displayWindowAgent.getBrowserWindow();
        if (!(browserWindow instanceof BrowserWindow)) {
            return;
        }

        try {
            const pdfContents = await withTimeLimit(
                browserWindow.webContents.printToPDF({ printBackground: true, pageSize: "Letter" }), PDF_TIME_LIMIT_MS, "Printing to PDF"
            );
            const pdfFileName = await displayWindowAgent.getDisplayWindowFile().getFileAccess().selectFileToSave({
                title: "save pdf file",
                filters: [{ name: "pdf", extensions: ["pdf"] }],
            });
            if (pdfFileName !== undefined) {
                this.writeBinaryFile(pdfFileName, pdfContents, `Failed saving pdf as ${pdfFileName}`);
            }
        } catch (e) {
            Log.error(e);
            this.showError(["Failed to create the PDF file"], [`${e}`]);
        }
    };

    print = () => {
        const browserWindow = this.getDisplayWindowAgent().getBrowserWindow();
        if (browserWindow === undefined) {
            Log.error("Browser window does not exist");
            return;
        }
        browserWindow.webContents.print({
            printBackground: true,
            color: true,
            // otherwise the dialog begins with A4
            usePrinterDefaultPageSize: true,
        });
    };

    // ------------------- screenshot and video -------------------

    takeScreenshot = () => {
        return this.withScreenshot("Failed taking screenshot", async image => {
            const imageFileName = await this.getDisplayWindowAgent().getDisplayWindowFile().getFileAccess().selectFileToSave({
                title: "save image",
                filters: [{ name: "Image Files", extensions: ["png"] }],
            });
            if (imageFileName !== undefined) {
                this.writeBinaryFile(imageFileName, image.toPNG(), `Failed saving screenshot to folder ${imageFileName}`);
            }
        });
    };

    takeScreenshotToFolder = () => {
        const saveFolder = this.getSavingFolder("Image Saving Folder");
        const errorMessage = `Failed saving screenshot to folder ${saveFolder}`;
        return this.withScreenshot(errorMessage, image => {
            const imageFileName = path.join(saveFolder, "TDM-screenshot-" + getCurrentDateTimeStr(true) + ".png");
            // the name is the time, a file that exists already is another picture
            this.writeBinaryFile(imageFileName, image.toPNG(), errorMessage, "wx");
        });
    };

    takeScreenshotToClipboard = () => {
        return this.withScreenshot("Failed copying screenshot to clipboard", async image => {
            const picture = new Blob([new Uint8Array(image.toPNG())], { type: "image/png" });
            await clipboard.write([new ClipboardItem({ "image/png": picture })]);
        });
    };

    /**
     * Take a picture of the window and hand it over. The user is told if this fails.
     */
    private withScreenshot = async (errorMessage: string, useImage: (image: Electron.NativeImage) => void | Promise<void>): Promise<void> => {
        const browserWindow = this.getDisplayWindowAgent().getBrowserWindow();
        if (browserWindow === undefined) {
            Log.error("Browser window does not exist");
            return;
        }
        try {
            await useImage(await capturePage(browserWindow));
        } catch (e) {
            Log.error(e);
            this.showError([errorMessage], [`${e}`]);
        }
    };

    startRecordVideo = async () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const browserWindow = displayWindowAgent.getBrowserWindow();
        if (!(browserWindow instanceof BrowserWindow)) {
            return;
        }
        try {
            // "window:<system window ID>:<...>", the title is not unique
            const getWindowId = (sourceId: string) => sourceId.split(":")[1];
            const windowId = getWindowId(browserWindow.getMediaSourceId());
            const sources = await desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 0, height: 0 } });
            const source = sources.find(({ id }) => getWindowId(id) === windowId);
            if (source === undefined) {
                throw new Error("The window is not among the windows that can be recorded.");
            }
            displayWindowAgent.sendFromMainProcess("start-record-video", {
                sourceId: source.id,
                folder: this.getSavingFolder("Video Saving Folder"),
            });
        } catch (e) {
            Log.error(e);
            this.showError(["Cannot record this window"], [`${e}`]);
        }
    };

    /** The folder defined in the profile, or the home folder if that one is blank or cannot be written. */
    private getSavingFolder = (entryName: "Image Saving Folder" | "Video Saving Folder"): string => {
        const selectedProfile = this.getDisplayWindowAgent().getWindowAgentsManager().getMainProcess().getProfiles().getSelectedProfile();
        const folder: unknown = selectedProfile?.getEntry("EPICS Custom Environment", entryName);
        if (typeof folder !== "string" || folder.trim() === "") {
            return homedir();
        }
        try {
            fs.accessSync(folder, fs.constants.W_OK);
            if (!fs.statSync(folder).isDirectory()) {
                throw new Error(`${folder} is not a folder`);
            }
            return folder;
        } catch (e) {
            Log.error(`Cannot use the ${entryName}`, e);
            return homedir();
        }
    };

    private writeBinaryFile = (fileName: string, contents: Buffer, errorMessage: string, flag: "w" | "wx" = "w") => {
        fs.writeFile(fileName, contents as Uint8Array, { flag }, (err) => {
            if (err) {
                this.showError([errorMessage], [err.toString()]);
            } else {
                Log.info("Saved", fileName);
            }
        });
    };

    // ------------------------ thumbnail ------------------------

    startThumbnailInterval = () => {
        this.stopThumbnailInterval();
        this._takeThumbnailInterval = setInterval(this.refreshThumbnail, THUMBNAIL_INTERVAL_MS);
    };

    stopThumbnailInterval = () => {
        clearInterval(this._takeThumbnailInterval);
        this._takeThumbnailInterval = undefined;
    };

    /**
     * Keep the gallery of the main window up to date. A main window that was opened later gets its pictures and
     * names only from here.
     */
    private refreshThumbnail = async () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        if (displayWindowAgent.getWindowAgentsManager().getMainWindowAgent() === undefined) {
            // nobody shows the picture, the process list asks for a new one
            return;
        }
        const windowName = displayWindowAgent.getWindowName();
        const tdlFileName = displayWindowAgent.getTdlFileName();
        if (this.isOnScreen()) {
            await this.takeThumbnail(windowName, tdlFileName);
        } else if (this._thumbnailUpdateId !== undefined) {
            // also without a picture of the present display: a new gallery must have this window
            this.updateThumbnail(this.getThumbnail(), windowName, tdlFileName);
        }
    };

    /**
     * The picture of a minimized or hidden window does not change. A window that is covered by other windows
     * still needs new pictures, and isVisible() may be false for it on macOS.
     */
    private isOnScreen = (): boolean => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const isAppHidden = process.platform === "darwin" && app.isHidden();
        return displayWindowAgent.getBrowserWindow()?.isMinimized() === false && !displayWindowAgent.hiddenWindow && !isAppHidden;
    };

    takeThumbnail = async (windowName: string | undefined = undefined, tdlFileName: string | undefined = undefined) => {
        const requestTime = performance.now();
        if (this._thumbnailRequestTime !== undefined && requestTime - this._thumbnailRequestTime < THUMBNAIL_TIME_LIMIT_MS) {
            // a graphics process that hangs must not get more and more requests
            return;
        }
        this._thumbnailRequestTime = requestTime;
        const displayWindowAgent = this.getDisplayWindowAgent();
        const lifeCycleManager = displayWindowAgent.getDisplayWindowLifeCycleManager();
        const updateId = lifeCycleManager.getTdlUpdateId();
        const image = await this.captureImage(THUMBNAIL_SIZE);
        if (this._thumbnailRequestTime !== requestTime) {
            // it took too long, there may be a newer picture
            return;
        }
        this._thumbnailRequestTime = undefined;
        // the window may be closed by now, or show another display
        const isOutdated = displayWindowAgent.getBrowserWindow() === undefined || updateId !== lifeCycleManager.getTdlUpdateId();
        if (image !== undefined && !isOutdated && lifeCycleManager.isReadyToClose() === false) {
            this._thumbnailTime = Date.now();
            this._thumbnailUpdateId = updateId;
            this.updateThumbnail(image, windowName, tdlFileName);
        }
    };

    /**
     * Take a picture of the window that is not wider or higher than `maxSize`.
     *
     * @returns the picture as a data URI, or `undefined` if the window cannot be captured
     */
    captureImage = async (maxSize: number): Promise<string | undefined> => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const browserWindow = displayWindowAgent.getBrowserWindow();
        if (!(browserWindow instanceof BrowserWindow)) {
            return undefined;
        }
        try {
            let image = await capturePage(browserWindow);
            if (displayWindowAgent.hiddenWindow === true) {
                // the preview window is in editing mode, cut off the sidebar
                const { width, height } = image.getSize();
                const { scaleFactor } = screen.getDisplayMatching(browserWindow.getBounds());
                image = image.crop({ x: 0, y: 0, width: width - 200 * scaleFactor, height: height });
            }

            const { width, height } = image.getSize();
            if (height > maxSize || width > maxSize) {
                image = image.resize(height > width ? { height: maxSize } : { width: maxSize });
            }
            return `data:image/png;base64,${image.toPNG().toString("base64")}`;
        } catch (e) {
            // there is no picture of a window that was closed in the meantime
            if (!browserWindow.isDestroyed()) {
                Log.error(e);
            }
            return undefined;
        }
    };

    /**
     * Store the picture, and show it in the gallery of the main window.
     *
     * @param image data URI, or "" if there is no picture of the present display. `undefined` removes the window from the gallery.
     */
    private updateThumbnail = (image: string | undefined, windowName?: string, tdlFileName?: string) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const mainWindowAgent = displayWindowAgent.getWindowAgentsManager().getMainWindowAgent();

        this._thumbnail = image ?? "";
        if (mainWindowAgent === undefined || displayWindowAgent.hiddenWindow) {
            return;
        }
        // JSON leaves out the names that are not given, the main window then keeps the old ones
        mainWindowAgent.sendFromMainProcess("new-thumbnail", {
            data: { [displayWindowAgent.getId()]: image === undefined ? null : { image, windowName, tdlFileName } },
        });
    };

    /** @returns the last picture, or "" if it shows the previous display of this window */
    getThumbnail = () => {
        const updateId = this.getDisplayWindowAgent().getDisplayWindowLifeCycleManager().getTdlUpdateId();
        return this._thumbnailUpdateId === updateId ? this._thumbnail : "";
    };

    // ----------------------- process info -----------------------

    getProcessInfo = async (withThumbnail: boolean, pid: number, usage: type_processUsage): Promise<type_process_info> => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        if (withThumbnail && this.isOnScreen() && Date.now() - this._thumbnailTime > THUMBNAIL_INTERVAL_MS) {
            // otherwise the list shows the last picture
            await withTimeLimit(this.takeThumbnail(), PROCESS_INFO_TIME_LIMIT_MS, "The thumbnail").catch((e) => Log.error(e));
        }
        const visible = displayWindowAgent.getWindowAgentsManager().isRegularWindow(displayWindowAgent) ? "Yes" : "No";
        const attachedScript = displayWindowAgent.getDisplayWindowAttachedScript();

        return {
            "Type": "Display Window",
            "Window ID": displayWindowAgent.getId(),
            "Visible": visible,
            "TDL file name": displayWindowAgent.getTdlFileName(),
            "Window name": displayWindowAgent.getWindowName(),
            "Editable": displayWindowAgent.isEditable() === true ? "Yes" : "No",
            "Uptime [second]": usage["Uptime [s]"],
            "Process ID": pid,
            "CPU usage [%]": usage["CPU usage [%]"],
            "Memory usage [MB]": usage["Memory usage [MB]"],
            "Thumbnail": withThumbnail ? this.getThumbnail() : "",
            "Script": attachedScript.getWindowAttachedScriptName(),
            "Script PID": `${attachedScript.getWindowAttachedScriptPid() ?? "N/A"}`,
        };
    };

    // --------------------- window lifecycle ---------------------

    handleWindowClosed = () => {
        this.stopThumbnailInterval();
        this.updateThumbnail(undefined);
    };

    // ------------------------- getters -------------------------

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };

    // --------------------------- hash ---------------------------

    /**
     * Calculate hash for a display window based on file name and macros.<br>
     *
     * If the file name is "", the hash is a random uuid. <br>
     *
     * When the file name or macros changes, recalculate the hash.
     */
    static calcHash = (fullTdlFileName: string, macros: type_macros_tdl) => {
        if (fullTdlFileName === "") {
            return uuidv4();
        } else {
            return fullTdlFileName + JSON.stringify(macros);
        }
    };
}
