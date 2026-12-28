import { type_tdl } from "../../../common/GlobalVariables";
import { Log } from "../../../common/Log";
import { g_widgets1 } from "../../global/GlobalVariables";
import { rendererWindowState } from "./WindowState";
import { Root } from "../../helperWidgets/Root/Root";
import { decodeTextFile, TextEditor } from "../../widgets/TextEditor/TextEditor";
import { DataViewer } from "../../widgets/DataViewer/DataViewer";
import { DisplayWindowClient } from "./DisplayWindowClient";
import { appendUtilityWidgetTdl } from "./appendUtilityWidgetTdl";
import { Mouse } from "../../keyboard_mouse/Mouse";
import { PvTable } from "../../widgets/PvTable/PvTable";
import { SeqGraph } from "../../widgets/SeqGraph/SeqGraph";
import { lazyDomToImage } from "../../lazy/lazyLibraries";
import { isDataUri, isRemotePath } from "../../../common/GlobalMethods";
import { getLeafName, isAbsoluteFilePath, joinFilePath } from "../../../common/filePath";
import { EpicsDate } from "../../../common/EpicsDate";
import { Macros } from "../../../common/Macros";
import type { type_utilityWindowType } from "../../../common/types/type_utilityWindow";
import type { type_macros_tdl } from "../../../common/types/type_widget_tdl";
import type { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { needsNewFileName, replaceForeignDisplayExtension } from "../../../common/types/type_Files";

/** What a link to another display passes on to it. */
type type_linkOptions = { macros?: type_macros_tdl; currentTdlFolder?: string; editable?: boolean };

/** Opens, saves and restores the display of one window, and reads and writes files on the user's computer in web mode. */
export class DisplayWindowFile {
    private readonly _displayWindowClient: DisplayWindowClient;
    // what to do when the file of this request is written
    private _afterSaving: { saveId: number; proceed: () => void } | undefined = undefined;
    // how many displays the main process has sent to this window
    private _numDisplays = 0;
    private _isPageClosing = false;
    // in web mode, the file that the user has chosen last for each Text Editor
    private readonly _latestTextFiles = new WeakMap<TextEditor, Blob>();
    // the last editor with each key in this display, also if it was deleted: undo brings it back with its text
    private readonly _textEditors = new Map<string, TextEditor>();

    constructor(displayWindowClient: DisplayWindowClient) {
        this._displayWindowClient = displayWindowClient;
    }

    // --------------------------- show a tdl ---------------------------

    /**
     * After the renderer window is created, the main process immediately sends the tdl file to
     * this window for rendering. Or, when the window reloads, the tdl is re-sent from main process. <br>
     *
     * (1) if it is a utility window which has a fixed format, append the utility widget to the tdl, the original tdl should be a blank Canvas <br>
     *
     * (2) create the Root object for this display window, g_widgets1 is also created with all widgets defined in the tdl <br>
     *
     * (3) render the page with Root._Element, with initialMode mode (g_widgets1._rendererWindowState's initial value)
     *     but the channels are not created yet <br>
     *
     * (4) set the initial mode and connect this display's channels if operating.
     *     Creating the new Root already released the previous display's resources. <br>
     *
     * (5) clear the history, the title depends on it <br>
     *
     * (6) set window title. If the "window name" is empty, switch to "file name"<br>
     *
     * (7) the new TDL is the first entry of the history
     */
    updateTdl = (
        newTdl: type_tdl,
        tdlFileName: string,
        initialModeStr: "editing" | "operating",
        editable: boolean,
        externalMacros: type_macros_tdl,
        utilityType?: type_utilityWindowType,
        utilityOptions?: Record<string, any>
    ) => {
        const displayWindowClient = this.getDisplayWindowClient();
        this._numDisplays++;
        this._afterSaving = undefined;
        this._textEditors.clear();
        displayWindowClient.setTdlFileName(tdlFileName);
        // (1)
        let initialMode: rendererWindowState.editing | rendererWindowState.operating =
            initialModeStr === "editing" ? rendererWindowState.editing : rendererWindowState.operating;
        if (utilityType !== undefined && utilityOptions !== undefined) {
            // the widget is already there if the settings of this window were saved
            if (Object.keys(newTdl).length === 1) {
                appendUtilityWidgetTdl(newTdl, utilityType, utilityOptions);
            }
            initialMode = rendererWindowState.operating;
        }
        // (2)
        const rootElement = new Root(newTdl, displayWindowClient, initialMode, editable, new Macros(externalMacros));
        // (3)
        displayWindowClient.getRoot().render(rootElement.getElement());
        // (4)
        rootElement.getWindowModeController().setMode(initialMode, true, false);
        // (5)
        displayWindowClient.getActionHistory().clearHistory();
        // (6)
        const windowName = rootElement.getWidgetsManager().getCanvasWidget().getWindowName();
        displayWindowClient.setWindowTitleType(windowName.trim() === "" ? "file-name" : "window-name");
        displayWindowClient.updateWindowTitle();
        // (7)
        displayWindowClient.getActionHistory().registerAction(true);
        Log.info("Data structure for new tdl created. Number of widgets:", Object.keys(newTdl).length)
    };

    /**
     * Make undo steps of the edits that have not reached the history yet: program code and the title of a Data Viewer
     * while their field has the focus, and a resize of the window that has just ended. Call it before anything that
     * depends on the history.
     */
    registerPendingEdits = () => {
        SeqGraph.registerAllSeqContents();
        g_widgets1.getCanvasWidget().registerResize();
        for (const widget of g_widgets1.getWidgets2().values()) {
            if (widget instanceof DataViewer) {
                widget.getPlot().registerTitle();
            }
        }
    };

    /**
     * Close the page in web mode. The user has already decided what to do with the changes in this window, so the web
     * browser must not ask again.
     */
    closePage = () => {
        this._isPageClosing = true;
        window.close();
        // it does not close a page that the user has opened himself
        setTimeout(() => { this._isPageClosing = false; }, 1000);
    };

    getModifiedTextEditors = (): TextEditor[] => {
        return [...g_widgets1.getWidgets2().values()].filter((widget): widget is TextEditor => widget instanceof TextEditor && widget.getModified());
    };

    /**
     * Whether the operator has changed a PV Table while the display runs: its rows, its columns or its value snapshot. They
     * are saved with the display, but have no undo step until it is edited again. Check marks alone do not count, they only
     * choose what is restored.
     */
    private hasChangedTables = (): boolean => {
        const displayWindowClient = this.getDisplayWindowClient();
        if (displayWindowClient.getIsUtilityWindow() || !g_widgets1.getRoot().getEditable()) {
            return false;
        }
        return [...g_widgets1.getWidgetsForSave()].some(([widgetKey, widget]) => widget instanceof PvTable
            && displayWindowClient.getActionHistory().isWidgetChanged(widgetKey, widget.getTdlCopy(false), "channelSelects"));
    };

    /** Whether the user has changed something in the display that is not in its file. */
    hasDisplayChanges = (): boolean => {
        return this.getDisplayWindowClient().getActionHistory().getModified() || this.hasChangedTables();
    };

    /** The title of a running display does not say that a table was changed, so the question about the changes does. */
    explainDisplayChanges = (): string[] => {
        return this.getDisplayWindowClient().getActionHistory().getModified() ? [] : ["A PV Table was changed while the display was running."];
    };

    /** Whether something is lost when the page goes away: a change of the display, or of the text in a Text Editor. */
    hasUnsavedChanges = (): boolean => {
        if (g_widgets1 === undefined || this._isPageClosing) {
            return false;
        }
        if (this.getModifiedTextEditors().length > 0) {
            return true;
        }
        if (!this.canHaveChanges()) {
            return false;
        }
        try {
            this.registerPendingEdits();
        } catch (e) {
            // nor can they be saved, so the user should know
            Log.error(e);
            return true;
        }
        return this.hasDisplayChanges();
    };

    /**
     * Some tools can be changed and saved like a display, for example the program of a Seq Graph. The data of a Data
     * Viewer is asked for only when its window is closed.
     */
    private canHaveChanges = (): boolean => {
        return !this.getDisplayWindowClient().getIsUtilityWindow()
            || (g_widgets1.getRoot().getEditable() && ![...g_widgets1.getWidgets2().values()].some(widget => widget instanceof DataViewer));
    };

    undo = () => {
        if (g_widgets1.isEditing()) {
            this.registerPendingEdits();
            this.restoreTdl(this.getDisplayWindowClient().getActionHistory().popTdl());
        }
    };

    redo = () => {
        if (g_widgets1.isEditing()) {
            this.registerPendingEdits();
            this.restoreTdl(this.getDisplayWindowClient().getActionHistory().unpopTdl());
        }
    };

    /**
     * Show another entry of the history in editing mode
     *
     * @param tdl undefined at the end of the history
     */
    private restoreTdl = (tdl: type_tdl | undefined) => {
        if (tdl === undefined) {
            return;
        }
        const displayWindowClient = this.getDisplayWindowClient();
        const root = g_widgets1.getRoot();
        const previousWidgets = g_widgets1.getWidgets2();
        for (const widget of previousWidgets.values()) {
            if (widget instanceof TextEditor) {
                this.keepTextEditor(widget);
            }
        }
        const rootElement = new Root(tdl, displayWindowClient, rendererWindowState.editing, root.getEditable(), root.getExternalMacros());
        for (const [widgetKey, widget] of g_widgets1.getWidgets2()) {
            const previousEditor = this._textEditors.get(widgetKey);
            if (widget instanceof TextEditor && previousEditor !== undefined) {
                widget.takeOverText(previousEditor);
            }
            const previousTable = previousWidgets.get(widgetKey);
            if (widget instanceof PvTable && previousTable instanceof PvTable) {
                widget.getRows().takeOverValueNames(previousTable.getRows());
            }
        }
        displayWindowClient.getRoot().render(rootElement.getElement());
        // the window is resized to fit the Canvas size
        rootElement.getWindowModeController().setMode(rendererWindowState.editing, true, false);
        // the window name and the modified mark may have changed
        displayWindowClient.updateWindowTitle();
    };

    /** The history does not have the text of an editor, so undo and redo take it from the last editor with the same key. */
    keepTextEditor = (textEditor: TextEditor) => {
        this._textEditors.set(textEditor.getWidgetKey(), textEditor);
    };

    // ------------------- generate and save the tdl -------------------

    /**
     * Generate JSON object for this display window. <br>
     * 2 special widgets, GroupSelection2 and MouseSelectionRegion, are not included. <br>
     *
     * @param previousTdl The display before an edit that is complete now, the Groups follow this edit.
     * @returns {Record<string, any>} JSON object that represent this display.
     * @throws {Error<string>} when there is an error
     */
    generateTdl = (previousTdl?: type_tdl): Record<string, any> => {
        let result: Record<string, any> = {};
        try {
            if (previousTdl !== undefined) {
                g_widgets1.refreshGroups(previousTdl);
            }
            g_widgets1.refreshRepeaters();
            // a widget that is still being drawn can be cancelled
            const unfinishedKey = g_widgets1.getWidgetCreator().getMouseCreator().getUnfinishedWidgetKey();
            for (const [widgetKey, widget] of g_widgets1.getWidgetsForSave()) {
                if (widgetKey !== unfinishedKey) {
                    result[widgetKey] = widget.getTdlCopy(false);
                }
            }
        } catch (e) {
            Log.error(e);
            const errMsg = "Failed to generate tdl JSON object for this display.";
            throw new Error(errMsg);
        }
        return result;
    };

    showTdlFileContents = () => {
        const tdl = this.generateTdl();
        const externalMacros = g_widgets1.getRoot().getExternalMacros().getArr();
        const tdlFileName = this.getDisplayWindowClient().getTdlFileName();
        this.getDisplayWindowClient().getIpcManager().sendFromRendererProcess("create-utility-display-window",
            {
                utilityType: "TdlViewer",
                utilityOptions: {
                    tdl: tdl,
                    externalMacros: externalMacros,
                    tdlFileName: tdlFileName,
                    // a display without a file can have one, too
                    tdlFolder: this.getDisplayWindowClient().getTdlFolder(),
                },
                windowId: this.getDisplayWindowClient().getWindowId(),
            }
        );
    };

    /**
     * Save tdl file at the current display window state. <br>
     *
     * @param {string} tdlFileName The file name that will be saved.
     *                             An empty file name "" means it is saved as. In this case, a prompt will pop up.
     * @param overwrite the user knows that this erases what somebody else has written to the file
     * @returns the number of this request, `undefined` if nothing was sent to the main process
     */
    saveTdl = async (tdlFileName0: string, overwrite: boolean = false): Promise<number | undefined> => {
        let tdlFileName: string | undefined = tdlFileName0;
        const displayNumber = this._numDisplays;
        if (this.getDisplayWindowClient().getMainProcessMode() === "web") {
            // a converted .bob, .plt, .edl or .stp display must not replace the original file
            if (needsNewFileName(tdlFileName)) {
                // user input file name
                const prompt = this.getDisplayWindowClient().getPrompt();
                tdlFileName = (await prompt.showInputBox({
                    text: "Input full path for the file",
                    // the server cannot write to a web address
                    defaultContent: isRemotePath(tdlFileName) ? "" : replaceForeignDisplayExtension(tdlFileName),
                }))?.trim();
                // canceled
                if (tdlFileName === undefined) {
                    return undefined;
                }
            }
        }
        if (this.isDragging()) {
            await this.waitForEndOfDrag();
        }
        if (displayNumber !== this._numDisplays) {
            Log.info(`Another display came into this window before the previous one was saved to ${tdlFileName}.`);
            return undefined;
        }
        const ipcManager = this.getDisplayWindowClient().getIpcManager();
        try {
            // otherwise the display would become "modified" when they are registered after it is saved
            this.registerPendingEdits();
            // A resize of the window while the display runs changes the size of the display without an undo step. The
            // history must have what the file gets, otherwise an undo shows another size as the saved one. While it runs
            // there is no undo, and a cancelled "Save As" must not make it look modified.
            if (g_widgets1.isEditing()) {
                this.getDisplayWindowClient().getActionHistory().registerAction();
            }
            const tdl = this.generateTdl() as type_tdl;
            const saveId = this.getDisplayWindowClient().getActionHistory().startSaving(tdl);
            const isSent = ipcManager.sendFromRendererProcess("save-tdl-file",
                {
                    windowId: this.getDisplayWindowClient().getWindowId(),
                    tdl: tdl,
                    tdlFileName1: tdlFileName,
                    saveId: saveId,
                    overwrite: overwrite,
                    updateId: ipcManager.getNewTdlUpdateId(),
                }
            );
            if (isSent === false) {
                this.getDisplayWindowClient().getActionHistory().cancelSaving(saveId);
                ipcManager.showError(["Failed to save the display."], ["This window has no connection with TDM main service."]);
                return undefined;
            }
            return saveId;
        } catch (e) {
            Log.error(e);
            ipcManager.showError(["Failed to save the display."], [`${e}`]);
            return undefined;
        }
    };

    /**
     * The display follows the mouse while a widget is resized or drawn, or while a value is dragged in the sidebar, but
     * only the end of it makes an undo step. What is saved before that belongs to no undo step, so the display would
     * look unchanged although its file is different.
     */
    private isDragging = (): boolean => {
        const windowState = g_widgets1.getRoot().getWindowState();
        return Mouse.isLeftButtonDown()
            || windowState.getStateStr().startsWith("resizingWidget")
            // a line is drawn with several clicks
            || g_widgets1.getWidgetCreator().getMouseCreator().isDrawing();
    };

    private waitForEndOfDrag = async () => {
        while (this.isDragging()) {
            await new Promise(resolve => setTimeout(resolve, 50));
        }
    };

    /**
     * The main process has not written the file of a save request, because this would erase what somebody else has
     * written to it in the meantime.
     */
    askBeforeOverwriting = ({ tdlFileName, messages, saveId }: IpcMainProcToDispWin["ask-before-overwriting"]) => {
        const displayNumber = this._numDisplays;
        if (saveId !== undefined) {
            this.getDisplayWindowClient().getActionHistory().cancelSaving(saveId);
        }
        const saveAgain = async (fileName: string, overwrite: boolean) => {
            if (displayNumber !== this._numDisplays) {
                // the question belongs to the previous display
                return;
            }
            const proceed = this._afterSaving?.saveId === saveId ? this._afterSaving?.proceed : undefined;
            const newSaveId = await this.saveTdl(fileName, overwrite);
            if (proceed !== undefined && newSaveId !== undefined) {
                this._afterSaving = { saveId: newSaveId, proceed };
            }
        };
        this.showOverwriteQuestion(messages, {
            overwrite: () => saveAgain(tdlFileName, true),
            saveAs: () => saveAgain("", false),
            cancel: () => {
                if (saveId !== undefined) {
                    this.handleNotSaved(saveId);
                }
            },
        });
    };

    showOverwriteQuestion = (messages: string[], answers: { overwrite: () => void, saveAs: () => void, cancel: () => void }) => {
        this.getDisplayWindowClient().getPrompt().createElement("dialog-message-box", {
            messageType: "warning",
            humanReadableMessages: messages,
            rawMessages: [],
            onDismiss: answers.cancel,
            buttons: [
                { text: "Overwrite", handleClick: answers.overwrite },
                { text: "Save As", handleClick: answers.saveAs },
                { text: "Cancel", handleClick: answers.cancel },
            ],
        });
    };

    /** The file of this request is not written, so what was waiting for it is given up. */
    handleNotSaved = (saveId: number) => {
        if (this._afterSaving?.saveId === saveId) {
            this._afterSaving = undefined;
        }
    };

    /** The main process has written the file of this request. */
    handleSaved = (saveId: number) => {
        if (this._afterSaving?.saveId === saveId) {
            const { proceed } = this._afterSaving;
            this._afterSaving = undefined;
            proceed();
        }
    };

    /**
     * Do something that replaces the display in this window. If it has changes that are not in the file, the user is
     * asked first, as when the window is closed.
     *
     * After "Save" it goes on when the file is written, and not at all if the file cannot be written or if the user
     * cancels the file dialog. The text of a Text Editor is not a part of the display, it can only be saved in the editor.
     *
     * @param question for example "Save changes to this display before opening another one?"
     */
    askBeforeReplacing = (question: string, proceed: () => void) => {
        if (this.getModifiedTextEditors().length === 0) {
            this.askBeforeReplacingDisplay(question, proceed);
            return;
        }
        this.askBeforeLosingText(() => this.askBeforeReplacingDisplay(question, proceed));
    };

    private askBeforeLosingText = (proceed: () => void) => {
        this.getDisplayWindowClient().getPrompt().createElement("dialog-message-box", {
            messageType: "warning",
            humanReadableMessages: ["This window has unsaved changes."],
            rawMessages: [],
            buttons: [
                { text: "Don't Save", handleClick: proceed },
                { text: "Cancel", handleClick: () => { } },
            ],
        });
    };

    private askBeforeReplacingDisplay = (question: string, proceed: () => void) => {
        const displayWindowClient = this.getDisplayWindowClient();
        this._afterSaving = undefined;
        this.registerPendingEdits();
        if (!this.canHaveChanges() || !this.hasDisplayChanges()) {
            proceed();
            return;
        }

        const saveAndProceed = async () => {
            const saveId = await this.saveTdl(displayWindowClient.getTdlFileName());
            if (saveId !== undefined) {
                // the user may edit the display while the file dialog is open, these changes are not in the file
                this._afterSaving = { saveId, proceed: () => this.askBeforeReplacingDisplay(question, proceed) };
            }
        };
        displayWindowClient.getPrompt().createElement("dialog-message-box", {
            messageType: "warning",
            humanReadableMessages: [question, ...this.explainDisplayChanges()],
            rawMessages: [],
            buttons: [
                { text: "Save", handleClick: saveAndProceed },
                { text: "Don't Save", handleClick: proceed },
                { text: "Cancel", handleClick: () => { } },
            ],
        });
    };

    // ---------------------- open another display ----------------------

    /**
     * Pop up file selector.
     */
    manualOpenTdl = (status: rendererWindowState) => {
        const statusStr = rendererWindowState[status];
        this.getDisplayWindowClient().getIpcManager().sendFromRendererProcess("open-tdl-file",
            {
                mode: statusStr as "operating" | "editing", // seems like it is discarded
                editable: false, // seems like it is discarded
                macros: [],
                windowId: this.getDisplayWindowClient().getWindowId(),
            });
    };

    /**
     * Show another display in this window instead of the present one, in desktop and web mode. It stays as it is if
     * the file cannot be read.
     *
     * @param tdlFileName absolute, or relative to `options.currentTdlFolder`
     */
    openTdlFileInThisWindow = (tdlFileName: string, options: type_linkOptions) => {
        this.askBeforeReplacing("Save changes to this display before opening another one?", () => {
            this.getDisplayWindowClient().getIpcManager().sendFromRendererProcess("open-tdl-file", {
                tdlFileNames: [tdlFileName],
                mode: "operating",
                editable: options.editable ?? true,
                macros: options.macros ?? [],
                currentTdlFolder: options.currentTdlFolder,
                windowId: this.getDisplayWindowClient().getWindowId(),
                inSameWindow: true,
            });
        });
    }

    /**
     * Open file on server in web mode
     * 
     * @param fileName TDL file path on the server.
     *                 If `undefined`, prompt the user to type a server-side file path.
     *                 The path must be absolute, or relative to `options.currentTdlFolder`
     * @param options What an action button passes on to the new display
     */
    openServerTdlFileInWebMode = async (fileName?: string, options: type_linkOptions = {}) => {
        if (this.getDisplayWindowClient().getMainProcessMode() !== "web") {
            return;
        }

        // user needs to input a name
        const openedByHand = fileName === undefined;
        if (fileName === undefined) {
            const prompt = this.getDisplayWindowClient().getPrompt();
            const result = await prompt.showInputBox({
                text: "Input file name on server",
                defaultContent: "",
            });
            if (result === undefined) {
                // user canceled
                return;
            } else {
                fileName = result;
            }
        }

        this.getDisplayWindowClient().getIpcManager().sendFromRendererProcess("open-tdl-file", {
            tdlFileNames: [fileName],
            mode: g_widgets1.isEditing() ? "editing" : "operating",
            editable: options.editable ?? true,
            // external macros: user-provided and parent display macros
            macros: options.macros ?? [],
            currentTdlFolder: options.currentTdlFolder,
            windowId: this.getDisplayWindowClient().getWindowId(),
            openedByHand: openedByHand,
        })
    }

    /**
     * In web mode, open a local file in web browser. 
     * 
     * @param fileBlob Optional local file blob.
     *                 If provided, read this blob directly instead of opening the browser's
     *                 file picker. This is used by drag-and-drop in web mode.
     */
    openLocalTdlFileInWebMode = async (fileBlob: Blob | undefined = undefined) => {
        if (this.getDisplayWindowClient().getMainProcessMode() !== "web") {
            return;
        }

        if (fileBlob === undefined) {
            fileBlob = await this.readLocalTdlFile();
        }
        if (fileBlob === undefined) {
            return;
        }

        const ipcManager = this.getDisplayWindowClient().getIpcManager();
        try {
            const tdl = JSON.parse(await fileBlob.text());
            if (typeof tdl?.Canvas !== "object" || tdl.Canvas === null) {
                throw new Error("It is not a display file.");
            }
            ipcManager.sendFromRendererProcess("open-tdl-file", {
                tdl: tdl,
                // tdl file name is empty, otherwise it will be a file on server
                tdlFileNames: [""],
                mode: g_widgets1.isEditing() ? "editing" : "operating",
                editable: true,
                macros: [],
                currentTdlFolder: undefined,
                windowId: this.getDisplayWindowClient().getWindowId(),
                openedByHand: true,
            });
        } catch (e) {
            Log.error("Failed to open local file", e);
            ipcManager.showError(["Failed to open file."], [`${e}`]);
        }
    }

    /**
     * Let the user select a TDL file in the web browser
     *
     * @returns undefined if the user canceled it or if it failed
     */
    private readLocalTdlFile = async (): Promise<File | undefined> => {
        if ((window as any).showOpenFilePicker === undefined) {
            // safari and firefox
            return this.selectLocalFile(".tdl,.json,.txt");
        }
        try {
            const [handle] = await (window as any).showOpenFilePicker({
                multiple: false,
                types: [
                    {
                        description: "TDM files",
                        accept: {
                            "application/json": [".tdl", ".json"],
                            "text/plain": [".txt"],
                        },
                    },
                ],
            });

            return await handle.getFile();
        } catch (e) {
            // the user canceled it
            if (`${e}`.includes("AbortError")) {
                return undefined;
            }
            Log.error("Failed to select a local file", e);
            this.getDisplayWindowClient().getIpcManager().showError(["Failed to open file."], [`${e}`]);
            return undefined;
        }
    }

    // --------- files on the computer of the user in web mode ---------

    /**
     * Let the user select a file with a hidden input element, which works in all web browsers
     *
     * @param accept file name extensions, for example ".tdl,.json"
     */
    private selectLocalFile = (accept: string = ""): Promise<File | undefined> => {
        return new Promise(resolve => {
            const inputElement = document.createElement("input");
            inputElement.type = "file";
            inputElement.accept = accept;
            inputElement.style.display = "none";
            const finish = () => {
                inputElement.remove();
                resolve(inputElement.files?.[0]);
            };
            inputElement.addEventListener("change", finish);
            inputElement.addEventListener("cancel", finish);
            document.body.appendChild(inputElement);
            inputElement.click();
        });
    }

    /**
     * Show a file of the user's computer in the TextEditor widget
     *
     * @param fileName undefined to let the user select a file, otherwise the name of the dropped file
     * @param fileBlob contents of the dropped file
     */
    openTextFileInTextEditorInWebMode = async (widget: TextEditor, fileName?: string, fileBlob?: Blob) => {
        if (fileName === undefined) {
            const file = await this.selectLocalFile();
            fileName = file?.name;
            fileBlob = file;
        }
        if (fileName === undefined || fileBlob === undefined) {
            return;
        }
        Log.debug("TextEditor reads file", fileName);
        this._latestTextFiles.set(widget, fileBlob);
        try {
            const bytes = new Uint8Array(await fileBlob.arrayBuffer());
            if (this._latestTextFiles.get(widget) !== fileBlob) {
                // the user has chosen another file while this one was being read
                return;
            }
            const file = { fileName, ...decodeTextFile(bytes), readable: true, writable: true };
            if (widget.getModified()) {
                this.askBeforeLosingText(() => widget.updateFileContents(file));
            } else {
                widget.updateFileContents(file);
            }
        } catch (e) {
            Log.error("Failed to read local file", fileName, e);
            this.getDisplayWindowClient().getIpcManager().showError([`Failed to open file ${fileName}`], [`${e}`]);
        }
    }

    /**
     * Download the current display window state as a TDL file in web mode. <br>
     *
     * @param {string} tdlFileName The suggested file name for the downloaded TDL file.
     */
    downloadTdl = (tdlFileName: string) => {
        if (this.getDisplayWindowClient().getMainProcessMode() === "web") {
            // save tdl to local computer
            try {
                const tdl = this.generateTdl();
                const blob = new Blob([JSON.stringify(tdl, null, 4)], { type: 'text/json' });
                this.downloadData(blob, replaceForeignDisplayExtension(tdlFileName));
            } catch (e) {
                Log.error(e);
                this.getDisplayWindowClient().getIpcManager().showError(["Failed to save data or file."], [`${e}`]);
            }
        } else {
            Log.error("Download TDL is only available in web mode");
        }
    }

    downloadScreenshot = async () => {
        if (this.getDisplayWindowClient().getMainProcessMode() !== "web") {
            return;
        }
        try {
            const blob = await lazyDomToImage().toBlob(document.body);
            if (blob !== null) {
                const dateNowStr = EpicsDate.fromNow().toString();
                const suggestedName = `TDM-screenshot-${dateNowStr}.png`;
                const description = 'Screenshot Image';
                const applicationKey = "application/image";
                const applicationValue = [".png"];
                this.downloadData(blob, suggestedName, description, applicationKey, applicationValue);
            }
        } catch (err) {
            Log.error('Error capturing screenshot:', err);
        }
    }

    /**
     * Save data on the computer of the user in web mode
     *
     * @returns true if the data was written, false if it failed, if the user canceled it or if the result is not known
     */
    downloadData = async (blob: Blob, suggestedName: string, description: string = "", applicationKey: string = "application/json", applicationValue: string[] = [".tdl", ".json"]): Promise<boolean> => {
        if (this.getDisplayWindowClient().getMainProcessMode() !== "web") {
            return false;
        }
        // the name may have the folder on the server
        suggestedName = getLeafName(suggestedName);
        try {
            const accept: Record<string, any> = {};
            accept[applicationKey] = applicationValue;

            // showSaveFilePicker is not recognized by window object
            if ((window as any).showSaveFilePicker !== undefined) {
                const fileHandle = await (window as any).showSaveFilePicker({
                    suggestedName: suggestedName, // Default file name
                    types: [
                        {
                            description: description,
                            accept: accept,
                        },
                    ],
                });
                const writable = await fileHandle.createWritable();
                await writable.write(blob);
                await writable.close();
            } else {
                // safari, firefox, or opera does not support the showSaveFilePicker API
                Log.debug("there is no showSaveFilePicker API, directly download the tdl file");
                const downloadLink = document.createElement('a');
                const url = URL.createObjectURL(blob);
                downloadLink.href = url;
                downloadLink.download = suggestedName || 'Untitled.tdl';
                document.body.appendChild(downloadLink);
                downloadLink.click();
                document.body.removeChild(downloadLink);
                // the browser reads the data after this function returned
                setTimeout(() => URL.revokeObjectURL(url), 60000);
                this.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox({
                    info: {
                        messageType: "info",
                        humanReadableMessages: ["The download was started, please check your download folder."],
                        rawMessages: [],
                    },
                });
                // the browser does not tell the page whether the user has cancelled or blocked it
                return false;
            }
            return true;
        } catch (e) {
            // "AbortError" is not an error, we just canceled it
            if (`${e}`.includes("AbortError")) {
                return false;
            }
            Log.error("Error on saving data file", e);
            this.getDisplayWindowClient().getIpcManager().showError(["Failed to save data or file."], [`${e}`]);
            return false;
        }
    }

    // ---------------------------- getters ----------------------------

    /**
     * Resolve a path name for, mostly images
     * 
     * a path may be 
     *  - a relative path
     *  - an absolute path
     *  - a http/https path
     *  - a data uri, data:xxx
     *
     * @param tdlFolder where a relative path starts, by default the folder of the display in this window
     */
    resolvePath = (pathName: string, tdlFolder: string = this.getDisplayWindowClient().getTdlFolder()): string => {
        if (isDataUri(pathName)) {
            return pathName;
        } else if (isRemotePath(pathName)) {
            return pathName;
        } else if (isAbsoluteFilePath(pathName)) {
            return pathName;
        } else {
            // relative path name, w.r.t. the tdl file. In web mode this is a file on the server.
            if (isAbsoluteFilePath(tdlFolder) || isRemotePath(tdlFolder)) {
                // if tdl file is located on hard drive or on a web server
                return joinFilePath(tdlFolder, pathName);
            } else {
                // good luck
                return pathName;
            }
        }
    }

    getDisplayWindowClient = () => {
        return this._displayWindowClient;
    };
}
