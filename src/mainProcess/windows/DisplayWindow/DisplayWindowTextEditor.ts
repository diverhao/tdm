import { createHash } from "crypto";
import * as fs from "fs";
import path from "path";
import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { canWriteFile, rememberFile, writeFileSafely } from "../../file/writeFileSafely";
import { overwriteQuestions } from "./DisplayWindowFile";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

const NO_FILE = "no file";

const checksum = (contents: string | Buffer, encoding: BufferEncoding = "utf-8"): string => {
    const hash = createHash("sha256");
    return (typeof contents === "string" ? hash.update(contents, encoding) : hash.update(contents)).digest("base64");
};

/**
 * Reads and saves the files of the TextEditor widgets in a display window.
 */
export class DisplayWindowTextEditor {
    private readonly _displayWindowAgent: DisplayWindowAgent;
    /**
     * The checksums of the files as an editor has read or written them last, or NO_FILE. The keys are the key of the
     * widget and the name of the file.
     */
    private readonly _knownContents = new Map<string, string>();
    // the last request of each widget for the file that it is to show
    private readonly _lastReads = new Map<string, symbol>();

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    handleOpenTextFile = async (options: IpcDispWinToMainProc["open-text-file"]) => {
        const { displayWindowId, widgetKey, openNewWindow, fileName, fileContent, manualOpen } = options;
        const displayWindowAgent = this.getDisplayWindowAgent();
        const isOwnFile = !manualOpen && !openNewWindow;
        const request = Symbol();
        if (isOwnFile) {
            this._lastReads.set(widgetKey, request);
        }

        const result = await displayWindowAgent.getDisplayWindowFile().getFileAccess().openFile(fileName, fileContent, manualOpen, "text");
        if (isOwnFile && this._lastReads.get(widgetKey) !== request) {
            // Undo or a reload of the display has made the editor anew, and the new one has asked again. It takes the first
            // answer, and this text can be older than the one that its next save is compared with.
            return;
        }
        if (result === undefined) {
            if (manualOpen === false && openNewWindow === false) {
                this.sendFailedToRead(options);
            }
            return;
        }

        if (result["fileName"] === "") {
            this.getWindowAgentsManager().getUtilityWindowFactory().createUtilityDisplayWindow("TextEditor", {
                fileName: result["fileName"],
                fileContent: result["fileContent"],
            }, displayWindowId);
            return;
        }

        if (openNewWindow === true) {
            this.getWindowAgentsManager().getUtilityWindowFactory().createUtilityDisplayWindow("TextEditor", {
                fileName: result["fileName"],
                fileContent: "",
            }, displayWindowId);
        } else {
            this.rememberContents(widgetKey, result["fileName"], result["fileContent"], result["encoding"]);
            displayWindowAgent.sendFromMainProcess("text-file-contents", {
                displayWindowId: displayWindowId,
                widgetKey: widgetKey,
                fileName: result["fileName"],
                fileContent: result["fileContent"],
                readable: true,
                // see handleSaveTextFile()
                writable: result["writable"] && this.getMainProcess().getMainProcessMode() !== "web",
                encoding: result["encoding"],
            });
        }
    };

    /**
     * The editor already shows the name of the file. If it is not readable the editor must not save under this name,
     * otherwise an empty text would replace the file. A file that does not exist yet can be created by saving, but
     * not in web mode.
     */
    private sendFailedToRead = ({ displayWindowId, widgetKey, fileName }: IpcDispWinToMainProc["open-text-file"]) => {
        const isNewFile = this.getMainProcess().getMainProcessMode() !== "web" && path.isAbsolute(fileName) && !fs.existsSync(fileName);
        if (isNewFile) {
            this._knownContents.set(`${widgetKey} ${fileName}`, NO_FILE);
        }
        this.getDisplayWindowAgent().sendFromMainProcess("text-file-contents", {
            displayWindowId: displayWindowId,
            widgetKey: widgetKey,
            fileName: fileName,
            fileContent: "",
            readable: isNewFile,
            writable: isNewFile && canWriteFile(fileName),
        });
    };

    handleSaveTextFile = async (data: IpcDispWinToMainProc["save-text-file"]): Promise<boolean> => {
        if (this.getMainProcess().getMainProcessMode() === "web") {
            return false;
        }

        const displayWindowAgent = this.getDisplayWindowAgent();
        const { widgetKey, fileContents, encoding, saveId } = data;
        const displayWindowFile = displayWindowAgent.getDisplayWindowFile();
        const numReplacements = displayWindowFile.getNumReplacements();
        // an empty file name means save-as
        const fileName = data["fileName"]
            || await displayWindowFile.getFileAccess().selectFileToSave({ title: "Save file to" }, displayWindowFile.getDialogPurpose("text", widgetKey));
        if (fileName === undefined) {
            return false;
        }

        try {
            const overwrite = data["fileName"] === "" || data["overwrite"] === true;
            const requireUnchanged = this.rememberTextFile(widgetKey, fileName, overwrite);
            const question = overwrite ? undefined : this.findOverwriteQuestion(widgetKey, fileName);
            if (question !== undefined) {
                displayWindowAgent.sendFromMainProcess("ask-before-overwriting", { tdlFileName: fileName, messages: question, widgetKey });
                return false;
            }
            writeFileSafely(fileName, fileContents, encoding, requireUnchanged);
        } catch (e) {
            displayWindowAgent.showError([`Error saving file ${fileName}`], [`${e}`]);
            Log.error(e);
            return false;
        }

        if (numReplacements !== displayWindowFile.getNumReplacements()) {
            // while the file dialog was open another display came into this window, its editor can have the same key
            Log.info(`File ${fileName} is saved, but its text is not in this window any more.`);
            return true;
        }
        this.rememberContents(widgetKey, fileName, fileContents, encoding);
        this.sendSaved(widgetKey, fileName, fileName !== data["fileName"], saveId);
        return true;
    };

    /** This editor knows what is in the file: it has read or written it. */
    rememberContents = (widgetKey: string, fileName: string, contents: string, encoding?: BufferEncoding) => {
        this._knownContents.set(`${widgetKey} ${fileName}`, checksum(contents, encoding));
    };

    /** Recheck just before replacing the file. A writer can preserve both the size and the modification time. */
    rememberTextFile = (widgetKey: string, fileName: string, overwrite: boolean) => {
        const requireUnchanged = rememberFile(fileName);
        return () => {
            // After a confirmed overwrite the on-disk text already differs from what this editor read.
            if (!overwrite && this.findOverwriteQuestion(widgetKey, fileName) !== undefined) {
                throw new Error(`File ${fileName} was changed by another program while saving.`);
            }
            requireUnchanged();
        };
    };

    /**
     * Another window or program can write to the file while its text is being edited. This must not get lost unnoticed.
     *
     * @returns what to tell the user, `undefined` if nothing would be lost
     */
    findOverwriteQuestion = (widgetKey: string, fileName: string): string[] | undefined => {
        const known = this._knownContents.get(`${widgetKey} ${fileName}`);
        if (known === undefined || !fs.existsSync(fileName)) {
            return undefined;
        }
        if (known === NO_FILE) {
            return overwriteQuestions.exists(fileName);
        }
        try {
            if (checksum(fs.readFileSync(fileName)) === known) {
                return undefined;
            }
        } catch (e) {
            Log.error(`Cannot compare file ${fileName} with its text in the editor`, e);
        }
        return overwriteQuestions.changed(fileName);
    };

    /**
     * Tell the editor that its text is in this file, which can be another one than before.
     *
     * @param saveId the number of the save request with this text
     */
    sendSaved = (widgetKey: string, fileName: string, isOtherFile: boolean, saveId: number | undefined) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const displayWindowId = displayWindowAgent.getId();
        if (isOtherFile) {
            displayWindowAgent.sendFromMainProcess("update-text-editor-file-name", { displayWindowId, widgetKey, fileName });
        }
        displayWindowAgent.sendFromMainProcess("update-text-editor-modified-status", { displayWindowId, widgetKey, saveId });
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };

    private getWindowAgentsManager = () => {
        return this.getDisplayWindowAgent().getWindowAgentsManager();
    };

    private getMainProcess = () => {
        return this.getWindowAgentsManager().getMainProcess();
    };
}
