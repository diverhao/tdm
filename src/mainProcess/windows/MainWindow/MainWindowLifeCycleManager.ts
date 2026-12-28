import { BrowserWindow, WebContents } from "electron";
import * as path from "path";
import { pathToFileURL } from "url";
import { WebSocket } from "ws";
import { Log } from "../../../common/Log";
import type { IpcMainWinToMainProc } from "../../../common/types/IpcEventArgType";
import { withTimeLimit } from "../../global/withTimeLimit";
import { askToDiscardChanges } from "../askToDiscardChanges";
import { getWebPreferences, getWindowIcon } from "../windowOptions";
import { MainWindowAgent } from "./MainWindowAgent";
import { Environment } from "epics-tca";

/**
 *  - open: normal state
 *  - asking: the page asks the user whether to save the profile that is being edited, the window must stay
 *  - closing: the question is answered, or there is nothing to ask, the window may go
 */
type type_closeState = "open" | "asking" | "closing";

/** A page that does not run any code for this long [ms] is hanging. */
const pageResponseTimeout = 5 * 1000;

export class MainWindowLifeCycleManager {
    private readonly _mainWindowAgent: MainWindowAgent;
    private _browserWindow: BrowserWindow | undefined;
    private _closeState: type_closeState = "open";
    // the connection of the page that got the question
    private _askedClient: WebSocket | undefined = undefined;
    private _isNativeQuestionOpen = false;
    private _closed = false;
    private _isPageLoaded = false;
    // Whether the page may show the editor for the profiles. It does not after the user has chosen a profile. A file from
    // outside can start one, too, but then a profile that is being edited stays in the editor.
    private _mayEditProfiles = true;
    private _loadURLPromise: Promise<void> | undefined = undefined;
    websocketIpcConnectedResolve: ((value?: unknown) => void) | undefined = undefined;
    websocketIpcConnectedPromise: Promise<unknown> | undefined = undefined;

    constructor(mainWindowAgent: MainWindowAgent) {
        this._mainWindowAgent = mainWindowAgent;
    }

    // --------------------- window creation ---------------------

    /**
     * Creates the main window. There is no main window in web mode.
     *
     * It returns after the page is loaded and connected, or when the window is closed before that.
     */
    createBrowserWindow = async () => {
        const mainWindowAgent = this.getMainWindowAgent();
        const windowAgentsManager = mainWindowAgent.getWindowAgentsManager();
        const mainProcess = windowAgentsManager.getMainProcess();
        if (mainProcess.getMainProcessMode() !== "desktop") {
            return;
        }

        const windowOptions: Electron.BrowserWindowConstructorOptions = {
            width: 1000,
            height: 800,
            backgroundColor: `rgb(255, 255, 255)`,
            title: mainWindowAgent.generateWindowTitle(),
            resizable: true,
            frame: true,
            autoHideMenuBar: true,
            minWidth: 200,
            minHeight: 100,
            show: true,
            icon: getWindowIcon(),
            webPreferences: getWebPreferences(path.join(__dirname, "preload.js")),
        };
        this._mayEditProfiles = mainProcess.getProfiles().getSelectedProfile() === undefined;
        const window = new BrowserWindow(windowOptions);

        this.setBrowserWindow(window);
        window.setMenu(null);

        windowAgentsManager.setDockMenu();

        window.on("close", this.handleWindowClose);
        window.on("closed", this.handleWindowClosed);
        window.webContents.on("render-process-gone", (_event, details) => {
            Log.error(`The page of the main window is gone, reason ${details.reason}, exit code ${details.exitCode}`);
            if (this._closeState === "asking") {
                // nobody can answer the question any more
                window.destroy();
            }
        });

        // must be created earlier than load url
        this.websocketIpcConnectedPromise = new Promise((resolve) => {
            this.websocketIpcConnectedResolve = resolve;
        });

        const url = pathToFileURL(path.join(__dirname, "MainWindow.html"));
        url.searchParams.set("ipcServerPort", `${mainProcess.getIpcManager().getPort()}`);
        url.searchParams.set("mainWindowId", mainWindowAgent.getId());
        this._loadURLPromise = window.loadURL(url.href).catch((e) => {
            // a window that is closed while it is loading reports an error, too
            if (this._closeState !== "closing") {
                Log.error(e);
            }
        });

        await this._loadURLPromise;
        await this.websocketIpcConnectedPromise;
        if (this._closed) {
            return;
        }
        this._isPageLoaded = true;

        this.refreshWebsocketOpener();
        this.sendBasicMainWindowInfo();
    };

    /**
     * The page has a new connection. Send again what it may have missed: its first contents, that a profile was started, and
     * that windows were closed.
     *
     * @param hasProfiles whether the page shows the profiles of the present file
     */
    resendAfterReconnect = async (hasProfiles: boolean) => {
        if (!this._isPageLoaded) {
            // createBrowserWindow() sends everything when the page is loaded
            return;
        }
        this.refreshWebsocketOpener();
        if (!hasProfiles) {
            this.sendBasicMainWindowInfo();
        }
        const mainWindowAgent = this.getMainWindowAgent();
        const windowAgentsManager = mainWindowAgent.getWindowAgentsManager();
        const mainProcess = windowAgentsManager.getMainProcess();
        if (await mainProcess.isProfileReady()) {
            // the page ignores it if it shows this profile already
            mainWindowAgent.sendFromMainProcess("after-profile-selected", { profileName: mainProcess.getProfiles().getSelectedProfileName() });
            mainWindowAgent.sendFromMainProcess("new-thumbnail", { data: {}, openWindowIds: Object.keys(windowAgentsManager.getAgents()) });
        }
    };

    refreshWebsocketOpener = () => {
        const mainWindowAgent = this.getMainWindowAgent();
        const wsOpenerServer = mainWindowAgent.getWindowAgentsManager().getMainProcess().getWsOpenerServer();
        mainWindowAgent.sendFromMainProcess("update-ws-opener-port", { newPort: wsOpenerServer.getPort() });
    }

    sendBasicMainWindowInfo = () => {
        const mainWindowAgent = this.getMainWindowAgent();
        const mainProcess = mainWindowAgent.getWindowAgentsManager().getMainProcess();

        // read default and OS-defined EPICS environment variables
        // in main window editing page, we need env default and env os
        const env = Environment.getTempInstance();
        let envDefault = env.getEnvDefault();
        let envOs = env.getEnvOs();

        if (typeof envDefault !== "object") {
            envDefault = {};
        }
        if (typeof envOs !== "object") {
            envOs = {};
        }

        mainWindowAgent.sendFromMainProcess(
            "after-main-window-gui-created",
            {
                profiles: mainProcess.getProfiles().serialize(),
                profilesFileName: mainProcess.getProfiles().getFilePath(),
                envDefault: envDefault,
                envOs: envOs,
                logFileName: mainProcess.getLogFileName(),
                site: mainProcess.getSite(),
            }
        );
    }

    // ----------------------- window close -----------------------

    close = () => {
        const mainWindowAgent = this.getMainWindowAgent();
        const browserWindow = this.getBrowserWindow();
        if (browserWindow instanceof BrowserWindow) {
            browserWindow.close();
        } else {
            Log.error(`Error: cannot close window ${mainWindowAgent.getId()}`);
        }
    };

    /**
     * The window is asked to close. Only the page knows whether a profile is being edited, so the window stays
     * until the page has answered. A page that has crashed or is not loaded yet has nothing that could be saved.
     */
    private handleWindowClose = (event: { preventDefault: () => void }) => {
        const mainWindowAgent = this.getMainWindowAgent();
        const mainProcess = mainWindowAgent.getWindowAgentsManager().getMainProcess();
        const client = mainProcess.getIpcManager().getClients()[mainWindowAgent.getId()];
        const isConnected = client?.readyState === WebSocket.OPEN;
        const isPageAlive = this._isPageLoaded && this.getWebContents()?.isCrashed() === false;
        const hasNothingToAsk = !isPageAlive || (!isConnected && !this._mayEditProfiles);
        if (this._closeState === "closing" || hasNothingToAsk) {
            this._closeState = "closing";
            return;
        }
        event.preventDefault();
        if (!isConnected) {
            this.askWithoutPage();
            return;
        }
        // a page that got a new connection may have lost the question or its answer
        if (this._closeState !== "asking" || client !== this._askedClient) {
            this._closeState = "asking";
            this._askedClient = client;
            this.askPage();
        }
    };

    /** The page has lost its connection for a moment, or it hangs. It may show a profile that is being edited. */
    private askWithoutPage = async () => {
        const browserWindow = this.getBrowserWindow();
        if (browserWindow === undefined || this._isNativeQuestionOpen) {
            return;
        }
        this._isNativeQuestionOpen = true;
        const isDiscarded = await askToDiscardChanges(browserWindow);
        this._isNativeQuestionOpen = false;
        if (browserWindow.isDestroyed()) {
            return;
        }
        if (isDiscarded) {
            this._closeState = "closing";
            browserWindow.destroy();
        } else {
            this._closeState = "open";
        }
    };

    /** The user has chosen a profile on the page, and it was started. */
    handleProfileChosen = () => {
        this._mayEditProfiles = false;
    };

    private askPage = async () => {
        const askedClient = this._askedClient;
        this.getMainWindowAgent().sendFromMainProcess("window-will-be-closed", {});
        try {
            // a page that shows the question still runs code, a hanging page does not
            // webContents.executeJavaScript() would keep a listener for ever if the window closes before the page replies
            const reply = Promise.resolve(this.getWebContents()?.mainFrame.executeJavaScript("true"));
            await withTimeLimit(reply, pageResponseTimeout, "The page of the main window");
        } catch (e) {
            if (this._closeState !== "asking" || this._askedClient !== askedClient) {
                // the user has cancelled, or the page got the question again over a new connection
                return;
            }
            Log.error("The page of the main window does not answer.", e);
            if (this._mayEditProfiles && this.getWebContents()?.isCrashed() === false) {
                this.askWithoutPage();
            } else {
                this.getBrowserWindow()?.destroy();
            }
        }
    };

    /**
     * The answer of the page: the user has decided about the profile that is being edited, or there was nothing to ask.
     */
    handleWindowWillBeClosedUserSelect = async (data: IpcMainWinToMainProc["main-window-will-be-closed-user-select"]) => {
        const { select, modifiedProfiles, filePath1, saveId } = data;
        if (select === "cancel") {
            this._closeState = "open";
            return;
        }
        if (select === "save") {
            // the user knows why the file is not saved: there was an error message, or no file was selected
            const isSaved = modifiedProfiles !== undefined
                && await this.getMainWindowAgent().getMainWindowFile().saveProfiles({ modifiedProfiles, filePath1, saveId }, false);
            this._closeState = "open";
            if (isSaved) {
                // the user may have gone on editing while a file dialog was open, so the page is asked again
                this.getBrowserWindow()?.close();
            }
            return;
        }
        this._closeState = "closing";
        this.getBrowserWindow()?.close();
    };

    handleWindowClosed = () => {
        const mainWindowAgent = this.getMainWindowAgent();
        const windowAgentsManager = mainWindowAgent.getWindowAgentsManager();
        const mainWindowId = mainWindowAgent.getId();

        Log.info("close main window", mainWindowId);
        this._closed = true;
        windowAgentsManager.getMainProcess().getIpcManager().removeClient(mainWindowId);
        this.setBrowserWindow(undefined);
        // nobody has to wait for this window any more
        this.websocketIpcConnectedResolve?.();
        // it may quit TDM
        windowAgentsManager.removeAgent(mainWindowId);
    };

    // -------------------- window appearance --------------------

    focus = () => {
        const browserWindow = this.getBrowserWindow();
        if (browserWindow instanceof BrowserWindow) {
            if (browserWindow.isMinimized()) {
                browserWindow.restore();
            }
            browserWindow.focus();
        } else {
            Log.error("Main window does not exist, nothing to pop up");
        }
    };

    // ------------------- getters and setters -------------------

    getBrowserWindow = () => {
        return this._browserWindow;
    };

    setBrowserWindow = (newBrowserWindow: BrowserWindow | undefined) => {
        this._browserWindow = newBrowserWindow;
    };

    getWebContents = (): WebContents | undefined => {
        const browserWindow = this.getBrowserWindow();
        if (browserWindow === undefined) {
            return undefined;
        }
        return browserWindow.webContents;
    };

    getLoadURLPromise = () => {
        return this._loadURLPromise;
    };

    getMainWindowAgent = () => {
        return this._mainWindowAgent;
    };
}
