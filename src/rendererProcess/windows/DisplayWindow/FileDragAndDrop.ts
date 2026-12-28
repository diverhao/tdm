import { Log } from "../../../common/Log";
import { g_widgets1 } from "../../global/GlobalVariables";
import { Canvas } from "../../helperWidgets/Canvas/Canvas";
import { TextEditor } from "../../widgets/TextEditor/TextEditor";
import { isFileDragEvent } from "../isFileDragEvent";
import type { DisplayWindowClient } from "./DisplayWindowClient";

/**
 * Opens the files that are dropped on a display window.
 *
 * A Text Editor window shows the dropped file. Any other window opens one new window for each dropped tdl file,
 * these inherit the macros of this window.
 */
export class FileDragAndDrop {
    private readonly _displayWindowClient: DisplayWindowClient;

    constructor(displayWindowClient: DisplayWindowClient) {
        this._displayWindowClient = displayWindowClient;
    }

    startToListen = () => {
        document.addEventListener("dragover", (event: DragEvent) => {
            if (isFileDragEvent(event)) {
                event.preventDefault();
                event.stopPropagation();
            }
        });
        document.addEventListener("drop", (event: DragEvent) => {
            if (isFileDragEvent(event)) {
                event.preventDefault();
                event.stopPropagation();
                this.openFiles(Array.from(event.dataTransfer?.files ?? []));
            }
        });
    };

    private openFiles = (files: File[]) => {
        if (g_widgets1 === undefined) {
            return;
        }
        const canvas = g_widgets1.getWidget("Canvas");
        // a regular display can also have a Text Editor
        const textEditor = this._displayWindowClient.getIsUtilityWindow() ?
            [...g_widgets1.getWidgets2().values()].find(widget => widget instanceof TextEditor) : undefined;
        if (textEditor !== undefined) {
            this.openInTextEditor(textEditor, files);
        } else if (this._displayWindowClient.getMainProcessMode() === "web") {
            // the browser does not tell the full path of a file, only its contents are used
            if (files.length > 0) {
                this._displayWindowClient.getDisplayWindowFile().openLocalTdlFileInWebMode(files[0]);
            }
        } else if (canvas instanceof Canvas) {
            this.openTdlFiles(files, canvas);
        }
    };

    private openInTextEditor = (textEditor: TextEditor, files: File[]) => {
        const file: File | undefined = files[0];
        if (file === undefined) {
            return;
        }
        if (this._displayWindowClient.getMainProcessMode() === "web") {
            // do not open a new tab
            this._displayWindowClient.getDisplayWindowFile().openTextFileInTextEditorInWebMode(textEditor, file.name, file);
            return;
        }
        const fileName = this.getFilePath(file);
        if (fileName !== "") {
            g_widgets1.getUtilityWindows().openTextEditorWindow({
                displayWindowId: this._displayWindowClient.getWindowId(),
                widgetKey: textEditor.getWidgetKey(),
                fileName: fileName,
                manualOpen: false,
                openNewWindow: false,
                fileContent: "",
            });
        }
    };

    private openTdlFiles = (files: File[], canvas: Canvas) => {
        const tdlFileNames = files.map(this.getFilePath).filter(name => name !== "");
        Log.info("File Path of dragged files: ", tdlFileNames);
        if (tdlFileNames.length === 0) {
            // the main process would open a blank display for an empty list
            return;
        }
        this._displayWindowClient.getIpcManager().sendFromRendererProcess("open-tdl-file", {
            tdlFileNames: tdlFileNames,
            mode: g_widgets1.isEditing() ? "editing" : "operating",
            // manually opened, always editable
            editable: true,
            // use parent window's macros
            macros: canvas.getAllMacros().getArr(),
            windowId: this._displayWindowClient.getWindowId(),
            openedByHand: true,
        });
    };

    /**
     * The full name of a dropped file, "" if it is unknown. Only the preload script can resolve it.
     */
    private getFilePath = (file: File): string => {
        return (window as any).electronAPI?.getFilePath?.(file) ?? "";
    };
}
