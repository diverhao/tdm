import { type_options_createDisplayWindow, WindowAgentsManager } from "../WindowAgentsManager";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { DisplayWindowAttachedScript } from "./DisplayWindowAttachedScript";
import { DisplayWindowChannel } from "./DisplayWindowChannel";
import { DisplayWindowChannelsManager } from "./DisplayWindowChannelsManager";
import { DisplayWindowEmbeddedDisplay } from "./DisplayWindowEmbeddedDisplay";
import { DisplayWindowFile } from "./DisplayWindowFile";
import { DisplayWindowFileBrowser } from "./DisplayWindowFileBrowser";
import { DisplayWindowIpc } from "./DisplayWindowIpc";
import { DisplayWindowLifeCycleManager } from "./DisplayWindowLifeCycleManager";
import { DisplayWindowTerminal } from "./DisplayWindowTerminal";
import { DisplayWindowTextEditor } from "./DisplayWindowTextEditor";
import { DisplayWindowUtilities } from "./DisplayWindowUtilities";
import { type_macros_tdl } from "../../../common/types/type_widget_tdl";
import type { type_processUsage } from "../../mainProcess/processUsage";

/**
 * Owns the main-process state and coordination for a single display window.
 *
 * A `DisplayWindowAgent` is created when the application opens a display and
 * stays alive for as long as that window exists. It holds the window's TDL,
 * runtime options, macros, editability flags, and helper managers, and it
 * coordinates the work that has to happen on the main-process side while the
 * renderer is running.
 *
 * Its lifecycle matches the lifecycle of the display window it represents.
 */
export class DisplayWindowAgent {
    /**
     * The display as it was opened or saved last. The page has its own copy, which the user edits.
     */
    private _tdl: Record<string, any> = {};

    /**
     * tdl file name. If the tdl JSON object has no corresponding tdl file, it is `""` <br>
     *
     * If the display window (tdl file) is saved as another file, this field is updated.
     */
    private _tdlFileName: string;
    // see type_options_createDisplayWindow
    private _baseFolder: string | undefined;
    private _windowName: string = "";

    /** see WindowAgentsManager.obtainDisplayWindowId() */
    private readonly _id: string;

    /**
     * Manager of this agent
     */
    private readonly _windowAgentsManager: WindowAgentsManager;

    private _modified: boolean = false;
    // counts how often a display without changes was modified
    private _changesId: number = 0;

    private readonly _displayWindowAttachedScript: DisplayWindowAttachedScript;

    private readonly _displayWindowChannel: DisplayWindowChannel;

    private readonly _displayWindowEmbeddedDisplay: DisplayWindowEmbeddedDisplay;

    private readonly _displayWindowFile: DisplayWindowFile;

    private readonly _displayWindowFileBrowser: DisplayWindowFileBrowser;

    private readonly _displayWindowIpc: DisplayWindowIpc;

    private readonly _displayWindowChannelsManager: DisplayWindowChannelsManager;

    private readonly _displayWindowLifeCycleManager: DisplayWindowLifeCycleManager;

    private readonly _displayWindowTerminal: DisplayWindowTerminal;

    private readonly _displayWindowTextEditor: DisplayWindowTextEditor;

    private readonly _displayWindowUtilities: DisplayWindowUtilities;

    private _macros: type_macros_tdl;
    private _isUtilityWindow: boolean;

    private _editable: boolean;
    // if this display window is reloadable, if not, the "Reload" in context menu is gone
    private _reloadable: boolean = true;

    private _initialMode: "operating" | "editing";
    private _utilityType: string | undefined;
    private _utilityOptions: Record<string, any> | undefined;
    private _hash: string = uuidv4();

    constructor(windowAgentsManager: WindowAgentsManager, options: type_options_createDisplayWindow, id: string) {
        this._windowAgentsManager = windowAgentsManager;
        this._tdl = structuredClone(options["tdl"]);
        this._isUtilityWindow = this._tdl["Canvas"]["isUtilityWindow"] === undefined ? false : this._tdl["Canvas"]["isUtilityWindow"];

        this._initialMode = options["mode"];
        this._utilityType = options["utilityType"];
        this._utilityOptions = options["utilityOptions"];

        this._tdlFileName = options["tdlFileName"];
        this._baseFolder = options["baseFolder"];
        this._macros = structuredClone(options["macros"]);
        this.updateHash();

        // for a regular display window, editable means it can be switched to Editing mode, and in operating mode, it only has 
        // "Save As" choice. 
        // for a Utility window, it can never go to Editing mode, in operating mode, editable means some Utility windows have
        // "Save" option because they contain runtime data
        this._editable = options["editable"];
        // mode bit "editing" overrides the "editable" bit
        if (options["mode"] === "editing") {
            this._editable = true;
        }

        this._displayWindowLifeCycleManager = new DisplayWindowLifeCycleManager(this);
        this.hiddenWindow = options["hide"];
        this._displayWindowAttachedScript = new DisplayWindowAttachedScript(this);
        this._displayWindowChannel = new DisplayWindowChannel(this);
        this._displayWindowEmbeddedDisplay = new DisplayWindowEmbeddedDisplay(this);
        this._displayWindowFile = new DisplayWindowFile(this);
        this._displayWindowFileBrowser = new DisplayWindowFileBrowser(this);
        this._displayWindowIpc = new DisplayWindowIpc(this);
        this._displayWindowChannelsManager = new DisplayWindowChannelsManager(this);
        this._displayWindowTerminal = new DisplayWindowTerminal(this);
        this._displayWindowTextEditor = new DisplayWindowTextEditor(this);
        this._displayWindowUtilities = new DisplayWindowUtilities(this);
        this._id = id;
        if (options["utilityType"] !== undefined) {
            // a utility window has no file to reload
            this.setReloadable(false);
        }
    }

    // --------------------- options ------------------

    getInitialMode = () => {
        return this._initialMode;
    };

    setInitialMode = (newMode: "operating" | "editing") => {
        this._initialMode = newMode;
    }

    getUtilityType = () => {
        return this._utilityType;
    };

    setUtilityType = (newType: string | undefined) => {
        this._utilityType = newType;
    };

    getUtilityOptions = () => {
        return this._utilityOptions;
    };

    setUtilityOptions = (newOptions: Record<string, any> | undefined) => {
        this._utilityOptions = newOptions;
    };

    // --------------------- attached script ----------

    terminateWebSocketClientThread = () => {
        this.getDisplayWindowAttachedScript().terminateWebSocketClientThread();
    };

    // --------------------- context menu --------------

    showContextMenu = (mode: string, widgetKeys: string[], options: Record<string, any>) => {
        this.getDisplayWindowUtilities().showContextMenu(mode, widgetKeys, options);
    };

    showContextMenuSidebar = (options: Record<string, any>) => {
        this.getDisplayWindowUtilities().showContextMenuSidebar(options);
    };

    // --------------------- utilities ----------------

    printToPdf = async () => {
        await this.getDisplayWindowUtilities().printToPdf();
    };

    showInputBox = (info: IpcMainProcToDispWin["dialog-show-input-box"]["info"]): void => {
        this.getDisplayWindowUtilities().showInputBox(info);
    };

    showError = (humanReadableMessages: string[], rawMessages: string[] = []): void => {
        this.getDisplayWindowUtilities().showError(humanReadableMessages, rawMessages);
    };

    showInfo = (humanReadableMessages: string[]): void => {
        this.getDisplayWindowUtilities().showInfo(humanReadableMessages);
    };

    takeScreenshot = () => {
        this.getDisplayWindowUtilities().takeScreenshot();
    };

    takeScreenshotToFolder = () => {
        this.getDisplayWindowUtilities().takeScreenshotToFolder();
    };

    takeScreenshotToClipboard = () => {
        this.getDisplayWindowUtilities().takeScreenshotToClipboard();
    };

    takeThumbnail = async (windowName: string | undefined = undefined, tdlFileName: string | undefined = undefined) => {
        await this.getDisplayWindowUtilities().takeThumbnail(windowName, tdlFileName);
    };

    startThumbnailInterval = () => {
        this.getDisplayWindowUtilities().startThumbnailInterval();
    };

    print = () => {
        this.getDisplayWindowUtilities().print();
    };

    showAboutTdm = () => {
        this.getDisplayWindowUtilities().showAboutTdm();
    };

    getZoomFactor = (): number => {
        return this.getDisplayWindowUtilities().getZoomFactor();
    };

    setZoomFactor = (level: number) => {
        this.getDisplayWindowUtilities().setZoomFactor(level);
    };

    startRecordVideo = () => {
        this.getDisplayWindowUtilities().startRecordVideo();
    };

    getProcessInfo = async (withThumbnail: boolean, pid: number, usage: type_processUsage) => {
        return await this.getDisplayWindowUtilities().getProcessInfo(withThumbnail, pid, usage);
    };

    // ---------------------- IPC ----------------------

    /**
     * Send a message to the page of this window.
     */
    sendFromMainProcess = <T extends keyof IpcMainProcToDispWin>(channel: T, arg: IpcMainProcToDispWin[T]): void => {
        this.getDisplayWindowIpc().sendFromMainProcess(channel, arg);
    };

    // --------------------- window lifecycle ---------

    createBrowserWindow = async (options: any = undefined) => {
        await this.getDisplayWindowLifeCycleManager().createBrowserWindow(options);
    };

    createWebBrowserWindow = async (url: string) => {
        await this.getDisplayWindowLifeCycleManager().createWebBrowserWindow(url);
    };

    // --------------------- window visibility --------

    /**
     * Bring up to front
     */
    show = () => {
        this.getDisplayWindowLifeCycleManager().show();
    };

    focus = () => {
        this.getDisplayWindowLifeCycleManager().focus();
    };

    close = () => {
        this.getDisplayWindowLifeCycleManager().close();
    };

    // --------------------- display data --------------

    getTdl = (): Record<string, any> => {
        return this._tdl;
    };

    setTdl = (newTdl: Record<string, any>) => {
        this._tdl = newTdl;
    };

    getTdlFileName = () => {
        return this._tdlFileName;
    };

    /**
     * set tdl file name, and update hash
     */
    setTdlFileName = (newFileName: string) => {
        this._tdlFileName = newFileName;
        this.updateHash();
    };

    setBaseFolder = (newFolder: string | undefined) => {
        this._baseFolder = newFolder;
    };

    /**
     * The folder where this display looks for files with a relative name.
     *
     * @returns undefined if the display has never been in a file
     */
    getTdlFolder = (): string | undefined => {
        return this._tdlFileName === "" ? this._baseFolder : path.dirname(this._tdlFileName);
    };

    getMacros = () => {
        return this._macros;
    };

    /**
     * set new macros (hard copy), and update hash.
     */
    setMacros = (newMacros: type_macros_tdl) => {
        this._macros = structuredClone(newMacros);
        this.updateHash();
    };

    getId = () => {
        return this._id;
    };

    getWindowName = () => {
        return this._windowName;
    };

    setWindowName = (newName: string) => {
        this._windowName = newName;
    };

    // --------------------- browser state ------------

    getBrowserWindow = () => {
        return this.getDisplayWindowLifeCycleManager().getBrowserWindow();
    };

    /**
     * This window is hidden. It is changed to false by this.show()
     */
    get hiddenWindow(): boolean {
        return this.getDisplayWindowLifeCycleManager().isHiddenWindow();
    }

    set hiddenWindow(newHiddenWindow: boolean) {
        this.getDisplayWindowLifeCycleManager().setHiddenWindow(newHiddenWindow);
    }

    getWebContents = () => {
        const browserWindow = this.getBrowserWindow();
        if (browserWindow !== undefined) {
            return browserWindow.webContents;
        } else {
            return undefined;
        }
    };

    // --------------------- state flags --------------

    isEditable = () => {
        return this._editable;
    };

    isReloadable = () => {
        return this._reloadable;
    };

    setEditable = (editable: boolean) => {
        this._editable = editable;
    };

    setReloadable = (reloadable: boolean) => {
        this._reloadable = reloadable;
    };

    isModified = () => {
        return this._modified;
    };

    setModified = (newStatus: boolean) => {
        if (newStatus && !this._modified) {
            this._changesId++;
        }
        this._modified = newStatus;
    };

    /** It changes when the display has other changes than before, because it was saved or replaced in the meantime. */
    getChangesId = () => {
        return this._changesId;
    };

    isUtilityWindow = () => {
        return this._isUtilityWindow;
    };

    setIsUtilityWindow = (newValue: boolean) => {
        this._isUtilityWindow = newValue;
    };

    // --------------------- managers ------------------

    getWindowAgentsManager = () => {
        return this._windowAgentsManager;
    };

    getDisplayWindowFile = () => {
        return this._displayWindowFile;
    };

    getDisplayWindowFileBrowser = () => {
        return this._displayWindowFileBrowser;
    };

    getDisplayWindowIpc = () => {
        return this._displayWindowIpc;
    };

    getDisplayWindowChannelsManager = () => {
        return this._displayWindowChannelsManager;
    };

    getDisplayWindowAttachedScript = () => {
        return this._displayWindowAttachedScript;
    };

    getDisplayWindowChannel = () => {
        return this._displayWindowChannel;
    };

    getDisplayWindowEmbeddedDisplay = () => {
        return this._displayWindowEmbeddedDisplay;
    };

    getDisplayWindowLifeCycleManager = () => {
        return this._displayWindowLifeCycleManager;
    };

    getDisplayWindowTerminal = () => {
        return this._displayWindowTerminal;
    };

    getDisplayWindowTextEditor = () => {
        return this._displayWindowTextEditor;
    };

    getDisplayWindowUtilities = () => {
        return this._displayWindowUtilities;
    };

    // --------------------- hash ----------------------

    updateHash = () => {
        this.setHash(DisplayWindowUtilities.calcHash(this._tdlFileName, this._macros));
    };

    setHash = (newHash: string) => {
        this._hash = newHash;
    };

    getHash = () => {
        return this._hash;
    };
}
