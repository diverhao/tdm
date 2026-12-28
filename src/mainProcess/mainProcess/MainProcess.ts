import { app } from "electron";
import { WindowAgentsManager } from "../windows/WindowAgentsManager";
import { IpcManagerOnMainProcess } from "./IpcManagerOnMainProcess";
import { ChannelAgentsManager } from "../channel/ChannelAgentsManager";
import { DbdReader } from "../file/DbdReader";
import { WsPvServer } from "./WsPvServer";
import { Log } from "../../common/Log";
import { webFullAccessOption, websocketPvServerPort } from "../global/GlobalVariables";
import { CaSnooperServer } from "./CaSnooperServer";
import { CaswServer } from "./CaswServer";
import { CameraStreams } from "./CameraStreams";
import { Sql } from "../archive/Sql";
import { IpcDispWinToMainProc, type_DialogMessageBox, type_input_args, type_process_info } from "../../common/types/IpcEventArgType";
import * as path from "path";
import { EdlFileConverterThread } from "../file/EdlFileConverterThread";
import { WsOpenerServer } from "./WsOpenerServer";
import type { WebServer } from "./WebServer";
import { ApplicationMenu } from "./ApplicationMenu";
import { Profiles } from "../profile/Profiles";
import * as fs from "fs";
import { LocalFontsReader } from "../file/LocalFontsReader";
import { getAllowedFolders, setFileAccessLimit } from "../file/fileAccess";
import { openTdlFilesAsRequestedByAnotherInstance } from "../global/tdmInstances";
import { spawn } from "child_process";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import { LogViewers } from "./LogViewers";
import { SymbolGallery } from "./SymbolGallery";
import { Rpc } from "./Rpc";
import { ArchiverAppliances } from "../archive/ArchiverAppliances";
import { type_macros_tdl, type_MainProcessMode } from "../../common/types/type_widget_tdl";
import { Macros } from "../../common/Macros";
import { readProcessUsages, unknownProcessUsage } from "./processUsage";

/**
 * The command line of a new TDM instance. This instance may have been attached to another one with
 * "--attach", or was asked to do so by the file manager, but the new one must run by itself.
 */
export const getNewInstanceArgs = (argv: string[]): string[] => {
    const args = argv.filter((arg, ii) => {
        const isAttachPort = argv[ii - 1] === "--attach" && /^-?\d+$/.test(arg.trim());
        return arg !== "--attach" && !isAttachPort;
    });
    return [...args, "--attach", "-1"];
};

/** A log file that had an error is opened again at the earliest after this time [ms]. */
const logFileRetryDelay = 60 * 1000;

/** The text that may wait for the disk of the log file [bytes]. */
const maxLogBacklog = 16 * 1024 * 1024;

/**
 * Represents a main process.
 * 
 * Each main process is an independently running TDM environment with 
 *  - main window
 *  - display windows
 *  - channel and PV access management system that bridges the GUI and the CA/PVA client
 *  - websocket PV server for PV read/write via websocket protocol
 *  - CA snooper service
 *  - CA server watcher service
 *  - SQL client for communicating to archive
 *
 * @param args The command line arguments, they also have the mode of this main process
 */
export class MainProcess {
    // manages all windows
    private readonly _windowAgentsManager: WindowAgentsManager;

    // manages all channels, including CA, PVA, and virtual channels
    private readonly _channelAgentsManager: ChannelAgentsManager;

    // creates the websocket IPC server, and handles all messages from GUI windows
    private readonly _ipcManager: IpcManagerOnMainProcess;

    // a websocket server that can do PV read/write
    private readonly _wsPvServer: WsPvServer;

    private readonly _mainProcessMode: type_MainProcessMode;

    // CA snooper service
    // it listens to the search messages from CA client
    private _caSnooperServer: CaSnooperServer | undefined = undefined;

    // CA server watcher service
    // it listens to the beacon messages from CA server
    private _caswServer: CaswServer | undefined = undefined;

    // SQL client for communicating to archive
    private _sql: Sql | undefined = undefined;

    private _archiverAppliances: ArchiverAppliances = new ArchiverAppliances([]);

    // EDL file converter thread, may be used for converting EDL files to TDL files
    private readonly _edlFileConverterThread: EdlFileConverterThread = new EdlFileConverterThread(this);

    // servers
    // websocket server for opening TDL files in this TDM instance from command line
    private readonly _wsOpenerServer: WsOpenerServer;
    // web server for web mode, in non-web mode, this is undefined
    private _webServer: WebServer | undefined = undefined;

    // fonts available on the local system
    private _localFontNames: string[] = [];

    // command line args, should not be changed
    private readonly _rawArgs: type_input_args;

    // profiles
    private readonly _profiles: Profiles;

    // why the profiles file cannot be used, it is shown in the main window
    private _profilesFileError: string = "";

    // set while a profile is being started, and after that
    private _profileStarted: boolean = false;
    // true when the EPICS context of the profile is ready, false when it could not be started
    private _profileReady: Promise<boolean> = Promise.resolve(false);

    // resolved when TDM has done what the command line asks for, or has failed
    private readonly _started: Promise<void>;

    // The modified windows in the question before TDM quits, the keys are the IDs of the windows that ask the user. Nobody
    // tells when the user cancels, so there are only the IDs of the modified windows: a closed one can be forgotten.
    private readonly _windowsToDiscard: Map<string, { displayWindowId: string, changesId: number }[]> = new Map();

    private _servicesStopped: boolean = false;

    // the request that is still running, by "with thumbnail"
    private readonly _runtimeInfoRequests: Map<boolean, Promise<type_process_info[]>> = new Map();

    // symbol gallery cache and request handling
    private readonly _symbolGallery: SymbolGallery;

    // rpc handlers owned by this main process
    private readonly _rpc: Rpc;

    // log stream for writing to file, undefined if the log is only shown in standard output
    private _logStream: undefined | fs.WriteStream = undefined;
    private _isStdoutCopiedToLog: boolean = false;
    // the log file that had an error, for example because the disk was full, and when, on the clock of performance.now()
    private _failedLogFile: { name: string, time: number } | undefined = undefined;
    // the lines that are not in the log file since its disk is too slow
    private _skippedLogLines: number = 0;

    // the Log Viewer widgets that show the log
    private readonly _logViewers: LogViewers = new LogViewers(this);

    // tells the windows when the video of a camera has ended
    private readonly _cameraStreams: CameraStreams = new CameraStreams(this);

    constructor(args: type_input_args) {

        this._rawArgs = args;
        this._mainProcessMode = args["mainProcessMode"];
        // websocket opener server
        this._wsOpenerServer = new WsOpenerServer(this, args["attach"], args["flexibleAttach"]);

        // profiles
        // create an empty first, then read the profiles file and update the profiles
        this._profiles = new Profiles("", {});
        try {
            this._profiles.createProfiles(args["settings"]);
        } catch (e) {
            // continue without a file, so that the user can fix it, select another one, or save new profiles
            // somewhere else. The present file is not changed.
            this._profilesFileError = e instanceof Error ? e.message : `${e}`;
            Log.error(this._profilesFileError);
        }

        // before the first file is opened for a window
        const isFileAccessLimited = this._mainProcessMode === "web" && args["webFullAccess"] !== true;
        setFileAccessLimit(isFileAccessLimited ? {
            getProfile: () => this.getProfiles().getSelectedProfile(),
            getProfilesFileName: () => this.getProfiles().getFilePath(),
        } : undefined);

        this._symbolGallery = new SymbolGallery(this);
        this._rpc = new Rpc(this);

        // main-process-mode specific initialization
        if (this._mainProcessMode === "web") {
            // the web server libraries are not needed in desktop mode, and they delay the start
            const webServerModule: typeof import("./WebServer") = require("./WebServer");
            // web server port must be the one that we assigned, if it is not available, quit TDM
            this._webServer = new webServerModule.WebServer(this, args["httpServerPort"], args["httpServerBasePath"]);
        } else if (this._mainProcessMode === "desktop") {
            // menu bar on top of the window or top of the screen
            const applicationMenu = new ApplicationMenu(this);
            applicationMenu.createApplicationMenu()
        } else {
            throw new Error(`Unrecognized mode ${this._mainProcessMode}`);
        }

        // start to "listen" to messages from renderer processes
        this._ipcManager = new IpcManagerOnMainProcess(this);

        // it can be used after createAndInitContext(), which needs the settings of the selected profile
        this._channelAgentsManager = new ChannelAgentsManager(this, DbdReader.readAllDbdFiles);

        // create a websocket server listening to messages for reading/writing PVs
        this._wsPvServer = new WsPvServer(this, websocketPvServerPort);

        // manage all windows
        this._windowAgentsManager = new WindowAgentsManager(this);

        // ignore ssl error
        app.commandLine.appendSwitch("ignore-certificate-errors");
        app.commandLine.appendSwitch("allow-insecure-localhost", "true");

        this.enableLogToFile();

        // main process mode specific initializations
        const started = this._mainProcessMode === "desktop" ? this.startDesktopMode() : this.startWebMode();
        this._started = started.catch((e) => {
            Log.error("Failed to start TDM", e);
        });
    }

    // -------------------------- start --------------------------

    /**
     * (1) wait for the app ready, and create main window
     *
     * (2) read the local fonts, not earlier because it competes with the main window for the disk
     *
     * (3) tell the user if the profiles file cannot be used
     *
     * (4) open the files, or select the profile, from the command line
     */
    private startDesktopMode = async () => {
        // (1)
        await app.whenReady();
        // the address of the page has the port
        await this.getIpcManager().portPromise;
        this._cameraStreams.startToListen();
        const mainWindowAgent = await this.getWindowAgentsManager().createMainWindow();
        if (!this.getWindowAgentsManager().hasRegularWindow()) {
            // the user has already closed it, and there is no display from the file manager either
            return;
        }
        // (2)
        this.readLocalFontNames();
        // (3)
        if (this._profilesFileError !== "") {
            mainWindowAgent.showError(
                [`The profiles file ${this.getRawArgs()["settings"]} cannot be used. It was not changed.`],
                [this._profilesFileError]
            );
        }
        // (4)
        const args = this.getRawArgs();
        if (args["profile"] !== "" && !this.getProfiles().canBeSelected(args["profile"])) {
            Log.error(`The profile ${args["profile"]} in the command line does not exist. You can select a profile from the main window.`);
        } else if (args["profile"] !== "" || args["fileNames"].length > 0) {
            await openTdlFilesAsRequestedByAnotherInstance([], this, args);
        }
    }

    /**
     * There is nobody who could select a profile in web mode: use the one from the command line, or else the first one.
     */
    private startWebMode = async () => {
        const profileName = this.getRawArgs()["profile"] || this.getProfiles().getFirstProfileName();
        if (profileName === "") {
            Log.fatal(`There is no profile in ${this.getRawArgs()["settings"]}, quit TDM. ${this._profilesFileError}`);
            app.exit(1);
            return;
        }
        if (!this.getProfiles().canBeSelected(profileName)) {
            // any other profile may allow the visitors more, for example to write PVs
            Log.fatal(`The profile ${profileName} in the command line does not exist, quit TDM. ${this._profilesFileError}`);
            app.exit(1);
            return;
        }
        await this.initializeFromProfile(profileName, undefined);

        const profile = this.getProfiles().getSelectedProfile();
        if (profile === undefined) {
            Log.fatal(`The web server cannot run without the profile ${profileName}, quit TDM.`);
            app.exit(1);
            return;
        }
        if (this.getRawArgs()["webFullAccess"] === true) {
            Log.warn(`Because of ${webFullAccessOption}, everybody who can open the web page can run commands and use all files of this account.`);
        } else {
            Log.info("The web pages can use the files in", getAllowedFolders(profile), "and their subfolders.");
        }
    }

    /**
     * Scan over local fonts and read their family names. Names that start with "." are for the operating system.
     */
    readLocalFontNames = () => {
        LocalFontsReader.readLocalFontFamilies().then(families => {
            const names = families.filter(family => !family.startsWith("."));
            this.setLocalFontNames([...new Set(names)].sort());
            // a display that is opened later gets the names when it is shown
            for (const windowAgent of Object.values(this.getWindowAgentsManager().getAgents())) {
                if (windowAgent instanceof DisplayWindowAgent) {
                    windowAgent.sendFromMainProcess("local-font-names", { localFontNames: this.getLocalFontNames() });
                }
            }
        }).catch(e => Log.error("Cannot read the local fonts", e));
    }

    // ------------------------- profile -------------------------

    /**
     * Invoked upon the profile is selected. <br>
     *
     * In desktop mode, this method is invoked by "profile-selected" event, or when a file is opened from the
     * command line or by another TDM instance. In web mode it is invoked at start. <br>
     *
     * A profile can only be started once. A second request, e.g. from a double click, is ignored. If the start
     * fails, the user can try again. <br>
     *
     * (1) set the selected profile name in Profiles object <br>
     *
     * (2) create the CA and PVA context according to the selected profile info <br>
     *
     * (3) create the clients of the archives <br>
     *
     * (4) open default display windows in this profile, and refresh main window contents to run mode (desktop mode only) <br>
     *
     * @param {string} profileName The profile name
     *
     * @param {string} args The command line arguments. We can select the profile from command line.
     */
    initializeFromProfile = async (profileName: string, args: type_input_args | undefined): Promise<void> => {
        if (this._profileStarted) {
            Log.info(`Profile ${this.getProfiles().getSelectedProfileName()} is already started, ignore profile ${profileName}`);
            return;
        }
        this._profileStarted = true;
        let setReady: (isReady: boolean) => void = () => { };
        this._profileReady = new Promise((resolve) => {
            setReady = resolve;
        });
        try {
            // (1)
            this.getProfiles().setSelectedProfileName(profileName);
            Log.info("Main process for", this.getMainProcessMode(), "mode started. Profile is", profileName);
            // (2)
            await this.getChannelAgentsManager().createAndInitContext();
            if (this._servicesStopped) {
                // the last window was closed in the meantime
                return;
            }
            // (3)
            this.createSql();
            this.createArchiverAppliances();
            setReady(true);
            // (4)
            if (this.getMainProcessMode() === "desktop") {
                await this.startProfileInDesktopMode(profileName, args);
            }
        } catch (e) {
            // without a selected profile, the next file that is opened starts one first
            this._profileStarted = false;
            this.getProfiles().clearSelectedProfileName();
            Log.error(`Failed to start profile ${profileName}`, e);
            this.getWindowAgentsManager().getMainWindowAgent()?.showError([`Failed to start profile ${profileName}`], [`${e}`]);
        } finally {
            // it stays true for a profile that was ready
            setReady(false);
        }
    }

    /**
     * Wait for the profile of the command line. It is started after the main window is loaded, but files from the file
     * manager or from another TDM can come before that. They must not start another profile.
     */
    waitForCommandLineProfile = async (): Promise<void> => {
        if (this.getProfiles().canBeSelected(this.getRawArgs()["profile"])) {
            await this._started;
        }
    }

    /**
     * Wait for the profile that is being started.
     *
     * @returns false if no profile is selected, or if it could not be started
     */
    isProfileReady = (): Promise<boolean> => {
        return this._profileReady;
    }

    /**
     * The macros for the displays that do not come from another display: the ones of the command line come before the
     * ones of the profile.
     *
     * @param requestedMacros the macros of another TDM instance that asks for the displays, they come first
     */
    getProfileMacros = (requestedMacros: type_macros_tdl = []): type_macros_tdl => {
        const commandLineMacros = this.getRawArgs()["macros"];
        // at the start this TDM asks for its own files
        const isOwnRequest = JSON.stringify(requestedMacros) === JSON.stringify(commandLineMacros);
        return Macros.fromMacros(
            new Macros(isOwnRequest ? [] : requestedMacros),
            new Macros(commandLineMacros),
            new Macros(this.getProfiles().getSelectedProfile()?.getMacros() ?? []),
        ).getArr();
    }

    /**
     * The macros for a file that the user opens by hand, or that another TDM asks for while a profile is running. Without
     * the macros of the command line the same file would show another device than at the start. The macros of the profile
     * are only for its default displays, see getProfileMacros().
     *
     * @param macros the requested macros, they come first
     */
    addCommandLineMacros = (macros: type_macros_tdl): type_macros_tdl => {
        const commandLineMacros = this.getRawArgs()["macros"];
        // a longer list with the same values would open the display a second time, see DisplayWindowUtilities.calcHash()
        const isComplete = commandLineMacros.every(([name]) => macros.some(([otherName]) => otherName === name));
        return isComplete ? macros : Macros.fromMacros(new Macros(macros), new Macros(commandLineMacros)).getArr();
    }

    /**
     * (1) open default TDL files
     *
     * (2) prepare main window, i.e. change title, telling main window to switch to run mode, etc
     */
    private startProfileInDesktopMode = async (profileName: string, args: type_input_args | undefined) => {
        const windowAgentsManager = this.getWindowAgentsManager();
        const mainWindowAgent = windowAgentsManager.getMainWindowAgent();
        const selectedProfile = this.getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            return;
        }

        // (1)
        const macros = this.getProfileMacros(args?.["macros"]);
        const mode = selectedProfile.getMode() as "editing" | "operating";
        const editable = selectedProfile.getEditable();
        if (args === undefined || args["alsoOpenDefaults"]) {
            windowAgentsManager.createDisplayWindows(selectedProfile.getDefaultTdlFiles(), mode, editable, macros, undefined, mainWindowAgent?.getId());
        }
        if (args !== undefined) {
            // only these files are searched in the folder of the caller first
            const currentTdlFolder = args["cwd"] === "" ? undefined : args["cwd"];
            windowAgentsManager.createDisplayWindows(args["fileNames"], mode, editable, macros, currentTdlFolder, mainWindowAgent?.getId());
        }

        /**
         * (2) For Main Window:
         * 
         * (a) wait for the main window URL to be loaded
         *     the event is emitted when the .loadURL() is done when creating the BrowserWindow in MainWindowAgent
         * 
         * (b) wait for the main window's websocket IPC established
         *     the event is emitted when the websocket-ipc-connected is received in main process from main window
         * 
         * (c) change main window title with selected profile name
         * 
         * (d) tell main window to switch to run mode by sending "after-profile-selected" to main window
         */
        if (mainWindowAgent === undefined) {
            Log.error("Main window agent does not exist");
            return;
        }
        // (a)
        await mainWindowAgent.loadURLPromise;
        // (b)
        await mainWindowAgent.getMainWindowLifeCycleManager().websocketIpcConnectedPromise;
        // (c)
        const oldTitle = mainWindowAgent.getTitle();
        const profileTitle = " -- " + profileName;
        if (!oldTitle.endsWith(profileTitle)) {
            mainWindowAgent.setTitle(oldTitle + profileTitle);
        }
        // (d)
        mainWindowAgent.sendFromMainProcess("after-profile-selected", {
            profileName: profileName,
        });
    }

    /**
     * Create sql client, if the profile has a complete configuration of the archive database
     */
    createSql = () => {
        const profile = this.getProfiles().getSelectedProfile();
        if (profile !== undefined) {
            const password = profile.getEntry("Archive", "Oracle database password")
            const userName = profile.getEntry("Archive", "Oracle database username");
            const connectionString = profile.getEntry("Archive", "Oracle database connection string");
            if ([password, userName, connectionString].every((entry) => typeof entry === "string" && entry !== "")) {
                this.setSql(new Sql({
                    userName: userName,
                    password: password,
                    connectionString: connectionString,
                }));
            } else {
                Log.info("The archive database is not configured in this profile");
            }
        }
    }

    private createArchiverAppliances = () => {
        const addresses = this.getProfiles().getSelectedProfile()?.getEntry("EPICS Custom Environment", "Archiver Appliance Retrieval Address");
        if (Array.isArray(addresses)) {
            this._archiverAppliances = new ArchiverAppliances(addresses);
        }
    }

    // ----------------------- EPICS tools -----------------------

    createCaSnooperServer = (displayWindowId: string) => {
        const oldServer = this._caSnooperServer;
        if (oldServer?.udpServer !== undefined) {
            oldServer.addDisplayWindowId(displayWindowId);
            return;
        }
        // there is no server yet, or its socket was closed with its last window or after an error
        const newServer = new CaSnooperServer(this, displayWindowId);
        if (newServer.getDisplayWindowIds().length === 0) {
            // the window shows why it cannot be started
            return;
        }
        oldServer?.getDisplayWindowIds().forEach(newServer.addDisplayWindowId);
        newServer.createServer();
        this._caSnooperServer = newServer;
    }

    createCaswServer = (displayWindowId: string) => {
        const oldServer = this._caswServer;
        if (oldServer?.udpServer !== undefined) {
            oldServer.addDisplayWindowId(displayWindowId);
            return;
        }
        // same as above
        const newServer = new CaswServer(this, displayWindowId);
        if (newServer.getDisplayWindowIds().length === 0) {
            return;
        }
        oldServer?.getDisplayWindowIds().forEach(newServer.addDisplayWindowId);
        newServer.createServer();
        this._caswServer = newServer;
    }

    // ------------------------- quit ---------------------------

    /**
     * Requests this TDM process to quit.
     * 
     * It comes from the main window, or from an Action Button in a display window. The main window may be closed
     * by then.
     *
     * If there are modified display windows, it shows a question in the window that sent the request first. When the
     * user confirms it, this method is called again and these windows are closed without another question.
     * Any other window with unsaved data, e.g. a text editor, still asks by itself.
     *
     * @param confirmToQuit Whether the user has already confirmed that the
     * process should quit.
     * @param windowId The window that sent the request
     */
    requestQuitTdmProcess = (confirmToQuit: boolean, windowId: string) => {

        const windowAgentsManager = this.getWindowAgentsManager();

        // we have confirmed in the message box to quit
        if (confirmToQuit === true) {
            // only the changes that this user was asked about, any other window asks by itself
            const windowsToDiscard = this._windowsToDiscard.get(windowId) ?? [];
            this._windowsToDiscard.clear();
            for (const { displayWindowId, changesId } of windowsToDiscard) {
                const displayWindowAgent = windowAgentsManager.getAgent(displayWindowId);
                if (displayWindowAgent instanceof DisplayWindowAgent && displayWindowAgent.getChangesId() === changesId) {
                    displayWindowAgent.getDisplayWindowLifeCycleManager().destroyBrowserWindow();
                }
            }
            this.quit();
            return;
        }

        // check if there is any modified windows
        const windowAgent = windowAgentsManager.getAgent(windowId);
        if (windowAgent === undefined) {
            return;
        }
        const modifiedWindows = windowAgentsManager.getModifiedDisplayWindows();
        if (modifiedWindows.length === 0) {
            this.quit();
            return;
        }
        this._windowsToDiscard.set(windowId, modifiedWindows.map((displayWindowAgent) => ({
            displayWindowId: displayWindowAgent.getId(), changesId: displayWindowAgent.getChangesId(),
        })));

        const windowNames = modifiedWindows.map((displayWindowAgent) => {
            return displayWindowAgent.getTdlFileName() === "" ? displayWindowAgent.getId() : displayWindowAgent.getTdlFileName();
        });
        const isOne = windowNames.length === 1;
        const message = `${isOne ? "This display window is" : "These display windows are"} modified\n`
            + windowNames.map((windowName) => "\n" + windowName + "\n").join("")
            + "\n" + `Do you want to continue to exit?`;
        const info: type_DialogMessageBox = {
            // the callback for the buttons is added according to the command
            command: "quit-tdm-process-confirm",
            messageType: "warning",
            humanReadableMessages: [message],
            rawMessages: [],
            buttons: [
                {
                    text: "OK",
                },
                {
                    text: "Cancel",
                }
            ]
        };
        // the two kinds of windows have different lists of messages
        if (windowAgent instanceof DisplayWindowAgent) {
            windowAgent.sendFromMainProcess("dialog-show-message-box", { info });
        } else {
            windowAgent.sendFromMainProcess("dialog-show-message-box", { info });
        }
    }

    /**
     * Ask all windows to close. A window with unsaved changes asks the user and may stay open, so the
     * PVs and the other services continue until the last window is closed.
     *
     * It is called by the user, and again by WindowAgentsManager after the last regular window is closed.
     */
    quit = () => {
        const windowAgentsManager = this.getWindowAgentsManager();
        for (const windowAgent of Object.values(windowAgentsManager.getAgents())) {
            const browserWindow = windowAgent.getBrowserWindow();
            // closing one window may have closed others
            if (browserWindow !== undefined && !browserWindow.isDestroyed()) {
                browserWindow.close();
            }
        }

        if (this.getMainProcessMode() === "web" || !windowAgentsManager.hasRegularWindow()) {
            void this.stopServices();
        }
    };

    /**
     * The last window may have written to a PV just before it was closed, for example the release value of a push button
     * that was held down. Each write has a time limit.
     *
     * @returns whether Electron wanted to end the program in the meantime, it does this after the last window is closed
     */
    private finishLastWrites = async (writes: Promise<void>[]): Promise<boolean> => {
        let isQuitting = false;
        const holdProgram = (event: Electron.Event) => {
            isQuitting = true;
            event.preventDefault();
        };
        app.on("will-quit", holdProgram);
        await Promise.allSettled(writes);
        app.off("will-quit", holdProgram);
        return isQuitting;
    }

    /**
     * Release everything that is shared by the windows. It cannot be started again.
     */
    private stopServices = async () => {
        if (this._servicesStopped) {
            return;
        }
        this._servicesStopped = true;
        Log.info("All windows are closed, stop the services");

        const lastWrites = this.getChannelAgentsManager().getLastWrites();
        const isQuitting = lastWrites.length > 0 && await this.finishLastWrites(lastWrites);

        const stops: (() => unknown)[] = [
            () => this.getCaSnooperServer()?.stopCaSnooperServer("", true),
            () => this.getCaswServer()?.stopCaswServer("", true),
            () => this.getSql()?.quit(),
            // channel access and PV access client
            () => this.getChannelAgentsManager().getContext()?.destroyHard(),
            () => this.getWsPvServer().quit(),
            () => this.getWsOpenerServer().quit(),
        ];
        for (const stop of stops) {
            try {
                stop();
            } catch (e) {
                Log.error("Failed to stop a service", e);
            }
        }
        if (isQuitting) {
            app.quit();
        }
    }

    // ------------------------- log ----------------------------

    /**
     * Get the log file name defined in TDM settings file. The TDM settings file
     * is the only place where the log file name is defined.
     * 
     * The log is started before the user selects the profile to use. 
     * So the log file name must be defined at the level higher than the profile.
     * 
     * @returns the log file name defined in TDM settings file, or "" if not defined or not accessible
     */
    getLogFileName = (): string => {
        // try to read TDM setting first, and make sure it is a legitimate file name
        try {
            const profilesFileName = this.getProfiles().getFilePath();
            const profilesJson = Profiles.readProfilesJsonSync(profilesFileName);

            if (profilesJson === undefined) {
                return "";
            }

            const logFileNameInTdm = profilesJson["For All Profiles"]?.["Log"]?.["General Log File"]?.["value"];
            if (typeof logFileNameInTdm !== "string" || !this.verifyLogFile(logFileNameInTdm)) {
                return "";
            }
            // the first line of the log would destroy the profiles
            if (this.isSameFile(logFileNameInTdm.trim(), profilesFileName)) {
                Log.error(`${logFileNameInTdm} is the profiles file, it cannot be the log file`);
                return "";
            }
            return logFileNameInTdm;
        } catch (e) {
            Log.error(e);
        }
        return "";
    }

    /** Whether two names belong to the same file, for example because one is a link to the other. */
    private isSameFile = (fileName1: string, fileName2: string): boolean => {
        if (!fs.existsSync(fileName1) || !fs.existsSync(fileName2)) {
            return false;
        }
        const stats1 = fs.statSync(fileName1);
        const stats2 = fs.statSync(fileName2);
        return stats1.dev === stats2.dev && stats1.ino === stats2.ino;
    }

    /**
     * Verify if the log file is accessible, i.e., it is an absolute path and the directory is writable. A file that
     * exists must be writable, too.
     *
     * @returns true if the log file is accessible, false otherwise
     */
    private verifyLogFile = (logFile: string): boolean => {

        let ok = path.isAbsolute(logFile) && fs.existsSync(path.dirname(logFile));
        if (ok === false) {
            return false;
        }
        try {
            fs.accessSync(path.dirname(logFile), fs.constants.W_OK)
            if (fs.existsSync(logFile.trim())) {
                fs.accessSync(logFile.trim(), fs.constants.W_OK);
                return !fs.statSync(logFile.trim()).isDirectory();
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Write the log to the file defined in the TDM settings, in addition to the standard output.
     * 
     * It is called again when the settings have changed: the previous log file is closed. If no log file is
     * defined, or it is not accessible, the log is only shown in the standard output.
     * 
     * This should be done as early as possible.
     */
    enableLogToFile = () => {
        const logFileName = this.getLogFileName().trim();
        const oldLogStream = this.getLogStream();
        if (oldLogStream !== undefined && oldLogStream.path === logFileName) {
            return;
        }

        this.setLogStream(undefined);
        this._failedLogFile = undefined;
        this._skippedLogLines = 0;
        oldLogStream?.end();
        if (logFileName === "") {
            Log.info(`Log file is not defined or not accessible. Log will only be shown in standard output.`);
            return;
        }

        this.setLogStream(this.openLogFile(logFileName));
        this.copyStdoutToLog();
        Log.info("Log is being written to file", logFileName);
    }

    private openLogFile = (logFileName: string): fs.WriteStream => {
        const logStream = fs.createWriteStream(logFileName, { flags: 'a' });
        logStream.on("error", (err: Error) => {
            // this message must not go to the file that has just failed
            if (this.getLogStream() === logStream) {
                this.setLogStream(undefined);
                this._failedLogFile = { name: logFileName, time: performance.now() };
            }
            Log.error("Error logging to log file", logFileName, err);
        });
        return logStream;
    }

    /**
     * Go on with a log file that had an error some time ago. The disk may have room again, or be back.
     */
    private reopenFailedLogFile = () => {
        const failedLogFile = this._failedLogFile;
        if (failedLogFile === undefined || performance.now() - failedLogFile.time < logFileRetryDelay) {
            return;
        }
        this._failedLogFile = undefined;
        const logStream = this.openLogFile(failedLogFile.name);
        logStream.write(`[${new Date().toISOString()}] [warn] This file could not be written for some time, the lines since the previous one are missing.\n`);
        this.setLogStream(logStream);
    }

    /**
     * Override `process.stdout.write` once, it uses the present log file.
     */
    private copyStdoutToLog = () => {
        if (this._isStdoutCopiedToLog) {
            return;
        }
        this._isStdoutCopiedToLog = true;
        const writeStdout = process.stdout.write.bind(process.stdout) as (...args: unknown[]) => boolean;
        process.stdout.write = ((chunk: string | Uint8Array, ...encodingAndCallback: unknown[]): boolean => {
            this.reopenFailedLogFile();
            const encoding = encodingAndCallback[0];
            this.writeToLogFile(chunk, typeof encoding === "string" ? encoding as BufferEncoding : "utf8");
            return writeStdout(chunk, ...encodingAndCallback);
        }) as typeof process.stdout.write;
    }

    /**
     * A disk that hangs must not fill the memory: the lines that would wait too long are left out and counted.
     */
    private writeToLogFile = (chunk: string | Uint8Array, encoding: BufferEncoding) => {
        const logStream = this.getLogStream();
        if (logStream === undefined) {
            return;
        }
        // after a gap, only go on when the file is up to date
        const maxWaitingBytes = this._skippedLogLines > 0 ? 0 : maxLogBacklog;
        if (logStream.writableLength > maxWaitingBytes) {
            this._skippedLogLines++;
            return;
        }
        if (this._skippedLogLines > 0) {
            logStream.write(`[${new Date().toISOString()}] [warn] This file could not be written fast enough, ${this._skippedLogLines} lines are missing here.\n`);
            this._skippedLogLines = 0;
        }
        logStream.write(chunk, encoding);
    }

    // ------------------------ processes ------------------------

    /**
     * Start a new detached TDM process using the current executable and arguments.
     *
     * The child process is launched with ignored stdio and unreferenced so it can
     * continue running independently of the current process.
     */
    spawnNewTdmProcess = () => {
        const args = getNewInstanceArgs(process.argv);

        const newProcess = spawn(args[0], args.slice(1), {
            detached: true,    // Key option for detachment
            stdio: 'ignore',   // Important: detach from parent's stdio
        });
        newProcess.on("error", (e) => {
            Log.error("Failed to create a new TDM instance", e);
        });

        // Unref the child process to allow parent to exit independently
        newProcess.unref();
        Log.info("Creating a new TDM instance with args:", args);
    };

    /**
     * Information about this process and all windows. It is requested every second while it is shown.
     * 
     * A request that arrives while the same information is still being collected gets the same result.
     */
    getRuntimeInfo = (data: IpcDispWinToMainProc["processes-info"]): Promise<type_process_info[]> => {
        const withThumbnail = data["withThumbnail"];
        let request = this._runtimeInfoRequests.get(withThumbnail);
        if (request === undefined) {
            request = this.collectRuntimeInfo(withThumbnail).finally(() => {
                this._runtimeInfoRequests.delete(withThumbnail);
            });
            this._runtimeInfoRequests.set(withThumbnail, request);
        }
        return request;
    }

    private collectRuntimeInfo = async (withThumbnail: boolean): Promise<type_process_info[]> => {
        const windowAgents = Object.values(this.getWindowAgentsManager().getAgents());
        const windowPids = windowAgents.map((windowAgent) => windowAgent.getWebContents()?.getOSProcessId() ?? -1);
        const usages = await readProcessUsages([process.pid, ...windowPids]);

        const mainProcessUsage = usages.get(process.pid) ?? unknownProcessUsage;
        const processesInfo: type_process_info[] = [{
            "Type": "Main Process",
            "Window ID": "Not available",
            "Visible": "No",
            "TDL file name": "Not available",
            "Window name": "Not available",
            "Editable": "No",
            "Uptime [second]": mainProcessUsage["Uptime [s]"],
            "Process ID": process.pid,
            "CPU usage [%]": mainProcessUsage["CPU usage [%]"],
            "Memory usage [MB]": mainProcessUsage["Memory usage [MB]"],
            "Thumbnail": "",
            "Script": "",
            "Script PID": "N/A",
        }];
        for (const [ii, windowAgent] of windowAgents.entries()) {
            processesInfo.push(await windowAgent.getProcessInfo(withThumbnail, windowPids[ii], usages.get(windowPids[ii]) ?? unknownProcessUsage));
        }
        return processesInfo;
    }

    // ------------------- getters and setters --------------------

    /** true after the last window was closed, displays that are still being read must not open any more */
    isServicesStopped = () => {
        return this._servicesStopped;
    };

    getMainProcessMode = () => {
        return this._mainProcessMode;
    };

    /**
     * Get site for this TDM 
     * 
     * Since the "site" is never changed, it is safe to directly read from the raw args.
     */
    getSite = () => {
        return this.getRawArgs()["site"];
    }

    getRawArgs = () => {
        return this._rawArgs;
    }

    getProfiles = () => {
        return this._profiles;
    }

    getWindowAgentsManager = () => {
        return this._windowAgentsManager;
    };

    getIpcManager = () => {
        return this._ipcManager;
    };

    getChannelAgentsManager = () => {
        return this._channelAgentsManager;
    };

    getWsPvServer = () => {
        return this._wsPvServer;
    };

    getWsOpenerServer = () => {
        return this._wsOpenerServer;
    }

    getWebServer = () => {
        return this._webServer;
    }

    getCaSnooperServer = () => {
        return this._caSnooperServer;
    }

    getCaswServer = () => {
        return this._caswServer;
    }

    getSql = () => {
        return this._sql;
    }

    setSql = (newSql: Sql) => {
        this._sql = newSql;
    }

    getArchiverAppliances = () => {
        return this._archiverAppliances;
    }

    getRpc = () => {
        return this._rpc;
    };

    getSymbolGallery = () => {
        return this._symbolGallery;
    }

    getEdlFileConverterThread = () => {
        return this._edlFileConverterThread;
    }

    getLocalFontNames = () => {
        return this._localFontNames;
    }

    setLocalFontNames = (newLocalFontNames: string[]) => {
        this._localFontNames = newLocalFontNames;
    }

    getLogStream = () => {
        return this._logStream;
    }

    setLogStream = (newLogStream: fs.WriteStream | undefined) => {
        this._logStream = newLogStream;
    }

    getLogViewers = () => {
        return this._logViewers;
    }
}
