import * as fs from "fs";
import { IpcMainWinToMainProc } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { fileDialogOptionsByType } from "../../../common/types/type_Files";
import { FileReader } from "../../file/FileReader";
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
    // a new one each time the user has chosen a profiles file to open
    private _openedFile = Symbol();

    constructor(mainWindowAgent: MainWindowAgent) {
        this._mainWindowAgent = mainWindowAgent;
        this._fileAccess = new WindowFileAccess(mainWindowAgent);
    }

    // ------------------ write file -----------------------

    /**
     * Find the file that the profiles are written to. The user chooses it if there is none, or if it cannot be written.
     *
     * @returns `undefined` if the user cancelled, or if this would undo the changes of another TDM
     */
    private selectFileToWrite = async (filePath: string): Promise<string | undefined> => {
        // a file name can end with a space
        if (filePath.trim() === "" || !canWriteFile(filePath)) {
            const { defaultFileName, filters } = fileDialogOptionsByType["data-viewer"];
            return this.getFileAccess().selectFileToSave({
                title: "Select a file to save to",
                defaultPath: defaultFileName,
                filters: filters,
            }, "data-viewer");
        }
        const mainWindowAgent = this.getMainWindowAgent();
        if (mainWindowAgent.getWindowAgentsManager().getMainProcess().getProfiles().isFileChanged(filePath)) {
            Log.error(`The profiles are not saved, file ${filePath} was changed by another program`);
            mainWindowAgent.showError([
                `The profiles are not saved: file ${filePath} was changed after it was opened or saved in this window.`,
                `Open it again to use these changes, or choose "Save profiles as" to keep yours.`,
            ]);
            return undefined;
        }
        return filePath;
    };

    // ------------------- event handlers ------------------------

    /** Open displays in new windows, see WindowFileAccess.openDisplays() */
    openTdlFiles = async (data: IpcMainWinToMainProc["open-tdl-file"]) => {
        const windowAgent = this.getMainWindowAgent();
        const mainProcess = windowAgent.getWindowAgentsManager().getMainProcess();
        const selectedProfile = mainProcess.getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("Profile not selected!");
            return;
        }

        try {
            await this.getFileAccess().openDisplays({ ...data, macros: mainProcess.addCommandLineMacros(data.macros) }, selectedProfile);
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
            const profilesFileName = profilesFileName1 || await this.getFileAccess().selectFileToOpen("data-viewer");
            if (profilesFileName === undefined) {
                return;
            }
            const openedFile = Symbol();
            this._openedFile = openedFile;

            if (profilesFileName1 !== "" && !fs.existsSync(profilesFileName1)) {
                profiles.createProfiles(profilesFileName1);
                mainProcess.enableLogToFile();
                mainWindowAgent.getMainWindowLifeCycleManager().sendBasicMainWindowInfo();
                return;
            }

            const fileResult = await this.getFileAccess().openFile(profilesFileName, "", false, "data-viewer");
            // while a slow disk was read, the user may have chosen another file, or a profile was started
            if (fileResult === undefined || openedFile !== this._openedFile || profiles.getSelectedProfile() !== undefined) {
                return;
            }

            const profilesJson = FileReader.parseJSON(fileResult.fileName, fileResult.fileContent);
            Profiles.validateProfiles(profilesJson);
            profiles.updateProfiles(fileResult.fileName, profilesJson, fileResult.fileContent);
            mainProcess.enableLogToFile();
            mainWindowAgent.getMainWindowLifeCycleManager().sendBasicMainWindowInfo();
        } catch (e) {
            Log.error(e);
            const fileNameForError = profilesFileName1 === "" ? "Selected file" : profilesFileName1;
            mainWindowAgent.showError([`${fileNameForError} is not a valid TDM profiles file, or it cannot be opened or created.`]);
        }
    };

    /**
     * Save the profiles to the file they came from. It is not the one in use if the page does not show yet that another
     * file was opened.
     *
     * @param isShown false for a profile that is still being edited: the user may discard the changes if they cannot be saved
     */
    saveProfiles = async ({ filePath1, modifiedProfiles, saveId }: IpcMainWinToMainProc["save-profiles"], isShown = true): Promise<boolean> => {
        const usedFilePath = this.getMainWindowAgent().getWindowAgentsManager().getMainProcess().getProfiles().getFilePath();
        const filePath = filePath1 ?? usedFilePath;
        return this.writeProfiles(filePath, modifiedProfiles, { isShown, isUsed: filePath === usedFilePath, saveId });
    };

    saveProfilesAs = async ({ filePath1, modifiedProfiles }: IpcMainWinToMainProc["save-profiles-as"]): Promise<boolean> => {
        return this.writeProfiles(filePath1 ?? "", modifiedProfiles, { isShown: true, isUsed: true });
    };

    /**
     * @param filePath the user chooses the file if it is empty
     * @param isShown whether these are the profiles on the start page, see saveProfiles()
     * @param isUsed whether they came from the file that is in use
     */
    private writeProfiles = async (
        filePath: string,
        modifiedProfiles: IpcMainWinToMainProc["save-profiles"]["modifiedProfiles"],
        { isShown, isUsed, saveId }: { isShown: boolean, isUsed: boolean, saveId?: number },
    ): Promise<boolean> => {
        const mainWindowAgent = this.getMainWindowAgent();
        const mainProcess = mainWindowAgent.getWindowAgentsManager().getMainProcess();
        if (mainProcess.getMainProcessMode() === "web") {
            return false;
        }

        const profiles = mainProcess.getProfiles();
        const openedFile = this._openedFile;
        let savedFilePath: string | undefined = filePath;
        try {
            if (isShown && isUsed) {
                // a profile starts with the settings that the user sees, even if they cannot be saved
                profiles.setProfiles(modifiedProfiles);
            }
            savedFilePath = await this.selectFileToWrite(filePath);
            if (savedFilePath === undefined) {
                return false;
            }

            // while the file dialog was open, the user may have changed the profiles again, or opened another file
            const isStillUsed = isUsed && openedFile === this._openedFile;
            const profilesJson = (isShown && isStillUsed ? profiles : new Profiles("", modifiedProfiles)).serialize();
            Profiles.validateProfiles(profilesJson);
            const contents = JSON.stringify(profilesJson, null, 4);
            // The same check as in selectFileToWrite(), once more. If two requests came together, this TDM itself has
            // written to the file since then, and that is no conflict.
            const requireUnchanged = () => {
                if (profiles.isFileChanged(filePath)) throw new Error(`File ${filePath} was changed by another program at the same moment.`);
            };
            // the dialog has asked the user about any other file
            writeFileSafely(savedFilePath, contents, "utf-8", savedFilePath === filePath ? requireUnchanged : undefined);
            if (isStillUsed) {
                profiles.updateProfiles(savedFilePath, profilesJson, contents);
                mainProcess.enableLogToFile();
            } else if (savedFilePath !== profiles.getFilePath()) {
                // The editor may save the same profile again. But if the user has chosen the file in use, the start page
                // does not show these profiles and must not replace them.
                profiles.rememberContents(savedFilePath, contents);
            }
            mainWindowAgent.sendFromMainProcess("log-file-name", {
                logFileName: mainProcess.getLogFileName(),
                profilesFileName: profiles.getFilePath(),
                saveId,
            });
            return true;
        } catch (e) {
            Log.error(`Cannot save file ${savedFilePath}`, e);
            mainWindowAgent.showError([`Failed to save file ${savedFilePath}`], [`${e}`]);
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
