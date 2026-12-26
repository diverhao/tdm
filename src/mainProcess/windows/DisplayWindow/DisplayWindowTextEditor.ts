import * as fs from "fs";
import path from "path";
import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { canWriteFile, writeFileSafely } from "../../file/writeFileSafely";
import type { type_openedFile } from "../WindowFileAccess";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

/**
 * Reads and saves the files of the TextEditor widgets in a display window.
 */
export class DisplayWindowTextEditor {
    private readonly _displayWindowAgent: DisplayWindowAgent;
    /** Encoding of the file that each TextEditor widget shows */
    private readonly _encodings = new Map<string, type_openedFile["encoding"]>();

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    handleOpenTextFile = async (options: IpcDispWinToMainProc["open-text-file"]) => {
        const { displayWindowId, widgetKey, openNewWindow, fileName, fileContent, manualOpen } = options;
        const displayWindowAgent = this.getDisplayWindowAgent();

        const result = await displayWindowAgent.getDisplayWindowFile().getFileAccess().openFile(fileName, fileContent, manualOpen, "text");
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
            this._encodings.set(widgetKey, result["encoding"]);
            displayWindowAgent.sendFromMainProcess("text-file-contents", {
                displayWindowId: displayWindowId,
                widgetKey: widgetKey,
                fileName: result["fileName"],
                fileContent: result["fileContent"],
                readable: true,
                // see handleSaveTextFile()
                writable: result["writable"] && this.getMainProcess().getMainProcessMode() !== "web",
            });
        }
    };

    /**
     * The editor already shows the name of the file. If it is not readable the editor must not save under this name,
     * otherwise an empty text would replace the file. A file that does not exist yet can be created by saving, but
     * not in web mode.
     *
     * The editor keeps the text that it has if the file is not readable, so the encoding of that text stays, too.
     */
    private sendFailedToRead = ({ displayWindowId, widgetKey, fileName }: IpcDispWinToMainProc["open-text-file"]) => {
        const isNewFile = this.getMainProcess().getMainProcessMode() !== "web" && path.isAbsolute(fileName) && !fs.existsSync(fileName);
        if (isNewFile) {
            this._encodings.delete(widgetKey);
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
        const { displayWindowId, widgetKey, fileContents } = data;
        // an empty file name means save-as
        const fileName = data["fileName"]
            || await displayWindowAgent.getDisplayWindowFile().getFileAccess().selectFileToSave({ title: "Save file to" }, "text");
        if (fileName === undefined) {
            return false;
        }

        try {
            writeFileSafely(fileName, fileContents, this.getEncodingForSaving(widgetKey, fileContents));
        } catch (e) {
            displayWindowAgent.showError([`Error saving file ${fileName}`], [`${e}`]);
            Log.error(e);
            return false;
        }

        if (fileName !== data["fileName"]) {
            displayWindowAgent.sendFromMainProcess("update-text-editor-file-name", { displayWindowId, widgetKey, fileName });
        }
        displayWindowAgent.sendFromMainProcess("update-text-editor-modified-status", { displayWindowId, widgetKey });
        return true;
    };

    /**
     * A file that was read as latin1 is written as latin1, so that the bytes the user did not touch stay the same.
     * Only a text with other characters needs UTF-8.
     */
    getEncodingForSaving = (widgetKey: string, fileContents: string): BufferEncoding => {
        const isLatin1 = this._encodings.get(widgetKey) === "latin1" && !/[^\u0000-\u00ff]/.test(fileContents);
        return isLatin1 ? "latin1" : "utf-8";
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
