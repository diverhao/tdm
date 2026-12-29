import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { c, cpp } from "@codemirror/legacy-modes/mode/clike";
import { javascript, json, typescript } from "@codemirror/legacy-modes/mode/javascript";
import { julia } from "@codemirror/legacy-modes/mode/julia";
import { python } from "@codemirror/legacy-modes/mode/python";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { xml } from "@codemirror/legacy-modes/mode/xml";
import { historyField, historyKeymap, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { EditorView, keymap } from "@codemirror/view";
import { defaultFontSize } from "../../common/GlobalVariables";

export { Compartment, EditorState } from "@codemirror/state";
export { isolateHistory } from "@codemirror/commands";
export { EditorView };
export { defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";

// Native Undo can change just part of a line break. Let Electron move its history cursor, but apply
// the whole edit from CodeMirror. Cancelling beforeinput instead leaves the native Redo menu disabled.
export const textEditorHistory = () => {
    let nativeHistory: typeof undo | undefined;
    const applyHistory = (view: EditorView) => {
        const action = nativeHistory;
        nativeHistory = undefined;
        action?.(view);
    };
    const shortcut = (action: typeof undo) => (view: EditorView) => {
        if (view.state.readOnly || (action === undo ? undoDepth : redoDepth)(view.state) === 0) return true;
        // Keep keyboard actions in step with Edit > Undo and Redo. A paste may only have CodeMirror history.
        nativeHistory = action;
        view.contentDOM.ownerDocument.execCommand?.(action === undo ? "undo" : "redo");
        // If Chromium emitted an input event it has already applied and cleared this action.
        applyHistory(view);
        return true;
    };
    return [
        historyField,
        keymap.of(historyKeymap.filter(binding => binding.run === undo || binding.run === redo)
            .map(binding => ({ ...binding, run: shortcut(binding.run === undo ? undo : redo) }))),
        EditorView.domEventObservers({
            beforeinput(event) {
                nativeHistory = event.inputType === "historyUndo" ? undo : event.inputType === "historyRedo" ? redo : undefined;
            },
            input: (_event, view) => applyHistory(view),
        }),
        EditorView.inputHandler.of(() => nativeHistory !== undefined),
    ];
};

const extensionsOfMode: [StreamParser<unknown>, string[]][] = [
    [python, [".py"]],
    [javascript, [".js", ".jsx", ".mjs", ".cjs"]],
    [json, [".tdl"]],
    [typescript, [".ts", ".tsx", ".mts", ".cts"]],
    [shell, [".sh", ".bash", ".zsh"]],
    [c, [".c", ".h"]],
    [julia, [".db"]],
    [cpp, [".cpp", ".cc", ".cxx", ".hpp", ".hh", ".hxx"]],
    [xml, [".bob", ".plt"]],
    [rust, [".rs"]],
];

/** The highlighter for each file name extension, such as ".py". */
export const languageOfExtension: Record<string, StreamLanguage<unknown>> = {};
for (const [mode, extensions] of extensionsOfMode) {
    const language = StreamLanguage.define(mode);
    for (const extension of extensions) languageOfExtension[extension] = language;
}

/** The look of the Text Editor. All editors share it: the page keeps the style sheet of each new theme for ever. */
export const textEditorTheme = EditorView.theme({
    "&": {
        height: "100%",
        fontSize: `${defaultFontSize}px`,
        backgroundColor: "rgba(255, 255, 255, 1)",
    },
    ".cm-scroller": {
        overflow: "auto",
        fontFamily: "Consolas,Monaco,'Andale Mono','Ubuntu Mono',monospace",
        lineHeight: "1.5",
    },
    ".cm-content": {
        padding: "0",
        caretColor: "rgba(0,0,0,1)",
    },
    ".cm-line": {
        padding: "0",
    },
    "&.cm-focused": {
        outline: "none",
    },
    ".cm-selectionBackground, ::selection": {
        backgroundColor: "rgba(173, 214, 255, 0.45)",
    },
});
