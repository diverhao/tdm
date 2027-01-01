import { isUtf8 } from "buffer";
import { dialog } from "electron";
import * as fs from "fs";
import path from "path";
import { Log } from "../../common/Log";
import type { IpcMainWinToMainProc } from "../../common/types/IpcEventArgType";
import { fileDialogOptionsByType, type_fileType } from "../../common/types/type_Files";
import { getFileRefusal } from "../file/fileAccess";
import { getDialogPath, rememberDialogFolder } from "../file/lastDialogFolder";
import type { Profile } from "../profile/Profile";
import type { DisplayWindowAgent } from "./DisplayWindow/DisplayWindowAgent";
import type { MainWindowAgent } from "./MainWindow/MainWindowAgent";

const fileSizeLimit = 1024 * 1024 * 20;

export type type_openedFile = {
    fileName: string,
    fileContent: string,
    writable: boolean,
    /** latin1 maps every byte to one character, so a text that is not valid UTF-8 can be saved without changing its other bytes */
    encoding: "utf-8" | "latin1",
};

type type_openDialog = {
    purpose: string | undefined,
    answer: Promise<string | undefined>,
    /** the request that gets the answer */
    lastRequest: symbol,
};

/**
 * Lets the user choose files for one main or display window, reads them, and opens displays in new windows.
 *
 * In desktop mode the file is chosen in a native dialog. It is not modal: the main process must go on
 * delivering PV data to all windows while the user looks for a file. In web mode the user types the path.
 */
export class WindowFileAccess {
    private readonly _windowAgent: MainWindowAgent | DisplayWindowAgent;
    private _openDialog: type_openDialog | undefined = undefined;
    private _answerPrompt: ((fileName: string | undefined) => void) | undefined = undefined;
    // the number of the latest question, its answer has the same one
    private _questionId = 0;

    constructor(windowAgent: MainWindowAgent | DisplayWindowAgent) {
        this._windowAgent = windowAgent;
    }

    // ------------------------ select a file ----------------------

    /**
     * @param properties what the dialog offers, for example "openDirectory". By default it is a file.
     *
     * @returns the full path of an existing file, or `undefined` if the user cancelled
     */
    selectFileToOpen = async (fileType: type_fileType, properties?: Electron.OpenDialogOptions["properties"]): Promise<string | undefined> => {
        const mainProcessMode = this._windowAgent.getWindowAgentsManager().getMainProcess().getMainProcessMode();
        if (mainProcessMode === "web") {
            return this.promptForFileName();
        }
        const { displayText, filters } = fileDialogOptionsByType[fileType];
        return this.showDialog(async () => {
            const defaultPath = await getDialogPath("");
            const { canceled, filePaths } = await dialog.showOpenDialog({ title: displayText, defaultPath, filters, properties });
            return canceled ? undefined : filePaths[0];
        });
    };

    /**
     * Show the native save dialog, for desktop mode only.
     *
     * @param purpose the user can go on editing while the dialog is open. If they save the same thing again, the
     *                answer belongs to the newer contents, and the earlier request counts as cancelled.
     *
     * @returns the full path of the file to write, or `undefined` if the user cancelled
     */
    selectFileToSave = async (options: Electron.SaveDialogOptions, purpose?: string): Promise<string | undefined> => {
        return this.showDialog(async () => {
            const defaultPath = await getDialogPath(options.defaultPath ?? "");
            // on Linux the dialog does not ask by itself before it returns the name of an existing file
            const { canceled, filePath } = await dialog.showSaveDialog({ properties: ["showOverwriteConfirmation"], ...options, defaultPath });
            return canceled ? undefined : filePath;
        }, purpose);
    };

    /**
     * Ask a web client to type a path on the server.
     *
     * @returns the text, or `undefined` if there was no answer
     */
    promptForFileName = async (): Promise<string | undefined> => {
        // only one prompt is shown in a window, so an earlier one will not be answered any more
        this.answerPrompt(undefined);
        const answer = new Promise<string | undefined>(resolve => {
            this._answerPrompt = resolve;
        });
        this._windowAgent.showInputBox({
            command: "input-file-path",
            humanReadableMessages: ["Type the file absolute path"],
            buttons: [{ text: "OK" }, { text: "Cancel" }],
            defaultInputText: "",
            questionId: ++this._questionId,
        });
        return answer;
    };

    /**
     * The answer of the web client. Without a file name the request counts as cancelled.
     *
     * @param questionId the answer to an older question can arrive after the next one was asked
     */
    answerPrompt = (fileName: string | undefined, questionId: number = this._questionId) => {
        if (questionId !== this._questionId) {
            return;
        }
        const answer = this._answerPrompt;
        this._answerPrompt = undefined;
        answer?.(fileName || undefined);
    };

    /** A window has only one open dialog. */
    private showDialog = async (askUser: () => Promise<string | undefined>, purpose?: string): Promise<string | undefined> => {
        const request = Symbol();
        if (this._openDialog === undefined) {
            this._openDialog = { purpose, answer: this.waitForAnswer(askUser), lastRequest: request };
        } else if (purpose === undefined || purpose !== this._openDialog.purpose) {
            Log.warn("Another file dialog of this window is still open");
            return undefined;
        }
        const openDialog = this._openDialog;
        openDialog.lastRequest = request;
        const fileName = await openDialog.answer;
        return openDialog.lastRequest === request ? fileName : undefined;
    };

    private waitForAnswer = async (askUser: () => Promise<string | undefined>): Promise<string | undefined> => {
        try {
            // an empty name also means that the user cancelled
            const fileName = await askUser() || undefined;
            if (fileName !== undefined) {
                rememberDialogFolder(fileName);
            }
            return fileName;
        } catch (e) {
            Log.error(e);
            return undefined;
        } finally {
            this._openDialog = undefined;
        }
    };

    // --------------------------- read ----------------------------

    /**
     * Read a file, or return the in-memory content of a new unsaved file.
     *
     * | # | fileName      | fileContent | manualOpen | action                                |
     * |---|---------------|-------------|------------|---------------------------------------|
     * | 1 | ignored       | ignored     | true       | prompt user to pick a file, then open |
     * | 2 | absolute path | ignored     | false      | open specified file                   |
     * | 3 | ""            | any string  | false      | return the file name and content      |
     *
     * @returns `undefined` if the user cancelled, or if the file cannot be read. The window then shows the reason.
     */
    openFile = async (fileName: string, fileContent: string, manualOpen: boolean, fileType: type_fileType): Promise<type_openedFile | undefined> => {
        if (manualOpen) {
            const selectedFileName = await this.selectFileToOpen(fileType);
            if (selectedFileName === undefined) return undefined;
            fileName = selectedFileName;
        }

        if (fileName === "") {
            return { fileName, fileContent, writable: false, encoding: "utf-8" };
        }

        if (!path.isAbsolute(fileName)) {
            this._windowAgent.showError([`${fileType === "text" ? "Text file" : "File"} path must be absolute: ${fileName}`]);
            return undefined;
        }

        const refusal = getFileRefusal(fileName, "read");
        if (refusal !== undefined) {
            this._windowAgent.showError([refusal]);
            return undefined;
        }

        try {
            await fs.promises.access(fileName, fs.constants.R_OK);
        } catch (e) {
            this._windowAgent.showError([`Error opening file ${fileName}`], [`${e}`]);
            return undefined;
        }

        try {
            const { size } = await fs.promises.stat(fileName);
            if (size >= fileSizeLimit) {
                this._windowAgent.showError([`This file is too large (${Math.round(size / 1024 / 1024)} MB) to open. Please select a smaller file.`]);
                return undefined;
            }
            const writable = await fs.promises.access(fileName, fs.constants.W_OK).then(() => true, () => false);
            const bytes = await fs.promises.readFile(fileName);
            const encoding = fileType === "text" && !isUtf8(bytes) ? "latin1" : "utf-8";
            return { fileName, fileContent: bytes.toString(encoding), writable, encoding };
        } catch (e) {
            this._windowAgent.showError([`Failed to read file ${fileName}`], [`${e}`]);
            return undefined;
        }
    };

    // ----------------------- open displays -----------------------

    /**
     * Open one or more displays, each in a new window: a BrowserWindow in desktop mode, a tab in web mode.
     *
     * There are 4 cases:
     *
     *  (1) `tdl` is defined: open a window with these contents
     *
     *  (2) `tdlFileNames` is undefined: the user selects a file, see selectFileToOpen(). The profile decides
     *      about its mode and its permission.
     *
     *  (3) `tdlFileNames` is empty: open a blank display in editing mode
     *
     *  (4) `tdlFileNames` has names: open these files. They may be .tdl, .db, .bob, .edl, .stp, .plt and .template files
     *
     * @param data see ipcOpenTdlFileSchema. The file names are absolute or relative, `currentTdlFolder` is the first
     *             folder where a relative one is searched. `macros` come before the macros in the TDL. `windowId` is
     *             the window that asked for the displays.
     */
    openDisplays = async (data: IpcMainWinToMainProc["open-tdl-file"], selectedProfile: Profile): Promise<void> => {
        let { tdl, tdlFileNames, windowId, mode, editable, macros, currentTdlFolder } = data;
        const windowAgentsManager = this._windowAgent.getWindowAgentsManager();

        if (tdl !== undefined) {
            // (1)
            const tdlFileName = tdlFileNames === undefined ? "" : tdlFileNames[0];
            windowAgentsManager.createDisplayWindow({
                tdl: tdl,
                mode: mode,
                editable: editable,
                tdlFileName: tdlFileName,
                baseFolder: currentTdlFolder,
                macros: macros,
                hide: false,
                windowId: windowId,
            });
        } else if (tdlFileNames === undefined) {
            // (2)
            const tdlFileName = await this.selectFileToOpen("tdl");
            if (tdlFileName === undefined) {
                Log.debug("No TDL file selected.");
                return;
            }

            editable = selectedProfile.getManuallyOpenedTdlEditable();
            mode = selectedProfile.getManuallyOpenedTdlMode();
            if (mode === "editing") {
                editable = true;
            }

            windowAgentsManager.createDisplayWindows([tdlFileName], mode, editable, macros, currentTdlFolder, windowId);
        } else if (tdlFileNames.length === 0) {
            // (3)
            windowAgentsManager.createBlankDisplayWindow(windowId);
        } else {
            // (4)
            windowAgentsManager.createDisplayWindows(tdlFileNames, mode, editable, macros, currentTdlFolder, windowId);
        }
    };
}
