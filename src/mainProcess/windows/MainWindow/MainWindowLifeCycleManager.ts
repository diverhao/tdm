import { BrowserWindow, WebContents } from "electron";
import * as path from "path";
import * as url from "url";
import { WebSocket } from "ws";
import { Log } from "../../../common/Log";
import type { IpcMainWinToMainProc } from "../../../common/types/IpcEventArgType";
import { withTimeLimit } from "../../global/withTimeLimit";
import { getWebPreferences, getWindowIcon } from "../windowOptions";
import { MainWindowAgent } from "./MainWindowAgent";
import { Environment } from "../../epics-tca";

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
    private _closed = false;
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

        this._loadURLPromise = window.loadURL(
            url.format({
                pathname: path.join(__dirname, "MainWindow.html"),
                protocol: "file:",
                slashes: true,
                query: {
                    ipcServerPort: `${mainProcess.getIpcManager().getPort()}`,
                    mainWindowId: `${mainWindowAgent.getId()}`,
                },
            }),
        ).catch((e) => {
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

        this.refreshWebsocketOpener();
        this.sendBasicMainWindowInfo();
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
     * until the page has answered. A page that cannot answer has nothing that could be saved.
     */
    private handleWindowClose = (event: { preventDefault: () => void }) => {
        const mainWindowAgent = this.getMainWindowAgent();
        const client = mainWindowAgent.getWindowAgentsManager().getMainProcess().getIpcManager().getClients()[mainWindowAgent.getId()];
        const isPageReachable = client?.readyState === WebSocket.OPEN && this.getWebContents()?.isCrashed() === false;
        if (this._closeState === "closing" || !isPageReachable) {
            this._closeState = "closing";
            return;
        }
        event.preventDefault();
        // a page that got a new connection may have lost the question or its answer
        if (this._closeState !== "asking" || client !== this._askedClient) {
            this._closeState = "asking";
            this._askedClient = client;
            this.askPage();
        }
    };

    private askPage = async () => {
        this.getMainWindowAgent().sendFromMainProcess("window-will-be-closed", {});
        try {
            // a page that shows the question still runs code, a hanging page does not
            // webContents.executeJavaScript() would keep a listener for ever if the window closes before the page replies
            const reply = Promise.resolve(this.getWebContents()?.mainFrame.executeJavaScript("true"));
            await withTimeLimit(reply, pageResponseTimeout, "The page of the main window");
        } catch (e) {
            if (this._closeState === "asking") {
                Log.error("Close the main window without an answer from its page.", e);
                this.getBrowserWindow()?.destroy();
            }
        }
    };

    /**
     * The answer of the page: the user has decided about the profile that is being edited, or there was nothing to ask.
     */
    handleWindowWillBeClosedUserSelect = async (data: IpcMainWinToMainProc["main-window-will-be-closed-user-select"]) => {
        const { select, modifiedProfiles } = data;
        if (select === "cancel") {
            this._closeState = "open";
            return;
        }
        if (select === "save") {
            // the user knows why the file is not saved: there was an error message, or no file was selected
            const isSaved = modifiedProfiles !== undefined
                && await this.getMainWindowAgent().getMainWindowFile().saveProfiles({ modifiedProfiles });
            if (!isSaved) {
                this._closeState = "open";
                return;
            }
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
