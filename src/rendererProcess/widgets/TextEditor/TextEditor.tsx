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
import { defaultTextEditorTdl, type_TextEditor_tdl } from "../../../common/types/type_widget_tdl";
import { lazyCodeMirror } from "../../lazy/lazyLibraries";

/**
 * CodeMirror ends every line with "\n". A file that has only "\r\n" gets them back when it is saved.
 */
const detectLineEnding = (text: string) => {
    const hasOther = /\r(?!\n)|(?:^|[^\r])\n/.test(text);
    return !hasOther && text.includes("\r\n") ? "\r\n" : "\n";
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
    /** A web page shows a file of the server, but it cannot save it. */
    private _isReadOnly: boolean = false;
    private _modified: boolean = false;

    private _editorView: EditorView | undefined = undefined;
    /** The text exactly as it was loaded, or the document of the editor after the user has edited it. */
    private _document: string | Text = "";
    private _lineEnding: string = "\n";
    private _isLoadingText: boolean = false;
    /** The file with this name is not read yet, so the text here must not be written to it. */
    private _isWaitingForFile: boolean;
    /** The text of the last save request for the present file */
    private _savedText: string | undefined = undefined;
    /** The text of the last request that asks for a file name. The user can go on typing and saving meanwhile. */
    private _savedAsText: string | undefined = undefined;

    constructor(widgetTdl: type_TextEditor_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._fileName = widgetTdl.text["fileName"];
        this._isWaitingForFile = this._fileName !== "";
        this.loadText(this.getText()["fileContent"]);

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

    _ElementAreaRaw = (): React.JSX.Element => {
        const [fileName, setFileName] = React.useState(this.getFileName());
        this.setFileNameState = setFileName;
        const [isReadOnly, setIsReadOnly] = React.useState(this._isReadOnly);
        this.setReadOnlyState = setIsReadOnly;

        const editorContainerRef = React.useRef<HTMLDivElement>(null);
        const codeMirror = lazyCodeMirror();
        const languageCompartment = React.useRef(new codeMirror.Compartment()).current;
        const readOnlyCompartment = React.useRef(new codeMirror.Compartment()).current;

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
                state: codeMirror.EditorState.create({
                    // initial content displayed
                    doc: this._document,
                    extensions: [
                        codeMirror.syntaxHighlighting(codeMirror.defaultHighlightStyle),
                        languageCompartment.of(this.getLanguageExtension(fileName)),
                        readOnlyCompartment.of(codeMirror.EditorState.readOnly.of(isReadOnly)),
                        // it is also invoked when loadText() changes the content
                        codeMirror.EditorView.updateListener.of((update) => {
                            if (update.docChanged && !this._isLoadingText) {
                                this.handleEdit(update.state.doc);
                            }
                        }),
                        // the window opens a dropped file, the editor must not insert its text
                        codeMirror.EditorView.domEventHandlers({
                            drop: (event) => (event.dataTransfer?.files.length ?? 0) > 0,
                        }),
                        codeMirror.textEditorTheme,
                    ],
                }),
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
                effects: languageCompartment.reconfigure(this.getLanguageExtension(fileName)),
            });
        }, [fileName, languageCompartment]);

        React.useEffect(() => {
            this._editorView?.dispatch({
                effects: readOnlyCompartment.reconfigure(codeMirror.EditorState.readOnly.of(isReadOnly)),
            });
        }, [isReadOnly, readOnlyCompartment]);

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
     * `updateFileContents`.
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

    /**
     * Apply file name/content returned by the open-file IPC response.
     *
     * This updates local editor state, clears modified status, and refreshes window title.
     *
     * A file that could not be read only loses its name here. Otherwise "Save File" would replace it by the text that
     * is shown, which is usually empty.
     */
    updateFileContents = (result: {
        fileName: string,
        fileContent: string
        readable: boolean,
        writable: boolean,
    }) => {
        const fileName = result["fileName"];
        if (!result["readable"]) {
            if (fileName === this.getFileName()) {
                this._isWaitingForFile = false;
                this.showFileName("");
            }
            return;
        }
        this._isWaitingForFile = false;
        this.loadText(result["fileContent"]);
        // in desktop mode the text of a write-protected file can be edited and saved as another file
        const isWebMode = g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode() === "web";
        this._isReadOnly = isWebMode && !result["writable"];
        this.setReadOnlyState?.(this._isReadOnly);
        this.setModified(false);
        this.showFileName(fileName);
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
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        if (displayWindowClient.getMainProcessMode() !== "web") {
            this.sendSaveRequest("");
            return;
        }
        const text = this.getFileContent();
        const blob = new Blob([text], { type: "text/text" });
        const relativePath = path.basename(this.getFileName());
        const isSaved = await displayWindowClient.getDisplayWindowFile().downloadData(blob, relativePath, "Save Text File", "text/text", []);
        if (isSaved) {
            this._savedText = text;
            this.handleSaved();
        }
    }

    private sendSaveRequest = (fileName: string) => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        const text = this.getFileContent();
        if (fileName === "") {
            this._savedAsText = text;
        } else {
            this._savedText = text;
        }
        displayWindowClient.getIpcManager().sendFromRendererProcess("save-text-file", {
            displayWindowId: displayWindowClient.getWindowId(),
            widgetKey: this.getWidgetKey(),
            fileName: fileName,
            fileContents: text,
        });
    }

    /**
     * Update file name after a successful save-as operation. The text belongs to this file from now on.
     */
    updateFileName = (newFileName: string) => {
        this._isWaitingForFile = false;
        this.setFileName(newFileName);
        this.setFileNameState?.(newFileName);
        this._savedText = this._savedAsText;
        this.handleSaved();
    }

    /**
     * The text of the last save request is written. The user may have gone on typing in the meantime.
     */
    handleSaved = () => {
        this.setModified(this._savedText !== undefined && this._savedText !== this.getFileContent());
        this.upateWindowTitle(this.getFileName());
    }

    // -------------------------- text in the editor --------------------------

    /** Show another text in the editor. It does not count as a modification by the user. */
    private loadText = (text: string) => {
        this._document = text;
        this._lineEnding = detectLineEnding(text);
        const editorView = this._editorView;
        if (editorView !== undefined) {
            this._isLoadingText = true;
            editorView.dispatch({ changes: { from: 0, to: editorView.state.doc.length, insert: text } });
            this._isLoadingText = false;
        }
    }

    /** Invoked for each key, so the document is only turned into a string when it is needed. */
    private handleEdit = (newText: Text) => {
        this._document = newText;
        this.setModified(true);
        this.upateWindowTitle(this.getFileName());
    }

    getFileContent = (): string => {
        return typeof this._document === "string" ? this._document : this._document.sliceString(0, undefined, this._lineEnding);
    }

    getLanguageExtension = (fileName: string) => {
        const extension = path.extname(fileName).toLowerCase();
        return lazyCodeMirror().languageOfExtension[extension] ?? [];
    };

    // ---------------------- file name and window title ----------------------

    private showFileName = (fileName: string) => {
        this.setFileName(fileName);
        this.setFileNameState?.(fileName);
        this.upateWindowTitle(fileName);
    }

    /**
     * Recompute and apply the utility window title for TextEditor.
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
        return result;
    }

    // ------------------------------- sidebar -------------------------------

    createSidebar = () => {
    }
}
