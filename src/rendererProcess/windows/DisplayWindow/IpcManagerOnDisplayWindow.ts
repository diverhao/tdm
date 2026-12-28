import { DisplayWindowClient } from "./DisplayWindowClient";
import { g_widgets1 } from "../../../rendererProcess/global/GlobalVariables";
import { runContextMenuCommand } from "./runContextMenuCommand";
import { g_flushWidgets } from "../../../rendererProcess/helperWidgets/Root/Root";
import { DataViewer } from "../../../rendererProcess/widgets/DataViewer/DataViewer";
import { BaseWidget } from "../../../rendererProcess/widgets/BaseWidget/BaseWidget";
import { ScaledSlider } from "../../../rendererProcess/widgets/ScaledSlider/ScaledSlider";
import { Spinner } from "../../../rendererProcess/widgets/Spinner/Spinner";
import { EmbeddedDisplay } from "../../../rendererProcess/widgets/EmbeddedDisplay/EmbeddedDisplay";
import { Canvas } from "../../../rendererProcess/helperWidgets/Canvas/Canvas";
import { XYPlot } from "../../../rendererProcess/widgets/XYPlot/XYPlot";
import { Terminal } from "../../../rendererProcess/widgets/Terminal/Terminal";
import type { type_tdl } from "../../../common/GlobalVariables";
import { Log } from "../../../common/Log";
import { Media } from "../../../rendererProcess/widgets/Media/Media";
import { Symbol } from "../../../rendererProcess/widgets/Symbol/Symbol";
import { presetColors as globalPresetColors } from "../../../common/GlobalVariables";
import { FontsData } from "../../../rendererProcess/global/FontsData";
import { ProfilesViewer } from "../../../rendererProcess/widgets/ProfilesViewer/ProfilesViewer";
import { CaSnooper } from "../../../rendererProcess/widgets/CaSnooper/CaSnooper";
import { Casw } from "../../../rendererProcess/widgets/Casw/Casw";
import { TextEditor } from "../../../rendererProcess/widgets/TextEditor/TextEditor";
import { LogViewer } from "../../../rendererProcess/widgets/LogViewer/LogViewer";
import { PvMonitor } from "../../../rendererProcess/widgets/PvMonitor/PvMonitor";
import { FileConverter } from "../../../rendererProcess/widgets/FileConverter/FileConverter";
import { registerChannelUpdates } from "../../channel/ChannelUpdates";
import { ChannelBatch, parseChannelData } from "../../../common/Epics";
import { ChannelGraph } from "../../../rendererProcess/widgets/ChannelGraph/ChannelGraph";
import { Probe } from "../../../rendererProcess/widgets/Probe/Probe";
import { FileBrowser } from "../../../rendererProcess/widgets/FileBrowser/FileBrowser";
import { SeqGraph } from "../../../rendererProcess/widgets/SeqGraph/SeqGraph";
import { Image } from "../../../rendererProcess/widgets/Image/Image";
import { IpcDispWinToMainProc, IpcMainProcToDispWin, isIpcDispWinToMainProcEventName, isIpcMainProcToDispWinEventName, verifyIpcMainProcToDispWinEvent } from "../../../common/types/IpcEventArgType";
import { Table } from "../../widgets/Table/Table";
import { findSelectedFileOptions } from "../../helperWidgets/SidebarComponents/selectSidebarFile";
import { LostConnectionMessage } from "../LostConnectionMessage";
import { loadLibrariesWhenIdle } from "../../lazy/lazyLibraries";
import { IpcHeartbeat } from "./IpcHeartbeat";
import type { DisplayWindowFile } from "./DisplayWindowFile";
import { needsNewFileName } from "../../../common/types/type_Files";

type IpcMessage = { processId: number; windowId: string; eventName: string; data: any };

/** A window that closes waits this long [ms] for the end of its video, then the user is asked. */
const videoSaveTimeout = 10 * 1000;

/**
 * Manage IPC messages between the main process and one display window. <br>
 *
 * This IPC manager is for `DisplayWindowClient` object
 */
export class IpcManagerOnDisplayWindow {
    private _displayWindowClient: DisplayWindowClient;
    ipcServerPort: number = -1;
    private _websocketClient: undefined | WebSocket = undefined;
    // the handler of each event from the main process
    eventListeners: Record<string, (data: any) => any> = {};
    private readonly _heartbeat = new IpcHeartbeat();
    private readonly _lostConnectionMessage = new LostConnectionMessage();
    // channels that were released while there was no connection, the main process must drop them later
    private readonly _unsentReleases: (() => void)[] = [];
    // answers for the main process when the window is about to close and the file cannot be saved without a question
    private _closingAnswers: Parameters<DisplayWindowFile["showOverwriteQuestion"]>[1] | undefined = undefined;
    // the number of the latest "new-tdl" message, the main process gets it back when this TDL is rendered
    private _newTdlUpdateId: number | undefined = undefined;
    // whether the TDL of this message is the one in the window
    private _isNewTdlLoaded = false;
    // the last message about the attached script, and whether it was sent
    private _scriptAction: { data: IpcDispWinToMainProc["window-attached-script"], isSent: boolean } | undefined = undefined;

    constructor(displayWindowClient: DisplayWindowClient, ipcServerPort: number) {
        this._displayWindowClient = displayWindowClient;
        this.ipcServerPort = ipcServerPort;

        setInterval(() => {
            this.checkIpcConnection();
        }, 10000);
    }

    // ----------------- connection to the main process -----------------

    /**
     * Create a new websocket. The main process keeps the subscriptions of a window that connects again.
     */
    connectIpcServer = (reconnect: boolean = false) => {
        Log.info(`Trying to ${reconnect === true ? "re-" : ""}connect to ipc server`, this.getDisplayWindowClient().getWindowId(), this.ipcServerPort);
        if (this.getIpcServerPort() === -1) {
            Log.error("Wrong websocket IPC server port", this.getIpcServerPort());
            return;
        }

        const displayWindowClient = this.getDisplayWindowClient();

        let serverAddress = `ws://127.0.0.1:${this.getIpcServerPort()}`;
        if (displayWindowClient.getMainProcessMode() === "web") {
            const wsScheme = window.location.protocol === "https:" ? "wss:" : "ws:";
            // the server knows its own pages by this token, see WebServer.ts
            serverAddress = `${wsScheme}//${displayWindowClient.getWebPath()}/ipc?token=${(window as any).pageToken}`;
        }

        const client = new WebSocket(serverAddress);
        this.setWebSocketClient(client);
        this._heartbeat.reset();

        client.onopen = () => {
            Log.info("Successfully connected to ipc server", this.getDisplayWindowClient().getWindowId(), this.ipcServerPort);

            this._heartbeat.reset();
            this._lostConnectionMessage.remove(this.getDisplayWindowClient().getPrompt());

            this.sendFromRendererProcess("websocket-ipc-connected-on-display-window",
                {
                    processId: this.getDisplayWindowClient().getProcessId(),
                    windowId: this.getDisplayWindowClient().getWindowId(),
                    reconnect: reconnect,
                }
            )

            for (const sendRelease of this._unsentReleases.splice(0)) {
                sendRelease();
            }
            this.repeatScriptAction();

            if (reconnect === true) {
                // requests and replies of the old connection are lost, ask again
                // there are no widgets before the first TDL
                g_widgets1?.getChannelsManager().handleIpcReconnected();
                if (g_widgets1 !== undefined) {
                    // the main process may not know yet that the display is modified
                    this.getDisplayWindowClient().updateWindowTitle();
                }
                for (const widget of [...(g_widgets1?.getBaseWidgets().values() ?? [])]) {
                    if (widget instanceof EmbeddedDisplay || widget instanceof Media || widget instanceof Symbol || widget instanceof TextEditor) {
                        widget.handleIpcReconnected();
                    }
                }
            }
        };

        // the console keeps every logged object in memory, an event would keep its closed connection
        client.onerror = () => {
            Log.error("IPC websocket client error")
        }

        client.onclose = (ev: CloseEvent) => {
            Log.error("IPC websocket connection closed", ev.code, ev.reason);

            if (this.getWebSocketClient() !== client) {
                return;
            }

            this.handleLostConnection();
        }

        client.onmessage = (event: MessageEvent) => {
            this._heartbeat.reset();
            try {
                const message = parseChannelData(event.data) as IpcMessage;
                this.replaceNullWithUndefined(message);
                this.handleMessage(message);
            } catch (e) {
                Log.error(e);
            }
        };
    };

    /**
     * Check if the websocket-based IPC connection is alive. If not, reconnect.
     */
    checkIpcConnection = () => {
        const websocketClient = this.getWebSocketClient();
        if (websocketClient === undefined || websocketClient.readyState === WebSocket.CLOSED) {
            this.connectIpcServer(true);
            return;
        }

        const action = this._heartbeat.check(websocketClient.readyState === WebSocket.OPEN);
        if (action === "reconnect") {
            websocketClient.close();
            this.handleLostConnection();
            this.connectIpcServer(true);
        } else if (action === "ping") {
            this.sendPing();
        }
    }

    /** The connection is closed or silent. The user must not take the last values of the PVs for the present ones. */
    private handleLostConnection = () => {
        this.giveUpPushButtons();
        g_widgets1?.getChannelsManager().handleIpcLost();
        const displayWindowClient = this.getDisplayWindowClient();
        this._lostConnectionMessage.show(
            displayWindowClient.getPrompt(),
            `Window lost connection with TDM main service. ${displayWindowClient.getMainProcessMode() === "desktop" ? "Trying to reconnect ..." : ""}`
        );
    }

    /**
     * A push button that is held down while the connection is lost is released by the main process, see
     * HeldPushButtons. So this page ends the press now, when it cannot write any more. Otherwise it would write the
     * release value again when the mouse button goes up after a reconnection.
     */
    private giveUpPushButtons = () => {
        g_widgets1?.getChannelsManager().finishLastWrites();
    }

    /**
     * The main process may not have got the last message about the attached script. To end a script twice does no harm. A
     * script is not started twice, it may have done its work already.
     */
    private repeatScriptAction = () => {
        if (this._scriptAction !== undefined && (this._scriptAction.data.action === "terminate" || !this._scriptAction.isSent)) {
            this.sendScriptAction(this._scriptAction.data);
        }
    }

    sendScriptAction = (data: IpcDispWinToMainProc["window-attached-script"]) => {
        this._scriptAction = { data, isSent: this.sendFromRendererProcess("window-attached-script", data) };
    }

    isConnected = (): boolean => {
        return this.getWebSocketClient()?.readyState === WebSocket.OPEN;
    }

    private sendPing = () => {
        this.sendFromRendererProcess("ping", {
            displayWindowId: this.getDisplayWindowClient().getWindowId(),
            id: "0",
            time: performance.now(),
        });
    }

    handlePong = (data: IpcMainProcToDispWin["pong"]) => {
        Log.info("Round trip time for ping-pong initiated by this Display Window:", performance.now() - data["time"], "ms");
    }

    // ------------------- send and receive messages -------------------

    /** @returns false if the message was not sent, because there is no connection */
    sendFromRendererProcess = <T extends keyof IpcDispWinToMainProc>(
        channelName: T,
        data: IpcDispWinToMainProc[T]
    ): boolean => {
        Log.debug("send message to IPC server", channelName);
        const processId = this.getDisplayWindowClient().getProcessId();
        if (processId !== "") {
            const wsClient = this.getWebSocketClient();
            if (wsClient === undefined || !this.isConnected()) {
                Log.warn("Cannot send IPC message: WebSocket is not open", channelName);
                if (channelName.startsWith("destroy-")) {
                    this._unsentReleases.push(() => this.sendFromRendererProcess(channelName, data));
                }
                return false;
            }

            wsClient.send(
                JSON.stringify({
                    processId: processId,
                    windowId: this.getDisplayWindowClient().getWindowId(),
                    eventName: channelName,
                    // the main process expects an array
                    data: [data],
                })
            );
            return true;
        } else {
            Log.error("This display window does not have a process Id yet.");
            return false;
        }
    };

    handleMessage = (message: Pick<IpcMessage, "eventName" | "data">) => {
        const eventName = message["eventName"];
        if (!isIpcMainProcToDispWinEventName(eventName)) {
            Log.error(`Invalid display window IPC event: ${String(eventName)}`);
            return;
        }

        const callback = this.eventListeners[eventName];
        if (callback !== undefined) {
            // invoke callback
            const data = message["data"];
            try {
                verifyIpcMainProcToDispWinEvent(eventName, data);
            } catch (e) {
                Log.error(e);
                return;
            }
            callback(data);
        }
    };

    replaceNullWithUndefined = (obj: Record<string, any>) => {
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
            for (const key in obj) {
                if (obj[key] === null) {
                    obj[key] = undefined;
                } else if (typeof obj[key] === "object") {
                    this.replaceNullWithUndefined(obj[key]);
                }
            }
        }
    }

    ipcRenderer = {
        on: (channel: string, callback: (data: any) => any) => {
            this.eventListeners[channel] = callback;
        },
    };

    /**
     * Register the handlers of the events from the main process.
     */
    startToListen = () => {
        const on = this.ipcRenderer.on;

        // the connection
        on("pong", this.handlePong);
        on("bounce-back", this.handleBounceBack);

        // the display and its window
        on("new-tdl", this.handleNewTdl);
        on("tdl-file-saved", this.handleTdlFileSaved);
        on("tdl-file-not-saved", this.handleTdlFileNotSaved);
        on("ask-before-overwriting", this.handleAskBeforeOverwriting);
        on("selected-profile-contents", this.handleSelectedProfileContents);
        on("local-font-names", this.handleLocalFontNames);
        on("context-menu-command", this.handleContextMenuCommand);
        on("window-will-be-closed", this.handleWindowWillBeClosed);
        on("start-record-video", this.handleStartRecordVideo);
        on("open-display-window-in-web-browser", this.handleOpenDisplayWindowInWebBrowser);

        // dialogs
        on("dialog-show-message-box", this.handleDialogShowMessageBox);
        on("dialog-show-input-box", this.handleDialogShowInputBox);
        on("show-about-tdm", this.handleShowAboutTdm);

        // channel data
        registerChannelUpdates(on, () => g_widgets1?.getChannelsManager(), this.mapReplacedSample, this.mapMissingSamples, this.mapWidgetData);
        on("new-archive-data", this.handleNewArchiveData);

        // one widget
        on("widget-specific-action", this.handleWidgetSpecificAction);
        on("select-a-file-reply", this.handleSelectAFileReply);
        on("read-embedded-display-tdl-reply", this.handleReadEmbeddedDisplayTdlReply);
        on("get-media-content-reply", this.handleGetMediaContentReply);
        on("video-stream-ended", this.handleVideoStreamEnded);
        on("save-video-file-reply", this.handleSaveVideoFileReply);
        on("get-symbol-gallery-reply", this.handleGetSymbolGalleryReply);
        on("request-epics-dbd-reply", this.handleRequestEpicsDbdReply);
        on("load-db-file-contents-reply", this.handleLoadDbFileContentsReply);
        on("terminal-command-result", this.handleTerminalCommandResult);
        on("text-file-contents", this.handleTextFileContents);
        on("update-text-editor-file-name", this.handleUpdateTextEditorFileName);
        on("update-text-editor-modified-status", this.handleUpdateTextEditorModifiedStatus);
        on("new-log", this.handleNewLog);
        on("processes-info-reply", this.handleProcessesInfoReply);
        on("epics-stats-reply", this.handleEpicsStatsReply);
        on("ca-snooper-data", this.handleCaSnooperData);
        on("ca-sw-data", this.handleCaswData);
        on("file-converter-command-reply", this.handleFileConverterCommandReply);
        on("fetch-folder-content-reply", this.handleFetchFolderContentReply);
        on("file-browser-command-reply", this.handleFileBrowserCommandReply);
        on("fetch-thumbnail-reply", this.handleFetchThumbnailReply);
    };

    handleBounceBack = (message: IpcMainProcToDispWin["bounce-back"]) => {
        const { eventName, data } = message;
        if (isIpcDispWinToMainProcEventName(eventName)) {
            this.sendFromRendererProcess(eventName, data);
        }
    }

    // ------------------- the display and its window -------------------

    handleNewTdl = (
        options: IpcMainProcToDispWin["new-tdl"]
    ) => {
        // the console keeps every logged object in memory, do not log the TDL
        Log.info("Received a new-tdl", options["tdlFileName"], options["initialModeStr"], options["utilityType"], "editable:", options["editable"]);
        this.sendPing();

        const displayWindowClient = this.getDisplayWindowClient();
        if (options["updateId"] !== undefined && options["updateId"] === this._newTdlUpdateId && this._isNewTdlLoaded) {
            // The answer was lost together with the connection. The user may have edited this display since then.
            const root = g_widgets1.getRoot();
            if (!root.isNewTdl) {
                root.reportNewTdl();
            }
            return;
        }
        this._newTdlUpdateId = options["updateId"];
        this._isNewTdlLoaded = false;
        displayWindowClient.setBaseFolder(options["baseFolder"]);
        try {
            displayWindowClient.getDisplayWindowFile().updateTdl(
                options["newTdl"],
                options["tdlFileName"],
                options["initialModeStr"],
                options["editable"],
                options["externalMacros"],
                options["utilityType"],
                options["utilityOptions"]
            );
            this._isNewTdlLoaded = true;
            if (options["isPreloadedWindow"] === true) {
                loadLibrariesWhenIdle();
            }
        } catch (e) {
            Log.error("Failed to load display", options["tdlFileName"], e);
            // what is left on the screen must not be saved to this file, and the history belongs to the previous display
            displayWindowClient.setTdlFileName("");
            const history = displayWindowClient.getActionHistory();
            const wasModified = history.getModified();
            history.clearHistory();
            // the main process shows a new window only after this message
            this.sendFromRendererProcess("new-tdl-rendered", {
                displayWindowId: displayWindowClient.getWindowId(),
                windowName: "",
                tdlFileName: options["tdlFileName"],
                mode: options["initialModeStr"],
                updateId: options["updateId"],
            });
            this.showError([`Failed to load display ${options["tdlFileName"]}`], [`${e}`]);
            if (wasModified) {
                // the main process learns from the title that there are no changes any more
                displayWindowClient.updateWindowTitle();
            }
        }
    };

    /**
     * TDL file has been successfully saved
     */
    handleTdlFileSaved = (data: IpcMainProcToDispWin["tdl-file-saved"]) => {
        const { newTdlFileName, saveId } = data;
        Log.info("TDL file successfully saved to", newTdlFileName);
        this.getDisplayWindowClient().setTdlFileName(newTdlFileName);
        const history = this.getDisplayWindowClient().getActionHistory();
        history.finishSaving(saveId);
        this.getDisplayWindowClient().updateWindowTitle();
        this.getDisplayWindowClient().getDisplayWindowFile().handleSaved(saveId);
    };

    handleTdlFileNotSaved = ({ saveId }: IpcMainProcToDispWin["tdl-file-not-saved"]) => {
        this.getDisplayWindowClient().getActionHistory().cancelSaving(saveId);
        this.getDisplayWindowClient().getDisplayWindowFile().handleNotSaved(saveId);
    };

    /** The file was changed by somebody else, or it is another file that exists already. */
    handleAskBeforeOverwriting = (data: IpcMainProcToDispWin["ask-before-overwriting"]) => {
        const displayWindowFile = this.getDisplayWindowClient().getDisplayWindowFile();
        const textEditor = data["widgetKey"] === undefined ? undefined : g_widgets1.getWidget(data["widgetKey"], true);
        if (data["saveId"] !== undefined) {
            displayWindowFile.askBeforeOverwriting(data);
        } else if (textEditor instanceof TextEditor) {
            textEditor.askBeforeOverwriting(data);
        } else if (this._closingAnswers !== undefined) {
            displayWindowFile.showOverwriteQuestion(data["messages"], this._closingAnswers);
        }
    };

    handleSelectedProfileContents = (data: IpcMainProcToDispWin["selected-profile-contents"]) => {
        const { contents } = data;
        this.getDisplayWindowClient().setProfileContents(contents);

        try {
            const presetColors = this.getDisplayWindowClient().getProfileCategory("Preset Colors");
            if (presetColors === undefined) {
                return;
            }
            for (let colorName of Object.keys(presetColors)) {
                const colorObject = presetColors[colorName];
                const rgb = colorObject["value"];
                if (Array.isArray(rgb)) {
                    if (
                        rgb.length === 4 &&
                        parseInt(rgb[0]) >= 0 &&
                        parseInt(rgb[0]) <= 255 &&
                        parseInt(rgb[1]) >= 0 &&
                        parseInt(rgb[1]) <= 255 &&
                        parseInt(rgb[2]) >= 0 &&
                        parseInt(rgb[2]) <= 255 &&
                        parseInt(rgb[3]) >= 0 &&
                        parseInt(rgb[3]) <= 100
                    ) {
                        globalPresetColors[colorName] = [parseInt(rgb[0]), parseInt(rgb[1]), parseInt(rgb[2]), parseInt(rgb[3])];
                    }
                }
            }
        } catch (e) {
            Log.error("Error reading preset colors", e);
        }
    };

    handleLocalFontNames = (data: IpcMainProcToDispWin["local-font-names"]) => {
        const { localFontNames } = data;
        FontsData.g_localFonts = localFontNames;
    }

    handleContextMenuCommand = (command: IpcMainProcToDispWin["context-menu-command"]) => {
        runContextMenuCommand(this.getDisplayWindowClient(), command);
    };

    /**
     * Handles a window close request by checking for unsaved display, text editor,
     * or data viewer changes and prompting the user to save, discard, or cancel.
     */
    handleWindowWillBeClosed = () => {
        Log.info("window will be closed");
        this.askBeforeClosing([]);
    };

    /**
     * @param givenUp what the user has already decided not to save: the keys of Text Editors, "Canvas" for the display, or
     *                "video" for the end of a recording. Nobody waits for the end of a video again.
     */
    private askBeforeClosing = (givenUp: string[]) => {
        const displayWindowClient = this.getDisplayWindowClient();
        const history = displayWindowClient.getActionHistory();
        const isUtilityWindow = displayWindowClient.getIsUtilityWindow();
        const displayWindowId = displayWindowClient.getWindowId();
        const tdlFileName = displayWindowClient.getTdlFileName();
        const prompt = displayWindowClient.getPrompt();

        // the mouse button of a push button that is held down goes up after the window is gone
        g_widgets1?.getChannelsManager().finishLastWrites();

        // there are no widgets if the first display of this window could not be loaded
        const canvas = g_widgets1?.getWidget("Canvas");
        let windowName = "";
        if (canvas instanceof Canvas) {
            windowName = canvas.getWindowName();
        }

        let widgetKey = "";
        let fileName = "";
        let fileContent = "";
        let dataType: IpcDispWinToMainProc["window-will-be-closed-user-select"]["dataType"] = "tdl";
        let humanReadableMessage = "This window has unsaved changes.";
        const details: string[] = [];
        const rawMessages: string[] = [];
        let shouldPrompt = false;
        let canSave = true;
        let saveId = 0;
        let textEditor: TextEditor | undefined = undefined as TextEditor | undefined;
        let dataViewer: DataViewer | undefined = undefined as DataViewer | undefined;
        // whether there is something to ask about after this file is saved or given up
        let hasOtherChanges = false;
        const updateId = this._newTdlUpdateId;

        // the main process keeps the window open until it gets an answer, so every way out of here must send one
        const sendUserSelect = (select: IpcDispWinToMainProc["window-will-be-closed-user-select"]["select"], overwrite: boolean = false) => {
            const isSaving = select === "save";
            const textSave = isSaving ? textEditor?.startSaving(fileName) : undefined;
            const isNameAsked = dataType === "tdl" ? needsNewFileName(fileName) : fileName === "";
            if (!isSaving || overwrite || isNameAsked) {
                // There will be no question about overwriting the file. The answers hold its contents.
                this._closingAnswers = undefined;
            }
            if (!isSaving) {
                history.cancelSaving(saveId);
            } else if (textSave !== undefined) {
                fileContent = textSave.text;
            } else if (dataViewer !== undefined) {
                try {
                    // also the samples that arrived while the question was open
                    fileContent = JSON.stringify(dataViewer.getPlot().prepareExportData(), null, 4);
                } catch (e) {
                    Log.error("Failed to prepare the data of the Data Viewer", e);
                    sendUserSelect("cancel");
                    this.showError(["Failed to save data or file."], [`${e}`]);
                    return;
                }
            }
            const sendAnswer = () => this.sendFromRendererProcess("window-will-be-closed-user-select", {
                displayWindowId,
                widgetKey,
                select,
                // the contents may be large
                fileName: isSaving ? fileName : "",
                fileContent: isSaving ? fileContent : "",
                dataType,
                overwrite,
                // The user can go on editing while the file dialog is open. A display that came into this window behind
                // the question has nothing to do with this file.
                saveId: isSaving && dataType !== "data-viewer" && (isNameAsked || hasOtherChanges) && updateId === this._newTdlUpdateId
                    ? textSave?.saveId ?? saveId : undefined,
                encoding: textSave?.encoding,
            });
            if (select === "cancel" || givenUp.includes("video") || !displayWindowClient.getVideoRecorder().isBusy()) {
                sendAnswer();
                return;
            }
            this.finishVideo().then((isFinished) => {
                if (!isFinished) {
                    sendUserSelect("cancel");
                } else if (!shouldPrompt) {
                    // the user can have edited the display while the video was being saved
                    this.askBeforeClosing([...givenUp, "video"]);
                } else {
                    // The same for a display that is being saved. But if the user has given up the video, the next look at
                    // this window would ask about it again.
                    hasOtherChanges ||= !displayWindowClient.getVideoRecorder().isBusy();
                    sendAnswer();
                }
            });
        };

        if (g_widgets1 === undefined) {
            sendUserSelect("don't save");
            return;
        }

        try {
            displayWindowClient.getDisplayWindowFile().registerPendingEdits();
            const textEditors = displayWindowClient.getDisplayWindowFile().getModifiedTextEditors()
                .filter(widget => !givenUp.includes(widget.getWidgetKey()));
            const isTextEditorWindow = isUtilityWindow && windowName.startsWith("TDM Text Editor");
            if (isUtilityWindow && windowName.startsWith("TDM Data Viewer")) {
                for (const widget of g_widgets1.getWidgets2().values()) {
                    if (widget instanceof DataViewer && widget.hasData()) {
                        dataViewer = widget;
                        widgetKey = widget.getWidgetKey();
                        dataType = "data-viewer";
                        humanReadableMessage = "Save Data Viewer data before closing?";
                        shouldPrompt = true;
                        break;
                    }
                }
            } else if (!isTextEditorWindow && displayWindowClient.getDisplayWindowFile().hasDisplayChanges() && !givenUp.includes("Canvas")) {
                fileName = tdlFileName;
                const tdl = displayWindowClient.getDisplayWindowFile().generateTdl();
                fileContent = JSON.stringify(tdl, null, 4);
                dataType = "tdl";
                saveId = history.startSaving(tdl as type_tdl);
                hasOtherChanges = textEditors.length > 0;
                humanReadableMessage = "Save changes to this display before closing?";
                details.push(...displayWindowClient.getDisplayWindowFile().explainDisplayChanges());
                shouldPrompt = true;
            } else if (textEditors.length > 0) {
                textEditor = textEditors[0];
                widgetKey = textEditor.getWidgetKey();
                fileName = textEditor.getFileNameForSaving();
                dataType = "text";
                hasOtherChanges = textEditors.length > 1;
                humanReadableMessage = "Save changes to the text file before closing?";
                shouldPrompt = true;
            }
        } catch (e) {
            Log.error("Failed to prepare the contents of this window for saving", e);
            humanReadableMessage = "The changes in this window cannot be saved. Close it anyway?";
            rawMessages.push(`${e}`);
            canSave = false;
            shouldPrompt = true;
        }

        if (!shouldPrompt) {
            sendUserSelect("don't save");
            return;
        }

        const saveButton = {
            text: "Save",
            handleClick: () => sendUserSelect("save"),
        };
        prompt.createElement("dialog-message-box", {
            command: "window-will-be-closed-confirm",
            messageType: "warning",
            humanReadableMessages: [humanReadableMessage, ...details],
            rawMessages: rawMessages,
            onDismiss: () => sendUserSelect("cancel"),
            buttons: [
                ...(canSave ? [saveButton] : []),
                {
                    text: "Don't Save",
                    handleClick: () => {
                        if (hasOtherChanges) {
                            history.cancelSaving(saveId);
                            this.askBeforeClosing([...givenUp, dataType === "tdl" ? "Canvas" : widgetKey]);
                        } else {
                            sendUserSelect("don't save");
                        }
                    },
                },
                {
                    text: "Cancel",
                    handleClick: () => sendUserSelect("cancel"),
                },
            ],
        });
        // an earlier question that is still open was cancelled just now, this must not take away the present answers
        this._closingAnswers = {
            overwrite: () => sendUserSelect("save", true),
            saveAs: () => {
                // the main process asks for another name
                fileName = "";
                sendUserSelect("save");
            },
            cancel: () => sendUserSelect("cancel"),
        };
    };

    /**
     * A recording ends when its window closes. The window waits until the end of the video is saved.
     *
     * @returns false if the window stays open: the video cannot be saved and the window shows why, or this takes too long
     *          and the user wants to keep the window
     */
    private finishVideo = async (): Promise<boolean> => {
        const displayWindowClient = this.getDisplayWindowClient();
        const isSaved = await Promise.race([
            displayWindowClient.getVideoRecorder().finish(),
            new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), videoSaveTimeout)),
        ]);
        return isSaved ?? new Promise<boolean>((resolve) => {
            displayWindowClient.getPrompt().createElement("dialog-message-box", {
                command: "window-will-be-closed-confirm",
                messageType: "warning",
                humanReadableMessages: ["The video of this window is not saved yet. Close it anyway?"],
                rawMessages: [],
                onDismiss: () => resolve(false),
                buttons: [
                    {
                        text: "Don't Save",
                        handleClick: () => resolve(true),
                    },
                    {
                        text: "Cancel",
                        handleClick: () => resolve(false),
                    },
                ],
            });
        });
    };

    handleSaveVideoFileReply = (data: IpcMainProcToDispWin["save-video-file-reply"]) => {
        this.getDisplayWindowClient().getVideoRecorder().handleSaveVideoFileReply(data);
    };

    handleStartRecordVideo = (data: IpcMainProcToDispWin["start-record-video"]) => {
        const { sourceId, folder } = data;
        const displayWindowClient = this.getDisplayWindowClient();
        const videoRecorder = displayWindowClient.getVideoRecorder();
        videoRecorder.setSourceId(sourceId);
        videoRecorder.start(folder);
    };

    handleOpenDisplayWindowInWebBrowser = (data: IpcMainProcToDispWin["open-display-window-in-web-browser"]) => {
        const { displayWindowId } = data;
        const displayWindowClient = this.getDisplayWindowClient();
        const httpScheme = window.location.protocol;
        const webPath = displayWindowClient.getWebPath();
        const url = `${httpScheme}//${webPath}/DisplayWindow.html?displayWindowId=${displayWindowId}&nav=new`;
        window.open(url, "_blank", "noopener,noreferrer");
    }

    // ---------------------------- dialogs ----------------------------

    handleDialogShowMessageBox = (data: IpcMainProcToDispWin["dialog-show-message-box"]) => {
        const { info } = data;
        // an Action Button of this display asked TDM to quit, and there are modified displays
        const okButton = info["command"] === "quit-tdm-process-confirm" ? info["buttons"]?.[0] : undefined;
        if (okButton !== undefined) {
            okButton["handleClick"] = () => this.sendFromRendererProcess("quit-tdm-process", { confirmToQuit: true });
        }
        this.getDisplayWindowClient().getPrompt().createElement("dialog-message-box", info);
    };

    showError = (humanReadableMessages: string[], rawMessages: string[] = []) => {
        this.handleDialogShowMessageBox({ info: { messageType: "error", humanReadableMessages, rawMessages } });
    };

    handleDialogShowInputBox = (data: IpcMainProcToDispWin["dialog-show-input-box"]) => {
        const displayWindowClient = this.getDisplayWindowClient();
        displayWindowClient.getPrompt().getPromptInputBoxHandlers().showInputBox(data["info"], (filePath) => {
            this.sendFromRendererProcess("input-file-path", {
                windowId: displayWindowClient.getWindowId(),
                fileName: filePath,
                questionId: data["info"]["questionId"],
            });
        });
    };

    handleShowAboutTdm = (info: IpcMainProcToDispWin["show-about-tdm"]) => {
        this.getDisplayWindowClient().getPrompt().createElement("about-tdm", info);
    }

    // -------------------------- channel data --------------------------

    private mapWidgetData = (widgetKey: string, batch: ChannelBatch, incomplete: Record<string, number[]>) => {
        const widget = g_widgets1.getBaseWidget(widgetKey);
        if (widget instanceof DataViewer) {
            widget.mapDbrDataWitNewData(batch, incomplete);
        } else if (widget instanceof XYPlot || widget instanceof Terminal || widget instanceof ChannelGraph ||
            widget instanceof SeqGraph || widget instanceof Image) {
            widget.mapDbrDataWitNewData(Object.keys(batch));
        } else if (widget instanceof PvMonitor) {
            widget.mapDbrDataWitNewData(Object.keys(batch));
        }
    };

    private mapReplacedSample = (widgetKey: string, channelName: string) => {
        const widget = g_widgets1.getBaseWidget(widgetKey);
        if (widget instanceof PvMonitor) {
            widget.logSample(channelName);
        } else if (widget instanceof SeqGraph) {
            widget.mapReplacedSample(channelName);
        } else if (widget instanceof Terminal) {
            widget.mapDbrDataWitNewData([channelName]);
        }
    };

    /** Samples that are missing before the next one: the server, TDM or the network was too slow. */
    private mapMissingSamples = (widgetKey: string, channelName: string) => {
        const widget = g_widgets1.getBaseWidget(widgetKey);
        if (widget instanceof PvMonitor || widget instanceof Terminal) {
            widget.mapMissingSamples(channelName);
        }
    };

    handleNewArchiveData = (data: IpcMainProcToDispWin["new-archive-data"]) => {
        if (g_widgets1.isEditing()) {
            return;
        }
        g_widgets1.removeFromForceUpdateWidgets(data["widgetKey"]);
        const widget = g_widgets1.getWidget2(data["widgetKey"]);
        if (widget instanceof DataViewer) {
            // we may get empty data
            if (data["archiveData"][0].length > 0 && data["archiveData"][1].length > 0) {
                widget.mapDbrDataWitNewArchiveData(data);
                // immediately update the plot
                widget.updatePlot(true);
            }
        }
    }

    // -------------------- messages for one widget --------------------

    handleWidgetSpecificAction = (data: IpcMainProcToDispWin["widget-specific-action"]) => {
        const { widgetKey, actionName } = data;
        try {
            const widget = g_widgets1.getWidget2(widgetKey);
            if (widget instanceof ScaledSlider || widget instanceof Spinner) {
                if (actionName === "open-settings") {
                    widget.openSettings();
                }
            } else if (widget instanceof Terminal) {
                if (actionName === "copy-terminal-text") {
                    widget.copyText();
                } else if (actionName === "paste-terminal-text") {
                    widget.pasteText();
                }
            } else if (widget instanceof ChannelGraph) {
                if (actionName === "show-settings") {
                    widget.setShowConfigPage(true);
                } else if (actionName === "clear-graph") {
                    widget.clearGraph();
                }
            } else if ((widget instanceof LogViewer) || (widget instanceof PvMonitor) || (widget instanceof CaSnooper) || (widget instanceof Casw) || (widget instanceof FileConverter) || (widget instanceof Table)) {
                type typeA = (keyof typeof widget.mouseRightButtonDownContextMenuActions);
                const action = widget.mouseRightButtonDownContextMenuActions[actionName as typeA];
                if (action !== undefined) {
                    action();
                }
            }
        } catch (e) {
            Log.error(e);
        }
    };

    handleSelectAFileReply = (data: IpcMainProcToDispWin["select-a-file-reply"]) => {
        const { fileName } = data;
        const widgetKey = data.options["widgetKey"];
        if (widgetKey === undefined) {
            Log.error("select-a-file has no widget key");
            return;
        }

        try {
            const options = findSelectedFileOptions(data.options);
            if (options === undefined || fileName === undefined) {
                return;
            }
            const widget = g_widgets1.getWidget2(widgetKey);
            if (widget instanceof BaseWidget) {
                if (widget.handleSelectAFile) {
                    widget.handleSelectAFile(options, fileName);
                }
            } else if (widget instanceof Canvas) {
                widget.handleSelectAFile(options, fileName);
            }
        } catch (e) {
            Log.error(e);
        }
    };

    handleReadEmbeddedDisplayTdlReply = (
        data: IpcMainProcToDispWin["read-embedded-display-tdl-reply"]
    ) => {
        const embeddedDisplayWidget = g_widgets1.getWidget(data["widgetKey"]);
        if (!(embeddedDisplayWidget instanceof EmbeddedDisplay)) {
            Log.error("Cannot read embedded display TDL: widget is missing or not EmbeddedDisplay", data["widgetKey"]);
            return;
        }

        embeddedDisplayWidget.loadDisplayFromTdl(data);
    }

    /**
     * the data coming in is a data uri, in form of "data:image..." or "data:application/...."
     * 
     * the svg file is converted to uri instead of raw file content
     */
    handleGetMediaContentReply = (data: IpcMainProcToDispWin["get-media-content-reply"]) => {
        const { content, widgetKey, fullFileName } = data;
        // the file name is edited while the widget is selected
        const widget = g_widgets1.getWidget(widgetKey, true);
        if (widget instanceof Media || widget instanceof Symbol) {
            if (widget instanceof Media) {
                widget.setBase64Content(content, fullFileName);
            } else {
                widget.setServerPicture(fullFileName, content);
            }

            g_widgets1.addToForceUpdateWidgets(widgetKey);
            g_widgets1.addToForceUpdateWidgets("GroupSelection2");
            g_flushWidgets();
        }
    }

    /** More than one widget can show the same camera. */
    handleVideoStreamEnded = ({ url }: IpcMainProcToDispWin["video-stream-ended"]) => {
        for (const widget of [...(g_widgets1?.getBaseWidgets().values() ?? [])]) {
            if (widget instanceof Media) {
                widget.handleVideoStreamEnded(url);
            }
        }
    }

    handleGetSymbolGalleryReply = (data: IpcMainProcToDispWin["get-symbol-gallery-reply"]) => {
        const { widgetKey, page, pageImages, pageNames } = data;
        const symbolGallery = this.getDisplayWindowClient().getSymbolGallery();
        const symbolGalleryHolderWidgetKey = symbolGallery.getHolderWidgetKey();
        if (widgetKey === symbolGalleryHolderWidgetKey) {
            // the widget is still holding the symbol gallery
            if (page !== symbolGallery.getSelectedPage()) {
                // an image that was selected in the meantime is on the old page, the new one can have the same name
                symbolGallery.setSelectedImageName("");
            }
            symbolGallery.setPageImages(pageImages);
            symbolGallery.setPageNames(pageNames);
            symbolGallery.setSelectedPage(page);
            symbolGallery.forceUpdate({});
        }
        // otherwise the gallery has been closed, or opened for another widget, in the meantime
    }

    handleRequestEpicsDbdReply = (result: IpcMainProcToDispWin["request-epics-dbd-reply"]) => {
        const widget = g_widgets1.getWidget(result["widgetKey"]);
        if (widget instanceof ChannelGraph || widget instanceof Probe) {
            widget.processDbd({
                menus: result["menus"],
                recordTypes: result["recordTypes"],
            })
        }
    }

    handleLoadDbFileContentsReply = (data: IpcMainProcToDispWin["load-db-file-contents-reply"]) => {
        // the graph that asked for the file, there may be more than one
        const widget = g_widgets1.getWidget(data["widgetKey"], true);
        if (widget instanceof ChannelGraph) {
            widget.loadDbFile(data["dbFileName"], data["dbFileContents"]);
        }
    }

    handleTerminalCommandResult = (result: IpcMainProcToDispWin["terminal-command-result"]) => {
        try {
            const widget = g_widgets1.getWidget2(result["widgetKey"]);
            if (widget instanceof Terminal) {
                const ios = widget.getIos();
                ios.resolveIo(result["ioId"], result["result"]);
            } else {
                Log.error("Widget", result["widgetKey"], "should not use terminal command");
            }
        } catch (e) {
            Log.error("cannot find widget", result["widgetKey"]);
        }
    }

    handleTextFileContents = (result: IpcMainProcToDispWin["text-file-contents"]) => {
        // it may be selected in the meantime
        const widget = g_widgets1.getWidget(result["widgetKey"], true);
        if (widget instanceof TextEditor) {
            widget.handleOpenedFile(result);
        }
    }

    handleUpdateTextEditorFileName = (status: IpcMainProcToDispWin["update-text-editor-file-name"]) => {
        const widget = g_widgets1.getWidget(status["widgetKey"], true);
        if (widget instanceof TextEditor) {
            widget.updateFileName(status["fileName"]);
        } else {
            Log.error("Cannot update TextEditor file name: widget is missing or not TextEditor", status["widgetKey"]);
        }
    }

    handleUpdateTextEditorModifiedStatus = (status: IpcMainProcToDispWin["update-text-editor-modified-status"]) => {
        const widget = g_widgets1.getWidget(status["widgetKey"], true);
        if (widget instanceof TextEditor) {
            widget.handleSaved(status["saveId"]);
        } else {
            Log.error("Cannot update TextEditor modified status: widget is missing or not TextEditor", status["widgetKey"]);
        }
    }

    handleNewLog = (result: IpcMainProcToDispWin["new-log"]) => {
        const { widgetKey, data } = result;
        const widget = g_widgets1.getWidget(widgetKey);
        if (widget instanceof LogViewer) {
            widget.addNewLogData(data);
        }
    }

    handleProcessesInfoReply = (data: IpcMainProcToDispWin["processes-info-reply"]) => {
        try {
            const widget = g_widgets1.getWidget2(data["widgetKey"]);
            if (widget instanceof ProfilesViewer) {
                widget.updateProcessesInfo(data["processesInfo"]);
            }
        } catch (e) {
            Log.error(e);
        }
    }

    handleEpicsStatsReply = (data: IpcMainProcToDispWin["epics-stats-reply"]) => {
        try {
            const widget = g_widgets1.getWidget2(data["widgetKey"]);
            if (widget instanceof ProfilesViewer) {
                widget.updateEpicsStats(data["epicsStats"]);
            }
        } catch (e) {
            Log.error(e);
        }
    }

    handleCaSnooperData = (data: IpcMainProcToDispWin["ca-snooper-data"]) => {
        const widgets = g_widgets1.getWidgets2();
        for (let widget of widgets.values()) {
            if (widget instanceof CaSnooper) {
                widget.handleNewData(data["data"]);
            }
        }
    }

    handleCaswData = (data: IpcMainProcToDispWin["ca-sw-data"]) => {
        const widgets = g_widgets1.getWidgets2();
        for (let widget of widgets.values()) {
            if (widget instanceof Casw) {
                widget.handleNewData(data["data"]);
            }
        }
    }

    handleFileConverterCommandReply = (info: IpcMainProcToDispWin["file-converter-command-reply"]) => {
        const widget = g_widgets1.getWidget2(info["widgetKey"]);
        if (widget instanceof FileConverter) {
            widget.handleNewData(info);
        }
    }

    handleFetchFolderContentReply = (message: IpcMainProcToDispWin["fetch-folder-content-reply"]) => {
        const widget = g_widgets1.getWidget(message["widgetKey"]);
        if (widget instanceof FileBrowser) {
            widget.handleFetchFolderContentReply(message);
        }
    }

    handleFileBrowserCommandReply = (message: IpcMainProcToDispWin["file-browser-command-reply"]) => {
        const widget = g_widgets1.getWidget(message["widgetKey"]);
        if (widget instanceof FileBrowser) {
            widget.handleFileBrowserCommand(message);
        }
    }

    handleFetchThumbnailReply = (message: IpcMainProcToDispWin["fetch-thumbnail-reply"]) => {
        const widget = g_widgets1.getWidget(message["widgetKey"]);
        if (widget instanceof FileBrowser) {
            widget.updateThumbnail(message);
        }
    }

    // ---------------------- getters and setters ----------------------

    getDisplayWindowClient = (): DisplayWindowClient => {
        return this._displayWindowClient;
    };

    getNewTdlUpdateId = () => {
        return this._newTdlUpdateId;
    };

    getIpcServerPort = () => {
        return this.ipcServerPort;
    };

    getWebSocketClient = () => {
        return this._websocketClient;
    }

    setWebSocketClient = (newClient: WebSocket) => {
        this._websocketClient = newClient;
    }
}
