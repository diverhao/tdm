import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import * as fs from "fs";
import path from "path";
import { isRemotePath } from "../../../common/GlobalMethods";
import { Log } from "../../../common/Log";
import { DisplayWindowAgent } from "./DisplayWindowAgent";
import { DbParser } from "../../file/DbParser";
import { FileReader } from "../../file/FileReader";
import { getFileRefusal, requireFileAccess } from "../../file/fileAccess";
import { canWriteFile, rememberFile, writeFileSafely } from "../../file/writeFileSafely";
import { fileToDataUri } from "../../global/GlobalMethods";
import { fileDialogOptionsByType, isOfFileType, replaceForeignDisplayExtension, type_fileType } from "../../../common/types/type_Files";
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

/** Unlike "a" this creates no file: if a recording is moved while it is being saved, its rest alone could not be played. */
const appendToExistingFile = fs.constants.O_WRONLY | fs.constants.O_APPEND;

/** What the user must know before a display or a text overwrites a file. */
export const overwriteQuestions = {
    exists: (fileName: string) => [`File ${fileName} already exists.`, "Its contents will be lost if you overwrite it."],
    changed: (fileName: string) => [`File ${fileName} was changed after it was opened or saved in this window.`, "These changes will be lost if you overwrite it."],
};

/**
 * Handles file open and save flows for a display window in desktop and web modes.
 */
export class DisplayWindowFile {
    private readonly _displayWindowAgent: DisplayWindowAgent;
    private readonly _fileAccess: WindowFileAccess;
    // the last request of each widget, a file that takes long does not hold up the other widgets
    private readonly _lastMediaReads = new Map<string, Promise<void>>();
    // tells whether the last part of a video was written
    private _lastVideoWrite: Promise<boolean> = Promise.resolve(true);
    // the last video, and how much of it is in the file
    private _video = { fileName: "", size: 0, isFinished: true };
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
            if (tdl === undefined && inSameWindow === true && tdlFileNames?.length === 1 && !["db", "template"].includes(FileReader.tdlFileType(tdlFileNames[0]))) {
                await this.openFileInThisWindow(data, tdlFileNames[0], selectedProfile);
            } else {
                const macros = this.isOpenedByHand(data) ? this.getMainProcess().addCommandLineMacros(data.macros) : data.macros;
                await this.getFileAccess().openDisplays({ ...data, macros }, selectedProfile);
            }
        } catch (e) {
            Log.error(e);
            windowAgent.showError([`Failed to open file ${tdlFileNames}`], [`${e}`]);
        }
    };

    /**
     * Whether the user has chosen the file: in a dialog, in a display, or in a tool like the File Browser. A link of a
     * display already has all macros that its author wanted, and the TDL Viewer opens its display as it was shown.
     */
    private isOpenedByHand = ({ tdlFileNames, openedByHand }: IpcDispWinToMainProc["open-tdl-file"]): boolean => {
        if (tdlFileNames === undefined || openedByHand === true) {
            return true;
        }
        const utilityType = this.getDisplayWindowAgent().getUtilityType();
        return utilityType !== undefined && utilityType !== "TdlViewer";
    };

    /**
     * Read a file and show it in this window instead of the present display. It throws if the file cannot be read,
     * then the present display goes on.
     */
    private openFileInThisWindow = async (data: IpcDispWinToMainProc["open-tdl-file"], tdlFileName: string, selectedProfile: Profile) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const request = ++this._lastReplacement;
        const wasModified = displayWindowAgent.isModified();
        const tdlResult = await FileReader.readTdlFile(tdlFileName, selectedProfile, data.currentTdlFolder, false, [], data.macros);
        if (tdlResult === undefined) {
            throw new Error("The file was not found, or it is not a display file.");
        }
        if (request !== this._lastReplacement) {
            // the user has chosen another file while this one was being read
            return;
        }
        this.requireNoNewChanges(wasModified);
        this._numReplacements++;
        displayWindowAgent.setTdl(tdlResult.tdl);
        // the changes of the previous display are given up
        displayWindowAgent.setModified(false);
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
        const { tdlFileName, mode, editable, externalMacros } = data;
        const displayWindowAgent = this.getDisplayWindowAgent();
        const request = ++this._lastReplacement;
        const presentTdl = displayWindowAgent.getTdl();
        const wasModified = displayWindowAgent.isModified();
        try {
            const tdlResult = await FileReader.readTdlFile(tdlFileName, selectedProfile, undefined, false, [], externalMacros);
            if (tdlResult === undefined) {
                throw new Error("The file was not found, or it is not a display file.");
            }
            if (request !== this._lastReplacement || displayWindowAgent.getTdl() !== presentTdl) {
                // the window shows another file by now, or its display was saved: it must not get the older contents
                return;
            }
            this.requireNoNewChanges(wasModified);
            this._numReplacements++;
            displayWindowAgent.setTdl(tdlResult.tdl);
            displayWindowAgent.setModified(false);
            // The page can ask for its display while the next one is on its way to it. The name must belong to the contents.
            displayWindowAgent.setTdlFileName(tdlResult.fullTdlFileName);
            displayWindowAgent.setInitialMode(mode);
            displayWindowAgent.setEditable(editable);
            displayWindowAgent.setMacros(externalMacros);
            displayWindowAgent.setIsUtilityWindow(tdlResult.tdl["Canvas"]["isUtilityWindow"] === true);
        } catch (e) {
            // the display goes on with its present contents
            Log.error(`Cannot reload file ${tdlFileName}`, e);
            this.showError([`Failed to reload ${tdlFileName}`], [`${e}`]);
            return;
        }

        await displayWindowAgent.getDisplayWindowLifeCycleManager().updateTdl();
    };

    /**
     * The page has asked the user about the changes of the display before it requested another one. Reading the file
     * can take long, and the user can go on editing in the meantime.
     *
     * @param wasModified whether the user has already decided to give up the changes
     * @throws when there are changes that the user was not asked about
     */
    private requireNoNewChanges = (wasModified: boolean) => {
        if (!wasModified && this.getDisplayWindowAgent().isModified()) {
            throw new Error("The display in this window was edited while the file was being read.");
        }
    };

    // ------------------------ save files ------------------------

    /**
     * Save a file, and let the user choose the file name when needed.
     *
     * In desktop mode an empty file name means save-as. A converted Phoebus, EDM or StripTool display is also
     * saved as another file, because TDM cannot write these formats, and so is a display from a web server.
     * In web mode the client must send a file name.
     *
     * A display or text file is not overwritten if its contents would be lost without anybody knowing, see findOverwriteQuestion().
     *
     * @param fileName absolute path, or `""`
     * @param dataType used to choose the defaults and filters of the save dialog
     * @param overwrite the user has already decided to overwrite the file
     * @param widgetKey the Text Editor that the text comes from
     */
    saveFile = async (
        fileName: string, fileContent: string, dataType: type_fileType, encoding: BufferEncoding = "utf-8", overwrite: boolean = false, widgetKey: string = "",
    ): Promise<type_saveFileResult> => {
        const failure = (reason: string): type_saveFileResult => ({ status: false, fileName, reason });
        const nameProblem = this.findNameProblem(fileName, dataType);

        if (nameProblem !== undefined) {
            if (this.getMainProcess().getMainProcessMode() === "web") {
                return failure(nameProblem);
            }
            const { defaultFileName, filters } = fileDialogOptionsByType[dataType];
            const selectedFileName = await this.getFileAccess().selectFileToSave({
                title: "Select a file to save to",
                defaultPath: fileName.trim() === "" ? defaultFileName : this.suggestTdlFileName(fileName),
                filters: filters,
            }, this.getDialogPurpose(dataType, widgetKey));
            if (selectedFileName === undefined) {
                return failure("");
            }
            fileName = selectedFileName;
            // the dialog has asked the user
            overwrite = true;
            const problem = this.findNameProblem(fileName, dataType);
            if (problem !== undefined) {
                return failure(problem);
            }
        }

        const refusal = getFileRefusal(fileName, "write");
        if (refusal !== undefined) {
            return failure(refusal);
        }
        if (!canWriteFile(fileName)) {
            return failure(`Failed to save file ${fileName}: cannot write.`);
        }
        const textEditor = dataType === "text" ? this.getDisplayWindowAgent().getDisplayWindowTextEditor() : undefined;
        const requireUnchanged = textEditor?.rememberTextFile(widgetKey, fileName, overwrite) ?? rememberFile(fileName);
        const question = overwrite ? undefined
            : dataType === "tdl" ? this.findOverwriteQuestion(fileName) : textEditor?.findOverwriteQuestion(widgetKey, fileName);
        if (question !== undefined) {
            return { ...failure(""), question };
        }
        try {
            writeFileSafely(fileName, fileContent, encoding, requireUnchanged);
        } catch (e) {
            Log.error(`Cannot save file ${fileName}`, e);
            return failure(`Failed to save file ${fileName}: failed to write`);
        }
        textEditor?.rememberContents(widgetKey, fileName, fileContent, encoding);
        this._justWrittenContent = fileContent;
        setImmediate(() => { this._justWrittenContent = undefined; });
        return { status: true, fileName, reason: "" };
    };

    /** @returns why a file cannot be saved under this name, `undefined` if it can */
    private findNameProblem = (fileName: string, dataType: type_fileType): string | undefined => {
        if (fileName.trim() === "") {
            return "Failed to save file: file name is empty.";
        }
        // TDM cannot open a display with any other name
        if (dataType === "tdl" && !["tdl", "json"].includes(FileReader.tdlFileType(fileName))) {
            return `Failed to save file ${fileName}: TDM can only save it as a .tdl file.`;
        }
        if (dataType === "tdl" && isRemotePath(fileName)) {
            return getFileRefusal(fileName, "write") ?? `Failed to save file ${fileName}: cannot write.`;
        }
        return undefined;
    };

    /**
     * The same document can be saved again while its file dialog is open, see WindowFileAccess.selectFileToSave(). The
     * dialog must not give its answer to the next display in this window, or to another Text Editor.
     */
    getDialogPurpose = (dataType: type_fileType, widgetKey: string): string | undefined => {
        if (dataType === "tdl") {
            return `tdl ${this._numReplacements}`;
        }
        return dataType === "text" ? `text ${this._numReplacements} ${widgetKey}` : undefined;
    };

    /** It changes when another display comes into this window, or the same one again. */
    getNumReplacements = () => {
        return this._numReplacements;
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
            return overwriteQuestions.exists(fileName);
        }
        try {
            const content = fs.readFileSync(fileName, "utf-8");
            // the order of the widgets counts, white space does not
            if (content === this._justWrittenContent || JSON.stringify(FileReader.parseJSON(fileName, content)) === JSON.stringify(displayWindowAgent.getTdl())) {
                return undefined;
            }
        } catch (e) {
            Log.error(`Cannot compare file ${fileName} with its display`, e);
        }
        return overwriteQuestions.changed(fileName);
    };

    /** The TDL file beside the converted file, or only its name if that one is on a web server. */
    private suggestTdlFileName = (fileName: string): string => {
        // the address on a web server may have a query
        return replaceForeignDisplayExtension(isRemotePath(fileName) ? path.basename(fileName.replace(/[?#].*$/, "")) : fileName);
    };

    saveTdlFile = async (options: IpcDispWinToMainProc["save-tdl-file"]): Promise<void> => {
        const { tdl, tdlFileName1, saveId, overwrite, updateId } = options;
        const displayWindowAgent = this.getDisplayWindowAgent();
        // the next display is on its way to the page
        const isReplaced = updateId !== undefined && updateId !== displayWindowAgent.getDisplayWindowLifeCycleManager().getTdlUpdateId();
        if (isReplaced && tdlFileName1 !== "") {
            // the file can only be compared with the next display, so nobody would know what gets lost
            this.showError([`Failed to save file ${tdlFileName1}`], ["Another display came into this window in the meantime."]);
            return;
        }
        const numReplacements = this._numReplacements;
        const { status, fileName, reason, question } = await this.saveFile(tdlFileName1, JSON.stringify(tdl, null, 4), "tdl", "utf-8", overwrite);

        if (status === true && (isReplaced || numReplacements !== this._numReplacements)) {
            // while the file dialog was open another display came into this window, it keeps its own file name
            Log.info(`File ${fileName} is saved, but its display is not in this window any more.`);
        } else if (status === true) {
            this.handleTdlSaved(fileName, tdl, saveId);
        } else if (question !== undefined) {
            displayWindowAgent.sendFromMainProcess("ask-before-overwriting", { tdlFileName: fileName, messages: question, saveId });
        } else {
            displayWindowAgent.sendFromMainProcess("tdl-file-not-saved", { saveId });
            if (reason !== "") {
                this.showError([reason]);
            }
        }
    };

    /** The display in this window belongs to this file from now on. */
    handleTdlSaved = (fileName: string, tdl: Record<string, any>, saveId: number) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        displayWindowAgent.setTdlFileName(fileName);
        displayWindowAgent.setTdl(tdl);
        displayWindowAgent.sendFromMainProcess("tdl-file-saved", { newTdlFileName: fileName, saveId });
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
        const { fileName, isFirstPart, position } = options;
        this._lastVideoWrite = this._lastVideoWrite.then(async (isPreviousPartWritten) => {
            if (!isFirstPart && !isPreviousPartWritten) {
                // the user already knows that this video cannot be saved
                return false;
            }
            try {
                requireFileAccess(fileName, "write");
                await this.writeVideoPart(options);
                return true;
            } catch (e) {
                this.getDisplayWindowAgent().showError([`Failed to save video to ${fileName}`], [`${e}`]);
                return false;
            }
        }).then((isSaved) => {
            this.getDisplayWindowAgent().sendFromMainProcess("save-video-file-reply", { fileName, position, isSaved });
            return isSaved;
        });
        return this._lastVideoWrite;
    };

    private writeVideoPart = async ({ fileName, fileContents, isFirstPart, isLastPart, position }: IpcDispWinToMainProc["save-video-file"]) => {
        const contents = Buffer.from(fileContents, "base64");
        const { size, isFinished } = this._video;
        const isSameVideo = this._video.fileName === fileName;
        if (isSameVideo && position !== undefined && position + contents.length === size && isLastPart === isFinished) {
            // the page did not get the answer because its connection broke off, so it has sent the part again
            return;
        }
        if (!isFirstPart && (!isSameVideo || (position !== undefined && position !== size))) {
            throw new Error("A part of the video is missing.");
        }
        // the name is the time, a file that exists already is another video
        await fs.promises.writeFile(fileName, contents, { flag: isFirstPart ? "wx" : appendToExistingFile });
        this._video = { fileName, size: isFirstPart ? contents.length : size + contents.length, isFinished: isLastPart };
        if (isLastPart) {
            this.getDisplayWindowAgent().showInfo([`Video file saved to ${fileName}`]);
        }
    };

    /**
     * Read the image or PDF of a Media widget, or a picture of a Symbol. The files of one widget are read one after the
     * other, so that its answers keep the order of the requests.
     */
    getMediaContent = (options: IpcDispWinToMainProc["get-media-content"]): Promise<void> => {
        const { widgetKey } = options;
        const previousRead = this._lastMediaReads.get(widgetKey) ?? Promise.resolve();
        const read: Promise<void> = previousRead.then(() => this.sendMediaContent(options)).finally(() => {
            if (this._lastMediaReads.get(widgetKey) === read) {
                this._lastMediaReads.delete(widgetKey);
            }
        });
        this._lastMediaReads.set(widgetKey, read);
        return read;
    };

    private sendMediaContent = async ({ fullFileName, displayWindowId, widgetKey }: IpcDispWinToMainProc["get-media-content"]) => {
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

            // a link can have the alias of a record
            const dbFileContents = new DbParser(fileResult.fileContent).parseWithAliases();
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
        // without a file name when the user has cancelled, this is not an error
        displayWindowAgent.sendFromMainProcess("select-a-file-reply", {
            options, fileName
        });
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
