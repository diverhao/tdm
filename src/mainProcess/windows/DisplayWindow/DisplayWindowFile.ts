import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import * as fs from "fs";
import path from "path";
import { isRemotePath } from "../../../common/GlobalMethods";
import { Log } from "../../../common/Log";
import { DisplayWindowAgent } from "./DisplayWindowAgent";
import { FileReader } from "../../file/FileReader";
import { getFileRefusal, requireFileAccess } from "../../file/fileAccess";
import { canWriteFile, writeFileSafely } from "../../file/writeFileSafely";
import { fileToDataUri } from "../../global/GlobalMethods";
import { fileDialogOptionsByType, isForeignDisplayFile, isOfFileType, replaceForeignDisplayExtension, type_fileType } from "../../../common/types/type_Files";
import { Profile } from "../../profile/Profile";
import { WindowFileAccess } from "../WindowFileAccess";

export type type_saveFileResult = {
    status: boolean,
    fileName: string,
    /** why the file was not saved, empty if the user cancelled or must be asked first */
    reason: string,
    /** what the user must know before the file is overwritten, `undefined` if there is nothing to ask */
    question?: string[],
};

/**
 * Handles file open and save flows for a display window in desktop and web modes.
 */
export class DisplayWindowFile {
    private readonly _displayWindowAgent: DisplayWindowAgent;
    private readonly _fileAccess: WindowFileAccess;
    private _lastMediaRead: Promise<void> = Promise.resolve();
    // tells whether the last part of a video was written
    private _lastVideoWrite: Promise<boolean> = Promise.resolve(true);
    // number of the latest request to show another file in this window, or the same one again
    private _lastReplacement = 0;
    // how many of these requests have changed the display
    private _numReplacements = 0;
    // Two requests to save can arrive together, then the agent does not know yet what the first one has written.
    private _justWrittenContent: string | undefined = undefined;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
        this._fileAccess = new WindowFileAccess(displayWindowAgent);
    }

    // ---------------------- open displays ----------------------

    /**
     * Open displays in new windows, see WindowFileAccess.openDisplays(), or one display in this window.
     *
     * With `inSameWindow` the display comes into the window of this agent. It works for one display file, a
     * database file always opens in a new window.
     */
    openTdlFiles = async (data: IpcDispWinToMainProc["open-tdl-file"]) => {
        const { tdl, tdlFileNames, inSameWindow } = data;
        const windowAgent = this.getDisplayWindowAgent();
        const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
        if (selectedProfile === undefined) {
            Log.error("Profile not selected!");
            return;
        }

        try {
            if (tdl === undefined && inSameWindow === true && tdlFileNames?.length === 1 && ![".db", ".template"].includes(path.extname(tdlFileNames[0]))) {
                await this.openFileInThisWindow(data, tdlFileNames[0], selectedProfile);
            } else {
                await this.getFileAccess().openDisplays(data, selectedProfile);
            }
        } catch (e) {
            Log.error(e);
            windowAgent.showError([`Failed to open file ${tdlFileNames}`], [`${e}`]);
        }
    };

    /**
     * Read a file and show it in this window instead of the present display. It throws if the file cannot be read,
     * then the present display goes on.
     */
    private openFileInThisWindow = async (data: IpcDispWinToMainProc["open-tdl-file"], tdlFileName: string, selectedProfile: Profile) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const request = ++this._lastReplacement;
        const tdlResult = await FileReader.readTdlFile(tdlFileName, selectedProfile, data.currentTdlFolder);
        if (tdlResult === undefined) {
            throw new Error("The file was not found, or it is not a display file.");
        }
        if (request !== this._lastReplacement) {
            // the user has chosen another file while this one was being read
            return;
        }
        this._numReplacements++;
        displayWindowAgent.setTdl(tdlResult.tdl);
        displayWindowAgent.setTdlFileName(tdlResult.fullTdlFileName);
        displayWindowAgent.setInitialMode(data.mode);
        displayWindowAgent.setEditable(data.editable || data.mode === "editing");
        displayWindowAgent.setMacros(data.macros);
        displayWindowAgent.setIsUtilityWindow(tdlResult.tdl["Canvas"]["isUtilityWindow"] === true);
        await displayWindowAgent.getDisplayWindowLifeCycleManager().updateTdl();
    };

    /**
     * Reload TDL file from web page or desktop mode
     */
    reloadTdlFile = async (data: IpcDispWinToMainProc["reload-tdl-file"], selectedProfile: Profile) => {
        const { tdlFileName, mode, externalMacros } = data;
        const displayWindowAgent = this.getDisplayWindowAgent();
        const request = ++this._lastReplacement;
        try {
            const tdlResult = await FileReader.readTdlFile(tdlFileName, selectedProfile);
            if (tdlResult === undefined) {
                throw new Error("The file was not found, or it is not a display file.");
            }
            if (request !== this._lastReplacement) {
                // the window shows another file by now, it must not get the contents of this one
                return;
            }
            this._numReplacements++;
            displayWindowAgent.setTdl(tdlResult.tdl);
            displayWindowAgent.setInitialMode(mode);
            displayWindowAgent.setMacros(externalMacros);
        } catch (e) {
            // the display goes on with its present contents
            Log.error(`Cannot reload file ${tdlFileName}`, e);
            this.showError([`Failed to reload ${tdlFileName}`], [`${e}`]);
            return;
        }

        await displayWindowAgent.getDisplayWindowLifeCycleManager().updateTdl();
    };

    // ------------------------ save files ------------------------

    /**
     * Save a file, and let the user choose the file name when needed.
     *
     * In desktop mode an empty file name means save-as. A converted Phoebus, EDM or StripTool display is also
     * saved as another file, because TDM cannot write these formats. In web mode the client must send a file name.
     *
     * A display file is not overwritten if its contents would be lost without anybody knowing, see findOverwriteQuestion().
     *
     * @param fileName absolute path, or `""`
     * @param dataType used to choose the defaults and filters of the save dialog
     * @param overwrite the user has already decided to overwrite the file
     */
    saveFile = async (
        fileName: string, fileContent: string, dataType: type_fileType, encoding: BufferEncoding = "utf-8", overwrite: boolean = false,
    ): Promise<type_saveFileResult> => {
        const mainProcessMode = this.getMainProcess().getMainProcessMode();
        const isForeignFile = (name: string) => dataType === "tdl" && isForeignDisplayFile(name);
        const failure = (reason: string): type_saveFileResult => ({ status: false, fileName, reason });
        fileName = fileName.trim();

        if (fileName === "" || isForeignFile(fileName)) {
            if (mainProcessMode === "web") {
                return failure(fileName === ""
                    ? "Failed to save file: file name is empty."
                    : `Failed to save file ${fileName}: TDM can only save it as a .tdl file.`);
            }
            const { defaultFileName, filters } = fileDialogOptionsByType[dataType];
            const selectedFileName = await this.getFileAccess().selectFileToSave({
                title: "Select a file to save to",
                defaultPath: fileName === "" ? defaultFileName : this.suggestTdlFileName(fileName),
                filters: filters,
            }, dataType === "tdl" || dataType === "text" ? dataType : undefined);
            if (selectedFileName === undefined) {
                return failure("");
            }
            fileName = selectedFileName;
            // the dialog has asked the user
            overwrite = true;
            if (isForeignFile(fileName)) {
                return failure(`Failed to save file ${fileName}: TDM can only save it as a .tdl file.`);
            }
        }

        const refusal = getFileRefusal(fileName, "write");
        if (refusal !== undefined) {
            return failure(refusal);
        }
        if (!canWriteFile(fileName)) {
            return failure(`Failed to save file ${fileName}: cannot write.`);
        }
        const question = dataType === "tdl" && !overwrite ? this.findOverwriteQuestion(fileName) : undefined;
        if (question !== undefined) {
            return { ...failure(""), question };
        }
        try {
            writeFileSafely(fileName, fileContent, encoding);
        } catch (e) {
            Log.error(`Cannot save file ${fileName}`, e);
            return failure(`Failed to save file ${fileName}: failed to write`);
        }
        this._justWrittenContent = fileContent;
        setImmediate(() => { this._justWrittenContent = undefined; });
        return { status: true, fileName, reason: "" };
    };

    /**
     * Two persons, or two windows, can edit the same display. The one who saves last must not erase the work of the
     * other one unnoticed. So the file is compared with the display that this window has read or saved last.
     *
     * @returns what to tell the user, `undefined` if nothing would be lost
     */
    private findOverwriteQuestion = (fileName: string): string[] | undefined => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        if (fs.statSync(fileName, { throwIfNoEntry: false })?.isFile() !== true) {
            return undefined;
        }
        if (path.resolve(fileName) !== path.resolve(displayWindowAgent.getTdlFileName())) {
            return [`File ${fileName} already exists.`, "Its contents will be lost if you overwrite it."];
        }
        try {
            const content = fs.readFileSync(fileName, "utf-8");
            // the order of the widgets counts, white space does not
            if (content === this._justWrittenContent || JSON.stringify(JSON.parse(content)) === JSON.stringify(displayWindowAgent.getTdl())) {
                return undefined;
            }
        } catch (e) {
            Log.error(`Cannot compare file ${fileName} with its display`, e);
        }
        return [`File ${fileName} was changed after it was opened or saved in this window.`, "These changes will be lost if you overwrite it."];
    };

    /** The TDL file beside the converted file, or only its name if that one is on a web server. */
    private suggestTdlFileName = (foreignFileName: string): string => {
        const tdlFileName = replaceForeignDisplayExtension(foreignFileName);
        return isRemotePath(tdlFileName) ? path.basename(tdlFileName) : tdlFileName;
    };

    saveTdlFile = async (options: IpcDispWinToMainProc["save-tdl-file"]): Promise<void> => {
        const { tdl, tdlFileName1, saveId, overwrite } = options;
        const displayWindowAgent = this.getDisplayWindowAgent();
        const numReplacements = this._numReplacements;
        const { status, fileName, reason, question } = await this.saveFile(tdlFileName1, JSON.stringify(tdl, null, 4), "tdl", "utf-8", overwrite);

        if (status === true && numReplacements !== this._numReplacements) {
            // while the file dialog was open another display came into this window, it keeps its own file name
            Log.info(`File ${fileName} is saved, but its display is not in this window any more.`);
        } else if (status === true) {
            // update agent info
            displayWindowAgent.setTdlFileName(fileName);
            displayWindowAgent.setTdl(tdl);

            // update client's file name
            displayWindowAgent.sendFromMainProcess("tdl-file-saved", {
                newTdlFileName: fileName,
                saveId: saveId,
            });
        } else if (question !== undefined) {
            displayWindowAgent.sendFromMainProcess("ask-before-overwriting", { tdlFileName: fileName, messages: question, saveId });
        } else if (reason !== "") {
            this.showError([reason]);
        }
    };

    saveDataToFile = async (options: IpcDispWinToMainProc["save-data-to-file"]): Promise<void> => {
        const { fileName, data } = options;
        const { status, reason } = await this.saveFile(fileName, JSON.stringify(data, null, 4), "data-viewer");
        if (status === false && reason !== "") {
            this.showError([reason]);
        }
    };

    // ------------------ video and media files ------------------

    /**
     * Write one part of a video, one after the other, so that the parts keep their order in the file.
     */
    saveVideoFile = (options: IpcDispWinToMainProc["save-video-file"]): Promise<boolean> => {
        const { fileName, fileContents, isFirstPart, isLastPart } = options;
        this._lastVideoWrite = this._lastVideoWrite.then(async (isPreviousPartWritten) => {
            if (!isFirstPart && !isPreviousPartWritten) {
                // the user already knows that this video cannot be saved
                return false;
            }
            try {
                requireFileAccess(fileName, "write");
                await fs.promises.writeFile(fileName, Buffer.from(fileContents, "base64"), { flag: isFirstPart ? "w" : "a" });
            } catch (e) {
                this.getDisplayWindowAgent().showError([`Failed to save video to ${fileName}`], [`${e}`]);
                return false;
            }
            if (isLastPart) {
                this.getDisplayWindowAgent().showInfo([`Video file saved to ${fileName}`]);
            }
            return true;
        });
        return this._lastVideoWrite;
    };

    /**
     * Read the image or PDF of a Media widget, or a picture of a Symbol, one after the other, so that the answers keep the order of the requests.
     */
    getMediaContent = (options: IpcDispWinToMainProc["get-media-content"]): Promise<void> => {
        this._lastMediaRead = this._lastMediaRead.then(async () => {
            const { fullFileName, displayWindowId, widgetKey } = options;
            const refusal = fullFileName === "" ? undefined : getFileRefusal(fullFileName, "read");
            // the page sends a relative name if the display has no folder, such a file is just not found
            if (refusal !== undefined && path.isAbsolute(fullFileName)) {
                this.showError([refusal]);
            }
            const content = fullFileName === "" || refusal !== undefined ? "" : await fileToDataUri(fullFileName, 10240);
            if (content === "") {
                Log.error(`Cannot obtain media content from "${fullFileName}" for widget ${widgetKey} in display window ${displayWindowId}.`);
            }
            // an empty content clears the picture of the previous file
            this.getDisplayWindowAgent().sendFromMainProcess("get-media-content-reply", { content, displayWindowId, widgetKey, fullFileName });
        });
        return this._lastMediaRead;
    };

    // ------------------------- db file -------------------------

    loadDbFileContents = async (data: IpcDispWinToMainProc["load-db-file-contents"]) => {
        const { widgetKey, displayWindowId } = data;
        let dbFileName = data["dbFileName"] ?? "";
        const manualOpen = data["dbFileName"] === undefined || data["dbFileName"] === "";

        try {
            if (dbFileName !== "" && !path.isAbsolute(dbFileName)) {
                const selectedProfile = this.getMainProcess().getProfiles().getSelectedProfile();
                dbFileName = await FileReader.findFile(dbFileName, selectedProfile) ?? "";
                if (dbFileName === "") {
                    this.showError([`Failed to open db file ${data["dbFileName"]}`]);
                    return;
                }
                FileReader.requireLocalFile(dbFileName);
            }

            const fileResult = await this.getFileAccess().openFile(dbFileName, "", manualOpen, "db");
            if (fileResult === undefined) {
                return;
            }

            const dbFileContents = FileReader.parseDb(fileResult.fileContent);
            this.getDisplayWindowAgent().sendFromMainProcess("load-db-file-contents-reply", {
                dbFileName: fileResult.fileName,
                displayWindowId: displayWindowId,
                widgetKey: widgetKey,
                dbFileContents: dbFileContents,
            });
        } catch (e) {
            Log.error(e);
            this.showError([`Failed to open db file`], [`${e}`]);
        }
    };

    // ---------------------- select a file ----------------------

    selectAFile = async (data: IpcDispWinToMainProc["select-a-file"]) => {
        const { options } = data;
        const displayWindowAgent = this.getDisplayWindowAgent();

        const fileType = options["filterType"];
        if (!isOfFileType(fileType)) {
            displayWindowAgent.showError([`Invalid filter type: ${fileType}`])
            return;
        }
        const fileName = await this.getFileAccess().selectFileToOpen(fileType, options["properties"]);
        if (fileName === undefined) {
            // do not show error message on display window, the user may just canceled it
        } else {
            displayWindowAgent.sendFromMainProcess("select-a-file-reply", {
                options, fileName
            });
        }
    };

    // ---------------------- file converter ----------------------

    private sendFileConverterFinished = (widgetKey: string, status: "success" | "failed") => {
        this.getDisplayWindowAgent().sendFromMainProcess("file-converter-command-reply", {
            type: "all-file-conversion-finished",
            status: status,
            widgetKey: widgetKey,
        });
    };

    executeFileConverterCommand = (options: IpcDispWinToMainProc["file-converter-command"]) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const mainProcess = displayWindowAgent.getWindowAgentsManager().getMainProcess();

        if (options["command"] === "start") {
            if (!fs.existsSync(options["src"])) {
                displayWindowAgent.showError([`Source folder/file does not exist.`]);
                this.sendFileConverterFinished(options["widgetKey"], "failed");
                return;
            }
            if (!fs.existsSync(options["dest"])) {
                displayWindowAgent.showError([`Destination folder/file does not exist.`]);
                this.sendFileConverterFinished(options["widgetKey"], "failed");
                return;
            }
            if (options["depth"] > 50 || options["depth"] < 1) {
                displayWindowAgent.showError([`File search depth wrong: should be between 1 and 50 (both inclusive).`]);
                this.sendFileConverterFinished(options["widgetKey"], "failed");
                return;
            }
            mainProcess.getEdlFileConverterThread().startThread(options);
        } else {
            mainProcess.getEdlFileConverterThread().stopThreadOfWindow(options["displayWindowId"]);
            // also if the last file is just done
            this.sendFileConverterFinished(options["widgetKey"], "failed");
        }
    };

    // ------------------- getters and helpers -------------------

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };

    getFileAccess = () => {
        return this._fileAccess;
    };

    private showError = (humanReadableMessages: string[], rawMessages: string[] = []) => {
        this.getDisplayWindowAgent().showError(humanReadableMessages, rawMessages);
    };

    private getMainProcess = () => {
        return this.getDisplayWindowAgent().getWindowAgentsManager().getMainProcess();
    };
}
