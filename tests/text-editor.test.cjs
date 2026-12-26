const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, fire } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const lazyLibraries = require("../dist/rendererProcess/lazy/lazyLibraries");
const globals = require("../dist/rendererProcess/global/GlobalVariables");

const codeMirror = lazyLibraries.lazyCodeMirror();
const { EditorState } = codeMirror;

/**
 * A Text Editor window. The document is a real CodeMirror document, only its view on the page is a stand-in.
 * The test plays the main process.
 */
function openEditor({ fileName = "", fileContent = "", mode = "desktop" } = {}) {
    const display = openDisplay([widgetTdl("TextEditor", "TextEditor_1", { text: { fileName, fileContent } })]);
    const downloads = [];
    Object.assign(display.root.getDisplayWindowClient(), {
        updateWindowTitle() {}, getMainProcessMode: () => mode,
        getDisplayWindowFile: () => ({ downloadData: async (...args) => downloads.push(args) > 0 && !downloads.cancelled }),
    });
    const editor = display.get("TextEditor_1");
    const view = editor._editorView = {
        state: EditorState.create({ doc: editor.getFileContent() }),
        dispatch(spec) {
            const { state, docChanged } = this.state.update(spec);
            this.state = state;
            if (docChanged && !editor._isLoadingText) editor.handleEdit(state.doc);
        },
    };
    const type = text => view.dispatch({ changes: { from: 0, insert: text } });
    const load = (fileContent, more) => editor.updateFileContents({ fileName, fileContent, readable: true, writable: true, ...more });
    const saves = () => display.requests.filter(({ event }) => event === "save-text-file").map(({ data }) => [data.fileName, data.fileContents]);
    const title = () => display.root.getWidgetsManager().getCanvasWidget().getWindowName();
    return { editor, view, type, load, saves, title, downloads };
}

test("a file that could not be read is not replaced by the empty text", () => {
    const { editor, type, load, saves, title } = openEditor({ fileName: "/ioc/big.db" });
    // the answer of the main process is not here yet
    editor.saveFile();
    type("x");
    assert.equal(editor.getFileNameForSaving(), "", "the prompt at closing asks for a name");
    assert.deepEqual(saves(), []);

    load("", { readable: false, writable: false });
    assert.equal(title(), "TDM Text Editor -- [Empty file name] [Modified]");
    editor.saveFile();
    assert.deepEqual(saves(), [["", "x"]], "the main process asks for a file");
});

test("another file that could not be read leaves the present one as it is", () => {
    const { editor, load, saves } = openEditor({ fileName: "/ioc/a.db" });
    load("text");
    load("", { fileName: "/ioc/locked.db", readable: false, writable: false });
    editor.saveFile();
    assert.deepEqual(saves(), [["/ioc/a.db", "text"]]);
});

test("the line endings of a file are kept", () => {
    const { editor, view, type, load } = openEditor({ fileName: "/ioc/a.bat" });
    for (const [loaded, edited] of [
        ["a\r\nb\r\n", "xa\r\nb\r\n"],
        ["a\nb\n", "xa\nb\n"],
        ["a\r\nb\n", "xa\nb\n"],
        ["\nb\r\n", "x\nb\n"],
        ["", "x"],
    ]) {
        load(loaded);
        assert.equal(editor.getFileContent(), loaded);
        assert.equal(view.state.doc.toString(), loaded.replaceAll("\r\n", "\n"));
        assert.equal(editor.getModified(), false);
        type("x");
        assert.equal(editor.getFileContent(), edited);
        assert.equal(editor.getModified(), true);
    }
});

test("text that is typed while the file is being saved stays modified", () => {
    const { editor, type, load, saves, title } = openEditor({ fileName: "/ioc/a.db" });
    load("text");
    type("1");
    editor.saveFileAs();
    type("2");
    editor.updateFileName("/ioc/b.db");
    editor.handleSaved();
    assert.equal(editor.getModified(), true);
    assert.equal(title(), "TDM Text Editor -- /ioc/b.db [Modified]");

    editor.saveFile();
    editor.handleSaved();
    assert.equal(editor.getModified(), false);
    assert.deepEqual(saves(), [["", "1text"], ["/ioc/b.db", "21text"]]);
});

test("Save while the Save As dialog is open does not count for the new file", () => {
    const { editor, type, load, saves } = openEditor({ fileName: "/ioc/a.db" });
    load("text");
    editor.saveFileAs();
    type("1");
    editor.saveFile();
    editor.handleSaved();
    assert.equal(editor.getModified(), false);
    // now the user chooses a file, which gets the text of the first request
    editor.updateFileName("/ioc/b.db");
    editor.handleSaved();
    assert.equal(editor.getModified(), true);
    assert.deepEqual(saves(), [["", "text"], ["/ioc/a.db", "1text"]]);
});

test("a web page shows a file of the server read-only, and asks for a local file only after a click", () => {
    const { editor, view, load } = openEditor({ fileName: "/ioc/a.db", mode: "web" });
    const picked = [], readOnly = [], requests = [];
    const client = globals.g_widgets1.getRoot().getDisplayWindowClient();
    client.getDisplayWindowFile = () => ({ openTextFileInTextEditorInWebMode: widget => picked.push(widget) });
    client.getIpcManager = () => ({ sendFromRendererProcess: (event, data) => requests.push([event, data.fileName, data.manualOpen]) });
    editor.setReadOnlyState = state => readOnly.push(state);

    editor.initFileContent();
    assert.deepEqual(requests, [["open-text-file", "/ioc/a.db", false]]);
    assert.deepEqual(picked, []);
    load("text", { writable: false });
    assert.equal(view.state.doc.toString(), "text");
    assert.deepEqual(readOnly, [true]);

    editor.openTextFile();
    assert.deepEqual(picked, [editor]);
    // a file of this computer
    load("local text", { fileName: "b.db" });
    assert.deepEqual(readOnly, [true, false]);
});

test("in desktop mode the text of a write-protected file can be edited", () => {
    const { editor, load } = openEditor({ fileName: "/ioc/a.db" });
    const readOnly = [];
    editor.setReadOnlyState = state => readOnly.push(state);
    load("text", { writable: false });
    assert.deepEqual(readOnly, [false]);
});

test("saving to the computer of a web user ends the modified state, cancelling does not", async () => {
    const { editor, type, downloads } = openEditor({ mode: "web" });
    type("text");
    downloads.cancelled = true;
    await editor.saveFileAs();
    assert.equal(editor.getModified(), true);
    downloads.cancelled = false;
    await editor.saveFileAs();
    assert.equal(editor.getModified(), false);
    assert.equal(await downloads[1][0].text(), "text");
});

/** The view of CodeMirror without its elements. The state and the extensions are real. */
class EditorView {
    static updateListener = codeMirror.EditorView.updateListener;
    static domEventHandlers = codeMirror.EditorView.domEventHandlers;
    constructor({ state }) {
        this.state = state;
        EditorView.last = this;
    }
    dispatch(spec) {
        const { state, docChanged } = this.state.update(spec);
        this.state = state;
        for (const listener of state.facet(EditorView.updateListener)) listener({ docChanged, state });
    }
    destroy() {}
}

/** The window of the Text Editor, or of a web page with it */
function openEditorWindow(t, text = {}, options) {
    t.mock.method(lazyLibraries, "lazyCodeMirror", () => ({ ...codeMirror, EditorView }));
    const window = openWindow(t, options);
    const ids = { displayWindowId: "1-1", widgetKey: window.loadTool("TextEditor", text, "TDM Text Editor") };
    return {
        ...window,
        type: text => window.page.act(() => EditorView.last.dispatch({ changes: { from: 0, insert: text } })),
        shown: () => EditorView.last.state.doc.toString(),
        isReadOnly: () => EditorView.last.state.readOnly,
        title: () => window.take("set-window-title").at(-1)?.newTitle,
        reply: (event, data) => window.receive(event, { ...ids, ...data }),
        saves: () => window.take("save-text-file").map(({ fileName, fileContents }) => [fileName, fileContents]),
    };
}

test("a file is read, edited and saved in the window of the editor", t => {
    const { page, take, type, shown, title, reply, saves } = openEditorWindow(t, { fileName: "/ioc/a.py" });
    assert.deepEqual(take("open-text-file").map(({ fileName, manualOpen }) => [fileName, manualOpen]), [["/ioc/a.py", false]]);
    reply("text-file-contents", { fileName: "/ioc/a.py", fileContent: "pass", readable: true, writable: true });
    assert.equal(shown(), "pass");
    assert.ok(page.has("/ioc/a.py"));
    type("# ");
    assert.equal(title(), "TDM Text Editor -- /ioc/a.py [Modified]");
    page.click("Save File");
    assert.deepEqual(saves(), [["/ioc/a.py", "# pass"]]);
    reply("update-text-editor-modified-status", {});
    assert.equal(title().trim(), "TDM Text Editor -- /ioc/a.py");
    page.click("Save File As");
    assert.deepEqual(saves(), [["", "# pass"]]);
    reply("update-text-editor-file-name", { fileName: "/ioc/b.txt" });
    assert.ok(page.has("/ioc/b.txt"));
});

test("another file opens in a new window, unless the editor is empty", t => {
    const { page, take, type } = openEditorWindow(t);
    const opensNewWindow = () => {
        page.click("Open File");
        return take("open-text-file").map(({ openNewWindow }) => openNewWindow);
    };
    assert.deepEqual(opensNewWindow(), [false]);
    type("x");
    assert.deepEqual(opensNewWindow(), [true]);
});

test("closing the window asks for text that is not saved", t => {
    const { page, receive, take, type } = openEditorWindow(t, { fileContent: "text" });
    const answers = () => take("window-will-be-closed-user-select").map(({ select, fileName, fileContent, dataType }) => [select, fileName, fileContent, dataType]);
    receive("window-will-be-closed", {});
    assert.deepEqual(answers(), [["don't save", "", "", "tdl"]]);
    type("new ");
    receive("window-will-be-closed", {});
    assert.deepEqual(answers(), []);
    assert.ok(page.text().includes("Save changes to the text file before closing?"));
    page.click("Save");
    assert.deepEqual(answers(), [["save", "", "new text", "text"]]);
});

test("a web page keeps asking for a text whose download may have been cancelled", async t => {
    const { page, type, client } = openEditorWindow(t, { fileContent: "text" }, { isDesktop: false });
    const leave = () => {
        let isAsked = false;
        fire("beforeunload", { preventDefault() { isAsked = true; } });
        return isAsked;
    };
    assert.equal(leave(), false);
    type("new ");
    assert.equal(leave(), true);
    const { createElement } = document;
    t.mock.method(document, "createElement", name => Object.assign(createElement(name), { click() {} }));
    page.click("Save file to this computer");
    await page.settle();
    assert.match(page.text(), /The download was started, please check your download folder\./);
    assert.doesNotMatch(page.text(), /successfully/);
    assert.match(document.title, /\[Modified\]/);
    assert.equal(leave(), true);

    // the question of the button that closes the page is only about the display
    const present = Object.getOwnPropertyDescriptor(window, "close");
    t.after(() => present === undefined ? delete window.close : Object.defineProperty(window, "close", present));
    window.close = () => assert.equal(leave(), true);
    client.getDisplayWindowFile().closePage();
});

test("a file of the server cannot be edited in a web page", t => {
    const { page, isReadOnly, reply } = openEditorWindow(t, { fileName: "/ioc/a.db" }, { isDesktop: false });
    assert.equal(isReadOnly(), false);
    reply("text-file-contents", { fileName: "/ioc/a.db", fileContent: "text", readable: true, writable: false });
    assert.equal(isReadOnly(), true);
    assert.equal(page.has("Save File"), false);
    assert.ok(page.has("Save file to this computer"));
});
