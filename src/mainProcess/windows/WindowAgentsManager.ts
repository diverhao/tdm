import { MainWindowAgent } from "./MainWindow/MainWindowAgent";
import { DisplayWindowAgent } from "./DisplayWindow/DisplayWindowAgent";
import { DisplayWindowUtilities } from "./DisplayWindow/DisplayWindowUtilities";
import { app, Menu } from "electron";
import { MainProcess } from "../mainProcess/MainProcess";
import { UtilityWindowFactory } from "./UtilityWindow/UtilityWindowFactory";
import { TdlPreviewer } from "./TdlPreviewer";
import { type_tdl } from "../../common/GlobalVariables";
import { FileReader } from "../file/FileReader";
import { Log } from "../../common/Log";
import { defaultCanvasTdl, type_macros_tdl } from "../../common/types/type_widget_tdl";

export type type_options_createDisplayWindow = {
    tdl: type_tdl;
    mode: "editing" | "operating";
    editable: boolean;
    tdlFileName: string;
    /** where a display without file name looks for files with a relative name, e.g. a duplicated display */
    baseFolder?: string;
    macros: type_macros_tdl;
    hide: boolean;
    utilityType?: string;
    utilityOptions?: Record<string, any>;
    isPreviewDisplayWindow?: boolean;
    isPreloadedDisplayWindow?: boolean;
    windowId?: string;
};

/** The next preloaded window is created at the latest after this time [ms], also when a page never reports that it is ready. */
const preloadDelay = 1000;

/**
 * Creates the windows of TDM and knows all that are open.
 *
 * A display window is opened in these ways:
 *
 *  (1) TDM starts, or the user opens the default displays: the profile tells the files, their mode and
 *      whether they can be edited
 *
 *  (2) a link in a display: in operating mode, and it can be edited if the display with the link can
 *
 *  (3) a new blank display: in editing mode
 *
 *  (4) a file that the user selects: the profile has its own settings for the mode and the permission
 */
export class WindowAgentsManager {
    private readonly _agents: Record<string, MainWindowAgent | DisplayWindowAgent> = {};
    private readonly _mainProcess: MainProcess;

    /**
     * The pre-loaded display window. It is hidden. When it is available, its type is DisplayWindowAgent;
     * when it is not available, the type is undefined. <br>
     *
     * this.replacePreloadedDisplayWindow() replaces (update/re-read/read) the tdl for this window if
     * the preloadedDisplayWindowAgent is available. If not, this.createDisplayWindow() creates a new window.
     */
    preloadedDisplayWindowAgent: DisplayWindowAgent | undefined = undefined;
    /**
     * The hidden window that draws the thumbnails for the File Browser. It is created with the first File Browser.
     */
    previewDisplayWindowAgent: DisplayWindowAgent | undefined = undefined;
    private _previewDisplayWindowPromise: Promise<DisplayWindowAgent | undefined> | undefined = undefined;

    // displays that are not on the screen yet, the next preloaded window waits for them
    private _displaysBeingOpened = 0;
    private _preloadTimer: NodeJS.Timeout | undefined = undefined;

    private readonly _utilityWindowFactory: UtilityWindowFactory;
    private readonly _tdlPreviewer: TdlPreviewer;

    private _newestWindowId = 0;

    constructor(mainProcess: MainProcess) {
        this._mainProcess = mainProcess;
        if (mainProcess.getMainProcessMode() === "web") {
            // A tab that is still open from before a restart of the server must not get the ID of a new display. In
            // milliseconds, the IDs of the previous server are always smaller: it opened less than one display in each.
            this._newestWindowId = Date.now();
        }
        this._utilityWindowFactory = new UtilityWindowFactory(this);
        this._tdlPreviewer = new TdlPreviewer(this);
    }

    // --------------------- display windows ---------------------

    openDefaultDisplayWindows = async (windowId: string) => {
        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error(`Profile not selected yet`);
            return;
        }

        const tdlFileNames = selectedProfile.getDefaultTdlFiles();
        const macros = this.getMainProcess().getProfileMacros();
        const mode = selectedProfile.getMode() as "editing" | "operating";
        const editable = selectedProfile.getEditable();

        await this.createDisplayWindows(tdlFileNames, mode, editable, macros, undefined, windowId);
    };

    /**
     * Create one or more display windows based on file names.
     * 
     * @param {string[]} tdlFileNames The tdl file names. They can be .tdl, .json, .edl, .bob, .stp, .plt, .db, or .template files. Must be non-empty string array.
     * 
     * @param {"operating" | "editing"} mode The initial mode for the display windows.
     * 
     * @param {boolean} editable If the display windows are editable.
     * 
     * @param {[string, string][]} macros The macros provided for the display windows from outside.
     * 
     * @param {string | undefined} currentTdlFolder The current tdl folder. It is used to resolve relative path of the tdl files.
     * 
     * @param {string | undefined} windowId The window that asked for the files. It shows a message for the files that cannot be opened.
     * 
     * It does not wait until the displays are on the screen, and it never throws.
     */
    createDisplayWindows = async (tdlFileNames: string[], mode: "operating" | "editing", editable: boolean, macros: type_macros_tdl, currentTdlFolder: string | undefined, windowId: string | undefined) => {
        const failedFiles: string[] = [];
        const reasons: string[] = [];
        const requester = windowId === undefined ? undefined : this.getAgent(windowId);
        // a File Browser for one file is about to close, its user looks at the window that opened it
        const utilityOptions = requester instanceof DisplayWindowAgent ? requester.getUtilityOptions() : undefined;
        const parentWindowId = utilityOptions?.["modal"] === true ? utilityOptions["parentDisplayWindowId"] : undefined;

        await Promise.all(tdlFileNames.map(async (tdlFileName) => {
            try {
                await this.openFile(tdlFileName, mode, editable, macros, currentTdlFolder, windowId);
            } catch (e) {
                Log.error(`Cannot open file ${tdlFileName}`, e);
                failedFiles.push(`Failed to open file ${tdlFileName}`);
                reasons.push(`${e}`);
            }
        }));

        if (failedFiles.length > 0 && windowId !== undefined) {
            (this.getAgent(parentWindowId) ?? this.getAgent(windowId))?.showError(failedFiles, reasons);
        }
    }

    /**
     * Open one file in a new window. It throws if the file cannot be read.
     */
    private openFile = async (tdlFileName: string, mode: "operating" | "editing", editable: boolean, macros: type_macros_tdl, currentTdlFolder: string | undefined, windowId: string | undefined) => {
        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        const fileType = FileReader.tdlFileType(tdlFileName);

        // the dialogs also offer .json as the name of a TDL file
        if (["tdl", "json", "bob", "edl", "stp", "plt"].includes(fileType)) {
            const tdlResult = await FileReader.readTdlFile(tdlFileName, selectedProfile, currentTdlFolder, false, [], macros);
            if (tdlResult === undefined) {
                throw new Error("The file was not found, or it is not a display file.");
            }

            this.createDisplayWindow({
                tdl: tdlResult["tdl"],
                mode: mode,
                editable: editable,
                tdlFileName: tdlResult["fullTdlFileName"],
                macros: macros,
                hide: false,
                windowId: windowId,
            });
        } else if (fileType === "db" || fileType === "template") {
            if (windowId === undefined) {
                Log.error(`Cannot open ${tdlFileName}: there is no window that asked for it.`);
                return;
            }

            const db = await FileReader.readDb(tdlFileName, selectedProfile, currentTdlFolder);
            if (db === undefined) {
                throw new Error("The file was not found.");
            }
            const channelNames: string[] = [];
            for (const record of db) {
                const channelName = record["NAME"];
                if (channelName !== undefined) {
                    channelNames.push(channelName);
                }
            }

            this.getUtilityWindowFactory().createUtilityDisplayWindow("PvTable", { channelNames: channelNames }, windowId);
        } else if (tdlFileName.trim() === "") {
            // for example a new row in the default displays of the profile
            Log.error("Cannot open a file without a name.");
        } else {
            throw new Error("Unknown file type.");
        }
    }

    /**
     * Create a blank display window.
     * 
     * The window will be in editing mode and editable.
     * 
     * It will inherit the macros of the command line and of the profile. The caller won't be able to provide any macros.
     */
    createBlankDisplayWindow = async (windowId: string) => {
        const tdl: type_tdl = FileReader.getBlankWhiteTdl();
        const options: type_options_createDisplayWindow = {
            tdl: tdl,
            mode: "editing" as "operating" | "editing",
            editable: true,
            // empty tdl file name, means it is not saved
            tdlFileName: "",
            macros: this.getMainProcess().getProfileMacros(),
            hide: false,
            windowId: windowId,
        };
        await this.createDisplayWindow(options);
    };

    /**
     * Create a display window. <br>
     *
     * For the input, the TDL file name should be an absolute path. <br>
     *
     * @param {type_tdl} tdl TDL file contents, represented by an object <br>
     *
     * @param {string} tdlFileName Full path of the tdl file. If the TDL file name is a blank string,
     * we may be creating for preloaded display window. <br>
     *
     * @param {[string, string][]} macros The external macros, they always come before the TDL-defined macros <br>
     *
     * @param {"editing" | "operating"} mode The initial mode for the display window <br>
     *
     * @param {boolean} editable If the display window is editable <br>
     *
     * @param {boolean} hide If the display window would be hidden. Usually the preloaded display window is hidden.
     *
     * @returns the agent of the window, `undefined` if no window was created, also when the file is already open in a window
     *
     * (0) open the TDL in preloaded display window if it exists; if not, do the below steps. <br>
     *
     * (1) create display window agent <br>
     *
     * (2) create the window, and wait until its page is loaded and has rendered the display. The page gets the
     *     current profile and the TDL together with its options, see DisplayWindowLifeCycleManager. <br>
     *
     * It never throws.
     */
    createDisplayWindow = async (options: type_options_createDisplayWindow): Promise<undefined | DisplayWindowAgent> => {
        const { tdl, tdlFileName, macros, utilityOptions } = options;
        const isDesktopMode = this.getMainProcess().getMainProcessMode() === "desktop";
        const isHelperWindow = options["isPreloadedDisplayWindow"] === true || options["isPreviewDisplayWindow"] === true;

        if (!FileReader.verifyTdl(tdl)) {
            Log.error(`Cannot open ${tdlFileName === "" ? "this TDL" : tdlFileName}: it is not a display.`);
            return undefined;
        }
        if (this.getMainProcess().isServicesStopped()) {
            Log.info(`TDM ends, ${tdlFileName === "" ? "the display" : tdlFileName} is not opened any more.`);
            return undefined;
        }

        // check if the window already exist for desktop mode
        if (isDesktopMode && !isHelperWindow) {
            const exisitedDisplayWindow = this.checkExistedDisplayWindow(tdlFileName, macros);
            if (exisitedDisplayWindow !== undefined) {
                Log.debug(`File ${tdlFileName} is already opened.`);
                // a window that is still hidden comes up when its display is rendered
                if (!exisitedDisplayWindow.hiddenWindow) {
                    exisitedDisplayWindow.show();
                }
                return undefined;
            }
        }
        Log.debug(`Try to create a new display window for ${tdlFileName === "" ? "<blank string>" : tdlFileName}`);

        let displayWindowAgent: DisplayWindowAgent | undefined = undefined;
        try {
            // (0)
            // preloaded window only for desktop mode, always create a new display if modal === true
            const usesPreloadedWindow = isDesktopMode && !isHelperWindow && utilityOptions?.["modal"] !== true;
            if (usesPreloadedWindow) {
                displayWindowAgent = this.replacePreloadedDisplayWindow(options);
                if (displayWindowAgent !== undefined) {
                    Log.debug(`Preloaded display window is consumed.`);
                    this.createHelperWindowsAfter(displayWindowAgent, options, true);
                    return displayWindowAgent;
                }
            }

            // (1)
            displayWindowAgent = this.createDisplayWindowAgent(options, this.obtainDisplayWindowId());
            if (options["isPreloadedDisplayWindow"]) {
                this.preloadedDisplayWindowAgent = displayWindowAgent;
            } else if (options["isPreviewDisplayWindow"]) {
                this.previewDisplayWindowAgent = displayWindowAgent;
            }

            // (2)
            const windowCreated = displayWindowAgent.createBrowserWindow(options);
            if (isDesktopMode && !isHelperWindow) {
                this.createHelperWindowsAfter(displayWindowAgent, options, usesPreloadedWindow);
            }
            await windowCreated;
            // the window may be closed while it was loading
            return this.getAgent(displayWindowAgent.getId()) === displayWindowAgent ? displayWindowAgent : undefined;
        } catch (e) {
            Log.error(e);
            this.removeAgentWithoutWindow(displayWindowAgent);
            return undefined;
        }
    };

    /** The window of this agent could not be created, so there is nothing that the user could close. */
    private removeAgentWithoutWindow = (displayWindowAgent: DisplayWindowAgent | undefined) => {
        if (displayWindowAgent !== undefined && displayWindowAgent.getBrowserWindow() === undefined) {
            displayWindowAgent.getDisplayWindowLifeCycleManager().handleWindowClosed();
        }
    };

    checkExistedDisplayWindow = (tdlFileName: string, macros: type_macros_tdl): DisplayWindowAgent | undefined => {
        const hash = DisplayWindowUtilities.calcHash(tdlFileName, macros);
        for (let displayWindowAgent of Object.values(this.getAgents())) {
            // the preview window shows files for the File Browser, they are not open for the user
            if (displayWindowAgent instanceof DisplayWindowAgent && this.isRegularWindow(displayWindowAgent)) {
                // a window whose page has crashed is empty, the user wants to see the display again
                const isCrashed = displayWindowAgent.getBrowserWindow()?.webContents.isCrashed() === true;
                if (hash === displayWindowAgent.getHash() && !isCrashed) {
                    return displayWindowAgent;
                }
            }
        }
        return undefined;
    }

    createDisplayWindowAgent = (options: type_options_createDisplayWindow, displayWindowId: string): DisplayWindowAgent => {
        const displayWindowAgent = new DisplayWindowAgent(this, options, displayWindowId);

        const ids = Object.keys(this._agents);
        const newId = displayWindowAgent.getId();
        if (!ids.includes(newId)) {
            this._agents[newId] = displayWindowAgent;
            return this.getAgent(newId) as DisplayWindowAgent;
        } else {
            throw new Error("Cannot create display window agent");
        }
    };

    /**
     * Obtain a new display window ID, in form of `0-${index}`, like `0-3`.
     * 
     * The main window always has the window ID `0`
     */
    obtainDisplayWindowId = (): string => {
        this._newestWindowId = this._newestWindowId + 1;
        return `0-${this._newestWindowId}`;
    };

    // -------------- preloaded and preview windows --------------

    /**
     * Prepare the hidden windows, but only after the display the user waits for is on the screen.
     * The start of another page would slow it down.
     */
    private createHelperWindowsAfter = (displayWindowAgent: DisplayWindowAgent, options: type_options_createDisplayWindow, withPreloadedWindow: boolean) => {
        const { shownPromise } = displayWindowAgent.getDisplayWindowLifeCycleManager();

        const hasFileBrowser = options["utilityType"] === "FileBrowser"
            || Object.values(options["tdl"]).some((widgetTdl) => widgetTdl?.["type"] === "FileBrowser");
        if (hasFileBrowser) {
            shownPromise.then(this.createPreviewDisplayWindow);
        }

        if (withPreloadedWindow) {
            this._displaysBeingOpened++;
            clearTimeout(this._preloadTimer);
            this._preloadTimer = setTimeout(this.createPreloadedDisplayWindow, preloadDelay);
            shownPromise.then(() => {
                this._displaysBeingOpened--;
                if (this._displaysBeingOpened === 0) {
                    this.createPreloadedDisplayWindow();
                }
            });
        }
    }

    /**
     * Create a hidden preloaded display window opening a blank TDL. <br>
     *
     * @return {DisplayWindowAgent} The display window agent.
     *
     * (0) do nothing if there is one already, or if no window is left that could need it <br>
     *
     * (1) generate a blank TDL <br>
     *
     * (2) create a display window with this blank TDL and other default options. The TDL file name
     * is "". this.createDisplayWindow() sets this.preloadedDisplayWindowAgent, from then on it can be used.
     */
    private createPreloadedDisplayWindow = async () => {
        clearTimeout(this._preloadTimer);
        this._preloadTimer = undefined;
        // (0)
        if (this.preloadedDisplayWindowAgent !== undefined || !this.hasRegularWindow()) {
            return;
        }
        // (2)
        const displayWindowAgent = await this.createDisplayWindow({
            // (1)
            tdl: FileReader.getBlankWhiteTdl(),
            mode: "operating",
            editable: true,
            tdlFileName: "",
            macros: [],
            hide: true,
            isPreloadedDisplayWindow: true,
        });
        if (displayWindowAgent !== undefined) {
            Log.info(`Created preload display window ${displayWindowAgent.getId()}`);
        }
    };

    /**
     * Show a display in the preloaded display window. If the preloaded display window does not exist, return undefined. <br>
     *
     * The preloaded display window is a hidden window (realized by the "hide" bit in options) with a blank TDL. <br>
     *
     * After the preloaded display window is replaced, the tdl is updated, and this window should be shown.
     * This is realized after the new tdl is first time rendered. <br>
     *
     * When the preloaded display window is replaced, the TDL is updated, together with
     * other option parameters, i.e. mode, tdlFileName, macros, and others. <br>
     *
     * (1) undefine this.preloadedDisplayWindowAgent so that only one TDL is shown in this window <br>
     *
     * (2) update the display and its options in DisplayWindowAgent <br>
     *
     * (3) update TDL of the display window. The page got the profile when the preloaded window was created <br>
     */
    private replacePreloadedDisplayWindow = (options: type_options_createDisplayWindow): DisplayWindowAgent | undefined => {
        const { mode, editable, tdl, tdlFileName, macros, utilityOptions, utilityType } = options;
        Log.debug(`Trying to replace preloaded display window with ${tdlFileName}.`);
        // (1)
        const displayWindowAgent = this.preloadedDisplayWindowAgent;
        if (displayWindowAgent === undefined) {
            return undefined;
        }
        const lifeCycleManager = displayWindowAgent.getDisplayWindowLifeCycleManager();
        if (!lifeCycleManager.canRenderTdl()) {
            Log.error(`Preloaded display window ${displayWindowAgent.getId()} is broken, it is replaced.`);
            lifeCycleManager.destroyBrowserWindow();
            this.preloadedDisplayWindowAgent = undefined;
            return undefined;
        }
        this.preloadedDisplayWindowAgent = undefined;

        // (2)
        displayWindowAgent.setTdl(tdl);
        displayWindowAgent.setTdlFileName(tdlFileName);
        displayWindowAgent.setBaseFolder(options["baseFolder"]);
        displayWindowAgent.setInitialMode(mode);
        displayWindowAgent.setMacros(macros);
        displayWindowAgent.setUtilityType(utilityType);
        displayWindowAgent.setUtilityOptions(utilityOptions);
        displayWindowAgent.setIsUtilityWindow(tdl["Canvas"]["isUtilityWindow"] === true);
        // as in the constructor of DisplayWindowAgent
        displayWindowAgent.setEditable(editable || mode === "editing");
        if (utilityType !== undefined) {
            displayWindowAgent.setReloadable(false);
        }

        // (3)
        lifeCycleManager.updateTdl();
        Log.info(`Replaced preloaded display window ${displayWindowAgent.getId()} with new TDL: ${tdlFileName}`);
        return displayWindowAgent;
    };

    /**
     * Get the hidden preview window, create it if it does not exist yet. All callers share one window.
     *
     * @return the display window agent after its page is loaded, undefined if it cannot be created
     */
    createPreviewDisplayWindow = (): Promise<DisplayWindowAgent | undefined> => {
        if (this._previewDisplayWindowPromise === undefined && this.hasRegularWindow()) {
            const promise = this.createDisplayWindow({
                tdl: FileReader.getBlankWhiteTdl(),
                mode: "operating",
                editable: false,
                tdlFileName: "",
                macros: [],
                hide: true,
                isPreviewDisplayWindow: true,
            });
            this._previewDisplayWindowPromise = promise;
            promise.then((displayWindowAgent) => {
                if (displayWindowAgent !== undefined) {
                    Log.info(`Created preview display window ${displayWindowAgent.getId()}`);
                } else if (this._previewDisplayWindowPromise === promise) {
                    // the next request tries again
                    this._previewDisplayWindowPromise = undefined;
                }
            });
        }
        return this._previewDisplayWindowPromise ?? Promise.resolve(undefined);
    };

    // --------------------- web page window ---------------------

    /**
     * Create a window displaying webpage
     */
    createWebDisplayWindow = async (url: string) => {
        let displayWindowAgent: DisplayWindowAgent | undefined = undefined;
        try {
            displayWindowAgent = this.createDisplayWindowAgent({
                tdl: { Canvas: structuredClone(defaultCanvasTdl) },
                mode: "operating",
                editable: false,
                tdlFileName: "",
                macros: [],
                hide: false,
            }, this.obtainDisplayWindowId());
            await displayWindowAgent.createWebBrowserWindow(url);
        } catch (e) {
            Log.error(e);
            this.removeAgentWithoutWindow(displayWindowAgent);
        }
    };

    // ----------------------- main window -----------------------

    /**
     * Create main window, including the frontend and backend. Then send the
     * profiles to the GUI window so that it can render according to the profiles. <br>
     */
    createMainWindow = async () => {
        const mainWindowAgent = this.createMainWindowAgent();
        await mainWindowAgent.createBrowserWindow();
        return mainWindowAgent;
    };

    bringUpMainWindow = async () => {
        let mainWindowAgent = this.getMainWindowAgent();
        if (mainWindowAgent instanceof MainWindowAgent) {
            mainWindowAgent.focus();
            return;
        }

        const mainProcessMode = this.getMainProcess().getMainProcessMode();
        if (mainProcessMode === "web" ) {
            return;
        }

        await this.createMainWindow();
        mainWindowAgent = this.getMainWindowAgent();
        if (!(mainWindowAgent instanceof MainWindowAgent)) {
            return;
        }

        const selectedProfileName = this.getMainProcess().getProfiles().getSelectedProfileName();
        mainWindowAgent.sendFromMainProcess("after-profile-selected", {
            profileName: selectedProfileName,
        });
    };

    createMainWindowAgent = (): MainWindowAgent => {
        let mainWindowAgent = this.getMainWindowAgent();
        if (mainWindowAgent instanceof MainWindowAgent) {
            return mainWindowAgent;
        } else {
            mainWindowAgent = new MainWindowAgent(this);
            const mainWindowId = mainWindowAgent.getId();
            this.getAgents()[mainWindowId] = mainWindowAgent;
            return mainWindowAgent;
        }
    };

    // ---------------------- window agents ----------------------

    getAgents = (): Record<string, MainWindowAgent | DisplayWindowAgent> => {
        return this._agents;
    };

    getAgent = (id: string): MainWindowAgent | DisplayWindowAgent | undefined => {
        return this._agents[id];
    };

    /**
     * Forget a window that was closed.
     *
     * In desktop mode TDM quits with the last window of the user, the hidden windows do not count.
     */
    removeAgent = (id: string) => {
        const windowAgent = this._agents[id];
        if (windowAgent === undefined) {
            return;
        }
        delete this._agents[id];
        if (windowAgent === this.preloadedDisplayWindowAgent) {
            this.preloadedDisplayWindowAgent = undefined;
        }
        if (windowAgent === this.previewDisplayWindowAgent) {
            this.previewDisplayWindowAgent = undefined;
            this._previewDisplayWindowPromise = undefined;
        }

        this.setDockMenu();

        if (this.getMainProcess().getMainProcessMode() === "desktop" && !this.hasRegularWindow()) {
            this.getMainProcess().quit();
        }
    };

    /**
     * Get main window agent
     *
     * @returns {MainWindowAgent | undefined} If not exist, return undefined.
     */
    getMainWindowAgent = (): MainWindowAgent | undefined => {
        return this._agents["0"] as MainWindowAgent | undefined;
    };

    getModifiedDisplayWindows = (): DisplayWindowAgent[] => {
        return Object.values(this.getAgents()).filter((windowAgent): windowAgent is DisplayWindowAgent => {
            return windowAgent instanceof DisplayWindowAgent && windowAgent.isModified();
        });
    }

    /**
     * true if the user can see this window, or will see it soon. The preloaded and the preview windows are always hidden.
     */
    isRegularWindow = (windowAgent: MainWindowAgent | DisplayWindowAgent): boolean => {
        return windowAgent !== this.preloadedDisplayWindowAgent && windowAgent !== this.previewDisplayWindowAgent;
    }

    hasRegularWindow = (): boolean => {
        return Object.values(this.getAgents()).some(this.isRegularWindow);
    }

    // ------------------------ dock menu ------------------------

    /**
     * Set dock menu for MacOS
     * 
     * This method is invoked after
     * 
     * (1) new-tdl-rendered event arrives
     * 
     * (2) main window is created, the main window does not emit new-tdl-rendered event
     * 
     * (3) a BrowserWindow is closed
     */
    setDockMenu = () => {
        if (process.platform === "darwin") {
            const menuItems: (Electron.MenuItem | Electron.MenuItemConstructorOptions)[] = [];

            for (let windowAgent of Object.values(this._agents)) {
                if (this.isRegularWindow(windowAgent)) {
                    let name = windowAgent.getTdlFileName();
                    if (name === "") {
                        name = "File not saved " + "[" + windowAgent.getId() + "]";
                    }
                    menuItems.push(
                        {
                            label: name,
                            click: () => { windowAgent.focus() }
                        }
                    )
                }
            }

            menuItems.push({
                type: "separator",
            })

            menuItems.push({
                label: "New TDM",
                click: () => { this.getMainProcess().spawnNewTdmProcess() }
            })

            app.dock?.setMenu(Menu.buildFromTemplate(menuItems));
        }
    }

    // ------------------------- getters -------------------------

    getMainProcess = (): MainProcess => {
        return this._mainProcess;
    };

    getUtilityWindowFactory = (): UtilityWindowFactory => {
        return this._utilityWindowFactory;
    };

    getTdlPreviewer = (): TdlPreviewer => {
        return this._tdlPreviewer;
    };
}
