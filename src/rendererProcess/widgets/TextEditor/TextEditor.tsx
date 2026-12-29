import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { g_widgets1 } from "../../global/GlobalVariables";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { Canvas } from "../../helperWidgets/Canvas/Canvas";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { ElementRectangleButton } from "../../helperWidgets/SharedElements/RectangleButton";
import path from "path";
import type { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { fileDialogOptionsByType } from "../../../common/types/type_Files";
import { defaultTextEditorTdl, type_TextEditor_tdl } from "../../../common/types/type_widget_tdl";
import { lazyCodeMirror } from "../../lazy/lazyLibraries";

/**
 * CodeMirror ends every line with "\n". A file that has only "\r\n" gets them back when it is saved.
 */
const detectLineEnding = (text: string) => {
    const hasOther = /\r(?!\n)|(?:^|[^\r])\n/.test(text);
    return !hasOther && text.includes("\r\n") ? "\r\n" : "\n";
};

type type_openedText = Pick<IpcMainProcToDispWin["text-file-contents"], "fileName" | "fileContent" | "readable" | "writable" | "encoding">;

type type_savedText = {
    text: string,
    document: Text,
};

type type_saveRequest = type_savedText & {
    saveId: number,
    encoding: type_openedText["encoding"],
};

/**
 * Read a file of the user's computer in the same way as the main process reads its files: every byte of a text that is not
 * UTF-8 becomes one character, so that it can be saved without changing its other bytes.
 */
export const decodeTextFile = (bytes: Uint8Array): Pick<type_openedText, "fileContent" | "encoding"> => {
    try {
        return { fileContent: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), encoding: "utf-8" };
    } catch {
        // for a TextDecoder "latin1" is another encoding
        return { fileContent: Array.from(bytes, byte => String.fromCharCode(byte)).join(""), encoding: "latin1" };
    }
};

/**
 * TextEditor widget.
 *
 * Startup source of content:
 * - If `text.fileName` is non-empty, TextEditor loads file content from main process.
 * - If `text.fileName` is empty, TextEditor uses `text.fileContent` as initial content.
 *
 * During runtime, this widget:
 * - manages open/save/save-as IPC requests,
 * - tracks modified state for close confirmation,
 * - updates window title with file name and modified marker.
 *
 * The text lives in the CodeMirror editor, not in a React state: it can be large and it changes with every key.
 */
export class TextEditor extends BaseWidget {
    private setFileNameState: ((fileName: string) => void) | undefined = undefined;
    private setReadOnlyState: ((isReadOnly: boolean) => void) | undefined = undefined;

    private _fileName: string = "";
    /** A web page shows a file of the server, but it cannot save it. No text can be typed before the file is read. */
    private _isReadOnly: boolean;
    private _modified: boolean = false;

    private readonly _codeMirror = lazyCodeMirror();
    private readonly _language = new this._codeMirror.Compartment();
    private readonly _readOnly = new this._codeMirror.Compartment();
    private _editorView: EditorView | undefined = undefined;
    private _document: Text;
    /** CodeMirror documents are immutable. Keep the exact text as well, including its original line endings. */
    private _saved: type_savedText;
    private _lineEnding: string = "\n";
    private _encoding: type_openedText["encoding"] = "utf-8";
    /** The file with this name is not read yet, so the text here must not be written to it. */
    private _isWaitingForFile: boolean;
    /** The user was asked for the file that this editor will show. */
    private _isChoosingFile: boolean = false;
    private _lastSaveId: number = 0;
    /** The last save request for the present file */
    private _lastSave: type_saveRequest | undefined = undefined;
    /** The last request that asks for a file name. The user can go on typing and saving meanwhile. */
    private _lastSaveAs: type_saveRequest | undefined = undefined;

    constructor(widgetTdl: type_TextEditor_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._fileName = widgetTdl.text["fileName"];
        this._isWaitingForFile = this._fileName !== "";
        this._isReadOnly = this._isWaitingForFile;
        const text = this.getText()["fileContent"];
        this._lineEnding = detectLineEnding(text);
        this._document = this._codeMirror.EditorState.create({ doc: text }).doc;
        this._saved = { text, document: this._document };

        this.registerUtilityWindowResizeCallback((_event: UIEvent) => {
            g_widgets1.addToForceUpdateWidgets(this.getWidgetKey());
            g_flushWidgets();
        });
    }

    // ------------------------------- elements -------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={{ ...this.getStyle(), boxSizing: "border-box" }} widgetKey={this.getWidgetKey()}>
                <div
                    style={{
                        ...this.getElementBodyRawStyle(),
                        overflow: "hidden",
                    }}
                >
                    <this._ElementArea></this._ElementArea>
                </div>
            </ErrorBoundary>
        );
    };

    /** A new document gets its own undo history. A Save As only changes its language. */
    private createEditorState = (doc: string | Text, fileName = this.getFileName()) => {
        const codeMirror = this._codeMirror;
        return codeMirror.EditorState.create({
            doc,
            extensions: [
                codeMirror.textEditorHistory(),
                codeMirror.syntaxHighlighting(codeMirror.defaultHighlightStyle),
                this._language.of(this.getLanguageExtension(fileName)),
                this._readOnly.of(codeMirror.EditorState.readOnly.of(this._isReadOnly)),
                codeMirror.EditorView.updateListener.of(update => {
                    if (update.docChanged) this.handleEdit(update.state.doc);
                }),
                // The window opens a dropped file. The editor must not insert its text.
                codeMirror.EditorView.domEventHandlers({
                    drop: event => (event.dataTransfer?.files.length ?? 0) > 0,
                }),
                codeMirror.textEditorTheme,
            ],
        });
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const [fileName, setFileName] = React.useState(this.getFileName());
        this.setFileNameState = setFileName;
        const [isReadOnly, setIsReadOnly] = React.useState(this._isReadOnly);
        this.setReadOnlyState = setIsReadOnly;

        const editorContainerRef = React.useRef<HTMLDivElement>(null);
        const codeMirror = this._codeMirror;

        // request file content if the file name is not empty, but not again: the user may have edited it
        React.useEffect(() => {
            if (this._isWaitingForFile) {
                this.initFileContent();
            }
        }, []);

        // create the editor element, it will be attached under element editorContainerRef.current
        React.useEffect(() => {
            if (editorContainerRef.current === null) {
                return;
            }

            const editorView = new codeMirror.EditorView({
                state: this.createEditorState(this._document),
                parent: editorContainerRef.current,
            });
            this._editorView = editorView;

            return () => {
                editorView.destroy();
                this._editorView = undefined;
            };
        }, []);

        React.useEffect(() => {
            this._editorView?.dispatch({
                effects: this._language.reconfigure(this.getLanguageExtension(fileName)),
            });
        }, [fileName]);

        React.useEffect(() => {
            this._editorView?.dispatch({
                effects: this._readOnly.reconfigure(codeMirror.EditorState.readOnly.of(isReadOnly)),
            });
        }, [isReadOnly]);

        return (
            <div
                style={{
                    boxSizing: "border-box",
                    padding: 0,
                    display: "flex",
                    flexDirection: "column",
                    width: "100%",
                    height: "100%",
                }}
            >
                {/* editor title, open/save/save as buttons */}
                <div style={{
                    paddingLeft: 30,
                    paddingTop: 15,
                    boxSizing: "border-box",
                    display: "inline-flex",
                    width: "calc(100% - 30px)",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                }}>
                    <h2>TDM Text Editor</h2>
                    <div style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        paddingTop: 0,
                        paddingRight: 0,
                        boxSizing: "border-box",
                    }}>
                        <this.TextEditorOpenFileButton />
                        <this.TextEditorSaveFileButton />
                        <this.TextEditorSaveFileAsButton />
                    </div>
                </div>
                {/* file name */}
                <div style={{
                    paddingLeft: 30,
                    boxSizing: "border-box",
                    fontSize: defaultFontSize,
                }}>
                    <div>
                        {fileName === "" ? "[Empty file name]" : fileName}
                    </div>
                </div>
                {/* separator line */}
                <div style={{
                    width: "100%",
                    minHeight: 3,
                    maxHeight: 3,
                    backgroundColor: "rgba(200,200,200,1)",
                    marginBottom: 10,
                    marginTop: 10,
                }}>
                </div>
                {/* file content */}
                <div style={{
                    position: "relative",
                    width: "100%",
                    height: "100%",
                    overflow: "hidden",
                    paddingLeft: 30,
                    paddingTop: 0,
                    boxSizing: "border-box",
                }}>
                    <div style={{
                        width: "100%",
                        height: "100%",
                        minHeight: 0,
                    }}
                        ref={editorContainerRef}
                    />
                </div>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    TextEditorOpenFileButton = () => {
        const mainProcessMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode();
        return (
            <ElementRectangleButton marginRight={10} handleClick={() => {
                this.openTextFile();
            }}>
                {mainProcessMode === "web" ? "Open file on this computer" : "Open File"}
            </ElementRectangleButton>
        );
    };

    TextEditorSaveFileButton = () => {
        const mainProcessMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode();
        return (
            <ElementRectangleButton
                additionalStyle={{
                    display: mainProcessMode === "web" ? "none" : "inline-flex",
                }}
                marginRight={10}
                handleClick={this.saveFile}
            >
                Save File
            </ElementRectangleButton>
        );
    };

    TextEditorSaveFileAsButton = () => {
        const mainProcessMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode();
        return (
            <ElementRectangleButton marginRight={10} handleClick={this.saveFileAs}>
                {mainProcessMode === "web" ? "Save file to this computer" : "Save File As"}
            </ElementRectangleButton>
        );
    };

    // ----------------------------- open a file -----------------------------

    /**
     * Open file action from toolbar.
     *
     * Prompts user to select a file (desktop/ssh) or uses the web picker (web mode).
     * If current editor already has file name/content, request opening in a new TextEditor
     * window to preserve existing unsaved content.
     */
    openTextFile = () => {

        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        if (displayWindowClient.getMainProcessMode() === "web") {
            displayWindowClient.getDisplayWindowFile().openTextFileInTextEditorInWebMode(this);
            return;
        }

        let openNewWindow = false;
        if (this.getFileName() !== "" || this.getFileContent() !== "") {
            openNewWindow = true;
        }
        // A second click can target a new window while the first chooser still owes this editor a reply.
        if (!openNewWindow) this._isChoosingFile = true;

        displayWindowClient.getIpcManager().sendFromRendererProcess("open-text-file", {
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
            fileName: "",
            fileContent: "",
            manualOpen: true,
            openNewWindow: openNewWindow,
        });
    }

    /**
     * Initialize editor content from the current file name.
     *
     * This runs when TextEditor starts with a non-empty file name. It requests the file content from the main
     * process. In web mode this is a file on the server, which may refuse it. The reply is handled by
     * `handleOpenedFile`.
     */
    initFileContent = () => {
        const fileName = this.getFileName();
        if (fileName === "") {
            return;
        }

        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("open-text-file", {
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
            fileName: fileName,
            fileContent: "",
            manualOpen: false,
            openNewWindow: false,
        });
    }

    /** The request for the file or its reply was lost together with the connection to the main process. */
    handleIpcReconnected = () => {
        if (this._isWaitingForFile) {
            this.initFileContent();
        }
    }

    /**
     * The main process has read the file, or it could not. The reply can come late: the editor may show another file by
     * now, or belong to another display. If the user has typed a text in the meantime, the file gets its own window.
     */
    handleOpenedFile = (result: type_openedText) => {
        const isExpected = this._isWaitingForFile ? result["fileName"] === this.getFileName() : this._isChoosingFile;
        if (!isExpected) {
            return;
        }
        this._isChoosingFile = false;
        if (!this._isWaitingForFile && this.getModified()) {
            g_widgets1.getUtilityWindows().openTextEditorWindow({
                displayWindowId: g_widgets1.getRoot().getDisplayWindowClient().getWindowId(),
                widgetKey: this.getWidgetKey(),
                fileName: result["fileName"],
                manualOpen: false,
                openNewWindow: true,
                fileContent: "",
            });
            return;
        }
        this.updateFileContents(result);
    }

    /**
     * Apply file name/content returned by the open-file IPC response.
     *
     * This updates local editor state, clears modified status, and refreshes window title.
     *
     * A file that could not be read only loses its name here. Otherwise "Save File" would replace it by the text that
     * is shown, which is usually empty.
     */
    updateFileContents = (result: type_openedText) => {
        const fileName = result["fileName"];
        if (!result["readable"]) {
            if (fileName === this.getFileName()) {
                this._isWaitingForFile = false;
                this.setReadOnly(false);
                this.showFileName("");
            }
            return;
        }
        this._isWaitingForFile = false;
        this._isChoosingFile = false;
        // Completions for the old document must never mark this one saved, even if the contents match.
        this._lastSave = undefined;
        this._lastSaveAs = undefined;
        this._encoding = result["encoding"];
        // in desktop mode the text of a write-protected file can be edited and saved as another file
        const isWebMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode() === "web";
        this.setReadOnly(isWebMode && !result["writable"]);
        const text = result["fileContent"];
        const state = this.createEditorState(text, fileName);
        this._editorView?.setState(state);
        this._document = state.doc;
        this._saved = { text, document: state.doc };
        this._lineEnding = detectLineEnding(text);
        this.setModified(false);
        this.showFileName(fileName);
    }

    private setReadOnly = (isReadOnly: boolean) => {
        this._isReadOnly = isReadOnly;
        this.setReadOnlyState?.(isReadOnly);
    }

    /**
     * Undo and redo replace all widgets of the display. The text is not a part of the display, so the new editor goes on
     * with it.
     */
    takeOverText = (previous: TextEditor) => {
        if (previous._isWaitingForFile) {
            // this editor reads the file itself
            return;
        }
        this._fileName = previous._fileName;
        this._document = previous._document;
        this._saved = previous._saved;
        this._lineEnding = previous._lineEnding;
        this._encoding = previous._encoding;
        this._modified = previous._modified;
        this._isReadOnly = previous._isReadOnly;
        this._isWaitingForFile = false;
        this._isChoosingFile = previous._isChoosingFile;
        this._lastSaveId = previous._lastSaveId;
        this._lastSave = previous._lastSave;
        this._lastSaveAs = previous._lastSaveAs;
    }

    // ---------------------------- save the file ----------------------------

    /**
     * Save current editor content to the current file path.
     *
     * If no file path is set, main process treats this as save-as flow.
     */
    saveFile = () => {
        if (!this._isWaitingForFile) {
            this.sendSaveRequest(this.getFileName());
        }
    }

    /**
     * Save current editor content to a new file path.
     *
     * In web mode this downloads a file to the browser client. In desktop/ssh mode,
     * this triggers save-as in main process by sending an empty file name.
     */
    saveFileAs = async () => {
        if (this._isWaitingForFile) {
            return;
        }
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        if (displayWindowClient.getMainProcessMode() !== "web") {
            this.sendSaveRequest("");
            return;
        }
        const { saveId, text, encoding } = this.startSaving("");
        const contents = encoding === "latin1" ? Uint8Array.from(text, character => character.charCodeAt(0)) : text;
        const blob = new Blob([contents], { type: "text/text" });
        const relativePath = path.basename(this.getFileName()) || fileDialogOptionsByType["text"].defaultFileName;
        const isSaved = await displayWindowClient.getDisplayWindowFile().downloadData(blob, relativePath, "Save Text File", "text/text", []);
        if (isSaved) {
            this.handleSaved(saveId);
        }
    }

    /**
     * The text is about to be written to this file, or to one that the user is asked for if the name is empty.
     *
     * A file that was read as latin1 is written as latin1, so that the bytes the user did not touch stay the same. Only a
     * text with other characters needs UTF-8.
     */
    startSaving = (fileName: string): type_saveRequest => {
        // Undoing the next keystrokes should restore the text being saved, even when typing continues immediately.
        this._editorView?.dispatch({ annotations: this._codeMirror.isolateHistory.of("after") });
        const text = this.getFileContent();
        const isLatin1 = this._encoding === "latin1" && !/[^\u0000-\u00ff]/.test(text);
        this._lastSaveId++;
        const request: type_saveRequest = { saveId: this._lastSaveId, text, document: this._document, encoding: isLatin1 ? "latin1" : "utf-8" };
        if (fileName === "") {
            this._lastSaveAs = request;
        } else {
            this._lastSave = request;
        }
        return request;
    }

    /** @param overwrite the user knows that this erases what somebody else has written to the file */
    private sendSaveRequest = (fileName: string, overwrite: boolean = false) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const { saveId, text, encoding } = this.startSaving(fileName);
        displayWindowClient.getIpcManager().sendFromRendererProcess("save-text-file", {
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
            fileName: fileName,
            fileContents: text,
            encoding: encoding,
            saveId: saveId,
            overwrite: overwrite,
        });
    }

    /** The main process has not written the file, because this would erase what somebody else has written to it. */
    askBeforeOverwriting = ({ tdlFileName: fileName, messages }: IpcMainProcToDispWin["ask-before-overwriting"]) => {
        g_widgets1.getRoot().getDisplayWindowClient().getDisplayWindowFile().showOverwriteQuestion(messages, {
            overwrite: () => this.sendSaveRequest(fileName, true),
            saveAs: this.saveFileAs,
            cancel: () => { },
        });
    }

    /**
     * Update file name after a successful save-as operation. The text belongs to this file from now on.
     */
    updateFileName = (newFileName: string) => {
        this._isWaitingForFile = false;
        // it was for the previous file
        this._lastSave = undefined;
        this.showFileName(newFileName);
    }

    /**
     * The text of this save request is written. The user may have gone on typing in the meantime. If there is a newer
     * request, only that one can tell whether the present text is saved.
     */
    handleSaved = (saveId: number | undefined) => {
        const request = [this._lastSave, this._lastSaveAs].find(item => item?.saveId === saveId);
        if (request !== undefined) {
            this._saved = request;
            this.setModified(!request.document.eq(this._document));
            this.upateWindowTitle(this.getFileName());
        }
    }

    // -------------------------- text in the editor --------------------------

    /** Invoked for each key, so the document is only turned into a string when it is needed. */
    private handleEdit = (newText: Text) => {
        this._document = newText;
        const wasModified = this.getModified();
        this.setModified(!newText.eq(this._saved.document));
        if (wasModified !== this.getModified()) {
            this.upateWindowTitle(this.getFileName());
        }
    }

    getFileContent = (): string => {
        return this.getModified() ? this._document.sliceString(0, undefined, this._lineEnding) : this._saved.text;
    }

    getLanguageExtension = (fileName: string) => {
        const extension = path.extname(fileName).toLowerCase();
        return this._codeMirror.languageOfExtension[extension] ?? [];
    };

    // ---------------------- file name and window title ----------------------

    private showFileName = (fileName: string) => {
        this.setFileName(fileName);
        this.setFileNameState?.(fileName);
        this.upateWindowTitle(fileName);
    }

    /**
     * Recompute and apply the utility window title for TextEditor. A regular display keeps its own window name,
     * and gets only the mark for a changed text.
     *
     * Title format:
     * `TDM Text Editor -- <fileNameOrPlaceholder> [Modified]`
     * where `[Modified]` is included only when `this.getModified()` is true.
     */
    upateWindowTitle = (newFileName: string) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const canvas = g_widgets1.getWidget("Canvas");
        if (!(canvas instanceof Canvas)) {
            return;
        }
        if (!displayWindowClient.getIsUtilityWindow()) {
            displayWindowClient.updateWindowTitle();
            return;
        }

        let fileNameSection = "";
        let modifiedSection = "";
        if (newFileName === "") {
            fileNameSection = "[Empty file name]";
        } else {
            fileNameSection = newFileName;
        }
        if (this.getModified() === true) {
            modifiedSection = "[Modified]";
        }

        let oldWindowName = canvas.getWindowName();
        let newWindowName = "TDM Text Editor -- " + fileNameSection + " " + modifiedSection;
        if (newWindowName !== oldWindowName) {
            canvas.setWindowName(newWindowName);
            displayWindowClient.updateWindowTitle();
        }
    }

    // ------------------------- getters and setters -------------------------

    getModified = () => {
        return this._modified;
    }

    setModified = (newState: boolean) => {
        this._modified = newState;
    }

    getFileName = () => {
        return this._fileName;
    }

    /** Empty, which asks the user for a name, as long as the file is not read. */
    getFileNameForSaving = () => {
        return this._isWaitingForFile ? "" : this._fileName;
    }

    setFileName = (newName: string) => {
        this._fileName = newName;
    }

    // --------------------------------- tdl ---------------------------------

    static generateDefaultTdl = () => {
        const defaultTdl: type_TextEditor_tdl = structuredClone(defaultTextEditorTdl);
        defaultTdl["widgetKey"] = GlobalMethods.generateWidgetKey(defaultTdl["type"]);
        return defaultTdl;
    };

    generateDefaultTdl: () => any = TextEditor.generateDefaultTdl;

    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_TextEditor_tdl => {
        const result = this.generateDefaultTdl();
        result.text["fileName"] = utilityOptions["fileName"] ?? "";
        result.text["fileContent"] = utilityOptions["fileContent"] ?? "";
        return result;
    };

    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        // do not save fileContent
        result.text["fileContent"] = "";
        // The window of a Text Editor opens the file again that it shows now. In web mode the name can be that of a file
        // on the computer of the user.
        const displayWindowClient = g_widgets1?.getRoot().getDisplayWindowClient();
        if (this.getFileName() !== "" && displayWindowClient?.getMainProcessMode() === "desktop" && displayWindowClient.getIsUtilityWindow()) {
            result.text["fileName"] = this.getFileName();
        }
        return result;
    }

    // ------------------------------- sidebar -------------------------------

    createSidebar = () => {
    }
}
