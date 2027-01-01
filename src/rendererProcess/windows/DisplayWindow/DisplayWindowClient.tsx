import { getParentFolder } from "../../../common/filePath";
import ReactDOM from "react-dom/client";
import { g_widgets1, getBasePath } from "../../../rendererProcess/global/GlobalVariables";
import { Canvas } from "../../../rendererProcess/helperWidgets/Canvas/Canvas";
import { IpcManagerOnDisplayWindow } from "./IpcManagerOnDisplayWindow";
import { FileDragAndDrop } from "./FileDragAndDrop";
import { FontsData } from "../../../rendererProcess/global/FontsData";
import { Keyboard } from "../../../rendererProcess/keyboard_mouse/Keyboard";
import { Mouse } from "../../../rendererProcess/keyboard_mouse/Mouse";
import { ActionHistory } from "../../../rendererProcess/history/ActionHistory";
import { VideoRecorder } from "../../../rendererProcess/helperWidgets/VideoRecorder/VideoRecorder";
import { Log, type_log_levels } from "../../../common/Log";
import { ContextMenu } from "./ContextMenu";
import { PromptOnDisplayWindow } from "../../../rendererProcess/helperWidgets/Prompt/PromptOnDisplayWindow";

// this path is the path inside src/when webpack transpiles this tsx file
// so we cannot use "../../../webpack/resources/...", but using the path in `src/`
import '../../../common/resources/css/katex.min.css'

import { lazyDomToImage } from "../../lazy/lazyLibraries";
import { ChannelNameHint } from "../../../rendererProcess/helperWidgets/ChannelNameHint/ChannelNameHint";
import { SymbolGallery } from "../../helperWidgets/SymbolGallery/SymbolGallery";
import { DisplayWindowFile } from "./DisplayWindowFile";
import { DisplayWindowEvent } from "./DisplayWindowEvent";
import { TextEditor } from "../../widgets/TextEditor/TextEditor";
import { type_MainProcessMode } from "../../../common/types/type_widget_tdl";

/**
 * . <br>
 * └── DisplayWindowClient <br>
 *     ├── IpcManagerOnDisplayWindow <br>
 *     ├── Root <br>
 *     │   └── WidgetsManager (g_widgets1) <br>
 *     │       └── Widget <br>
 *     │           └── WidgetSidebar <br>
 *     └── window title <br>
 *
 * The DisplayWindowClient corresponds to the renderer window. <br>
 *
 * The IpcManager is responsible for receiving the messages from main process, i.e. IpcManagerOnMainProcess. <br>
 *
 * Each Root has a lifecycle of the tdl file. If the tdl file is loaded/reloaded, the Root object must
 * be created/re-created. The WidgetsManager holds all the widgets. Each Widget has a widget body and
 * a sidebar.
 */
export class DisplayWindowClient {
    private _windowId: string = "";
    private _processId: string = "";
    private _hostname: string = "127.0.0.1";
    // full path of the tdl file
    private _tdlFileName: string = "";
    // folder for relative file names if the display is not saved yet, e.g. a duplicated display
    private _baseFolder: string | undefined = undefined;
    private _windowTitleType: "file-name" | "window-name" | "uuid";
    private _profileContents: Record<string, any> = {};
    // undefined until canUseWebGl() is called for the first time
    private _webGlSupported: boolean | undefined = undefined;

    private _root: ReactDOM.Root;
    private _ipcManager: IpcManagerOnDisplayWindow;
    private _keyboard: Keyboard;
    private _actionHistory: ActionHistory;
    private _videoRecorder: VideoRecorder;
    private _contextMenu: ContextMenu;
    private _prompt: PromptOnDisplayWindow;
    private _symbolGallery: SymbolGallery;
    private _channelNameHint: ChannelNameHint;
    private _displayWindowFile: DisplayWindowFile;

    constructor(displayWindowId: string, ipcServerPort: number | undefined, hostname: string | undefined = undefined) {
        // set log level
        Log.setLogLevel(type_log_levels.info);
        Mouse.disableImageAndTextDragging();
        Mouse.sendMissingMouseOut();
        Mouse.followLeftButton();

        Log.debug("Start to create DisplayWindowClient object");
        this._loadCustomFonts();
        // do it first
        this.setWindowId(displayWindowId);

        // in web mode, the server does not provide the ipcServerPort, the websocket server
        // uses the https port (default 443)
        if (this.getMainProcessMode() === "web") {
            // websocket port is same as http port
            const httpPort = parseInt(window.location.port);
            ipcServerPort = httpPort;
        } else {
            // in desktop mode, there must be an ipcServerPort
            if (ipcServerPort === -1 || ipcServerPort === undefined || isNaN(ipcServerPort)) {
                throw new Error(`Failed to obatain the ipcServerPort, ${ipcServerPort}`);
            }
        }

        this._ipcManager = new IpcManagerOnDisplayWindow(this, ipcServerPort);
        this._ipcManager.connectIpcServer();

        this._root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
        this._windowTitleType = "window-name";
        this._keyboard = new Keyboard(this);
        this._actionHistory = new ActionHistory(this);
        this._videoRecorder = new VideoRecorder(this);

        this._contextMenu = new ContextMenu(this);

        this.getIpcManager().startToListen();
        new FileDragAndDrop(this).startToListen();
        this.getKeyboard().startToListen();

        this._prompt = new PromptOnDisplayWindow();
        this._symbolGallery = new SymbolGallery(this);
        this._channelNameHint = new ChannelNameHint();

        if (hostname === undefined) {
            this._hostname = "127.0.0.1";
        } else {
            this._hostname = hostname;
        }

        // if there is a `nav` parameter, remove it, it is for preventing refresh/back/forward
        const url = new URL(window.location.href);
        url.searchParams.delete("nav");
        history.replaceState(null, "", url.toString());

        this._displayWindowFile = new DisplayWindowFile(this);
        new DisplayWindowEvent(this).startToListenMouseEvents();
        if (this.getMainProcessMode() === "web") {
            window.addEventListener("beforeunload", this.askBeforeLeaving);
        }

        Log.debug("Finished creating DisplayWindowClient object");
    }

    // -------------------------- custom fonts --------------------------

    private _loadCustomFonts = () => {
        for (let font of Object.values(FontsData.g_fonts)) {
            for (let fontFace of Object.values(font)) {
                fontFace.load().then(() => {
                    document.fonts.add(fontFace);
                }).catch((reason: any) => {
                    Log.error(reason)
                });
            }
        }
    };

    // ----------------------------- window -----------------------------

    moveWindow = (dx: number, dy: number) => {
        this.getIpcManager().sendFromRendererProcess("move-window", {
            displayWindowId: this.getWindowId(),
            dx: dx,
            dy: dy,
        })
    }

    /**
     * Window title is stored in Canvas <br>
     * 
     * Priority: current window title type > window-name > file-name > uuid
     */
    updateWindowTitle = () => {
        let hostname = this.getHostname();
        if (hostname === "127.0.0.1") {
            hostname = "";
        } else {
            hostname = `${hostname}:`;
        }

        const canvas = g_widgets1.getWidget2("Canvas") as Canvas;
        if (canvas === undefined) {
            return;
        }
        const windowName = canvas.getWindowName();
        const windowTitleType = this.getWindowTitleType();
        const textModified = this.getDisplayWindowFile().getModifiedTextEditors().length > 0;
        const displayModified = this.getActionHistory().getModified();
        const mark = displayModified || textModified ? " [Modified]" : "";
        let titleContents = "";

        if (windowTitleType === "window-name") {
            if (windowName === "") {
                titleContents = `[Empty window name]${mark}`
            } else {
                // The Text Editor includes the mark in its own window name.
                titleContents = this.getIsUtilityWindow() && textModified ? windowName : `${windowName}${mark}`;
            }
            // replace with macros
            const canvas = g_widgets1.getWidget2("Canvas");
            if (canvas instanceof Canvas) {
                const macros = canvas.getAllMacros();
                titleContents = macros.apply(titleContents);
            }
        } else if (windowTitleType === "file-name") {
            const editor = this.getIsUtilityWindow() ? [...g_widgets1.getWidgets2().values()].find(widget => widget instanceof TextEditor) : undefined;
            const fileName = editor?.getFileName() ?? this.getTdlFileName();
            titleContents = `${fileName || "[Empty file name]"}${mark}`;
        } else if (windowTitleType === "uuid") {
            titleContents = `${this.getWindowId()}${mark}`;
        } else {
            Log.error("Winow title type cannot be", windowTitleType);
        }

        titleContents = `${hostname}${titleContents}`

        // in web mode the main process only wants to know whether something is modified
        this.getIpcManager().sendFromRendererProcess("set-window-title",
            {
                windowId: this.getWindowId(),
                newTitle: titleContents,
                // When TDM quits, the main process discards the windows that it knows to be modified, after one question for
                // all of them. The window of a Text Editor asks by itself, and offers to save the text.
                modified: displayModified || !this.getIsUtilityWindow() ? mark : ""
            }
        );
        if (this.getMainProcessMode() !== "desktop") {
            document.title = titleContents;
        }

        // update url by adding file name in browser address bar
        if (this.getMainProcessMode() === "web") {
            const httpScheme = window.location.protocol;
            const webPath = this.getWebPath();
            const newUrl = `${httpScheme}//${webPath}/DisplayWindow.html?displayWindowId=${this.getWindowId()}&file=${encodeURIComponent(this.getTdlFileName())}`;
            window.history.replaceState({}, '', newUrl);
        }
    };

    /**
     * file-name --> uuid --> window-name
     */
    toggleWindowTitle = () => {
        const canvas = g_widgets1.getWidget2("Canvas") as Canvas;
        if (canvas === undefined) {
            return;
        }

        if (this.getWindowTitleType() === "file-name") {
            this.setWindowTitleType("uuid");
        } else if (this.getWindowTitleType() === "uuid") {
            this.setWindowTitleType("window-name");
        } else if (this.getWindowTitleType() === "window-name") {
            this.setWindowTitleType("file-name");
        } else {
            this.setWindowTitleType("uuid");
        }
        this.updateWindowTitle();
    };

    /**
     * In web mode there is no message when a page is reloaded or closed, but the web browser asks the user, with its own
     * words, if the page wants it. In desktop mode see DisplayWindowLifeCycleManager.
     */
    private askBeforeLeaving = (event: BeforeUnloadEvent) => {
        if (this.getDisplayWindowFile().hasUnsavedChanges()) {
            event.preventDefault();
            // for older browsers
            event.returnValue = true;
        }
    };

    getWindowTitleType = (): "file-name" | "window-name" | "uuid" => {
        return this._windowTitleType;
    };
    setWindowTitleType = (newType: "file-name" | "window-name" | "uuid") => {
        this._windowTitleType = newType;
    };

    getIsUtilityWindow = () => {
        if (g_widgets1 === undefined) {
            return false;
        }
        const canvas = g_widgets1.getWidget("Canvas");
        if (!(canvas instanceof Canvas)) {
            return false;
        }
        return canvas.isUtilityWindow();
    }

    /**
     * Print from renderer process or web browser
     */
    print = () => {
        window.print();
    }

    takeScreenshot = async () => {
        if (this.getMainProcessMode() !== "web") {
            return;
        }
        try {
            const blob = await lazyDomToImage().toBlob(document.body);
            if (blob !== null) {
                try {
                    await navigator.clipboard.write([
                        new ClipboardItem({
                            'image/png': blob
                        })
                    ]);
                } catch (err) {
                    Log.error('Error copying to clipboard:', err);
                }
            }
        } catch (err) {
            Log.error('Error capturing screenshot:', err);
        }
    }

    /**
     * Callback when we click right button. Show context menu. <br>
     *
     * It sends the necessary info, including renderer window status, window ID and right click location to main
     * process. The main process handles the rest. <br>
     *
     * The click could be on either one or more widget or Canvas.
     * The display window status could be in editing mode or operating mode.
     *
     * @param {string} widgetKey The widget key where the right click occurs.
     */
    showContextMenu = (widgetKey: string, [x, y]: [number, number], options: Record<string, any> = {}) => {
        if (g_widgets1 !== undefined) {
            this.getContextMenu().setContextMenuCursorPosition(x, y);
        }
        this.getContextMenu().show(widgetKey, [x, y], options);
    };

    // ---------------------------- profile ----------------------------

    setProfileContents = (newContents: Record<string, any>) => {
        this._profileContents = newContents;
    }

    getProfileCategory = (categoryName: string) => {
        return this._profileContents[categoryName];
    };

    getProfileEntry = (categoryName: string, entryName: string) => {
        const category = this.getProfileCategory(categoryName);
        if (category !== undefined) {
            const entry = category[entryName];
            if (entry !== undefined) {
                return entry["value"];
            }
        }
        return undefined;
    };

    allowPut = () => {
        const disablePut = this.getProfileEntry("EPICS Custom Environment", "Disable PUT");
        if (`${disablePut}`.trim().toLowerCase() === "yes") {
            return false;
        } else {
            return true;
        }
    }

    generateChannelLookupQuery = (channelNamesStr: string) => {
        const channelFinderAddress = this.getProfileEntry("EPICS Custom Environment", "Channel Lookup Server Address");
        if (channelFinderAddress !== undefined && channelFinderAddress.trim() !== "") {
            const channelNames = channelNamesStr.split(" ");
            const channelNamesObj: Record<string, string> = {};
            for (let ii = 0; ii < channelNames.length; ii++) {
                const channelName = channelNames[ii];
                if (channelName.trim() !== "") {
                    channelNamesObj[`keyword${ii + 1}`] = channelName.trim();
                }
            }
            if (Object.keys(channelNamesObj).length > 0) {
                const params = new URLSearchParams(channelNamesObj);
                return `${channelFinderAddress}/search?${params}`;
            }
        }
        return "";
    }

    // -------------------------- environment --------------------------

    getMainProcessMode = (): type_MainProcessMode => {
        const userAgent = navigator.userAgent.toLowerCase();
        // a window of TDM can also show a page of a TDM web server, only these pages have a token
        if (userAgent.indexOf(' electron/') > -1 && (window as any).pageToken === undefined) {
            return "desktop"
        } else {
            return "web"
        }
    }

    getOsType = () => {
        const platform = navigator.platform.toLowerCase();
        // keep the same as os.platform()
        if (platform.includes('win')) return 'win32';
        if (platform.includes('mac')) return 'darwin';
        if (platform.includes('linux')) return 'linux';
        return "unknown";
    }

    getHostname = () => {
        return this._hostname;
    }

    /**
     * The address of TDM in web mode without the scheme, for example abc.com/def
     */
    getWebPath = () => {
        const basePath = getBasePath();
        return `${window.location.host}${basePath}`;
    }

    canUseWebGl = (): boolean => {
        if (this._webGlSupported === undefined) {
            const context = document.createElement('canvas').getContext('webgl');
            this._webGlSupported = context !== null;
            // a page can hold only a limited number of contexts, leave them to the plots
            context?.getExtension('WEBGL_lose_context')?.loseContext();
        }
        return this._webGlSupported;
    }

    // ------------------------ file and folder ------------------------

    getTdlFileName = () => {
        return this._tdlFileName;
    };

    setTdlFileName = (newName: string) => {
        this._tdlFileName = newName;
    };

    setBaseFolder = (newFolder: string | undefined) => {
        this._baseFolder = newFolder;
    };

    /**
     * The folder for files with a relative name: embedded displays, linked displays, scripts and pictures
     */
    getTdlFolder = (): string => {
        return this._tdlFileName === "" ? this._baseFolder ?? "." : getParentFolder(this._tdlFileName);
    };

    // ---------------------- getters and setters ----------------------

    getWindowId = () => {
        return this._windowId;
    };

    /**
     * Set _windowId (e.g. "1-22") and processId (e.g. 1). The processId is contained in window ID
     */
    setWindowId = (newId: string) => {
        this._windowId = newId;
        // process ID, part of display window
        const newIdArray = newId.split("-");
        if (newIdArray.length === 2) {
            if (this.getProcessId() === "") {
                this.setProcessId(newIdArray[0]);
            }
        }
    };

    getProcessId = () => {
        return this._processId;
    };
    setProcessId = (newId: string) => {
        this._processId = newId;
    };

    getRoot = () => {
        return this._root;
    };

    getIpcManager = () => {
        return this._ipcManager;
    };

    getKeyboard = () => {
        return this._keyboard;
    };

    getActionHistory = () => {
        return this._actionHistory;
    };

    getVideoRecorder = () => {
        return this._videoRecorder;
    };

    getContextMenu = () => {
        return this._contextMenu;
    }

    getPrompt = () => {
        return this._prompt;
    }

    getSymbolGallery = () => {
        return this._symbolGallery;
    }

    getChannelNameHint = () => {
        return this._channelNameHint;
    }

    getDisplayWindowFile = () => {
        return this._displayWindowFile;
    }
}

(window as any).DisplayWindowClientClass = DisplayWindowClient;
