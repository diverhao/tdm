import { BrowserWindow, Menu, MenuItem, app } from "electron";
import * as path from "path";
import { pathToFileURL } from "url";
import { WebSocket } from "ws";
import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import { DisplayWindowAgent } from "./DisplayWindowAgent";
import type { type_saveFileResult } from "./DisplayWindowFile";
import { Log } from "../../../common/Log";
import { type_tdl } from "../../../common/GlobalVariables";
import { hideOraclePassword } from "../../profile/hideOraclePassword";
import { withTimeLimit } from "../../global/withTimeLimit";
import { askToDiscardChanges } from "../askToDiscardChanges";
import { getWebPreferences, getWindowIcon } from "../windowOptions";
import { createWebPageWindow } from "./createWebPageWindow";

/**
 *  - open: normal state
 *  - asking: the user is being asked whether to save the changes, the window must stay
 *  - closing: the question is answered, or there is nothing to ask, the window may go
 */
type type_closeState = "open" | "asking" | "closing";

type type_renderedTdl = { windowName: string, tdlFileName: string };

/** A page that does not run any code for this long [ms] is hanging. */
const pageResponseTimeout = 5 * 1000;

/**
 * Creates, shows and closes the window of one display.
 *
 * How a display window is closed:
 *
 *  [close button, Cmd+W, "close-window" event, MainProcess.quit()]
 *                 |
 *                 v
 *  [BrowserWindow emits "close"] -- nothing can be lost: hidden window, crashed page,
 *                 |                 no display rendered yet, state "closing" --> [window closes]
 *                 v
 *  [state "asking", further "close" events are ignored]
 *        |                                    |
 *        | the page is alive                  | the page hangs or has lost its connection
 *        v                                    v
 *  [send "window-will-be-closed"]       [native message box, only if there may be changes]
 *        |                                    |
 *        v                                    |
 *  [the page shows Save / Don't Save /        |
 *   Cancel, only if there are changes]        |
 *        |                                    |
 *        v                                    v
 *  [Save: state "closing" if the file is saved, "open" if not]
 *  [Don't Save, or no question: state "closing"]
 *  [Cancel: state "open"]
 */
export class DisplayWindowLifeCycleManager {

    private readonly _displayWindowAgent: DisplayWindowAgent;
    private _browserWindow: BrowserWindow | undefined;
    private _hiddenWindow = false;

    private _closeState: type_closeState = "open";
    // the connection of the page that is asking the user, undefined if the page is not asking
    private _askedClient: WebSocket | undefined = undefined;
    private _isNativeQuestionOpen = false;
    // Electron noticed that the page does not react to the user
    private _unresponsive = false;
    private _closed = false;

    /**
     * One-shot resolver for the promise that blocks window startup until the
     * renderer connects to the main-process WebSocket IPC channel.
     */
    private _websocketIpcConnectedResolve: ((value?: unknown) => void) | undefined = undefined;

    websocketIpcConnectedPromise: Promise<unknown> | undefined = undefined;

    // createBrowserWindow() sends the first TDL, as soon as the page is loaded and connected
    private _isPageLoading = false;

    /**
     * Number of the latest TDL sent to the page. The page returns it when the TDL is rendered.
     */
    private _tdlUpdateId = 0;
    // settles the update that is being rendered, with undefined if it never will be
    private _newTdlRenderedResolve: ((data: type_renderedTdl | undefined) => void) | undefined = undefined;
    private _hasRenderedTdl = false;

    /**
     * Settles when the display is on the screen for the first time, or when the window was closed before that.
     */
    readonly shownPromise: Promise<void>;
    private _shownResolve: () => void = () => { };

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
        this.shownPromise = new Promise((resolve) => {
            this._shownResolve = resolve;
        });
    }

    // --------------------- window creation ---------------------

    createBrowserWindow = async (options: any = {}, webRootRequest: boolean = false) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        // the Promise must be created as early as possible to prevent a race condition
        // ideally the workflow is
        //  (1) electron API create BrowserWindow
        //  (2) wait for the URL to be loaded
        //  (3) wait for the WebSocket connection established (IpcManagerOnMainProcess.handleWebsocketIpcConnectedOnDisplayWindow)
        //  (4) send basic info to display window (non-blocking)
        //  (5) send TDL to display window
        //  (6) wait for the new TDL rendered
        // However, step (3) may occur earlier than step (2). If the Promise was created between them, it
        // might never be resolved, because the websocket is already connected.
        this.websocketIpcConnectedPromise = new Promise((resolve) => {
            this.setWebsocketIpcConnectedResolve(resolve);
        });
        this._isPageLoading = true;

        const mainProcessMode = displayWindowAgent.getWindowAgentsManager().getMainProcess().getMainProcessMode();
        if (mainProcessMode === "desktop") {
            await this.createBrowserWindowInDesktopMode(options);
        } else if (mainProcessMode === "web") {
            // the page may never connect
            displayWindowAgent.getWindowAgentsManager().getMainProcess().getIpcManager().handleDisplayCreated(displayWindowAgent.getId());
            // the page that asks for the web root shows this display itself, see WebServer.ts
            if (!webRootRequest) {
                this.createBrowserWindowInWebMode(options);
            }
        } else {
            // should not happen
            return;
        }

        // wait for IPC websocket connected, then send the basic info and tdl
        await this.websocketIpcConnectedPromise;
        this.setWebsocketIpcConnectedResolve(undefined);
        this._isPageLoading = false;
        if (this._closed) {
            return;
        }

        this.sendBasicDisplayWindowInfo();

        await this.updateTdl();
    };

    private createBrowserWindowInDesktopMode = async (options: any = {}) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        let title = displayWindowAgent.getTdl().Canvas?.windowName;
        // the file may be written by hand
        if (typeof title !== "string" || title.trim() === "") {
            if (displayWindowAgent.getTdlFileName().trim() !== "") {
                title = displayWindowAgent.getTdlFileName();
            } else {
                title = displayWindowAgent.getId();
            }
        }

        let modal = false;

        let parent: undefined | BrowserWindow = undefined;
        const utilityOptions = options["utilityOptions"];
        const utilityType = options["utilityType"];
        if (utilityOptions !== undefined && utilityType === "FileBrowser") {
            if (utilityOptions["parentDisplayWindowId"] !== undefined) {
                const parentDisplayWindowAgent = displayWindowAgent.getWindowAgentsManager().getAgent(utilityOptions["parentDisplayWindowId"]);
                if (parentDisplayWindowAgent instanceof DisplayWindowAgent) {
                    parent = parentDisplayWindowAgent.getBrowserWindow();
                    modal = true;
                }
            }
        }

        const windowOptions: Electron.BrowserWindowConstructorOptions = {
            width: 800,
            height: 500,
            backgroundColor: `rgb(255, 255, 255)`,
            title: `${title}`,
            resizable: true,
            autoHideMenuBar: true,
            minWidth: 100,
            minHeight: 100,
            modal: modal,
            parent: parent,
            show: !this.isHiddenWindow(),
            icon: getWindowIcon(),
            frame: true,
            webPreferences: getWebPreferences(path.join(__dirname, "preload.js")),
        };
        if (!this.isHiddenWindow()) {
            this.bringAppToFront();
        }
        const window = new BrowserWindow(windowOptions);
        this.setBrowserWindow(window);
        window.webContents.setWindowOpenHandler(({ url }: any) => {
            Log.debug(`open new window ${url}`);
            return { action: "allow" };
        });

        window.on("closed", this.handleWindowClosed);
        window.on("close", this.handleWindowClose);
        window.on("unresponsive", () => {
            Log.error(`Display window ${displayWindowAgent.getId()} does not respond, file ${displayWindowAgent.getTdlFileName()}`);
            this._unresponsive = true;
        });
        window.on("responsive", () => {
            this._unresponsive = false;
        });
        window.webContents.on("render-process-gone", this.handleRenderProcessGone);

        window.webContents.on("context-menu", (_: any, props: any) => {
            const menu = new Menu();
            if (props.isEditable) {
                menu.append(new MenuItem({ label: "Cut", role: "cut" }));
                menu.append(new MenuItem({ label: "Copy", role: "copy" }));
                menu.append(new MenuItem({ label: "Paste", role: "paste" }));
                menu.popup();
            }
        });
        window.once("ready-to-show", () => {
            window.webContents.setZoomFactor(1);
        });

        const ipcServerPort = displayWindowAgent.getWindowAgentsManager().getMainProcess().getIpcManager().getPort();
        const hostname = "127.0.0.1";

        try {
            const url = pathToFileURL(path.join(__dirname, "DisplayWindow.html"));
            url.searchParams.set("ipcServerPort", `${ipcServerPort}`);
            url.searchParams.set("displayWindowId", displayWindowAgent.getId());
            url.searchParams.set("hostname", hostname);
            await window.loadURL(url.href);
        } catch (e) {
            // a window that is closed while it is loading reports an error, too
            if (this._closeState !== "closing") {
                Log.error(e);
                this.discardHiddenWindow(`${e}`);
            }
        }
    };

    /**
     * The page of this window cannot be loaded. Nobody can close a hidden window, and it may already have got the display
     * of a user.
     */
    private discardHiddenWindow = (reason: string) => {
        if (!this.isHiddenWindow()) {
            return;
        }
        const displayWindowAgent = this.getDisplayWindowAgent();
        const windowAgentsManager = displayWindowAgent.getWindowAgentsManager();
        if (windowAgentsManager.isRegularWindow(displayWindowAgent)) {
            windowAgentsManager.getMainWindowAgent()?.showError([`Failed to open file ${displayWindowAgent.getTdlFileName()}`], [reason]);
        }
        this.destroyBrowserWindow();
    }

    private createBrowserWindowInWebMode = async (options: any = {}) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        if (options["windowId"] !== undefined) {
            const initiatedByWindowAgent = displayWindowAgent.getWindowAgentsManager().getAgent(options["windowId"]);
            if (initiatedByWindowAgent instanceof DisplayWindowAgent) {
                initiatedByWindowAgent.sendFromMainProcess("open-display-window-in-web-browser", {
                    displayWindowId: displayWindowAgent.getId(),
                });
            }
        }
    };

    private sendBasicDisplayWindowInfo = () => {
        const mainProcess = this.getDisplayWindowAgent().getWindowAgentsManager().getMainProcess();
        const displayWindowAgent = this.getDisplayWindowAgent();

        const selectedProfile = mainProcess.getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("Profile not selected!");
            return undefined;
        }

        // in web mode the page runs in the browser of any visitor
        const contents = selectedProfile.getContents();
        displayWindowAgent.sendFromMainProcess("selected-profile-contents",
            {
                contents: mainProcess.getMainProcessMode() === "web" ? hideOraclePassword(contents) : contents
            }
        );
    }

    /**
     * Show a web page in this window. It has nothing to do with the web mode.
     */
    createWebBrowserWindow = async (url: string) => {
        const window = createWebPageWindow();
        this.setBrowserWindow(window);

        // the page may fail to load, or the window may be closed before it is loaded
        window.on("closed", this.handleWindowClosed);

        try {
            await window.loadURL(url);
        } catch (e) {
            // the window shows the error page of Chromium
            Log.error(`Failed to load web page ${url}`, e);
        }
    };

    // ------------------ display in the window ------------------

    /**
     * Send the TDL of the display window agent to the page, and show the window when it is rendered.
     *
     * Only the latest TDL counts: a TDL that is still being rendered is replaced.
     *
     * @returns true if this TDL is rendered, false if it was replaced or the window was closed
     */
    updateTdl = async (): Promise<boolean> => {
        if (this._closed || this._isPageLoading) {
            // createBrowserWindow() sends the TDL that is the latest when the page is loaded
            return false;
        }

        this._tdlUpdateId++;
        const updateId = this._tdlUpdateId;
        this._newTdlRenderedResolve?.(undefined);
        const rendered = new Promise<type_renderedTdl | undefined>((resolve) => {
            this._newTdlRenderedResolve = resolve;
        });
        this.sendNewTdl();

        // wait for new-tdl-rendered, it means the GUI is done
        const result = await rendered;
        if (result === undefined) {
            return false;
        }
        this.setupWindowAfterTdlRendered(result, updateId);
        return true;
    }

    private sendNewTdl = () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const tdl = displayWindowAgent.getTdl() as type_tdl;
        const tdlFileName = displayWindowAgent.getTdlFileName();
        const mode = displayWindowAgent.getInitialMode();
        const editable = displayWindowAgent.isEditable();
        const macros = displayWindowAgent.getMacros();
        const utilityType = displayWindowAgent.getUtilityType();
        const utilityOptions = displayWindowAgent.getUtilityOptions();

        displayWindowAgent.sendFromMainProcess("new-tdl", {
            newTdl: tdl,
            tdlFileName: tdlFileName,
            baseFolder: displayWindowAgent.getTdlFolder(),
            initialModeStr: mode,
            editable: editable,
            externalMacros: macros,
            utilityType: utilityType as any,
            utilityOptions: utilityOptions === undefined ? {} : utilityOptions,
            updateId: this._tdlUpdateId,
            isPreloadedWindow: displayWindowAgent === displayWindowAgent.getWindowAgentsManager().preloadedDisplayWindowAgent,
        });
    }

    /**
     * The page has rendered a TDL. Replies to an older TDL are ignored.
     *
     * The page also reports the TDL after undo and redo, nobody waits for that.
     */
    handleNewTdlRendered = (data: IpcDispWinToMainProc["new-tdl-rendered"]) => {
        const { windowName, tdlFileName, updateId } = data;
        if (updateId !== undefined && updateId !== this._tdlUpdateId) {
            Log.debug(`Display window ${this.getDisplayWindowAgent().getId()} rendered a TDL that is already replaced.`);
            return;
        }
        this._hasRenderedTdl = true;
        const resolve = this._newTdlRenderedResolve;
        this._newTdlRenderedResolve = undefined;
        resolve?.({ windowName, tdlFileName });
    }

    /**
     * The page has a new connection. Send the TDL again if it was on its way when the old one was lost. The profile was
     * sent just before the first TDL, so it may be lost, too.
     */
    resendPendingTdl = () => {
        if (this._newTdlRenderedResolve !== undefined && !this.getDisplayWindowAgent().isModified()) {
            this.sendBasicDisplayWindowInfo();
            this.sendNewTdl();
        }
    }

    private setupWindowAfterTdlRendered = (renderedTdl: type_renderedTdl, updateId: number) => {
        const { windowName, tdlFileName } = renderedTdl;
        const displayWindowAgent = this.getDisplayWindowAgent();
        const windowAgentsManager = displayWindowAgent.getWindowAgentsManager();
        const mainProcess = windowAgentsManager.getMainProcess();

        // the hidden windows stay hidden, and there is no window in web mode
        if (windowAgentsManager.isRegularWindow(displayWindowAgent) && displayWindowAgent.getBrowserWindow() !== undefined) {
            if (this.isHiddenWindow()) {
                // the display is shown in the window that was prepared in the background
                this.bringAppToFront();
            }
            displayWindowAgent.show();
            displayWindowAgent.setWindowName(windowName);

            // take a thumbnail now, 1 s later, 3 s later, and every 5 s
            displayWindowAgent.startThumbnailInterval();

            const takeThumbnail = () => {
                if (updateId === this._tdlUpdateId) {
                    displayWindowAgent.takeThumbnail(windowName, tdlFileName);
                }
            };
            takeThumbnail();
            setTimeout(takeThumbnail, 1000);
            setTimeout(takeThumbnail, 3000);
            // send local font names to display window
            displayWindowAgent.sendFromMainProcess("local-font-names",
                {
                    localFontNames: mainProcess.getLocalFontNames()
                }
            );

            windowAgentsManager.setDockMenu();
        }
    }

    // ----------------------- window close -----------------------

    close = () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const browserWindow = this.getBrowserWindow();

        if (browserWindow instanceof BrowserWindow) {
            browserWindow.close();
        } else {
            Log.error(`Error: cannot close window ${displayWindowAgent.getId()}`);
        }
    };

    /**
     * The window is asked to close, see the chart above this class.
     */
    handleWindowClose = (event: { preventDefault: () => void }) => {
        if (this._closeState === "closing" || !this.hasSomethingToAsk()) {
            this._closeState = "closing";
            return;
        }
        event.preventDefault();
        if (this._closeState === "asking" && this.isQuestionOpen()) {
            return;
        }
        this._closeState = "asking";
        if (this.isPageReachable()) {
            this.askPage();
        } else {
            this.closeWithoutPage();
        }
    };

    /**
     * Nothing is lost when a window closes that never had a display, or whose page is already gone.
     */
    private hasSomethingToAsk = (): boolean => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        return this._hasRenderedTdl
            && displayWindowAgent.getWindowAgentsManager().isRegularWindow(displayWindowAgent)
            && this.getBrowserWindow()?.webContents.isCrashed() === false;
    }

    private getOpenClient = (): WebSocket | undefined => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const ipcManager = displayWindowAgent.getWindowAgentsManager().getMainProcess().getIpcManager();
        const client = ipcManager.getClients()[displayWindowAgent.getId()];
        return client?.readyState === WebSocket.OPEN ? client : undefined;
    }

    private isPageReachable = (): boolean => {
        return !this._unresponsive && this.getOpenClient() !== undefined;
    }

    /**
     * A page that got a new connection may have lost the question or its answer.
     */
    private isQuestionOpen = (): boolean => {
        return this._isNativeQuestionOpen
            || (this.isPageReachable() && this.getOpenClient() === this._askedClient);
    }

    private askPage = async () => {
        const askedClient = this.getOpenClient();
        this._askedClient = askedClient;
        this.getDisplayWindowAgent().sendFromMainProcess("window-will-be-closed", {});
        const isResponding = await this.isPageResponding();
        // a page that got a new connection was asked again
        if (!isResponding && this._closeState === "asking" && this._askedClient === askedClient) {
            this.closeWithoutPage();
        }
    }

    /**
     * A page that shows the question still runs code, a hanging page does not.
     */
    private isPageResponding = async (): Promise<boolean> => {
        try {
            // webContents.executeJavaScript() would keep a listener, and with it this display, for ever if the
            // window closes before the page replies
            const reply = Promise.resolve(this.getBrowserWindow()?.webContents.mainFrame.executeJavaScript("true"));
            return await withTimeLimit(reply, pageResponseTimeout, "The page of the display window") === true;
        } catch (e) {
            // the page is gone, or it hangs
            return false;
        }
    }

    /**
     * Close a window whose page cannot ask the user. If changes may get lost, the operating system
     * asks instead of the page.
     */
    private closeWithoutPage = async () => {
        const browserWindow = this.getBrowserWindow();
        if (browserWindow === undefined || this._isNativeQuestionOpen) {
            return;
        }
        if (this.mayHaveUnsavedChanges()) {
            this._isNativeQuestionOpen = true;
            const isDiscarded = await askToDiscardChanges(browserWindow);
            this._isNativeQuestionOpen = false;
            if (!isDiscarded) {
                this.cancelClose();
                return;
            }
        }
        this.destroyBrowserWindow();
    }

    /**
     * The main process only knows about the changes in the display itself, not in these two utility windows. Without a
     * connection the page cannot report the first change either.
     */
    private mayHaveUnsavedChanges = (): boolean => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const utilityType = displayWindowAgent.getUtilityType();
        return displayWindowAgent.isModified() || utilityType === "TextEditor" || utilityType === "DataViewer"
            || (this.getOpenClient() === undefined && displayWindowAgent.isEditable() && !displayWindowAgent.isUtilityWindow());
    }

    private cancelClose = () => {
        if (this._closeState === "asking") {
            this._closeState = "open";
        }
    }

    /**
     * Close the window at once, also when its page does not respond. The user is not asked, the changes are lost.
     */
    destroyBrowserWindow = () => {
        this._closeState = "closing";
        const browserWindow = this.getBrowserWindow();
        if (browserWindow !== undefined && !browserWindow.isDestroyed()) {
            browserWindow.destroy();
        }
    }

    /**
     * The renderer process of this window has crashed or was killed.
     *
     * A visible window stays, so that the user sees which display is lost. Nobody can close a hidden one,
     * and nobody can answer the question any more if the window was about to close.
     */
    private handleRenderProcessGone = (_event: unknown, details: Electron.RenderProcessGoneDetails) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        Log.error(`The page of display window ${displayWindowAgent.getId()} is gone, file ${displayWindowAgent.getTdlFileName()},`,
            `reason ${details.reason}, exit code ${details.exitCode}`);
        if (this.isHiddenWindow() || this._closeState === "asking") {
            this.destroyBrowserWindow();
        }
    }

    handleWindowClosed = () => {
        if (this._closed) {
            return;
        }
        this._closed = true;
        const displayWindowAgent = this.getDisplayWindowAgent();
        const windowAgentsManager = displayWindowAgent.getWindowAgentsManager();
        const mainProcess = windowAgentsManager.getMainProcess();
        const displayWindowId = displayWindowAgent.getId();

        Log.info("close display window", displayWindowId);
        displayWindowAgent.getDisplayWindowChannelsManager().handleWindowClosed();
        displayWindowAgent.getDisplayWindowUtilities().handleWindowClosed();
        displayWindowAgent.terminateWebSocketClientThread();
        mainProcess.getCaSnooperServer()?.stopCaSnooperServer(displayWindowId);
        mainProcess.getCaswServer()?.stopCaswServer(displayWindowId);
        mainProcess.getIpcManager().removeClient(displayWindowId);
        this.setBrowserWindow(undefined);

        // nobody has to wait for this window any more
        displayWindowAgent.getDisplayWindowFile().getFileAccess().answerPrompt(undefined);
        this.getWebsocketIpcConnectedResolve()?.();
        this._newTdlRenderedResolve?.(undefined);
        this._shownResolve();

        // it may quit TDM
        windowAgentsManager.removeAgent(displayWindowId);
    };

    /**
     * The answer of the page: the user has decided about the changes, or there was nothing to ask.
     *
     * Only a modified display and the utility windows TextEditor and DataViewer have something to save.
     */
    handleWindowWillBeClosedUserSelect = async (data: IpcDispWinToMainProc["window-will-be-closed-user-select"]) => {
        const { displayWindowId, select } = data;

        if (select === "cancel") {
            this.cancelClose();
            return;
        }

        if (this.getBrowserWindow() === undefined) {
            Log.error("You are trying to close a non-regular window", displayWindowId);
            return;
        }

        if (select === "save") {
            const updateId = this._tdlUpdateId;
            const { status, reason, fileName, question } = await this.saveBeforeClosing(data);
            if (question !== undefined) {
                // the page asks the user once more, and answers again
                this.getDisplayWindowAgent().sendFromMainProcess("ask-before-overwriting", { tdlFileName: fileName, messages: question });
                return;
            }
            if (status === false) {
                this.cancelClose();
                if (reason !== "") {
                    this.getDisplayWindowAgent().showError([reason]);
                }
                return;
            }
            if (data.saveId !== undefined) {
                // another display that came into this window in the meantime keeps its own file name
                if (updateId === this._tdlUpdateId) {
                    this.reportSaved(data, fileName, data.saveId);
                }
                this.askPage();
                return;
            }
        }
        this.closeBrowserWindow();
    };

    /** The page learns what is saved, so that it can tell whether there are newer changes. */
    private reportSaved = (
        { dataType, widgetKey, fileContent, fileName: oldFileName }: IpcDispWinToMainProc["window-will-be-closed-user-select"], fileName: string, saveId: number,
    ) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        if (dataType === "text") {
            displayWindowAgent.getDisplayWindowTextEditor().sendSaved(widgetKey, fileName, fileName !== oldFileName, saveId);
        } else {
            displayWindowAgent.getDisplayWindowFile().handleTdlSaved(fileName, JSON.parse(fileContent), saveId);
        }
    };

    private saveBeforeClosing = async (
        { widgetKey, fileName, fileContent, dataType, encoding, overwrite }: IpcDispWinToMainProc["window-will-be-closed-user-select"]
    ): Promise<type_saveFileResult> => {
        try {
            return await this.getDisplayWindowAgent().getDisplayWindowFile().saveFile(fileName, fileContent, dataType, encoding, overwrite, widgetKey);
        } catch (e) {
            Log.error(e);
            return { status: false, fileName, reason: `Failed to save file ${fileName}: ${e}` };
        }
    }

    private closeBrowserWindow = () => {
        this._closeState = "closing";
        this.getBrowserWindow()?.webContents.close();
    }

    // -------------------- window appearance --------------------

    show = () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const browserWindow = this.getBrowserWindow();
        if (browserWindow instanceof BrowserWindow) {
            Log.debug(`Show display window ${displayWindowAgent.getId()} with ${displayWindowAgent.getTdlFileName()}`);
            this.setHiddenWindow(false);
            browserWindow.show();
            this._shownResolve();
        } else {
            Log.error(`Error: cannot show window ${displayWindowAgent.getId()}`);
        }
    };

    /**
     * Make the app active on macOS. On Windows and Linux this would focus the first window of the app instead.
     */
    private bringAppToFront = () => {
        if (process.platform === "darwin") {
            app.focus({ steal: true });
        }
    }

    focus = () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const browserWindow = this.getBrowserWindow();
        if (browserWindow instanceof BrowserWindow) {
            if (browserWindow.isMinimized()) {
                browserWindow.restore();
            }
            browserWindow.focus();
        } else {
            Log.error(`Error: cannot focus window ${displayWindowAgent.getId()}`);
        }
    };

    // ------------------- getters and setters -------------------

    /** The number of the latest TDL that was sent to the page */
    getTdlUpdateId = () => {
        return this._tdlUpdateId;
    };

    /**
     * true from the moment the window is asked to close, until the user cancels it
     */
    isReadyToClose = () => {
        return this._closeState !== "open";
    };

    /**
     * false if a display that is sent to this page would never appear
     */
    canRenderTdl = (): boolean => {
        const browserWindow = this.getBrowserWindow();
        if (browserWindow === undefined || browserWindow.isDestroyed() || browserWindow.webContents.isCrashed()) {
            return false;
        }
        return this._isPageLoading || this.getOpenClient() !== undefined;
    }

    getBrowserWindow = () => {
        return this._browserWindow;
    };

    setBrowserWindow = (newBrowserWindow: BrowserWindow | undefined) => {
        this._browserWindow = newBrowserWindow;
    };

    isHiddenWindow = () => {
        return this._hiddenWindow;
    };

    setHiddenWindow = (hiddenWindow: boolean) => {
        this._hiddenWindow = hiddenWindow;
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };

    getWebsocketIpcConnectedResolve = () => {
        return this._websocketIpcConnectedResolve;
    };

    setWebsocketIpcConnectedResolve = (resolve: ((value?: unknown) => void) | undefined) => {
        this._websocketIpcConnectedResolve = resolve;
    };
}
