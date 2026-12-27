import * as fs from "fs";
import * as os from "os";
import path from "path";
import { Log } from "../../../common/Log";
import { type_tdl } from "../../../common/GlobalVariables";
import { getParentFolder, joinFilePath } from "../../../common/filePath";
import { getFileRefusal } from "../../file/fileAccess";
import { hideOraclePassword } from "../../profile/hideOraclePassword";
import { WindowAgentsManager } from "../WindowAgentsManager";
import type { type_options_createDisplayWindow } from "../WindowAgentsManager";
import type { type_utilityWindowType } from "../../../common/types/type_utilityWindow";
import { defaultCanvasTdl, type_Canvas_tdl } from "../../../common/types/type_widget_tdl";

const utilityCanvases: Record<type_utilityWindowType, { windowName: string, width: number, height: number, style?: Record<string, string> }> = {
    Probe: { windowName: "TDM Probe", width: 500, height: 500 },
    PvTable: { windowName: "TDM PV Table", width: 1024, height: 700 },
    DataViewer: { windowName: "TDM Data Viewer", width: 800, height: 500 },
    ProfilesViewer: { windowName: "TDM Profiles Viewer", width: 800, height: 500 },
    LogViewer: { windowName: "TDM Log Viewer", width: 800, height: 500 },
    TdlViewer: { windowName: "TDM TDL Viewer", width: 800, height: 500, style: { boxSizing: "border-box" } },
    TextEditor: { windowName: "TDM Text Editor", width: 800, height: 500, style: { boxSizing: "border-box" } },
    Terminal: { windowName: "TDM Terminal", width: 800, height: 500, style: { backgroundColor: "rgba(0, 0, 0,1)" } },
    Calculator: { windowName: "TDM Calculator", width: 500, height: 500, style: { backgroundColor: "rgba(255, 255, 255, 1)" } },
    ChannelGraph: { windowName: "TDM Channel Graph", width: 800, height: 500 },
    CaSnooper: { windowName: "TDM CA Snooper", width: 1050, height: 800 },
    Casw: { windowName: "TDM Casw", width: 1050, height: 800 },
    PvMonitor: { windowName: "TDM PV Monitor", width: 1050, height: 800 },
    Help: { windowName: "TDM Help", width: 1200, height: 1000 },
    FileConverter: { windowName: "TDM File Converter", width: 1050, height: 800 },
    Talhk: { windowName: "T Alarm Handler Kit", width: 1050, height: 800 },
    FileBrowser: { windowName: "TDM File Browser", width: 1050, height: 800 },
    SeqGraph: { windowName: "TDM Seq Graph", width: 800, height: 500 },
};

/**
 * Opens the utility windows, which are display windows with one utility widget. It collects the data
 * of the main process that the widget needs.
 */
export class UtilityWindowFactory {
    private readonly _windowAgentsManager: WindowAgentsManager;

    constructor(windowAgentsManager: WindowAgentsManager) {
        this._windowAgentsManager = windowAgentsManager;
    }

    // ----------------- create a utility window -----------------

    createUtilityDisplayWindow = async (
        utilityType: type_utilityWindowType,
        utilityOptions: Record<string, any>,
        windowId: string,
    ) => {
        const windowAgentsManager = this.getWindowAgentsManager();

        try {
            const resolvedUtilityOptions = this.buildUtilityOptions(utilityType, utilityOptions);
            const windowOptions = this.buildCreateDisplayWindowOptions(utilityType, resolvedUtilityOptions, windowId);
            const displayWindowAgent = await windowAgentsManager.createDisplayWindow(windowOptions);

            if (displayWindowAgent === undefined) {
                Log.error(`Cannot create display window for utility ${utilityType}`);
                return;
            }
        } catch (e) {
            Log.error(e);
        }
    };

    private buildCreateDisplayWindowOptions = (
        utilityType: type_utilityWindowType,
        utilityOptions: Record<string, any>,
        windowId: string,
    ): type_options_createDisplayWindow => {
        const tdl = UtilityWindowFactory.creatUtilityBlankTdl(utilityType) as type_tdl;
        return {
            tdl: tdl,
            mode: "operating" as "editing" | "operating",
            editable: this.isEditableUtilityWindow(utilityType),
            tdlFileName: "",
            macros: [],
            hide: false,
            utilityType: utilityType,
            utilityOptions: utilityOptions,
            windowId: windowId,
        };
    };

    private isEditableUtilityWindow = (utilityType: type_utilityWindowType): boolean => {
        return utilityType === "DataViewer"
            || utilityType === "Probe"
            || utilityType === "ChannelGraph"
            || utilityType === "PvTable"
            || utilityType === "PvMonitor"
            || utilityType === "SeqGraph";
    };

    /** The display of a utility window before the utility widget is added to it: only a Canvas. */
    static creatUtilityBlankTdl = (utilityType: type_utilityWindowType): { Canvas: type_Canvas_tdl } => {
        const { windowName, width, height, style } = utilityCanvases[utilityType];
        const canvas = structuredClone(defaultCanvasTdl);
        canvas.windowName = windowName;
        canvas.isUtilityWindow = true;
        canvas.style = {
            position: "absolute",
            display: "inline-block",
            backgroundColor: "rgba(232,232,232,1)",
            margin: 0,
            border: 0,
            padding: 0,
            left: 0,
            top: 0,
            height: height,
            width: width,
            overflow: "hidden",
            ...style,
        };
        return { Canvas: canvas };
    };

    // --------------------- utility options ---------------------

    private buildUtilityOptions = (
        utilityType: type_utilityWindowType,
        utilityOptions: Record<string, any>,
    ): Record<string, any> => {
        let nextUtilityOptions = utilityOptions;

        if (utilityType === "ProfilesViewer") {
            nextUtilityOptions = this.buildProfilesViewerUtilityOptions();
        } else if (utilityType === "TdlViewer") {
            nextUtilityOptions = this.buildTdlViewerUtilityOptions(utilityOptions);
        } else if (utilityType === "CaSnooper") {
            nextUtilityOptions = this.buildCaSnooperUtilityOptions();
        } else if (utilityType === "Casw") {
            nextUtilityOptions = this.buildCaswUtilityOptions();
        } else if (utilityType === "FileBrowser") {
            nextUtilityOptions = this.buildFileBrowserUtilityOptions(utilityOptions);
        }

        return nextUtilityOptions;
    };

    private buildProfilesViewerUtilityOptions = (): Record<string, any> => {
        const mainProcess = this.getMainProcess();
        const utilityOptions = this.buildProfilesUtilityOptions();
        utilityOptions["epics-ca-env"] = this.buildEpicsCaEnvUtilityOptions();
        utilityOptions["selected-profile-name"] = { "Selected profile": mainProcess.getProfiles().getSelectedProfileName() };
        utilityOptions["log-file-name"] = mainProcess.getLogFileName();
        utilityOptions["log-file-name-in-profiles"] = mainProcess.getProfiles().getLogFile();
        return utilityOptions;
    };

    private buildProfilesUtilityOptions = (): Record<string, any> => {
        const mainProcess = this.getMainProcess();
        const profiles = mainProcess.getProfiles().serialize();
        if (mainProcess.getMainProcessMode() === "web") {
            for (const [profileName, contents] of Object.entries(profiles)) {
                profiles[profileName] = hideOraclePassword(contents);
            }
        }
        return {
            profiles: profiles,
            profilesFileName: mainProcess.getProfiles().getFilePath(),
        };
    };

    private buildEpicsCaEnvUtilityOptions = (): Record<string, any> => {
        const context = this.getMainProcess().getChannelAgentsManager().getContext();
        if (context === undefined) {
            return {};
        }
        const envInstance = context.getEnvInstance();
        if (envInstance === undefined) {
            return {};
        }
        return {
            "Values used in TDM runtime": envInstance.getEnv(),
            "TDM uses": envInstance.getEnvSource(),
            "User defined": envInstance.getEnvUser(),
            "Operating system defined": envInstance.getEnvOs(),
            "EPICS default": envInstance.getEnvDefault(),
        };
    };

    private buildTdlViewerUtilityOptions = (utilityOptions: Record<string, any>): Record<string, any> => {
        // a duplicate has no file, but the folder of the original
        const tdlFolder = utilityOptions["tdlFolder"] ?? getParentFolder(`${utilityOptions["tdlFileName"] ?? ""}`);
        const { fullFileName, contents } = this.readAttachedScript(utilityOptions["tdl"]?.["Canvas"]?.["script"], `${tdlFolder}`);
        return {
            ...utilityOptions,
            scriptFullFileName: fullFileName,
            scriptFileContents: contents,
        };
    };

    /**
     * @param script file name in the Canvas TDL. A relative one is meant from the folder of the display.
     */
    private readAttachedScript = (script: unknown, tdlFolder: string): { fullFileName: string, contents: string } => {
        if (typeof script !== "string" || script.trim() === "") {
            return { fullFileName: "", contents: "" };
        }
        if (!script.trim().endsWith(".py") && !script.trim().endsWith(".js")) {
            return { fullFileName: script, contents: "TDM can only run Python or JavaScript script." };
        }
        const fullFileName = path.isAbsolute(script) ? script : joinFilePath(tdlFolder, script);
        if (!path.isAbsolute(fullFileName)) {
            // the display was never in a file, or it is on a web server
            return { fullFileName, contents: "" };
        }
        const refusal = getFileRefusal(fullFileName, "read");
        if (refusal !== undefined) {
            return { fullFileName, contents: refusal };
        }
        try {
            return { fullFileName, contents: fs.readFileSync(fullFileName, "utf-8") };
        } catch (e) {
            Log.error("Cannot read script file", fullFileName, e);
            return { fullFileName, contents: "" };
        }
    };

    private buildCaSnooperUtilityOptions = (): Record<string, any> => {
        const utilityOptions = this.buildProfilesUtilityOptions();
        utilityOptions["EPICS_CA_SERVER_PORT"] = this.getEpicsPort("EPICS_CA_SERVER_PORT");
        return utilityOptions;
    };

    private buildCaswUtilityOptions = (): Record<string, any> => {
        const utilityOptions = this.buildProfilesUtilityOptions();
        utilityOptions["EPICS_CA_REPEATER_PORT"] = this.getEpicsPort("EPICS_CA_REPEATER_PORT");
        return utilityOptions;
    };

    private getEpicsPort = (envName: "EPICS_CA_SERVER_PORT" | "EPICS_CA_REPEATER_PORT"): number => {
        const context = this.getMainProcess().getChannelAgentsManager().getContext();
        if (context === undefined) {
            return -1;
        }

        const envInstance = context.getEnvInstance();
        if (envInstance === undefined) {
            return -1;
        }

        const env = envInstance.getEnv();
        if (typeof env === "number" || typeof env === "string" || Array.isArray(env) || env === undefined) {
            return -1;
        }

        const port = env[envName];
        return typeof port === "number" ? port : -1;
    };

    private buildFileBrowserUtilityOptions = (utilityOptions: Record<string, any>): Record<string, any> => {
        if (utilityOptions["path"] !== "$HOME") {
            return utilityOptions;
        }
        return {
            ...utilityOptions,
            path: os.homedir(),
        };
    };

    // ------------------------- getters -------------------------

    getWindowAgentsManager = () => {
        return this._windowAgentsManager;
    };

    private getMainProcess = () => {
        return this.getWindowAgentsManager().getMainProcess();
    };
}
