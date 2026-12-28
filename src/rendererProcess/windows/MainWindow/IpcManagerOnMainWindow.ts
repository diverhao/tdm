import ReactDOM from "react-dom/client";
import { MainWindowClient, mainWindowState } from "./MainWindowClient";
import { MainWindowProfileRunPage } from "../../../rendererProcess/mainWindow/MainWindowProfileRunPage";
import { Log } from "../../../common/Log";
import { MainWindowProfileEditPage } from "../../../rendererProcess/mainWindow/MainWindowProfileEditPage";
import { MainWindowStartupPage } from "../../../rendererProcess/mainWindow/MainWindowStartupPage";
import { IpcMainWinToMainProc, IpcMainProcToMainWin, isIpcMainProcToMainWinEventName, verifyIpcMainProcToMainWinEvent } from "../../../common/types/IpcEventArgType";
import { isFileDragEvent } from "../isFileDragEvent";
import { LostConnectionMessage } from "../LostConnectionMessage";

/**
 * Manage IPC messages sent from main process for main window. <br>
 *
 * This IPC manager is for `MainWindowClient` object.
 */
export class IpcManagerOnMainWindow {
    private _mainWindowClient: MainWindowClient;
    ipcServerPort: number = -1;
    private _websocketClient: undefined | WebSocket = undefined;
    private readonly _lostConnectionMessage = new LostConnectionMessage();
    private _root: ReactDOM.Root | undefined = undefined;
    // the profiles file that was opened while a profile of the previous one was being edited
    private _waitingProfiles: IpcMainProcToMainWin["after-main-window-gui-created"] | undefined = undefined;
    // the profile that was started, for example by a file from the file manager, while a profile was being edited
    private _waitingRunProfileName: string | undefined = undefined;
    // object that stores the callback functions for events
    eventListeners: Record<string, (event: undefined, data: any) => any> = {};

    constructor(mainWindowClient: MainWindowClient, ipcServerPort: number) {
        this._mainWindowClient = mainWindowClient;
        this.ipcServerPort = ipcServerPort;
        this.connectIpcServer();

        setInterval(() => {
            this.checkIpcConnection();
        }, 10000)
    }

    // ------------------------- connection -------------------------

    /**
     * Connect to the IPC server of the main process. Its port is in the address of this page.
     */
    connectIpcServer = (reconnect: boolean = false) => {
        if (this.getIpcServerPort() === -1) {
            return;
        }

        Log.info(`Trying to ${reconnect === true ? "re-" : ""}connect to ipc server`, this.ipcServerPort);

        const client = new WebSocket(`ws://127.0.0.1:${this.getIpcServerPort()}`);
        this.setWebSocketClient(client);

        client.onopen = () => {
            Log.info("Connected to IPC server on port", this.getIpcServerPort());
            this._lostConnectionMessage.remove(this.getMainWindowClient().getPrompt());

            this.sendFromRendererProcess("websocket-ipc-connected-on-main-window",
                {
                    processId: this.getMainWindowClient().getProcessId(),
                    windowId: this.getMainWindowClient().getWindowId(),
                    reconnect: reconnect,
                    hasProfiles: this._root !== undefined,
                    profilesFileName: this.getMainWindowClient().getProfilesFileName(),
                }
            )
        };

        client.onmessage = (event: MessageEvent) => {
            try {
                this.handleMessage(JSON.parse(event.data));
            } catch (e) {
                Log.error(e);
            }
        };

        client.onerror = (event: Event) => {
            Log.debug("IPC error happens", event);
        };

        client.onclose = (event: CloseEvent) => {
            // the console keeps every logged object in memory, the event would keep its closed connection
            Log.error("IPC websocket connection closed", event.code, event.reason);
            if (this.getWebSocketClient() !== client) {
                return;
            }
            this._lostConnectionMessage.show(
                this.getMainWindowClient().getPrompt(),
                "Window lost connection with TDM main service. Trying to reconnect ..."
            );
        }
    };

    /**
     * Check if the websocket-based IPC connection is alive. If not, reconnect.
     */
    checkIpcConnection = () => {
        const websocketClient = this.getWebSocketClient();
        if (websocketClient === undefined) {
            this.connectIpcServer(true);
        } else if (websocketClient.readyState === WebSocket.CLOSED) {
            Log.error("websocket IPC is closed, re-connect")
            this.connectIpcServer(true);
        }
        // else: it is good, do nothing
    }

    handleMessage = (message: { processId: number; windowId: string; eventName: string; data: any[] }) => {
        const { eventName, data } = message;
        if (!isIpcMainProcToMainWinEventName(eventName)) {
            Log.error(`Invalid main window IPC event: ${String(eventName)}`);
            return;
        }
        verifyIpcMainProcToMainWinEvent(eventName, data[0]);
        this.eventListeners[eventName]?.(undefined, data[0]);
    };

    sendFromRendererProcess = <T extends keyof IpcMainWinToMainProc>(
        channelName: T,
        data: IpcMainWinToMainProc[T]
    ): void => {
        Log.info("send message to IPC server", channelName);
        const processId = this.getMainWindowClient().getProcessId();
        if (processId !== "") {
            const wsClient = this.getWebSocketClient();
            if (wsClient?.readyState !== WebSocket.OPEN) {
                Log.warn("Cannot send IPC message: WebSocket is not open", channelName);
                return;
            }
            wsClient.send(
                JSON.stringify({
                    processId: processId,
                    windowId: this.getMainWindowClient().getWindowId(),
                    eventName: channelName,
                    data: [data], // the main process expects an array
                })
            );
        } else {
            Log.error("This main window does not have a process Id yet.");
        }
    };

    // ------------------------- events from the main process -------------------------

    ipcRenderer = {
        // the callback gets the same arguments as in Electron, but there is no event object
        on: (channel: string, callback: (event: undefined, data: any) => any) => {
            this.eventListeners[channel] = callback;
        },
    };

    /**
     * Start to listen to events from main process.
     */
    startToListen = () => {
        this.ipcRenderer.on("after-main-window-gui-created", this._handleAfterMainWindowGuiCreated);
        this.ipcRenderer.on("after-profile-selected", this._handleAfterProfileSelected);
        this.ipcRenderer.on("new-thumbnail", this._handleNewThumbnail);
        this.ipcRenderer.on("update-ws-opener-port", this._handleUpdateWsOpenerPort);
        this.ipcRenderer.on("show-about-tdm", this.handleShowAboutTdm)
        this.ipcRenderer.on("dialog-show-message-box", this.handleDialogShowMessageBox);
        this.ipcRenderer.on("dialog-show-input-box", this.handleDialogShowInputBox);
        this.ipcRenderer.on("window-will-be-closed", this.handleWindowWillBeClosed);
        this.ipcRenderer.on("log-file-name", this.handleLogFileName);
    };

    /**
     * After the main window GUI is created, the profiles and its file name are sent from main process. This function
     * is also invoked when another profiles file is opened. <br>
     */
    private _handleAfterMainWindowGuiCreated = (event: undefined, data: IpcMainProcToMainWin["after-main-window-gui-created"]) => {
        const mainWindowClient = this.getMainWindowClient();
        if (mainWindowClient.getState() === mainWindowState.edit) {
            if (mainWindowClient.getProfileEditPage()?.isModified() === true) {
                // the user has edited a profile while the file was read from a slow disk
                if (data["profilesFileName"] === mainWindowClient.getProfilesFileName()) {
                    // The same file was opened again. The editor has its own copy of the profile, which is put into the
                    // present contents of the file when it is saved.
                    mainWindowClient.setProfiles(data["profiles"]);
                    mainWindowClient.setLogFileName(data["logFileName"]);
                } else {
                    this._waitingProfiles = data;
                }
                return;
            }
            // the file may not have the profile that is shown in the editor
            mainWindowClient.setState(mainWindowState.start);
        }
        this.showProfiles(data);
    };

    /** Whether another profiles file will be shown when the user leaves the editor. */
    isAnotherFileWaiting = (): boolean => {
        return this._waitingProfiles !== undefined;
    };

    /**
     * The user leaves the editor: show the profiles file that was opened in the meantime, if any, and the profile that
     * was started.
     */
    showWaitingProfiles = () => {
        const waitingProfiles = this._waitingProfiles;
        this._waitingProfiles = undefined;
        if (waitingProfiles !== undefined) {
            this.showProfiles(waitingProfiles);
        }
        if (this._waitingRunProfileName !== undefined) {
            this.showRunPage(this._waitingRunProfileName);
        }
    };

    private showProfiles = (data: IpcMainProcToMainWin["after-main-window-gui-created"]) => {
        const { envDefault, envOs, profiles, profilesFileName, logFileName, site } = data;
        const mainWindowClient = this.getMainWindowClient();
        // in editing page, we need the env default and env os
        mainWindowClient.setEnvDefault(envDefault);
        mainWindowClient.setEnvOs(envOs);
        mainWindowClient.setProfiles(profiles);
        mainWindowClient.setProfilesFileName(profilesFileName);
        mainWindowClient.setProfileEditPage(new MainWindowProfileEditPage(mainWindowClient));
        mainWindowClient.setStartupPage(new MainWindowStartupPage(mainWindowClient));
        mainWindowClient.setLogFileName(logFileName);
        mainWindowClient.setSite(site);
        // this event comes again when another profiles file is opened
        this._root ??= ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
        this._root.render(mainWindowClient.getElement());
    };

    /**
     * After the profile selected. The main process already prepared the EPICS context. After a reconnection this event may
     * come again.
     */
    private _handleAfterProfileSelected = (event: undefined, data: IpcMainProcToMainWin["after-profile-selected"]) => {
        const { profileName } = data;
        const mainWindowClient = this.getMainWindowClient();
        const state = mainWindowClient.getState();
        if (state === mainWindowState.edit && mainWindowClient.getProfileEditPage()?.isModified() === true) {
            // a file was opened from outside, the user can still save or discard the changes
            this._waitingRunProfileName = profileName;
        } else if (state !== mainWindowState.run) {
            this.showRunPage(profileName);
        }
    };

    private showRunPage = (profileName: string) => {
        this._waitingRunProfileName = undefined;
        this.getMainWindowClient().setSelectedProfileName(profileName);
        this.getMainWindowClient().setProfileRunPage(new MainWindowProfileRunPage(this.getMainWindowClient()));
        this.getMainWindowClient().setState(mainWindowState.run);
        if (this.getMainWindowClient().forceUpdate !== undefined) {
            this.getMainWindowClient().forceUpdate({});
        }
    };

    _handleNewThumbnail = (event: undefined, info: IpcMainProcToMainWin["new-thumbnail"]) => {
        const { data, openWindowIds } = info;
        
        const profileRunPage = this.getMainWindowClient().getProfileRunPage();
        if (profileRunPage !== undefined) {
            profileRunPage.updateThumbnailGallery(data, openWindowIds);
        }
    };

    _handleUpdateWsOpenerPort = (event: undefined, data: IpcMainProcToMainWin["update-ws-opener-port"]) => {
        const { newPort } = data;
        this.getMainWindowClient().setWsOpenerPort(newPort);
        this.getMainWindowClient().getProfileRunPage()?.forceUpdateWsOpenerPort();
    };

    handleShowAboutTdm = (event: undefined, info: IpcMainProcToMainWin["show-about-tdm"]) => {
        this.getMainWindowClient().getPrompt().createElement("about-tdm", info);
    }

    /**
     * The profiles were saved, maybe to another file.
     *
     * The log file that is being actively used, it is determined by the
     * log file property in profiles (not profile) and the accessibility of this file
     *
     * If the log file defined in profiles is not writable, then the logFileName is ""
     */
    handleLogFileName = (event: undefined, data: IpcMainProcToMainWin["log-file-name"]) => {
        const { logFileName, profilesFileName } = data;
        this.getMainWindowClient().handleProfilesSaved(data["saveId"]);
        if (this.isAnotherFileWaiting()) {
            // the names belong to the other file, which can be shown when the editor has nothing left to save
            this.getMainWindowClient().getProfileEditPage()?.returnWhenSaved();
            return;
        }
        this.getMainWindowClient().setLogFileName(logFileName);
        this.getMainWindowClient().setProfilesFileName(profilesFileName);
        // force update startup page, it contains the names of both files
        if (this.getMainWindowClient().getState() === mainWindowState.start) {
            this.getMainWindowClient().getStartupPage()?.forceUpdate();
        }
    }

    handleDialogShowMessageBox = (event: undefined, data: IpcMainProcToMainWin["dialog-show-message-box"]) => {

        const { info } = data;
        if (info["command"] === "quit-tdm-process-confirm") {
            const buttons = info["buttons"];
            if (buttons !== undefined && buttons.length >= 1) {
                buttons[0]["handleClick"] = () => {
                    this.sendFromRendererProcess("quit-tdm-process", {
                        confirmToQuit: true
                    });
                };
            }
        }

        this.getMainWindowClient().getPrompt().createElement("dialog-message-box", info);
    };

    handleDialogShowInputBox = (event: undefined, data: IpcMainProcToMainWin["dialog-show-input-box"]) => {
        const mainWindowClient = this.getMainWindowClient();
        mainWindowClient.getPrompt().getPromptInputBoxHandlers().showInputBox(data["info"], (filePath) => {
            this.sendFromRendererProcess("input-file-path", {
                windowId: mainWindowClient.getWindowId(),
                fileName: filePath,
                questionId: data["info"]["questionId"],
            });
        });
    };

    /**
     * The window is about to close. If a profile is being edited, or if the changes of the start page could not be
     * saved, ask whether to save the changes.
     *
     * The main process keeps the window open until it gets an answer, so every way out of here must send one. After the
     * changes were saved it asks again, because the user may have gone on editing in the meantime.
     */
    handleWindowWillBeClosed = () => {
        const mainWindowClient = this.getMainWindowClient();
        const state = mainWindowClient.getState();
        const profileEditPage = state === mainWindowState.edit ? mainWindowClient.getProfileEditPage() : undefined;
        const isProfileModified = profileEditPage?.isModified() === true;
        const sendUserSelect = (select: "don't save" | "cancel") => {
            this.sendFromRendererProcess("main-window-will-be-closed-user-select", { select });
        };

        // a running profile already uses the changes that the user did not want to save
        if (!isProfileModified && (mainWindowClient.isSaved() || state === mainWindowState.run)) {
            sendUserSelect("don't save");
            return;
        }

        const save = () => {
            const modifiedProfiles = isProfileModified ? profileEditPage.getEditedProfiles() : mainWindowClient.getProfiles();
            if (modifiedProfiles === undefined) {
                sendUserSelect("cancel");
                return;
            }
            mainWindowClient.setEditedProfiles(
                modifiedProfiles,
                isProfileModified ? profileEditPage.getLocalProfileName() : mainWindowClient.getEditingProfileName()
            );
            this.sendFromRendererProcess("main-window-will-be-closed-user-select", {
                select: "save", modifiedProfiles, filePath1: mainWindowClient.getProfilesFileName(), saveId: mainWindowClient.getNextSaveId(),
            });
        };
        mainWindowClient.getPrompt().createElement("dialog-message-box", {
            command: "window-will-be-closed-confirm",
            messageType: "warning",
            humanReadableMessages: [isProfileModified ? "Save changes to this profile before closing?" : "Save changes to the profiles before closing?"],
            rawMessages: [],
            onDismiss: () => sendUserSelect("cancel"),
            buttons: [
                { text: "Save", handleClick: save },
                { text: "Don't Save", handleClick: () => sendUserSelect("don't save") },
                { text: "Cancel", handleClick: () => sendUserSelect("cancel") },
            ],
        });
    };

    // ------------------------- drag and drop -------------------------

    /**
     * Drag and drop one or more tdl files to the main window to open the files.
     */
    startToListenDragAndDrop = () => {
        document.addEventListener("drop", (event: DragEvent) => {
            if (!isFileDragEvent(event)) {
                return;
            }

            event.preventDefault();

            event.stopPropagation();
            if (this.getMainWindowClient().getSelectedProfileName() === "") {
                // if no profile is selected, let the profile button handle the event
                return;
            } else {
                const tdlFileNames: string[] = [];
                for (const file of event.dataTransfer?.files ?? []) {
                    // full name
                    // must use preload.js to resolve the full file path
                    const electronAPI = (window as any).electronAPI;
                    const tdlFileName: string = electronAPI?.getFilePath?.(file) ?? "";
                    if (tdlFileName !== "") {
                        tdlFileNames.push(tdlFileName);
                    }
                }
                Log.info("File Path of dragged files: ", tdlFileNames);
                if (tdlFileNames.length === 0) {
                    // the main process would open a blank display for an empty list
                    return;
                }

                const modeEntry = this.getMainWindowClient().getProfileEntry(
                    this.getMainWindowClient().getSelectedProfileName(),
                    "EPICS Custom Environment",
                    "Manually Opened TDL Mode"
                );
                this.sendFromRendererProcess("open-tdl-file",
                    {
                        tdlFileNames: tdlFileNames,
                        // in any spelling, as in Profile.getManuallyOpenedTdlMode()
                        mode: `${modeEntry?.["value"]}`.trim().toLowerCase() === "editing" ? "editing" : "operating",
                        // manually opened, always editable
                        editable: true,
                        macros: [],
                        windowId: this.getMainWindowClient().getWindowId(),
                    }
                );
            }
        });

        document.addEventListener("dragover", (e) => {
            if (!isFileDragEvent(e)) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
        });

        document.addEventListener("dragenter", (event) => {
            if (!isFileDragEvent(event)) {
                return;
            }
            Log.debug("File is in the Drop Space");
        });

        document.addEventListener("dragleave", (event) => {
            if (!isFileDragEvent(event)) {
                return;
            }
            Log.debug("File has left the Drop Space");
        });
    };

    // ------------------------- getters and setters -------------------------

    getMainWindowClient = (): MainWindowClient => {
        return this._mainWindowClient;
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
