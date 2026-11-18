import { BrowserView, BrowserWindow, app, dialog } from "electron";
import { MainProcess } from "../mainProcess/MainProcess";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import path from "path";
import { Log } from "../../common/Log";
import { MainWindowAgent } from "../windows/MainWindow/MainWindowAgent";
import { IpcDispWinToMainProc, IpcMainWinToMainProc, isIpcDispWinToMainProcEventName, isIpcMainWinToMainProcEventName, verifyIpcDispWinToMainProcEvent, verifyIpcMainWinToMainProcEvent } from "../../common/types/IpcEventArgType";
import { WebSocketServer, WebSocket, RawData } from "ws";
import { IncomingMessage } from "http";


type ipc_event_meta = {
    wsClient: WebSocket
    windowId: string
}

/**
 * Manage IPC messages sent from renderer process.
 * 
 * It contains all the listener callbacks for all the events from renderer process, i.e. sendFromRendererProcess('event-name', option: {...})
 */
export class IpcManagerOnMainProcess {
    private _mainProcess: MainProcess;
    private _wsServer: WebSocketServer | undefined;
    private _port: number = 4000 + Math.floor(Math.random() * 1000);
    private clients: Record<string, WebSocket | string> = {};

    constructor(mainProcess: MainProcess) {
        this._mainProcess = mainProcess;
        this.createWebSocketIpcServer();
        this.startToListen();
    }

    // -------------------------- websocket server -----------------------

    /**
     * Create and configure the WebSocket server used for IPC between the main process and
     * renderer windows.
     *
     * In desktop mode, the server listens independently on a randomly selected localhost
     * port. If that port is already occupied, the next port is tried. In web mode, the
     * WebSocket server shares the existing HTTP server and handles HTTP upgrade requests
     * whose path is `<basePath>/ipc`; it does not open another listening port.
     *
     * Each accepted WebSocket represents one renderer window. Incoming JSON messages are
     * dispatched to the registered IPC event handlers, while connection errors and closures
     * are logged. A renderer that loses its connection is responsible for reconnecting and
     * registering its window ID again.
     */
    createWebSocketIpcServer = () => {
        Log.info(`Creating WebSocket IPC server on port ${this.getPort()}`);

        const mainProcess = this.getMainProcess();
        const mainProcessMode = mainProcess.getMainProcessMode();
        let websocketServer: undefined | WebSocketServer = undefined;
        if (mainProcessMode === "desktop") {
            websocketServer = this.createWebSocketIpcServerDesktopMode();
        } else if (mainProcessMode === "web") {
            websocketServer = this.createWebSocketIpcServerWebMode();
        } else {
            Log.error("Not supported mode ...............");
            return;
        }

        if (websocketServer === undefined) {
            Log.error("Failed to create websocket server for IPC");
            return;
        }

        /**
         * if the port is occupied, try the next port
         */
        websocketServer.on("error", (err: Error) => {
            if (err["message"].includes("EADDRINUSE")) {
                Log.info('-1', `IPC: Port ${this.getPort()} is occupied, try port ${this.getPort() + 1} for websocket IPC server`);
                // httpsServer.close();
                let newPort = this.getPort() + 1;
                this.setPort(newPort);
                this.createWebSocketIpcServer();
            } else {
                Log.error("WebSocket for IPC error:", err)
            }
        });

        /**
         * Manully create an error event, which does not close/crash the server
         * 
         * Manlly close connection with all clients/windows
         * 
         * For testing purpose
         */
        // setTimeout(() => {
        //     websocketServer.emit("error", new Error("Test WebSocket IPC server error"));
        //     for (const client of websocketServer.clients) {
        //         client.terminate();
        //     }
        // }, 10 * 1000);

        /**
         * listen to connection from renderer process, each wsClient is a renderer window
         * 
         * the renderer process will try to connect this websocket server when the display window becomes operating mode
         */
        websocketServer.on("connection", (wsClient: WebSocket, request: IncomingMessage) => {
            Log.info(`WebSocket IPC Server got a connection from ${request.socket.remoteAddress}:${request.socket.remotePort}`);

            wsClient.on("message", (messageBuffer: RawData) => {
                try {
                    // convert null to undefined
                    // the `undefined` value in object is ignored in the websocket transportation 
                    const message = JSON.parse(messageBuffer.toString(),
                        (key, value) =>
                            value === null ? undefined : value
                    );
                    Log.debug("IPC websocket server received message", message);
                    this.handleMessage(wsClient, message);
                } catch (e) {
                    Log.error(e);
                }
            });

            wsClient.on("error", (err: Error) => {
                let windowId = this.getWindowIdFromWsClient(wsClient);
                if (windowId !== undefined) {
                    Log.error(`Window ${windowId} WebSocket ${request.socket.remoteAddress}:${request.socket.remotePort} got an error`, err)
                } else {
                    // no window
                }
            });

            // websocket connection closed, do nothing
            // if the display window is still alive, it will try to reconnect
            wsClient.on("close", (code: number, reason: Buffer) => {
                let windowId = this.getWindowIdFromWsClient(wsClient);
                if (windowId !== undefined) {
                    // [info] Window 0-4 WebSocket closed: 127.0.0.1:56612, Error code: 1006 
                    Log.error(`Window ${windowId} WebSocket closed:`, `${request.socket.remoteAddress}:${request.socket.remotePort}, Error code:`, code, reason.toString());
                } else {
                    // no window
                }
            });
        });
    };

    /**
     * Obtain the window ID from the websocket client
     */
    private getWindowIdFromWsClient = (wsClient: WebSocket): undefined | String => {
        for (const [windowId, client] of Object.entries(this.getClients())) {
            if (typeof client === "string") {
                // not connected yet
                return undefined;
            } else {
                if (client === wsClient) {
                    return windowId;
                }
            }
        }
        return undefined;
    }

    /**
     * Upgrade the existing http connection to websocket connection
     */
    private createWebSocketIpcServerWebMode = () => {
        const mainProcess = this.getMainProcess();

        // the http web server must be prepared
        const webServer = mainProcess.getWebServer();
        if (webServer === undefined) {
            return;
        }
        const httpServer = webServer.getHttpServer();
        if (httpServer === undefined) {
            return;
        }

        // upgrade http to websocket
        const websocketServer = new WebSocketServer({
            server: httpServer,
            path: webServer.withBasePath("/ipc"),
        });

        return websocketServer;
    }

    /**
     * Create a localhost (127.0.0.1) web server if we are in desktop mode
     */
    private createWebSocketIpcServerDesktopMode = () => {
        const websocketServer = new WebSocketServer({ host: "127.0.0.1", port: this.getPort() });
        return websocketServer;
    }

    // ---------------------------- websocket message ---------------------------


    /**
     * Handle websocket message from client
     */
    handleMessage = (wsClient: WebSocket, message: { processId: string; windowId: string; eventName: keyof IpcDispWinToMainProc | keyof IpcMainWinToMainProc; data: any[] }) => {
        let windowId = message["windowId"];

        if (windowId === "0") {
            // from main window
            const eventName = message["eventName"];
            if (!isIpcMainWinToMainProcEventName(eventName)) {
                Log.error(`Invalid MainWindow IPC event: ${String(eventName)}`);
                return;
            }

            // find callback for this event
            const callback = this.getEventListeners()[eventName];
            if (callback !== undefined) {
                // invoke callback
                const [data] = message["data"];
                // verify event data type
                try {
                    verifyIpcMainWinToMainProcEvent(eventName, data);
                } catch (e) {
                    Log.error(e);
                    return;
                }
                callback({
                    wsClient: wsClient,
                    windowId: windowId,
                }, data);
            }
        } else {
            // from display window
            const eventName = message["eventName"];
            if (!isIpcDispWinToMainProcEventName(eventName)) {
                Log.error(`Invalid MainWindow IPC event: ${String(eventName)}`);
                return;
            }

            // find callback for this event
            const callback = this.getEventListeners()[eventName];


            if (callback !== undefined) {
                // invoke callback
                const [data] = message["data"];
                // verify event data type
                try {
                    verifyIpcDispWinToMainProcEvent(eventName, data);
                } catch (e) {
                    Log.error(e);
                    return;
                }
                callback({
                    wsClient: wsClient,
                    windowId: windowId,
                }, data);
            }
        }

    };

    private registerClient = (client: WebSocket, windowId: string) => {
        Log.info("register window", windowId, "for WebSocket IPC");
        this.getClients()[windowId] = client;
    }

    /**
     *
     * (1) terminate the connection with the client, do not use close() as the client may have been closed <br>
     *
     * (2) remove the WebSocket object from client list <br>
     */
    removeClient = (id: string) => {
        // (1)
        const wsClient = this.getClients()[id];
        if (wsClient !== undefined && typeof wsClient !== "string") {
            wsClient.terminate();
        }
        // (2)
        delete this.getClients()[id];
        Log.info("Remove websocket IPC client", id);
    };


    // ------------------------- event listeners ------------------------

    eventListeners: Record<string, (eventMeta: ipc_event_meta, arg: any) => any> = {};

    ipcMain = {
        on: (channel: string, callback: (eventMeta: ipc_event_meta, arg: any) => void) => {
            this.eventListeners[channel] = callback;
        },
    };



    startToListen = () => {
        // ------------------------- main process ------------------------
        this.ipcMain.on("new-tdm-process", this.handleNewTdmProcess);
        this.ipcMain.on("quit-tdm-process", this.handleQuitTdmProcess);
        this.ipcMain.on("websocket-ipc-connected-on-display-window", this.handleWebsocketIpcConnectedOnDisplayWindow);
        this.ipcMain.on("websocket-ipc-connected-on-main-window", this.handleWebsocketIpcConnectedOnMainWindow);

        // ------------------------- profiles ------------------------
        this.ipcMain.on("open-profiles", this.handleOpenProfiles);
        this.ipcMain.on("save-profiles", this.handleSaveProfiles);
        this.ipcMain.on("save-profiles-as", this.handleSaveProfilesAs);
        this.ipcMain.on("profile-selected", this.handleProfileSelected);

        // ------------------------- window agents ------------------------
        this.ipcMain.on("bring-up-main-window", this.handleBringUpMainWindow);
        this.ipcMain.on("open-default-display-windows", this.handleOpenDefaultDisplayWindows);
        this.ipcMain.on("create-blank-display-window", this.handleCreateBlankDisplayWindow);
        this.ipcMain.on("focus-window", this.handleFocusWindow);
        this.ipcMain.on("close-window", this.handleCloseWindow);

        // ------------------------- window lifecycle ------------------------
        this.ipcMain.on("set-window-title", this.handleSetWindowTitle);
        this.ipcMain.on("window-will-be-closed-user-select", this.handleWindowWillBeClosedUserSelect);
        this.ipcMain.on("new-tdl-rendered", this.handleNewTdlRendered);
        this.ipcMain.on("zoom-window", this.handleZoomWindow);
        this.ipcMain.on("move-window", this.handleMoveWindow);
        this.ipcMain.on("set-window-always-on-top", this.handleSetWindowAlwaysOnTop);
        this.ipcMain.on("duplicate-display", this.handleDuplicateDisplay);
        this.ipcMain.on("window-attached-script", this.handleWindowAttachedScript);
        this.ipcMain.on("ping", this.handlePing);

        // ------------------------- display window files ------------------------
        this.ipcMain.on("open-tdl-file", this.handleOpenTdlFiles);
        this.ipcMain.on("reload-tdl-file", this.handleReloadTdlFile);
        this.ipcMain.on("save-tdl-file", this.handleSaveTdlFile);
        this.ipcMain.on("load-db-file-contents", this.handleLoadDbFileContents);
        this.ipcMain.on("save-data-to-file", this.handleSaveDataToFile);
        this.ipcMain.on("input-file-path", this.handleInputFilePath);
        this.ipcMain.on("select-a-file", this.handleSelectAFile);
        this.ipcMain.on("fetch-folder-content", this.handleFetchFolderContent);
        this.ipcMain.on("file-browser-command", this.handleFileBrowserCommand);
        this.ipcMain.on("fetch-thumbnail", this.handleFetchThumbnail);
        this.ipcMain.on("file-converter-command", this.handleFileConverterCommand);
        this.ipcMain.on("save-video-file", this.handleSaveVideoFile);
        this.ipcMain.on("get-media-content", this.handleGetMediaContent);
        this.ipcMain.on("save-text-file", this.handleSaveTextFile);
        this.ipcMain.on("open-text-file", this.handleOpenTextFile);

        // ------------------------- main process resources ------------------------
        this.ipcMain.on("get-symbol-gallery", this.handleGetSymbolGallery);

        // ------------------------- embedded display ------------------------
        this.ipcMain.on("read-embedded-display-tdl", this.handleReadEmbeddedDisplayTdl);

        // ------------------------- channel access ------------------------
        this.ipcMain.on("tca-get", this.handleTcaGet);
        this.ipcMain.on("tca-get-meta", this.handleTcaGetMeta);
        this.ipcMain.on("ia-get-meta", this.handleIaGetMeta);
        this.ipcMain.on("pva-get", this.handlePvaGet);
        this.ipcMain.on("pva-get-meta", this.handlePvaGetMeta);
        this.ipcMain.on("tca-put", this.handleTcaPut);
        this.ipcMain.on("pva-put", this.handlePvaPut);
        this.ipcMain.on("tca-monitor", this.handleTcaMonitor);
        this.ipcMain.on("pva-monitor", this.handleTcaMonitor);
        this.ipcMain.on("tca-destroy", this.handleTcaDestroy);
        this.ipcMain.on("request-archive-data", this.handleRequestArchiveData);

        // ------------------------- EPICS services ------------------------
        this.ipcMain.on("epics-stats", this.handleEpicsStats);
        this.ipcMain.on("ca-snooper-command", this.handleCaSnooperCommand);
        this.ipcMain.on("request-epics-dbd", this.handleRequestEpicsDbd);
        this.ipcMain.on("ca-sw-command", this.handleCaswCommand);

        // ------------------------- context menu ------------------------
        this.ipcMain.on("show-context-menu", this.handleShowContextMenu);
        this.ipcMain.on("show-context-menu-sidebar", this.handleShowContextMenuSidebar);
        this.ipcMain.on("main-window-show-context-menu", this.handleMainWindowShowContextMenu);

        // ------------------------- utilities ------------------------
        this.ipcMain.on("create-utility-display-window", this.createUtilityDisplayWindow);
        this.ipcMain.on("processes-info", this.handleProcessesInfo);
        this.ipcMain.on("terminal-command", this.handleTerminalCommand);
        this.ipcMain.on("take-screenshot", this.handleTakeScreenShot);
        this.ipcMain.on("print-display-window", this.handlePrintDisplayWindow);
        this.ipcMain.on("register-log-viewer", this.handleRegisterLogViewer);

        // ------------------------- actions ------------------------
        this.ipcMain.on("open-webpage", this.handleOpenWebpage);
        this.ipcMain.on("execute-command", this.handleExecuteCommand);
    };

    // ------------------------- main process ------------------------
    /**
     * IPC handler for `"new-tdm-process"` requests from a renderer window or a
     * websocket IPC client.
     *
     * Flow:
     * Renderer main window path
     * `MainWindowProfileRunPage`
     *   -> `newTdmProcess()`
     *   -> `sendFromRendererProcess("new-tdm-process", {})`
     *   -> `handleNewTdmProcess()`
     *   -> `MainProcess.spawnNewTdmProcess()`
     *   -> new detached TDM process starts its own main-process lifecycle
     *   -> the new process establishes its own renderer/websocket IPC connections
     *
     * Notes:
     * - In the renderer, `newTdmProcess()` is wired to the `"New TDM process"`
     *   action on the main window profile/run page.
     * - That action is removed in `"ssh-client"` mode, so renderer-originated
     *   requests come from non-SSH main windows.
     * - This handler performs no local validation and does not send a reply. It
     *   only delegates process creation to `spawnNewTdmProcess()`.
     *
     * @param eventMeta Metadata identifying the renderer window and its WebSocket connection.
     * @param data Payload for `"new-tdm-process"`; currently unused.
     */
    handleNewTdmProcess = (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["new-tdm-process"]) => {
        this.getMainProcess().spawnNewTdmProcess();
    };

    /**
     * IPC handler for `"quit-tdm-process"` requests from a renderer window or a
     * websocket IPC client.
     *
     * Flow:
     * `MainWindowProfileRunPage`
     *   -> `quitTdmProcess()`
     *   -> `sendFromRendererProcess("quit-tdm-process", { confirmToQuit: false })`
     *   -> `handleQuitTdmProcess()`
     *   -> `MainProcess.requestQuitTdmProcess(false)`
     *   -> main process either quits immediately or starts quit confirmation flow
     *
     * Renderer confirmation path
     * `IpcManagerOnMainWindow` or `IpcManagerOnDisplayWindow`
     *   -> user confirms `"quit-tdm-process-confirm"` dialog
     *   -> `sendFromRendererProcess("quit-tdm-process", { confirmToQuit: true })`
     *   -> `handleQuitTdmProcess()`
     *   -> `MainProcess.requestQuitTdmProcess(true)`
     *   -> main process quits the current TDM process
     *
     * Notes:
     * - In the renderer, `quitTdmProcess()` is wired to the quit action on the
     *   main window profile/run page.
     * - This handler performs no local validation and does not send a reply. It
     *   only delegates quit orchestration to `requestQuitTdmProcess()`.
     * - `requestQuitTdmProcess()` decides whether to quit immediately or show
     *   modified-window confirmation based on `confirmToQuit` and the current
     *   main process mode.
     *
     * This event can be sent from either the Main Window or a Display Window.
     *
     * @param eventMeta Metadata identifying the renderer window and its WebSocket connection.
     * @param data Payload for `"quit-tdm-process"` containing the quit confirmation state.
     */
    handleQuitTdmProcess = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["quit-tdm-process"]) => {
        let { confirmToQuit } = data;
        this.getMainProcess().requestQuitTdmProcess(confirmToQuit);
    }

    /**
     * The renderer process window has connected to the websocket IPC server.
     *
     * This is the first communication between the renderer process and the main process via websocket-based
     * IPC mechanism.
     * 
     * If the renderer process is a Display Window, the main process sends
     *  - current profile JSON
     *  - site info
     *  - TDL file JSON
     * to the Display Window. These steps are the same for any mode, including deskop and web modes.
     * 
     * If the renderer proces is a Main Window, the main proces sends
     *  - ws opener port
     *  - all profiles JSON
     *  - site info
     *  - profiles file name
     *  - log file name
     *  - environment variables
     * to the Main Window. These info are for Main Window startup page.
     * 
     */
    handleWebsocketIpcConnectedOnDisplayWindow = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["websocket-ipc-connected-on-display-window"]) => {
        const mainProcess = this.getMainProcess();
        const windowId = data["windowId"];
        const reconnect = data["reconnect"];
        this.registerClient(eventMeta.wsClient, windowId);

        if (reconnect === true) {
            Log.debug("Reconnect for window", windowId);
            return;
        }

        const windowAgent = mainProcess.getWindowAgentsManager().getAgent(windowId);
        if (!(windowAgent instanceof DisplayWindowAgent)) {
            Log.error("Window", windowId, "is not a Display Window");
            return;
        }

        // lift the block in create window in DisplayWindowLifeCycleManager.createBrowserWindow()
        const lifeCycleManager = windowAgent.getDisplayWindowLifeCycleManager();
        const resolve = lifeCycleManager.getWebsocketIpcConnectedResolve();
        if (resolve === undefined) {
            Log.error(`Display window ${windowId} WebSocket IPC connected with no pending resolver.`);
        } else {
            resolve();
        }
    };

    handleWebsocketIpcConnectedOnMainWindow = (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["websocket-ipc-connected-on-main-window"]) => {

        // the main processes' ipc manager
        const mainProcess = this.getMainProcess();
        const windowId = data["windowId"];
        const reconnect = data["reconnect"];
        Log.info("register window", windowId, "for WebSocket IPC");

        this.registerClient(eventMeta.wsClient, windowId);

        if (reconnect === true) {
            return;
        }

        const windowAgent = mainProcess.getWindowAgentsManager().getAgent(windowId);
        if (!(windowAgent instanceof MainWindowAgent)) {
            return;
        }

        // lift the block in create window in MainWindowLifeCycleManager.createBrowserWindow()
        const lifeCycleManager = windowAgent.getMainWindowLifeCycleManager();
        const resolve = lifeCycleManager.websocketIpcConnectedResolve;
        lifeCycleManager.websocketIpcConnectedResolve = undefined;
        if (resolve === undefined) {
            Log.error(`Main window ${windowId} WebSocket IPC connected with no pending resolver.`);
        } else {
            resolve();
        }
    };

    // ------------------------- profiles ------------------------

    /**
     * Manually open a profiles file via GUI dialog <br>
     *
     * If more than one files are selected, pop up a message box. <br>
     *
     * Only invoked in main window in startup page.
     */
    handleOpenProfiles = async (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["open-profiles"]) => {
        const mainWindowAgent = this.getMainProcess().getWindowAgentsManager().getMainWindowAgent();
        if (mainWindowAgent === undefined) {
            return;
        }
        await mainWindowAgent.getMainWindowFile().openProfiles(data);
    };

    /**
     * Save a JSON format profiles file, and update corresponding data structure in main process. <br>
     *
     * If we are using an in-memory profiles object, save the profile as.
     *
     * @param eventMeta Metadata identifying the renderer window and its WebSocket connection.
     * @param {Record<string, any>} modifiedProfiles The JSON format profile
     * @returns {boolean} `true` if successfully save; `false` if failed.
     */
    handleSaveProfiles = async (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["save-profiles"]): Promise<boolean> => {
        const mainWindowAgent = this.getMainProcess().getWindowAgentsManager().getMainWindowAgent();
        if (mainWindowAgent === undefined) {
            return false;
        }
        return await mainWindowAgent.getMainWindowFile().saveProfiles(data);
    };

    // create new Profiles object
    handleSaveProfilesAs = async (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["save-profiles-as"]): Promise<boolean> => {
        const mainWindowAgent = this.getMainProcess().getWindowAgentsManager().getMainWindowAgent();
        if (mainWindowAgent === undefined) {
            return false;
        }
        return await mainWindowAgent.getMainWindowFile().saveProfilesAs(data);
    };

    /**
     * Invoked upon the profile is selected. <br>
     */
    handleProfileSelected = async (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["profile-selected"]): Promise<any> => {
        const { selectedProfileName, args } = data;
        const mainProcess = this.getMainProcess();
        mainProcess.initializeFromProfile(selectedProfileName, args);
    };

    // ------------------------- window agents ------------------------

    /**
     * Bring up main window <br>
     *
     * If main window is still opened, bring it to front. <br>
     *
     * If main window is closed, re-create the window. <br>
     *
     * (1) create main window's browser window, like in this.createMainWindow() <br>
     *
     * (2) send profiles to main window, like in this.createMainWindow() <br>
     *
     * (3) tell main window to show this profile's page, like this.handleProfileSelected(). Ignore command line parameters. <br>
     *
     */
    handleBringUpMainWindow = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["bring-up-main-window"]) => {
        await this.getMainProcess().getWindowAgentsManager().bringUpMainWindow();
    };

    /**
     * Basically the same as profile-selected handler
     */
    handleOpenDefaultDisplayWindows = async (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["open-default-display-windows"]) => {
        await this.getMainProcess().getWindowAgentsManager().openDefaultDisplayWindows(data["windowId"]);
    };

    /**
     * create a blank display window, the same effect as the handleOpenTdlFile() with tdlFileNames = []
     * This event can be sent from either the Main Window or a Display Window.
     *
     * @param displayWindowId the window ID that initiated the creation of blank display window
     */
    handleCreateBlankDisplayWindow = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["create-blank-display-window"]) => {
        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["windowId"]);
        if ((windowAgent instanceof DisplayWindowAgent) || windowAgent instanceof MainWindowAgent) {
            windowAgent.getWindowAgentsManager().createBlankDisplayWindow(data["windowId"]);
        }
    };

    /**
     * This event can be sent from either the Main Window or a Display Window.
     */
    handleFocusWindow = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["focus-window"]) => {
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const displayWindowAgent = windowAgentsManager.getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.focus();
        }
    };

    /**
     * Try to close the window GUI. 
     * 
     * This is the first step in closing a window. 
     * All the related data are handled in later events emitted by BrowserWindow such as "window-will-be-closed"
     * This event can be sent from either the Main Window or a Display Window.
     */
    handleCloseWindow = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["close-window"]) => {
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const windowAgent = windowAgentsManager.getAgent(data["displayWindowId"]);
        if ((windowAgent instanceof DisplayWindowAgent) || (windowAgent instanceof MainWindowAgent)) {
            windowAgent.close();
        }
    };

    // ------------------------- window lifecycle ------------------------

    /**
     * Set display/main window title
     *
     * @param {string} windowId Window ID
     * @param {string} newTitle New title
     */
    handleSetWindowTitle = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["set-window-title"]) => {
        const { windowId, newTitle, modified } = data;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const displayWindowAgent = windowAgentsManager.getAgent(windowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            if (typeof modified === "string" && modified.length > 0) {
                displayWindowAgent.setModified(true);
            } else {
                displayWindowAgent.setModified(false);
            }
            const browserWindow = displayWindowAgent.getBrowserWindow();
            if (browserWindow !== undefined && !(browserWindow instanceof BrowserView)) {
                browserWindow.setTitle(newTitle);
            }
        }
    };

    handleWindowWillBeClosedUserSelect = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["window-will-be-closed-user-select"]) => {
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const displayWindowAgent = windowAgentsManager.getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowLifeCycleManager().handleWindowWillBeClosedUserSelect(data);
        }
    };

    /**
     * When the Root element of the new TDL in display window is rendered for the first time
     * The display window sends back this message to notify the main
     * process to show the pre-loaded window and update various fields. In this way, the pre-loaded window
     * does not flash.
     */
    handleNewTdlRendered = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["new-tdl-rendered"]) => {

        const { displayWindowId, windowName, tdlFileName, mode } = data;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const displayWindowAgent = windowAgentsManager.getAgent(displayWindowId);

        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel handling new TDL rendered event.`);
            return;
        }
        const lifeCycleManager = displayWindowAgent.getDisplayWindowLifeCycleManager();
        const resolve = lifeCycleManager.getNewTdlRenderedResolve();
        lifeCycleManager.setNewTdlRenderedResolve(undefined);
        if (resolve === undefined) {
            Log.error(`Display window ${displayWindowId} new TDL rendered with no pending resolver.`);
        } else {
            resolve({ windowName, tdlFileName });
        }
    };

    handleZoomWindow = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["zoom-window"]) => {
        const { displayWindowId, zoomDirection } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            const zoomFactor = displayWindowAgent.getZoomFactor();
            if (zoomDirection === "in") {
                displayWindowAgent.setZoomFactor(Math.min(zoomFactor + 0.05, 2));
            } else if (zoomDirection === "out") {
                displayWindowAgent.setZoomFactor(Math.max(zoomFactor - 0.05, 0.25));
            }
        }
    };

    handleMoveWindow = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["move-window"]) => {
        const displayWindowId = data["displayWindowId"];
        const dx = data["dx"];
        const dy = data["dy"];
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            const browserWindow = displayWindowAgent.getBrowserWindow();
            if (browserWindow instanceof BrowserWindow) {
                const bounds = browserWindow.getBounds();
                browserWindow.setBounds({
                    x: bounds.x + dx,
                    y: bounds.y + dy,
                    width: bounds.width,
                    height: bounds.height
                });
            } else {
                Log.error(`No browser window for display window ${displayWindowId}. Cancel moving window.`);
            }
        } else {
            Log.error(`No such display window ${displayWindowId}. Cancel moving window.`);
        }
    }

    handleSetWindowAlwaysOnTop = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["set-window-always-on-top"]) => {
        const displayWindowId = data["displayWindowId"];
        const state = data["state"];
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            const browserWindow = displayWindowAgent.getBrowserWindow();
            if (browserWindow instanceof BrowserWindow) {
                browserWindow.setAlwaysOnTop(state);
            } else {
                Log.error(`No browser window for display window ${displayWindowId}. Cancel setting always on top.`);
            }
        } else {
            Log.error(`No such display window ${displayWindowId}. Cancel setting always on top.`);
        }
    }

    /**
     * script is full path or empty string
     */
    handleWindowAttachedScript = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["window-attached-script"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowAttachedScript().handleWindowAttachedScript(data);
        } else {
            Log.error("Cannot set mode for a non-display-window");
        }
    };

    handleDuplicateDisplay = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["duplicate-display"],) => {
        const { options } = data;
        const { windowId, tdl, mode, externalMacros } = options;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        windowAgentsManager.createDisplayWindow(
            {
                tdl: tdl,
                mode: mode,
                // always editable
                editable: true,
                tdlFileName: "",
                macros: externalMacros,
                replaceMacros: true,
                hide: false,
                windowId: windowId,
            },
        );
    };

    /**
     * client sends a ping every 10 seconds or when a new tdl is rendered
     *
     * if the server does not receive the ping in 30 seconds, it will clear the resource
     */
    handlePing = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["ping"]) => {
        const { displayWindowId } = data;
        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (windowAgent instanceof DisplayWindowAgent) {
            windowAgent.updateHeartBeat();
            windowAgent.sendFromMainProcess("pong", data)
        } else if (windowAgent === undefined) {
            Log.error(`No such display window ${displayWindowId}. Cancel ping response.`);
        } else {
            Log.error(`Cannot respond to ping for non-display window ${displayWindowId}.`);
        }
    }

    // ------------------------- display window files ------------------------

    /**
     * Handle open tdl files request from MainWindow and DisplayWindow
     * This event can be sent from either the Main Window or a Display Window.
     * 
     * Open one or more TDL files, create Display Window for each TDL file.
     * 
     * A TDL file may be .tdl, .db, .bob, .edl, .stp, and .template
     * 
     *  - for desktop mode, it create an electron.js BrowserWindow (or replace the preloaded BrowserWindow)
     *  - for web mode, it opens new tab for the first tdl file
     * 
     * There are 4 cases depending on parameters `tdl` and `tdlFileNames`
     * 
     *  (1) if `tdl` is defined, open the new display window with this tdl content.
     *      open-display-from-tdl
     * 
     *  (2) if `tdlFileNames` is undefined, show file open prompt, let the user select one or more
     *      TDL files to open
     *      select-and-open-tdl-files
     * 
     *  (3) if `tdlFileNames` is an empty array, create a blank display window, with editing mode
     *      create-blank-display-window
     * 
     *  (4) if `tdlFileNames` is a non-empty string array, the strings are considered as TDL file names
     *      open each one in separate Display Window
     *      open-display-files
     * 
     * @param tdl the JSON object that represents the TDL
     * 
     * @param tdlFileNames undefined or string array, TDL file names, can be absolute or relative
     * 
     * @param mode editing or operating
     * 
     * @param editable if the display is editable
     * 
     * @param macros the externally provided macros, it will append to the profile-provided macros
     *               but it may be overridden by the TDL-provided macros
     * 
     * @param replaceMacros whether to replace the macros 
     * 
     * @param currentTdlFolder a folder that is used for resolving the TDL file absolute path
     *                         it has the highest priority in TDL path resolution
     * 
     * @param windowId the window ID that initiated this TDL file open
     *
     * @param sendContentsToWindow whether to send file back to display window, only used by .db 
     */
    handleOpenTdlFiles = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["open-tdl-file"]) => {

        let { tdl, tdlFileNames, windowId, mode, editable, macros, replaceMacros, currentTdlFolder } = data;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();

        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("Profile not selected!");
            return;
        }

        let windowAgent: MainWindowAgent | DisplayWindowAgent | undefined = windowAgentsManager.getAgent(windowId);

        if (windowAgent === undefined) {
            Log.error(`Cannot find window with ID ${windowId}. Cancel opening TDL file.`);
            return;
        } else if (windowAgent instanceof DisplayWindowAgent) {
            await windowAgent.getDisplayWindowFile().openTdlFiles(data);
            return;
        } else if (windowAgent instanceof MainWindowAgent) {
            await windowAgent.getMainWindowFile().openTdlFiles(data);
            return;
        } else {
            Log.error(`Unsupported window agent type for window ${windowId}. Cancel opening TDL file.`);
        }
    };


    handleReloadTdlFile = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["reload-tdl-file"]) => {

        const { displayWindowId, tdlFileName, mode, editable, externalMacros, replaceMacros } = data;

        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();

        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("Profile not selected!");
            return;
        }

        let displayWindowAgent = windowAgentsManager.getAgent(displayWindowId);

        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowFile().reloadTdlFile(data, selectedProfile);
        } else {
            Log.error(`Unsupported window agent type for window ${displayWindowId}. Cancel opening TDL file.`);
        }
    };

    handleLoadDbFileContents = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["load-db-file-contents"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel loading db file contents.`);
            return;
        }

        await displayWindowAgent.getDisplayWindowFile().loadDbFileContents(data);
    };

    /**
     * Manually or automatically tdl file. <br>
     *
     * If saved successfully, always tell the display window about the saved tdl file name, as it may be changed.
     *
     * @param {type_tdl} tdl The JSON-style object
     * @param {string} tdlFileName The file name to be saved. If the file name is empty, use dialog to save as.
     */
    handleSaveTdlFile = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["save-tdl-file"]) => {
        const { windowId } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(windowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${windowId}. Cancel saving file.`);
            return;
        }

        displayWindowAgent.getDisplayWindowFile().saveTdlFile(data);
    };

    /**
     * Save any type of data to a file
     */
    handleSaveDataToFile = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["save-data-to-file"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel saving file.`);
            return;
        }
        displayWindowAgent.getDisplayWindowFile().saveDataToFile(data);
    };

    handleSaveTextFile = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["save-text-file"]): boolean => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            return displayWindowAgent.getDisplayWindowTextEditor().handleSaveTextFile(data);
        } else {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel saving text file ${data["fileName"]}.`);
            return false;
        }
    };

    handleOpenTextFile = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["open-text-file"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await displayWindowAgent.getDisplayWindowTextEditor().handleOpenTextFile(data);
        } else {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel opening text file ${data["fileName"]}.`);
        }
    };

    /**
     * Handle the file path input from the renderer process. <br>
     *
     * This is typically invoked when the user manually types in a file path (e.g. in SSH server mode)
     * instead of using a native file dialog. <br>
     *
     * It resolves the pending file selection promise on the corresponding window file helper
     * with the provided file name.
     *
     * This event can be sent from either the Main Window or a Display Window.
     *
     * @param {string} windowId The ID of the window that requested the file path input.
     * @param {string} fileName The file path entered by the user.
     */
    handleInputFilePath = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["input-file-path"]) => {
        const { windowId, fileName } = data;
        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(windowId);
        if (windowAgent instanceof MainWindowAgent) {
            const resolveFunc = windowAgent.getMainWindowFile().selectFileInputResolve;
            resolveFunc(fileName);
        } else if (windowAgent instanceof DisplayWindowAgent) {
            const resolveFunc = windowAgent.getDisplayWindowFile().selectFileInputResolve;
            resolveFunc(fileName);
        } else {
            Log.error();
        }
    };

    /**
     * Handle a file selection request from the renderer process. <br>
     *
     * This validates that the request includes a target display window ID, normalizes the optional
     * initial file name to an empty string, and forwards the request to the corresponding
     * `DisplayWindowFile` helper for native file selection handling.
     *
     * @param eventMeta Metadata identifying the renderer window and its WebSocket connection.
     * @param {IpcDispWinToMainProc["select-a-file"]} data The file selection request payload.
     */
    handleSelectAFile = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["select-a-file"]) => {
        let { options, fileName1, } = data;
        if (fileName1 === undefined) {
            fileName1 = "";
        }

        const displayWindowId = options["displayWindowId"];
        if (displayWindowId === undefined) {
            Log.error("select-a-file request missing displayWindowId. Cancel selecting file.");
            return;
        }

        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowFile().selectAFile(data);
        } else {
            Log.error(`No such display window ${displayWindowId}. Cancel selecting file.`);
        }
    };

    handleFetchFolderContent = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["fetch-folder-content"]) => {

        const { displayWindowId } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowFile().readFolder(data);
        } else {
            Log.error(`No such display window ${displayWindowId}. Cancel reading folder content.`);
        }
    };

    handleFileBrowserCommand = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["file-browser-command"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            return;
        }
        displayWindowAgent.getDisplayWindowFileBrowser().executeFileBrowserCommand(data);
    };

    /**
     * the client wants a thumbnail of a TDL file
     */
    handleFetchThumbnail = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["fetch-thumbnail"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel fetching thumbnail.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowFileBrowser().fetchThumbnail(data);
    };

    handleFileConverterCommand = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["file-converter-command"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowFile().executeFileConverterCommand(data);
        } else {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel file converter command.`);
        }
    };

    handleSaveVideoFile = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["save-video-file"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowFile().saveVideoFile(data);
        }
    };

    handleGetMediaContent = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["get-media-content"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowFile().getMediaContent(data);
        } else {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel getting media content for ${data["fullFileName"]}.`);
        }
    };

    // ------------------------- main process resources ------------------------

    handleGetSymbolGallery = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["get-symbol-gallery"]) => {
        this.getMainProcess().getSymbolGallery().handleGetSymbolGallery(data);
    };

    // ------------------------- embedded display ------------------------

    handleReadEmbeddedDisplayTdl = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["read-embedded-display-tdl"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await displayWindowAgent.getDisplayWindowEmbeddedDisplay().handleReadEmbeddedDisplayTdl(data);
        } else {
            Log.info("Cannot find Display Window Agent for", data["displayWindowId"]);
        }
    };

    // ------------------------- channel access ------------------------

    /**
     * Get the data, always time out <br>
     *
     * It should be invoked after the meta data is obtained, otherwise we do not know the
     */
    handleTcaGet = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["tca-get"]) => {
        const displayWindowId = eventMeta.windowId;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel TCA GET for ${data["channelName"]}.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowChannel().handleTcaGet(data);
    };

    handleIaGet = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["ia-get"]) => {
        const displayWindowId = eventMeta.windowId;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel TCA GET for ${data["channelName"]}.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowChannel().handleIaGet(data);
    };

    /**
     * Get the meta data, it is assumed
     */
    handleTcaGetMeta = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["tca-get-meta"]) => {
        const displayWindowId = eventMeta["windowId"];
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel TCA GET META for ${data["channelName"]}.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowChannel().handleTcaGetMeta(data);
    };

    handleIaGetMeta = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["ia-get-meta"]) => {
        const displayWindowId = eventMeta["windowId"];
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel IA GET META for ${data["channelName"]}.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowChannel().handleIaGetMeta(data);
    };

    handlePvaGetMeta = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["pva-get-meta"]) => {
        const displayWindowId = eventMeta.windowId;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel fetching PVA type for ${data["channelName"]}.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowChannel().handlePvaGetMeta(data);
    };


    handlePvaGet = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["pva-get"]) => {
        const displayWindowId = eventMeta.windowId;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel Getting PVA value for ${data["channelName"]}.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowChannel().handlePvaGet(data);
    };

    handleTcaMonitor = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["tca-monitor"]) => {
        const displayWindowId = eventMeta.windowId;
        const { channelName } = data;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const displayWindowAgent = windowAgentsManager.getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.tcaMonitor(channelName);
        } else {
            Log.error(`No such display window ${displayWindowId}. Cancel TCA MONITOR for ${channelName}.`);
        }
    };

    handleTcaDestroy = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["tca-destroy"]) => {
        const { displayWindowId, channelName } = data;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const displayWindowAgent = windowAgentsManager.getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.removeChannel(channelName);
        } else {
            Log.error(`No such display window ${displayWindowId}. Cancel TCA DESTROY for ${channelName}.`);
        }
    };

    /**
     * Put value.  <br>
     *
     * If this channel already exists, use the existing one. If not, create a temporary one. <br>
     *
     * (1) Create a temporary channel if necessary. <br>
     *
     * (2) PUT operation. If the timeout is `undefined`, it never times out. <br>
     *
     * (3) if the channel is temporary, destroy it softly (if other display windows are using it, then don't destroy)
     *
     * @param {type_dbrData} dbrData The data that will be put
     * @param {string} channelName Channel name
     * @param {number | undefined} ioTimeout Timeout [second]. If `undefined`, never time out.
     */
    handleTcaPut = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["tca-put"],) => {
        const displayWindowId = eventMeta["windowId"];
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel TCA PUT for ${data["channelName"]}.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowChannel().handleTcaPut(data);
    };

    handlePvaPut = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["pva-put"],) => {
        const displayWindowId = eventMeta["windowId"];
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel PVA PUT for ${data["channelName"]}.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowChannel().handlePvaPut(data);
    };

    handleRequestArchiveData = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["request-archive-data"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            return;
        }

        // ------------ sql --------------
        const sql = this.getMainProcess().getSql();
        if (sql === undefined) {
            Log.error("Cannot obtain archive data for", data["channelName"], "from", data["startTime"], "to", data["endTime"]);
        } else {
            const result = await sql.requestArchiveData(data["channelName"], data["startTime"], data["endTime"]);
            if (result !== undefined) {
                // do not process data in main process, the resouce is more precious in the main process
                displayWindowAgent.sendFromMainProcess("new-archive-data", {
                    ...data,
                    archiveData: result,
                });
            }
        }

        // ----------- archiver appliance -------------
        const aas = this.getMainProcess().getArchiverAppliances();
        const results = await aas.requestArchiveData(data["channelName"], data["startTime"], data["endTime"], true);
        for (const result of results) {
            if (result !== undefined) {
                // do not process data in main process, the resouce is more precious in the main process
                displayWindowAgent.sendFromMainProcess("new-archive-data", {
                    ...data,
                    archiveData: result,
                });
            }
        }
    }

    // ------------------------- EPICS services ------------------------

    handleEpicsStats = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["epics-stats"]) => {

        const channelAgentsManager = this.getMainProcess().getChannelAgentsManager();
        const epicsContext = channelAgentsManager.getContext();
        if (epicsContext === undefined) {
            Log.error("EPICS context not initialized");
            return;
        }

        const epicsStats = channelAgentsManager.generateEpicsStats();

        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.sendFromMainProcess("epics-stats-reply", {
                widgetKey: data["widgetKey"],
                epicsStats: epicsStats as any,
            });
        }
    }

    handleCaSnooperCommand = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["ca-snooper-command"]) => {
        if (data["command"] === "start") {
            // start ca snooper server if not exist yet
            this.getMainProcess().createCaSnooperServer(data["displayWindowId"]);
        } else if (data["command"] === "stop") {
            const caSnooperServer = this.getMainProcess().getCaSnooperServer();
            if (caSnooperServer !== undefined) {
                caSnooperServer.stopCaSnooperServer(data["displayWindowId"]);
            }
        }
    }

    handleRequestEpicsDbd = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["request-epics-dbd"]) => {
        const dbd = this.getMainProcess().getChannelAgentsManager().getDbd();
        const menus = dbd.getMenus();
        const recordTypes = dbd.getRecords();
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.sendFromMainProcess("request-epics-dbd-reply", {
                widgetKey: data["widgetKey"],
                menus: menus,
                recordTypes: recordTypes,
            })
        }
    }

    handleCaswCommand = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["ca-sw-command"]) => {
        if (data["command"] === "start") {
            // start ca sw server if not exist yet
            this.getMainProcess().createCaswServer(data["displayWindowId"]);
        } else if (data["command"] === "stop") {
            const caswServer = this.getMainProcess().getCaswServer();
            if (caswServer !== undefined) {
                caswServer.stopCaswServer(data["displayWindowId"]);
            }
        }
    }

    // ------------------------- context menu ------------------------

    handleShowContextMenu = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["show-context-menu"]) => {
        let { mode, displayWindowId, widgetKeys, options } = data;
        if (options === undefined) {
            options = {};
        }
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.showContextMenu(mode, widgetKeys, options);
        }
    };


    handleShowContextMenuSidebar = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["show-context-menu-sidebar"]) => {
        let { mode, widgetKeys, options, displayWindowId } = data;
        if (options === undefined) {
            options = {};
        }
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.showContextMenuSidebar(mode, widgetKeys, options);
        }
    };

    handleMainWindowShowContextMenu = (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["main-window-show-context-menu"]) => {
        const { menu } = data;
        const mainWidowAgent = this.getMainProcess().getWindowAgentsManager().getMainWindowAgent();
        if (mainWidowAgent !== undefined) {
            mainWidowAgent.showContextMenu(menu);
        } else {
            Log.error("No main window agent. Cancel showing main window context menu.");
        }
    };

    // ------------------------- utilities ------------------------

    /**
     * Create a utility window.
     *
     * Applicable to desktop and web mode.
     * This event can be sent from either the Main Window or a Display Window.
     *
     * @param utilityType "Probe" | "PvTable" | "DataViewer" | "ProfilesViewer" | "LogViewer" | "TdlViewer" | "TextEditor" | "Terminal" | "Calculator" | "ChannelGraph" | "CaSnooper" | "Casw" | "Help" | "PvMonitor" | "FileConverter" | "Talhk" | "FileBrowser" | "SeqGraph"
     *
     * @param utilityOptions The option for this utility
     *
     * @param windowId The display or main window ID that initiates the creation of utility window
    */
    createUtilityDisplayWindow = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["create-utility-display-window"]) => {
        const { utilityType, utilityOptions, windowId } = data;
        this.getMainProcess().getWindowAgentsManager().getUtilityWindowFactory().createUtilityDisplayWindow(utilityType, utilityOptions, windowId);
    };

    handleProcessesInfo = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["processes-info"]) => {
        const processesInfo = await this.getMainProcess().getRuntimeInfo(data);

        // send back
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.sendFromMainProcess("processes-info-reply", {
                widgetKey: data["widgetKey"],
                processesInfo: processesInfo,
            });
        }
    }

    handleTerminalCommand = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["terminal-command"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.getDisplayWindowTerminal().executeTerminalCommand(data);
        } else {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel terminal command ${data["command"]}.`);
        }
    }

    handleTakeScreenShot = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["take-screenshot"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            if (data['destination'] === "file") {
                displayWindowAgent.takeScreenshot();
            } else if (data["destination"] === "clipboard") {
                displayWindowAgent.takeScreenshotToClipboard();
            } else if (data["destination"] === "folder") {
                displayWindowAgent.takeScreenshotToFolder();
            } else {
                Log.error(`Unsupported screenshot destination ${data["destination"]} for display window ${data["displayWindowId"]}. Cancel taking screenshot.`);
            }
        } else {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel taking screenshot.`);
        }
    }

    handlePrintDisplayWindow = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["print-display-window"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.print();
        }
    }

    handleRegisterLogViewer = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["register-log-viewer"]) => {
        // logs.registerLogViewer(info);
    }

    // ------------------------- actions ------------------------

    /**
     * This event can be sent from either the Main Window or a Display Window.
     */
    handleOpenWebpage = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["open-webpage"]) => {
        let { url } = data;
        // replace ${tdm_root} with the root path of TDM
        url = url.replace("${tdm_root}", path.join(__dirname, "..", "..", ".."));
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        windowAgentsManager.createWebDisplayWindow(url);
    };

    handleExecuteCommand = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["execute-command"]) => {
        this.getMainProcess().getRpc().executeCommand(data);
    }

    // ------------------------- getters and setters ------------------------

    getMainProcess = () => {
        return this._mainProcess;
    };

    // getMainProcessId = () => {
    //     return this.getMainProcess().getProcessId();
    // };

    getEventListeners = () => {
        return this.eventListeners;
    };

    setMainProcess = (mainProcess: MainProcess) => {
        this._mainProcess = mainProcess;
    };

    getWsServer = () => {
        return this._wsServer;
    };

    getPort = () => {
        return this._port;
    };

    setPort = (newPort: number) => {
        this._port = newPort;
    };


    getClients = () => {
        return this.clients;
    };

}
