import { DisplayWindowChannel } from "../windows/DisplayWindow/DisplayWindowChannel";
import { BrowserWindow } from "electron";
import { MainProcess } from "../mainProcess/MainProcess";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import path from "path";
import { pathToFileURL } from "url";
import { channelKey, ChannelProtocol } from "../../common/Epics";
import { Log } from "../../common/Log";
import { MainWindowAgent } from "../windows/MainWindow/MainWindowAgent";
import { IpcDispWinToMainProc, IpcMainProcToDispWin, IpcMainWinToMainProc, isIpcDispWinToMainProcEventName, isIpcMainWinToMainProcEventName, verifyIpcDispWinToMainProcEvent, verifyIpcMainWinToMainProcEvent } from "../../common/types/IpcEventArgType";
import { WebSocketServer, WebSocket, RawData } from "ws";
import { IncomingMessage } from "http";
import { createOriginVerifier, isDesktopWindowOrigin, isWebPageOrigin } from "./webSocketOrigin";
import { DisconnectedDisplays, disconnectedDisplayLifetimeMs, unvisitedDisplayLifetimeMs } from "./DisconnectedDisplays";
import { getWebRefusal } from "./webRequests";
import { requestArchiveData } from "../archive/requestArchiveData";

type ipc_event_meta = {
    wsClient: WebSocket
    windowId: string
}

/** The requests for the metadata of a PV, and its protocol */
const metadataRequests: Partial<Record<keyof IpcDispWinToMainProc, ChannelProtocol>> = {
    "ca-get-meta": ChannelProtocol.CA,
    "pva-get-meta": ChannelProtocol.PVA,
    "local-channel-get-meta": ChannelProtocol.LOC,
    "global-channel-get-meta": ChannelProtocol.GLB,
};

/** The browser does not connect to these ports, they belong to other services. */
const portsRefusedByBrowser = [4045, 4190, 5060, 5061];

const skipRefusedPorts = (port: number): number => portsRefusedByBrowser.includes(port) ? skipRefusedPorts(port + 1) : port;

/**
 * The WebSocket transportation has no `undefined`: a client sends null, or leaves the field out
 */
const nullToUndefined = (key: string, value: unknown) => value === null ? undefined : value;

/**
 * Manage IPC messages sent from renderer process.
 * 
 * It contains all the listener callbacks for all the events from renderer process, i.e. sendFromRendererProcess('event-name', option: {...})
 */
export class IpcManagerOnMainProcess {
    private readonly _mainProcess: MainProcess;
    private _wsServer: WebSocketServer | undefined;
    private _port: number;
    /** Settles when the port is final, in desktop mode. A window that gets an occupied port could never connect. */
    readonly portPromise: Promise<void>;
    private _portResolve: () => void = () => { };
    private clients: Record<string, WebSocket> = {};
    // only used in web mode
    private readonly _disconnectedDisplays: DisconnectedDisplays;

    constructor(mainProcess: MainProcess, port = 4000 + Math.floor(Math.random() * 1000)) {
        this._mainProcess = mainProcess;
        this._port = skipRefusedPorts(port);
        this._disconnectedDisplays = new DisconnectedDisplays(this.releaseDisplay);
        this.portPromise = new Promise((resolve) => {
            this._portResolve = resolve;
        });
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
        this._wsServer = websocketServer;

        /**
         * In desktop mode, if the port is occupied, try the next port
         *
         * In web mode the errors of the HTTP server also arrive here, they are handled in WebServer
         */
        websocketServer.on("error", (err: Error) => {
            if (mainProcessMode === "desktop" && err["message"].includes("EADDRINUSE")) {
                const nextPort = skipRefusedPorts(this.getPort() + 1);
                Log.info('-1', `IPC: Port ${this.getPort()} is occupied, try port ${nextPort} for websocket IPC server`);
                this.setPort(nextPort);
                this.createWebSocketIpcServer();
            } else {
                Log.error("WebSocket for IPC error:", err)
                // the windows tell that they have no connection
                this._portResolve();
            }
        });

        /**
         * listen to connection from renderer process, each wsClient is a renderer window
         * 
         * the renderer process will try to connect this websocket server when the display window becomes operating mode
         */
        websocketServer.on("connection", (wsClient: WebSocket, request: IncomingMessage) => {
            const clientAddress = `${request.socket.remoteAddress}:${request.socket.remotePort}`;
            Log.info(`WebSocket IPC Server got a connection from ${clientAddress}`);

            if (mainProcessMode === "web") {
                // the operating system finds out if the other side has disappeared without closing the connection
                request.socket.setKeepAlive(true, 60 * 1000);
            }

            wsClient.on("message", (messageBuffer: RawData) => {
                try {
                    const text = messageBuffer.toString();
                    // the reviver is slow because it is called for each value, most messages do not need it
                    const message = text.includes("null") ? JSON.parse(text, nullToUndefined) : JSON.parse(text);
                    Log.debug("IPC websocket server received message", message);
                    this.handleMessage(wsClient, message);
                } catch (e) {
                    Log.error(e);
                }
            });

            wsClient.on("error", (err: Error) => {
                Log.error(`Window ${this.getWindowIdFromWsClient(wsClient)} WebSocket ${clientAddress} got an error`, err);
            });

            // websocket connection closed
            // if the display window is still alive, it will try to reconnect
            wsClient.on("close", (code: number, reason: Buffer) => {
                const windowId = this.getWindowIdFromWsClient(wsClient);
                if (windowId === undefined) {
                    // the window is closed, or it uses another connection now
                    return;
                }
                // [info] Window 0-4 WebSocket closed: 127.0.0.1:56612, Error code: 1006 
                Log.error(`Window ${windowId} WebSocket closed:`, `${clientAddress}, Error code:`, code, reason.toString());
                delete this.getClients()[windowId];
                this.releasePushButtons(windowId);
                this.keepDisplayWithoutPage(windowId, disconnectedDisplayLifetimeMs);
            });
        });
    };

    /**
     * Obtain the window ID from the websocket client
     */
    private getWindowIdFromWsClient = (wsClient: WebSocket): undefined | string => {
        for (const [windowId, client] of Object.entries(this.getClients())) {
            if (client === wsClient) {
                return windowId;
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
            verifyClient: createOriginVerifier(
                "WebSocket IPC server",
                (request) => webServer.isOwnPage(request.url) || isWebPageOrigin(request.headers),
                "If this is the public address of TDM, the page was opened before TDM was started again and must be reloaded."
            ),
        });

        return websocketServer;
    }

    /**
     * Create a localhost (127.0.0.1) web server if we are in desktop mode
     */
    private createWebSocketIpcServerDesktopMode = () => {
        const websocketServer = new WebSocketServer({
            host: "127.0.0.1",
            port: this.getPort(),
            verifyClient: createOriginVerifier("WebSocket IPC server", (request) => isDesktopWindowOrigin(request.headers["origin"])),
        });
        websocketServer.once("listening", () => {
            const address = websocketServer.address();
            if (typeof address === "object" && address) this.setPort(address.port);
            this._portResolve();
        });
        return websocketServer;
    }

    // ---------------------------- websocket message ---------------------------

    /**
     * Handle websocket message from client
     */
    handleMessage = (wsClient: WebSocket, message: { processId: string; windowId: string; eventName: string; data: any[] }) => {
        const { windowId, eventName } = message;
        const [data] = message["data"];

        // verify event name and data type
        if (windowId === "0") {
            // from main window
            if (!isIpcMainWinToMainProcEventName(eventName)) {
                Log.error(`Invalid MainWindow IPC event: ${String(eventName)}`);
                return;
            }
            verifyIpcMainWinToMainProcEvent(eventName, data);
        } else {
            // from display window
            if (!isIpcDispWinToMainProcEventName(eventName)) {
                Log.error(`Invalid DisplayWindow IPC event: ${String(eventName)}`);
                return;
            }
            verifyIpcDispWinToMainProcEvent(eventName, data);
        }

        if (this.getMainProcess().getMainProcessMode() === "web" && this.isRefusedInWebMode(windowId, eventName, data)) {
            return;
        }

        this.invokeEventListener(eventName, { wsClient: wsClient, windowId: windowId }, data);
    };

    /**
     * Every event of a web page passes here before it is handled. If it is refused, the user of the page gets a message.
     */
    private isRefusedInWebMode = (windowId: string, eventName: string, data: any): boolean => {
        // there is no main window in web mode, its events can start and end TDM and replace the profiles
        const refusal = windowId !== "0" && isIpcDispWinToMainProcEventName(eventName)
            ? getWebRefusal(eventName, data, this.getMainProcess().getRawArgs()["webFullAccess"] === true)
            : [];
        if (refusal === undefined) {
            return false;
        }
        Log.error(`Refused ${eventName} from the web page of window ${windowId}`, ...refusal);
        if (refusal.length > 0) {
            this.getMainProcess().getWindowAgentsManager().getAgent(windowId)?.showError(refusal);
        }
        return true;
    };

    /**
     * Most listeners are asynchronous, their errors are only visible here
     */
    private invokeEventListener = async (eventName: string, eventMeta: ipc_event_meta, data: any) => {
        try {
            await this.getEventListeners()[eventName]?.(eventMeta, data);
        } catch (e) {
            Log.error("Failed to handle IPC event", eventName, "from window", eventMeta["windowId"], e);
        }
    };

    /**
     * A window has only one connection. The previous one may still be half-open, e.g. after a network failure.
     */
    private registerClient = (client: WebSocket, windowId: string) => {
        Log.info("register window", windowId, "for WebSocket IPC");
        const previousClient = this.getClients()[windowId];
        this.getClients()[windowId] = client;
        this._disconnectedDisplays.remove(windowId);
        if (previousClient !== undefined && previousClient !== client) {
            this.releasePushButtons(windowId);
            previousClient.terminate();
        }
    }

    /**
     * The connection of a page has ended. The page cannot release a push button any more that is held down there, and
     * it does not try it later.
     */
    private releasePushButtons = (windowId: string) => {
        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(windowId);
        if (windowAgent instanceof DisplayWindowAgent) {
            windowAgent.getDisplayWindowChannelsManager().getHeldPushButtons().releaseAll();
        }
    };

    /**
     *
     * (1) terminate the connection with the client, do not use close() as the client may have been closed <br>
     *
     * (2) remove the WebSocket object from client list <br>
     */
    removeClient = (id: string) => {
        // (1)
        const wsClient = this.getClients()[id];
        // (2)
        delete this.getClients()[id];
        this._disconnectedDisplays.remove(id);
        wsClient?.terminate();
        Log.info("Remove websocket IPC client", id);
    };

    // ---------------------------- web page without connection ---------------------------

    /**
     * The display was just created, its page may never connect
     */
    handleDisplayCreated = (displayWindowId: string) => {
        this.keepDisplayWithoutPage(displayWindowId, unvisitedDisplayLifetimeMs);
    };

    /**
     * In desktop mode the display is released when its BrowserWindow is closed. In web mode there is no such event.
     */
    private keepDisplayWithoutPage = (displayWindowId: string, lifetimeMs: number) => {
        if (this.getMainProcess().getMainProcessMode() === "web") {
            this._disconnectedDisplays.add(displayWindowId, lifetimeMs);
        }
    };

    private releaseDisplay = (displayWindowId: string) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            Log.info("The web page of display", displayWindowId, "is not connected for a long time, release the display");
            displayWindowAgent.getDisplayWindowLifeCycleManager().handleWindowClosed();
        }
    };

    /**
     * Send a message to a page that does not belong to a display window (any more)
     */
    private sendToUnknownDisplay = <T extends keyof IpcMainProcToDispWin>(wsClient: WebSocket, displayWindowId: string, eventName: T, data: IpcMainProcToDispWin[T]) => {
        wsClient.send(JSON.stringify({ processId: "0", windowId: displayWindowId, eventName: eventName, data: data }));
    };

    /**
     * After a page has connected again, it asks for the metadata of all its PVs. If its display was released meanwhile,
     * these PVs do not get new values any more, so the page must not go on showing the last ones as if they were good.
     */
    private disconnectReleasedChannel = (wsClient: WebSocket, displayWindowId: string, eventName: keyof IpcDispWinToMainProc, bareChannelName: string) => {
        const protocol = metadataRequests[eventName];
        const channelName = protocol === undefined ? undefined : channelKey(protocol, bareChannelName);
        if (channelName !== undefined) {
            // without an ioId, the request has no result and is not repeated
            this.sendToUnknownDisplay(wsClient, displayWindowId, "channel-disconnected", { channelName });
        }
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
        this.ipcMain.on("main-window-will-be-closed-user-select", this.handleMainWindowWillBeClosedUserSelect);
        this.ipcMain.on("new-tdl-rendered", this.handleNewTdlRendered);
        this.ipcMain.on("zoom-window", this.handleZoomWindow);
        this.ipcMain.on("move-window", this.handleMoveWindow);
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
        DisplayWindowChannel.register((event, handler) => {
            this.ipcMain.on(event, async ({ wsClient, windowId }, data) => {
                const agent = this.getMainProcess().getWindowAgentsManager().getAgent(windowId);
                if (agent instanceof DisplayWindowAgent) {
                    try {
                        await handler(agent.getDisplayWindowChannel(), data);
                    } catch (error) {
                        Log.error("Channel IPC failed", event, windowId, error);
                    }
                } else if (this.getMainProcess().getMainProcessMode() === "web") {
                    this.disconnectReleasedChannel(wsClient, windowId, event, data.channelName);
                }
            });
        });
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
        this.ipcMain.on("unregister-log-viewer", this.handleUnregisterLogViewer);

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
        this.getMainProcess().requestQuitTdmProcess(data["confirmToQuit"], eventMeta["windowId"]);
    }

    /**
     * The page of a display window has connected to the websocket IPC server, or connected again.
     *
     * This is the first communication between the renderer process and the main process via websocket-based
     * IPC mechanism. It lets `DisplayWindowLifeCycleManager.createBrowserWindow()` continue, which sends the
     * basic information and the TDL to the page. These steps are the same in desktop and web mode.
     */
    handleWebsocketIpcConnectedOnDisplayWindow = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["websocket-ipc-connected-on-display-window"]) => {
        const { windowId, reconnect } = data;

        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(windowId);
        if (!(windowAgent instanceof DisplayWindowAgent)) {
            if (this.getMainProcess().getMainProcessMode() === "desktop") {
                Log.info("Window", windowId, "was closed while its page was connecting");
            } else {
                Log.error("Window", windowId, "is not a Display Window");
                // the display was released while the page was disconnected, or the web server was restarted
                // do not register: this page must not take over the messages of another display
                this.sendToUnknownDisplay(eventMeta["wsClient"], windowId, "dialog-show-message-box", {
                    info: {
                        messageType: "error",
                        humanReadableMessages: ["This display is no longer open on the TDM server. Please reload the page."],
                        rawMessages: [],
                    }
                });
            }
            return;
        }

        this.registerClient(eventMeta["wsClient"], windowId);

        const lifeCycleManager = windowAgent.getDisplayWindowLifeCycleManager();
        // lift the block in create window in DisplayWindowLifeCycleManager.createBrowserWindow()
        // the first connection may have failed, then it is a reconnection that lifts the block
        const resolve = lifeCycleManager.getWebsocketIpcConnectedResolve();
        if (resolve !== undefined) {
            resolve();
        } else if (reconnect === true) {
            // the messages in the meantime did not reach the window
            Log.debug("Reconnect for window", windowId);
            lifeCycleManager.resendPendingTdl();
            windowAgent.getDisplayWindowChannelsManager().resendAfterReconnect();
        } else {
            Log.error(`Display window ${windowId} WebSocket IPC connected with no pending resolver.`);
        }
    };

    /**
     * The main window has connected to the websocket IPC server, or connected again.
     *
     * It lets `MainWindowLifeCycleManager.createBrowserWindow()` continue, which sends the port of the websocket
     * opener server and the contents of the startup page, e.g. all profiles, to the main window.
     */
    handleWebsocketIpcConnectedOnMainWindow = (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["websocket-ipc-connected-on-main-window"]) => {
        const { windowId, reconnect, hasProfiles, profilesFileName } = data;

        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(windowId);
        if (!(windowAgent instanceof MainWindowAgent)) {
            Log.error("Window", windowId, "is not a Main Window");
            return;
        }

        this.registerClient(eventMeta["wsClient"], windowId);

        // lift the block in create window in MainWindowLifeCycleManager.createBrowserWindow()
        const lifeCycleManager = windowAgent.getMainWindowLifeCycleManager();
        const resolve = lifeCycleManager.websocketIpcConnectedResolve;
        lifeCycleManager.websocketIpcConnectedResolve = undefined;
        if (resolve !== undefined) {
            resolve();
        } else if (reconnect === true) {
            // the messages in the meantime did not reach the window
            lifeCycleManager.resendAfterReconnect(hasProfiles === true && !this.isProfilesFileOutdated(profilesFileName));
        } else {
            Log.error(`Main window ${windowId} WebSocket IPC connected with no pending resolver.`);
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
     * Whether the main window still shows the profiles of the previous file, because another one was just opened, or was
     * opened while the page had no connection.
     *
     * @param shownFileName the file of the profiles on the page
     */
    private isProfilesFileOutdated = (shownFileName: string | undefined): boolean => {
        return shownFileName !== undefined && shownFileName !== this.getMainProcess().getProfiles().getFilePath();
    };

    /**
     * Invoked upon the profile is selected. <br>
     *
     * The present file can have another profile with this name. If the user has not seen it yet, nothing is started and
     * the page gets the present profiles.
     */
    handleProfileSelected = async (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["profile-selected"]) => {
        const { selectedProfileName, args, profilesFileName } = data;
        const mainProcess = this.getMainProcess();
        const lifeCycleManager = mainProcess.getWindowAgentsManager().getMainWindowAgent()?.getMainWindowLifeCycleManager();
        if (this.isProfilesFileOutdated(profilesFileName)) {
            Log.info(`Profile ${selectedProfileName} of ${profilesFileName} is not started, another profiles file was opened`);
            lifeCycleManager?.sendBasicMainWindowInfo();
            return;
        }
        await mainProcess.initializeFromProfile(selectedProfileName, args);
        if (mainProcess.getProfiles().getSelectedProfile() !== undefined) {
            lifeCycleManager?.handleProfileChosen();
        }
    };

    // ------------------------- window agents ------------------------

    /**
     * Bring up main window <br>
     *
     * If main window is still opened, bring it to front. <br>
     *
     * If main window is closed, re-create the window and let it show the page of the selected profile. <br>
     */
    handleBringUpMainWindow = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["bring-up-main-window"]) => {
        await this.getMainProcess().getWindowAgentsManager().bringUpMainWindow();
    };

    /**
     * Open the default displays of the selected profile again
     */
    handleOpenDefaultDisplayWindows = async (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["open-default-display-windows"]) => {
        await this.getMainProcess().getWindowAgentsManager().openDefaultDisplayWindows(data["windowId"]);
    };

    /**
     * create a blank display window, the same effect as the handleOpenTdlFiles() with tdlFileNames = []
     * This event can be sent from either the Main Window or a Display Window.
     *
     * @param displayWindowId the window ID that initiated the creation of blank display window
     */
    handleCreateBlankDisplayWindow = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["create-blank-display-window"]) => {
        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["windowId"]);
        if ((windowAgent instanceof DisplayWindowAgent) || windowAgent instanceof MainWindowAgent) {
            await windowAgent.getWindowAgentsManager().createBlankDisplayWindow(data["windowId"]);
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
            // it is " [Modified]" or empty
            displayWindowAgent.setModified(modified !== undefined && modified !== "");
            displayWindowAgent.getBrowserWindow()?.setTitle(newTitle);
        }
    };

    handleWindowWillBeClosedUserSelect = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["window-will-be-closed-user-select"]) => {
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const displayWindowAgent = windowAgentsManager.getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await displayWindowAgent.getDisplayWindowLifeCycleManager().handleWindowWillBeClosedUserSelect(data);
        }
    };

    handleMainWindowWillBeClosedUserSelect = async (eventMeta: ipc_event_meta, data: IpcMainWinToMainProc["main-window-will-be-closed-user-select"]) => {
        const mainWindowAgent = this.getMainProcess().getWindowAgentsManager().getMainWindowAgent();
        await mainWindowAgent?.getMainWindowLifeCycleManager().handleWindowWillBeClosedUserSelect(data);
    };

    /**
     * When the Root element of the new TDL in display window is rendered for the first time
     * The display window sends back this message to notify the main
     * process to show the pre-loaded window and update various fields. In this way, the pre-loaded window
     * does not flash.
     */
    handleNewTdlRendered = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["new-tdl-rendered"]) => {
        const { displayWindowId } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);

        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${displayWindowId}. Cancel handling new TDL rendered event.`);
            return;
        }
        displayWindowAgent.getDisplayWindowLifeCycleManager().handleNewTdlRendered(data);
    };

    handleZoomWindow = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["zoom-window"]) => {
        const { displayWindowId, zoomDirection } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            const zoomFactor = displayWindowAgent.getZoomFactor();
            if (zoomDirection === "in") {
                // the menu offers more than 200 %
                displayWindowAgent.setZoomFactor(Math.max(zoomFactor, Math.min(zoomFactor + 0.05, 2)));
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

    handleDuplicateDisplay = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["duplicate-display"]) => {
        const { options } = data;
        const { windowId, tdl, mode, externalMacros } = options;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        const originalWindowAgent = windowAgentsManager.getAgent(windowId);
        await windowAgentsManager.createDisplayWindow(
            {
                tdl: tdl,
                mode: mode,
                // always editable
                editable: true,
                tdlFileName: "",
                // the duplicate has no file, but it needs the same embedded displays, scripts and pictures
                baseFolder: originalWindowAgent instanceof DisplayWindowAgent ? originalWindowAgent.getTdlFolder() : undefined,
                macros: externalMacros,
                hide: false,
                windowId: windowId,
            },
        );
    };

    /**
     * client sends a ping every 10 seconds or when a new tdl is received
     *
     * if the client does not receive a pong for a while, it reconnects
     */
    handlePing = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["ping"]) => {
        const { displayWindowId } = data;
        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (windowAgent instanceof DisplayWindowAgent) {
            windowAgent.sendFromMainProcess("pong", data)
        } else {
            // a page that was told to reload, it should not try to reconnect
            this.sendToUnknownDisplay(eventMeta["wsClient"], displayWindowId, "pong", data);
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
     *
     *  (2) if `tdlFileNames` is undefined, show file open prompt, let the user select one or more
     *      TDL files to open
     *
     *  (3) if `tdlFileNames` is an empty array, create a blank display window, with editing mode
     *
     *  (4) if `tdlFileNames` is a non-empty string array, the strings are considered as TDL file names
     *      open each one in separate Display Window
     *
     * @param tdl the JSON object that represents the TDL
     * 
     * @param tdlFileNames undefined or string array, TDL file names, can be absolute or relative
     * 
     * @param mode editing or operating
     * 
     * @param editable if the display is editable
     * 
     * @param macros the externally provided macros, they come before the TDL-provided macros
     *
     * @param openedByHand the user has chosen the file, then the macros of the command line are added
     *
     * @param inSameWindow show the display in the window that asks for it instead of a new one
     *
     * @param currentTdlFolder a folder that is used for resolving the TDL file absolute path
     *                         it has the highest priority in TDL path resolution
     * 
     * @param windowId the window ID that initiated this TDL file open
     *
     * @param sendContentsToWindow whether to send file back to display window, only used by .db 
     */
    handleOpenTdlFiles = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["open-tdl-file"]) => {
        const { windowId } = data;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();

        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("Profile not selected!");
            return;
        }

        const windowAgent = windowAgentsManager.getAgent(windowId);

        if (windowAgent instanceof DisplayWindowAgent) {
            await windowAgent.getDisplayWindowFile().openTdlFiles(data);
        } else if (windowAgent instanceof MainWindowAgent) {
            await windowAgent.getMainWindowFile().openTdlFiles(data);
        } else {
            Log.error(`Cannot find window with ID ${windowId}. Cancel opening TDL file.`);
        }
    };

    handleReloadTdlFile = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["reload-tdl-file"]) => {
        const { displayWindowId } = data;
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();

        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("Profile not selected!");
            return;
        }

        const displayWindowAgent = windowAgentsManager.getAgent(displayWindowId);

        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await displayWindowAgent.getDisplayWindowFile().reloadTdlFile(data, selectedProfile);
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
     * Manually or automatically save tdl file. <br>
     *
     * If saved successfully, always tell the display window about the saved tdl file name, as it may be changed.
     *
     * @param {type_tdl} tdl The JSON-style object
     * @param {string} tdlFileName The file name to be saved. If the file name is empty, use dialog to save as.
     */
    handleSaveTdlFile = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["save-tdl-file"]) => {
        const { windowId } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(windowId);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${windowId}. Cancel saving file.`);
            return;
        }

        await displayWindowAgent.getDisplayWindowFile().saveTdlFile(data);
    };

    /**
     * Save any type of data to a file
     */
    handleSaveDataToFile = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["save-data-to-file"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel saving file.`);
            return;
        }
        await displayWindowAgent.getDisplayWindowFile().saveDataToFile(data);
    };

    handleSaveTextFile = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["save-text-file"]): Promise<boolean> => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            return await displayWindowAgent.getDisplayWindowTextEditor().handleSaveTextFile(data);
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
     * This is typically invoked when the user manually types in a file path in web mode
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
        const { windowId, fileName, questionId } = data;
        const windowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(windowId);
        if (windowAgent instanceof MainWindowAgent) {
            windowAgent.getMainWindowFile().getFileAccess().answerPrompt(fileName, questionId);
        } else if (windowAgent instanceof DisplayWindowAgent) {
            windowAgent.getDisplayWindowFile().getFileAccess().answerPrompt(fileName, questionId);
        } else {
            Log.error(`No such window ${windowId}. Cancel using the input file path ${fileName}.`);
        }
    };

    /**
     * Handle a file selection request from the renderer process. <br>
     *
     * This validates that the request includes a target display window ID, and forwards the request to the
     * corresponding `DisplayWindowFile` helper for native file selection handling.
     *
     * @param eventMeta Metadata identifying the renderer window and its WebSocket connection.
     * @param {IpcDispWinToMainProc["select-a-file"]} data The file selection request payload.
     */
    handleSelectAFile = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["select-a-file"]) => {
        const displayWindowId = data["options"]["displayWindowId"];
        if (displayWindowId === undefined) {
            Log.error("select-a-file request missing displayWindowId. Cancel selecting file.");
            return;
        }

        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await displayWindowAgent.getDisplayWindowFile().selectAFile(data);
        } else {
            Log.error(`No such display window ${displayWindowId}. Cancel selecting file.`);
        }
    };

    handleFetchFolderContent = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["fetch-folder-content"]) => {
        const { displayWindowId } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await displayWindowAgent.getDisplayWindowFileBrowser().readFolder(data);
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

    handleSaveVideoFile = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["save-video-file"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await displayWindowAgent.getDisplayWindowFile().saveVideoFile(data);
        }
    };

    handleGetMediaContent = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["get-media-content"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await displayWindowAgent.getDisplayWindowFile().getMediaContent(data);
        } else {
            Log.error(`No such display window ${data["displayWindowId"]}. Cancel getting media content for ${data["fullFileName"]}.`);
        }
    };

    // ------------------------- main process resources ------------------------

    handleGetSymbolGallery = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["get-symbol-gallery"]) => {
        await this.getMainProcess().getSymbolGallery().handleGetSymbolGallery(data);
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

    handleRequestArchiveData = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["request-archive-data"]) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            await requestArchiveData(this.getMainProcess(), data, (archiveData) => {
                // the window looks for the trace with the original channel name
                displayWindowAgent.sendFromMainProcess("new-archive-data", { ...data, archiveData: archiveData });
            });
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

        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        // the page asks every second, also when it cannot receive the replies as fast
        if (displayWindowAgent instanceof DisplayWindowAgent && displayWindowAgent.getDisplayWindowIpc().isReadyForChannelData()) {
            displayWindowAgent.sendFromMainProcess("epics-stats-reply", {
                widgetKey: data["widgetKey"],
                epicsStats: channelAgentsManager.generateEpicsStats() as any,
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
        const { mode, displayWindowId, widgetKeys, options } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.showContextMenu(mode, widgetKeys, options ?? {});
        }
    };

    handleShowContextMenuSidebar = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["show-context-menu-sidebar"]) => {
        const { options, displayWindowId } = data;
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.showContextMenuSidebar(options ?? {});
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
     * @param utilityType One of `utilityWindowTypes`, such as "Probe"
     *
     * @param utilityOptions The option for this utility
     *
     * @param windowId The display or main window ID that initiates the creation of utility window
    */
    createUtilityDisplayWindow = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["create-utility-display-window"]) => {
        const { utilityType, utilityOptions, windowId } = data;
        await this.getMainProcess().getWindowAgentsManager().getUtilityWindowFactory().createUtilityDisplayWindow(utilityType, utilityOptions, windowId);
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
        // the log of a web server is not for everybody who can open its pages
        if (this.getMainProcess().getMainProcessMode() === "desktop") {
            this.getMainProcess().getLogViewers().add(data["displayWindowId"], data["widgetKey"]);
        }
    }

    handleUnregisterLogViewer = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["unregister-log-viewer"]) => {
        this.getMainProcess().getLogViewers().remove(data["displayWindowId"], data["widgetKey"]);
    }

    // ------------------------- actions ------------------------

    /**
     * This event can be sent from either the Main Window or a Display Window.
     */
    handleOpenWebpage = async (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["open-webpage"]) => {
        let { url } = data;
        // replace ${tdm_root} with the root path of TDM. A "#" or "%" in this path belongs to it, not to the address.
        const tdmRoot = path.join(__dirname, "..", "..", "..");
        url = url.replace("file://${tdm_root}", () => pathToFileURL(tdmRoot).href).replace("${tdm_root}", () => tdmRoot);
        const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
        await windowAgentsManager.createWebDisplayWindow(url);
    };

    handleExecuteCommand = (eventMeta: ipc_event_meta, data: IpcDispWinToMainProc["execute-command"]) => {
        this.getMainProcess().getRpc().executeCommand(data);
    }

    // ------------------------- getters and setters ------------------------

    getMainProcess = () => {
        return this._mainProcess;
    };

    getEventListeners = () => {
        return this.eventListeners;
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
