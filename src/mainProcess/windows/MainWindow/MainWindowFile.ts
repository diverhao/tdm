import * as fs from "fs";
import { IpcMainWinToMainProc } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { fileDialogOptionsByType, type_fileType } from "../../../common/types/type_Files";
import { canWriteFile, writeFileSafely } from "../../file/writeFileSafely";
import { Profiles } from "../../profile/Profiles";
import { WindowFileAccess } from "../WindowFileAccess";
import { MainWindowAgent } from "./MainWindowAgent";

/**
 * Handles generic file open/save flows and profiles file operations for the main window.
 */
export class MainWindowFile {
    private readonly _mainWindowAgent: MainWindowAgent;
    private readonly _fileAccess: WindowFileAccess;

    constructor(mainWindowAgent: MainWindowAgent) {
        this._mainWindowAgent = mainWindowAgent;
        this._fileAccess = new WindowFileAccess(mainWindowAgent);
    }

    // ------------------ write file -----------------------

    /**
     * Save a file. The user chooses the file name if there is none, or if this file cannot be written.
     *
     * @returns the name of the saved file, or `undefined` if the user cancelled or the file could not be written
     */
    private saveFile = async (fileName: string, fileContent: string, dataType: type_fileType): Promise<string | undefined> => {
        let selectedFileName: string | undefined = fileName.trim();
        if (selectedFileName === "" || !canWriteFile(selectedFileName)) {
            const { defaultFileName, filters } = fileDialogOptionsByType[dataType];
            selectedFileName = await this.getFileAccess().selectFileToSave({
                title: "Select a file to save to",
                defaultPath: defaultFileName,
                filters: filters,
            }, dataType);
        }
        if (selectedFileName === undefined) {
            return undefined;
        }

        try {
            writeFileSafely(selectedFileName, fileContent);
            return selectedFileName;
        } catch (e) {
            Log.error(`Cannot save file ${selectedFileName}`, e);
            this.getMainWindowAgent().showError([`Failed to save file ${selectedFileName}`]);
            return undefined;
        }
    };

    // ------------------- event handlers ------------------------

    /** Open displays in new windows, see WindowFileAccess.openDisplays() */
    openTdlFiles = async (data: IpcMainWinToMainProc["open-tdl-file"]) => {
        const windowAgent = this.getMainWindowAgent();
        const selectedProfile = windowAgent.getWindowAgentsManager().getMainProcess().getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("Profile not selected!");
            return;
        }

        try {
            await this.getFileAccess().openDisplays(data, selectedProfile);
        } catch (e) {
            Log.error(e);
            windowAgent.showError([`Failed to open file ${data.tdlFileNames}`], [`${e}`]);
        }
    };

    openProfiles = async (options: IpcMainWinToMainProc["open-profiles"]) => {
        const profilesFileName1 = options["profilesFileName1"] ?? "";

        const mainWindowAgent = this.getMainWindowAgent();
        const mainProcess = mainWindowAgent.getWindowAgentsManager().getMainProcess();
        const profiles = mainProcess.getProfiles();

        try {
            if (profilesFileName1 !== "" && !fs.existsSync(profilesFileName1)) {
                profiles.createProfiles(profilesFileName1);
                mainProcess.enableLogToFile();
                mainWindowAgent.getMainWindowLifeCycleManager().sendBasicMainWindowInfo();
                return;
            }

            const fileResult = await this.getFileAccess().openFile(profilesFileName1, "", profilesFileName1 === "", "data-viewer");
            if (fileResult === undefined) {
                return;
            }

            const profilesJson = JSON.parse(fileResult.fileContent);
            Profiles.validateProfiles(profilesJson);
            profiles.updateProfiles(fileResult.fileName, profilesJson);
            mainProcess.enableLogToFile();
            mainWindowAgent.getMainWindowLifeCycleManager().sendBasicMainWindowInfo();
        } catch (e) {
            Log.error(e);
            const fileNameForError = profilesFileName1 === "" ? "Selected file" : profilesFileName1;
            mainWindowAgent.showError([`${fileNameForError} is not a valid TDM profiles file, or it cannot be opened or created.`]);
        }
    };

    /**
     * Save the profiles to the file they came from. If there is none yet, use the name from the window.
     */
    saveProfiles = async ({ filePath1, modifiedProfiles }: IpcMainWinToMainProc["save-profiles"]): Promise<boolean> => {
        const profiles = this.getMainWindowAgent().getWindowAgentsManager().getMainProcess().getProfiles();
        return this.writeProfiles(profiles.getFilePath() || (filePath1 ?? ""), modifiedProfiles);
    };

    saveProfilesAs = async ({ filePath1, modifiedProfiles }: IpcMainWinToMainProc["save-profiles-as"]): Promise<boolean> => {
        return this.writeProfiles(filePath1 ?? "", modifiedProfiles);
    };

    /**
     * @param filePath the user chooses the file if it is empty
     */
    private writeProfiles = async (filePath: string, modifiedProfiles: IpcMainWinToMainProc["save-profiles"]["modifiedProfiles"]): Promise<boolean> => {
        const mainWindowAgent = this.getMainWindowAgent();
        const mainProcess = mainWindowAgent.getWindowAgentsManager().getMainProcess();
        if (mainProcess.getMainProcessMode() === "web") {
            return false;
        }

        try {
            const profilesForSave = new Profiles(filePath, modifiedProfiles);
            const fileContent = JSON.stringify(profilesForSave.serialize(), null, 4);
            const savedFilePath = await this.saveFile(filePath, fileContent, "data-viewer");
            if (savedFilePath === undefined) {
                return false;
            }

            mainProcess.getProfiles().updateProfiles(savedFilePath, modifiedProfiles);
            mainProcess.enableLogToFile();
            mainWindowAgent.sendFromMainProcess("log-file-name", {
                logFileName: mainProcess.getLogFileName(),
                profilesFileName: savedFilePath,
            });
            return true;
        } catch (e) {
            Log.error(e);
            mainWindowAgent.showError([`Error save file to ${filePath}.`], [`${e}`]);
            return false;
        }
    };

    getMainWindowAgent = () => {
        return this._mainWindowAgent;
    };

    getFileAccess = () => {
        return this._fileAccess;
    };
}
