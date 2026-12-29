const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, fire } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const lazyLibraries = require("../dist/rendererProcess/lazy/lazyLibraries");
const globals = require("../dist/rendererProcess/global/GlobalVariables");
const { FileDragAndDrop } = require("../dist/rendererProcess/windows/DisplayWindow/FileDragAndDrop");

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
        updateWindowTitle() {}, getMainProcessMode: () => mode, getIsUtilityWindow: () => true,
        getDisplayWindowFile: () => ({ downloadData: async (...args) => downloads.push(args) > 0 && !downloads.cancelled }),
    });
    const editor = display.get("TextEditor_1");
    const view = editor._editorView = {
        state: EditorState.create({ doc: editor.getFileContent() }),
        setState(state) { this.state = state; },
        dispatch(spec) {
            const { state, docChanged } = this.state.update(spec);
            this.state = state;
            if (docChanged) editor.handleEdit(state.doc);
        },
    };
    const type = text => view.dispatch({ changes: { from: 0, insert: text } });
    const load = (fileContent, more) => editor.updateFileContents({ fileName, fileContent, readable: true, writable: true, ...more });
    const requests = () => display.requests.filter(({ event }) => event === "save-text-file").map(({ data }) => data);
    const saves = () => requests().map(({ fileName, fileContents }) => [fileName, fileContents]);
    /** The main process has written the text of this request, by default the last one */
    const confirm = (index = -1) => editor.handleSaved(requests().at(index).saveId);
    const title = () => display.root.getWidgetsManager().getCanvasWidget().getWindowName();
    return { editor, view, type, load, requests, saves, confirm, title, downloads };
}

test("a file that could not be read is not replaced by the empty text", () => {
    const { editor, type, load, saves, title } = openEditor({ fileName: "/ioc/big.db" });
    // the answer of the main process is not here yet
    editor.saveFile();
    editor.saveFileAs();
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

test("returning to the loaded or last saved text clears the modified flag and keeps the original line endings", () => {
    const { editor, view, type, load, confirm } = openEditor({ fileName: "/ioc/a.db" });
    const original = "a\r\nb\n";
    load(original);
    const erase = () => view.dispatch({ changes: { from: 0, to: 1 } });
    type("x");
    erase();
    assert.deepEqual([editor.getModified(), editor.getFileContent()], [false, original]);
    type("y");
    editor.saveFile();
    type("z");
    confirm();
    assert.equal(editor.getModified(), true);
    erase();
    assert.deepEqual([editor.getModified(), editor.getFileContent()], [false, "ya\nb\n"]);
    erase();
    assert.equal(editor.getModified(), true, "the baseline is now the saved version");
});

test("text that is typed while the file is being saved stays modified", () => {
    const { editor, type, load, saves, confirm, title } = openEditor({ fileName: "/ioc/a.db" });
    load("text");
    type("1");
    editor.saveFileAs();
    type("2");
    editor.updateFileName("/ioc/b.db");
    confirm();
    assert.equal(editor.getModified(), true);
    assert.equal(title(), "TDM Text Editor -- /ioc/b.db [Modified]");

    editor.saveFile();
    confirm();
    assert.equal(editor.getModified(), false);
    assert.deepEqual(saves(), [["", "1text"], ["/ioc/b.db", "21text"]]);
});

test("the confirmation of an earlier save does not count for the text of a later one, which can fail", () => {
    const { editor, type, load, confirm } = openEditor({ fileName: "/ioc/a.db" });
    load("text");
    type("1");
    editor.saveFile();
    type("2");
    editor.saveFile();
    confirm(0);
    assert.equal(editor.getModified(), true);
    // the second one could not be written, so there is no confirmation
    editor.saveFile();
    confirm();
    assert.equal(editor.getModified(), false);
});

test("a text that is not UTF-8 is saved in its own encoding as long as this has all its characters", () => {
    const { editor, type, load, requests } = openEditor({ fileName: "/ioc/a.db" });
    const lastEncoding = () => requests().at(-1).encoding;
    load("EGU \u00b0C", { encoding: "latin1" });
    // the editor keeps its text when another file cannot be read
    load("", { fileName: "/ioc/locked.db", readable: false, encoding: "utf-8" });
    editor.saveFile();
    assert.equal(lastEncoding(), "latin1");
    editor.saveFileAs();
    assert.equal(lastEncoding(), "latin1");
    type("\u03a9");
    editor.saveFile();
    assert.equal(lastEncoding(), "utf-8");
});

test("Save while the Save As dialog is open does not count for the new file", () => {
    const { editor, type, load, saves, confirm } = openEditor({ fileName: "/ioc/a.db" });
    load("text");
    editor.saveFileAs();
    type("1");
    editor.saveFile();
    confirm();
    assert.equal(editor.getModified(), false);
    // now the user chooses a file, which gets the text of the first request
    editor.updateFileName("/ioc/b.db");
    confirm(0);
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
    const { editor, type, load, downloads } = openEditor({ mode: "web" });
    type("text");
    downloads.cancelled = true;
    await editor.saveFileAs();
    assert.equal(editor.getModified(), true);
    downloads.cancelled = false;
    await editor.saveFileAs();
    assert.equal(editor.getModified(), false);
    assert.equal(await downloads[1][0].text(), "text");
    assert.deepEqual(downloads.map(([, name]) => name), ["untitled.txt", "untitled.txt"]);
    load("5 \u00b0C", { fileName: "a.txt", encoding: "latin1" });
    await editor.saveFileAs();
    assert.deepEqual([downloads[2][1], ...new Uint8Array(await downloads[2][0].arrayBuffer())], ["a.txt", 0x35, 0x20, 0xb0, 0x43]);
});

/** The view of CodeMirror without its elements. The state and the extensions are real. */
class EditorView {
    static updateListener = codeMirror.EditorView.updateListener;
    static domEventHandlers = codeMirror.EditorView.domEventHandlers;
    constructor({ state }) {
        this.state = state;
        EditorView.last = this;
    }
    setState(state) { this.state = state; }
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
    let lastSaveId;
    return {
        ...window,
        type: text => window.page.act(() => EditorView.last.dispatch({ changes: { from: 0, insert: text } })),
        shown: () => EditorView.last.state.doc.toString(),
        isReadOnly: () => EditorView.last.state.readOnly,
        title: () => window.take("set-window-title").at(-1)?.newTitle,
        reply: (event, data) => window.receive(event, { ...ids, ...data }),
        saves: () => window.take("save-text-file").map(({ fileName, fileContents, saveId }) => {
            lastSaveId = saveId;
            return [fileName, fileContents];
        }),
        /** The main process has written the text of the last request that the test has looked at */
        confirm: () => window.receive("update-text-editor-modified-status", { ...ids, saveId: lastSaveId }),
    };
}

test("a file is read, edited and saved in the window of the editor", t => {
    const { page, take, type, shown, title, reply, saves, confirm } = openEditorWindow(t, { fileName: "/ioc/a.py" });
    assert.deepEqual(take("open-text-file").map(({ fileName, manualOpen }) => [fileName, manualOpen]), [["/ioc/a.py", false]]);
    reply("text-file-contents", { fileName: "/ioc/a.py", fileContent: "pass", readable: true, writable: true });
    assert.equal(shown(), "pass");
    assert.ok(page.has("/ioc/a.py"));
    type("# ");
    assert.equal(title(), "TDM Text Editor -- /ioc/a.py [Modified]");
    page.click("Save File");
    assert.deepEqual(saves(), [["/ioc/a.py", "# pass"]]);
    confirm();
    assert.equal(title().trim(), "TDM Text Editor -- /ioc/a.py");
    page.click("Save File As");
    assert.deepEqual(saves(), [["", "# pass"]]);
    reply("update-text-editor-file-name", { fileName: "/ioc/b.txt" });
    assert.ok(page.has("/ioc/b.txt"));
});

test("switching window titles keeps the edited document name and one unsaved mark", t => {
    const { client, take, type, page, reply, confirm, saves } = openEditorWindow(t, { fileName: "/notes.txt" });
    reply("text-file-contents", { fileName: "/notes.txt", fileContent: "a", readable: true, writable: true });
    type("x");
    const title = () => take("set-window-title").at(-1);
    const toggle = () => { client.toggleWindowTitle(); return title(); };
    const expectModified = (status, expected) => {
        // the main process would discard a window that it knows to be modified when TDM quits, this one asks by itself
        assert.deepEqual([status.newTitle, status.modified], [expected + " [Modified]", ""]);
    };
    expectModified(title(), "TDM Text Editor -- /notes.txt");
    expectModified(toggle(), "/notes.txt");
    expectModified(toggle(), "1-1");
    page.click("Save File");
    saves();
    confirm();
    assert.deepEqual(title(), { windowId: "1-1", newTitle: "1-1", modified: "" });
    toggle();
    assert.equal(toggle().newTitle, "/notes.txt");
});

test("another file opens in a new window, unless the editor is empty", t => {
    const { page, take, type, reply, shown } = openEditorWindow(t);
    const opensNewWindow = () => {
        page.click("Open File");
        return take("open-text-file").map(({ openNewWindow }) => openNewWindow);
    };
    assert.deepEqual(opensNewWindow(), [false]);
    type("x");
    assert.deepEqual(opensNewWindow(), [true]);
    // The second request cannot dismiss the first chooser. Its reply still belongs in a new editor.
    reply("text-file-contents", { fileName: "/a.txt", fileContent: "first choice", readable: true, writable: true });
    assert.equal(shown(), "x");
    assert.deepEqual(take("create-utility-display-window").map(data => data.utilityOptions.fileName), ["/a.txt"]);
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

test("the text of a Text Editor is not lost in a regular display either", t => {
    const { page, receive, take, load, get, client, type } = openEditorWindow(t);
    let lastSaveId;
    const answers = () => take("window-will-be-closed-user-select").map(({ select, dataType, fileContent, saveId }) => {
        lastSaveId = saveId;
        return [select, dataType, dataType === "text" ? fileContent : "", saveId !== undefined];
    });
    const label = widgetTdl("Label", "Label_1", { style: { left: 20, top: 20, width: 100, height: 40 } });
    load([label, widgetTdl("TextEditor", "TextEditor_1", { text: { fileName: "", fileContent: "notes" } })]);
    const close = () => receive("window-will-be-closed", {});
    type("my ");
    close();
    assert.match(page.text(), /Save changes to the text file before closing/);
    page.click("Save");
    assert.deepEqual(answers(), [["save", "text", "my notes", true]]);
    // the file dialog is not modal
    type("all ");
    receive("update-text-editor-file-name", { displayWindowId: "1-1", widgetKey: "TextEditor_1", fileName: "/a/notes.txt" });
    receive("update-text-editor-modified-status", { displayWindowId: "1-1", widgetKey: "TextEditor_1", saveId: lastSaveId });
    close();
    page.click("Save");
    assert.deepEqual(answers(), [["save", "text", "all my notes", false]]);

    // both are modified
    get("Label_1").getStyle().left = 99;
    client.getActionHistory().registerAction();
    close();
    assert.match(page.text(), /Save changes to this display before closing/);
    page.click("Don't Save");
    assert.deepEqual(answers(), []);
    assert.match(page.text(), /Save changes to the text file before closing/);
    page.click("Don't Save");
    assert.deepEqual(answers(), [["don't save", "text", "", false]]);

    // the same before another display comes into the window
    const done = [];
    const replace = () => page.act(() => client.getDisplayWindowFile().askBeforeReplacing("Save changes first?", () => done.push("replaced")));
    client.getActionHistory().markAsSaved();
    replace();
    assert.match(page.text(), /This window has unsaved changes/);
    page.click("Cancel");
    assert.deepEqual(done, []);
    replace();
    page.click("Don't Save");
    assert.deepEqual(done, ["replaced"]);
});

test("the saved window of a Text Editor opens the file that was saved last", t => {
    for (const isDesktop of [true, false]) {
        const { client, reply } = openEditorWindow(t, { fileName: "/a/old.txt" }, { isDesktop });
        reply("text-file-contents", { fileName: "/a/old.txt", fileContent: "text", readable: true, writable: true });
        reply("update-text-editor-file-name", { fileName: "/a/new.txt" });
        const { text } = Object.values(client.getDisplayWindowFile().generateTdl()).find(({ type }) => type === "TextEditor");
        assert.deepEqual([text.fileName, text.fileContent], [isDesktop ? "/a/new.txt" : "/a/old.txt", ""]);
        t.mock.timers.reset();
        t.mock.restoreAll();
    }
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

    // the button that closes the page asks by itself
    const present = Object.getOwnPropertyDescriptor(window, "close");
    t.after(() => present === undefined ? delete window.close : Object.defineProperty(window, "close", present));
    const asked = [];
    window.close = () => asked.push(leave());
    const displayWindowFile = client.getDisplayWindowFile();
    page.act(() => displayWindowFile.askBeforeReplacing("Save changes to this display before closing?", displayWindowFile.closePage));
    assert.deepEqual(asked, []);
    page.click("Don't Save");
    assert.deepEqual(asked, [false]);
});

test("a file of the server cannot be edited in a web page", t => {
    const { page, isReadOnly, reply } = openEditorWindow(t, { fileName: "/ioc/a.db" }, { isDesktop: false });
    reply("text-file-contents", { fileName: "/ioc/a.db", fileContent: "text", readable: true, writable: false });
    assert.equal(isReadOnly(), true);
    assert.equal(page.has("Save File"), false);
    assert.ok(page.has("Save file to this computer"));
});

test("no text can be typed before the file is read", t => {
    for (const [readable, text] of [[true, "text"], [false, ""]]) {
        const { isReadOnly, shown, reply } = openEditorWindow(t, { fileName: "/slow/a.db" });
        assert.equal(isReadOnly(), true);
        reply("text-file-contents", { fileName: "/slow/a.db", fileContent: text, readable, writable: true });
        assert.deepEqual([isReadOnly(), shown()], [false, text]);
        t.mock.timers.reset();
        t.mock.restoreAll();
    }
});

test("a file that comes after the user has typed a text opens in another window", t => {
    const { page, take, type, shown, reply } = openEditorWindow(t);
    const send = () => reply("text-file-contents", { fileName: "/ioc/a.db", fileContent: "text", readable: true, writable: true });
    send();
    assert.equal(shown(), "", "nobody has asked for it");
    page.click("Open File");
    type("draft");
    send();
    assert.equal(shown(), "draft");
    assert.deepEqual(take("create-utility-display-window").map(({ utilityType, utilityOptions }) => [utilityType, utilityOptions.fileName]), [["TextEditor", "/ioc/a.db"]]);
});

test("the user decides about a file that somebody else has changed", t => {
    const { page, receive, type, saves, reply } = openEditorWindow(t, { fileName: "/ioc/a.db" });
    const widgetKey = globals.g_widgets1.getBaseWidgets().keys().next().value;
    reply("text-file-contents", { fileName: "/ioc/a.db", fileContent: "text", readable: true, writable: true });
    type("my ");
    page.click("Save File");
    assert.deepEqual(saves(), [["/ioc/a.db", "my text"]]);
    const overwrites = [];
    for (const answer of ["Cancel", "Save As", "Overwrite"]) {
        receive("ask-before-overwriting", { widgetKey, tdlFileName: "/ioc/a.db", messages: ["The file was changed"] });
        assert.match(page.text(), /The file was changed/);
        page.click(answer);
        overwrites.push(saves());
    }
    assert.deepEqual(overwrites, [[], [["", "my text"]], [["/ioc/a.db", "my text"]]]);
});

test("a late web download belongs only to the document that started it", async t => {
    const { page, client, get, widgets, type } = openEditorWindow(t, {}, { isDesktop: false });
    const editor = get(widgets().getBaseWidgets().keys().next().value);
    const files = client.getDisplayWindowFile();
    const open = (name, text) => files.openTextFileInTextEditorInWebMode(editor, name, new Blob([text]));
    let finish;
    t.mock.method(files, "downloadData", () => new Promise(resolve => { finish = resolve; }));
    for (const edit of [false, true]) {
        await open("A.txt", "xB");
        const writingA = editor.saveFileAs();
        await open("B.txt", "B");
        if (edit) type("x");
        finish(true);
        await writingA;
        await page.settle();
        assert.deepEqual([editor.getFileName(), editor.getFileContent(), editor.getModified()], ["B.txt", edit ? "xB" : "B", edit]);
    }
});

test("a local file in a web page does not replace a text that is not saved", async t => {
    const { page, client, get, widgets, type, shown } = openEditorWindow(t, {}, { isDesktop: false });
    const [widgetKey] = widgets().getBaseWidgets().keys();
    const open = (name, arrayBuffer) => client.getDisplayWindowFile().openTextFileInTextEditorInWebMode(get(widgetKey), name, { arrayBuffer });
    const bytes = (...values) => async () => Uint8Array.from(values).buffer;
    // the file that was chosen last counts, also if another one takes longer
    let finishReading;
    const slow = open("slow.txt", () => new Promise(resolve => { finishReading = resolve; }));
    await open("b.txt", bytes(0x35, 0xb0));
    finishReading(Uint8Array.of(0x41).buffer);
    await slow;
    await page.settle();
    assert.deepEqual([shown(), get(widgetKey).getFileName()], ["5\u00b0", "b.txt"]);
    assert.equal(get(widgetKey).startSaving("").encoding, "latin1");

    type("draft ");
    const { undoDepth } = require("@codemirror/commands");
    assert.equal(undoDepth(EditorView.last.state), 1);
    await open("c.txt", bytes(0xef, 0xbb, 0xbf, 0x43));
    await page.settle();
    assert.match(page.text(), /This window has unsaved changes/);
    page.click("Cancel");
    assert.equal(shown(), "draft 5\u00b0");
    await open("c.txt", bytes(0xef, 0xbb, 0xbf, 0x43));
    await page.settle();
    page.click("Don't Save");
    assert.equal(undoDepth(EditorView.last.state), 0, "a loaded file cannot be undone into its predecessor");
    assert.deepEqual([shown(), get(widgetKey).getModified()], ["\ufeffC", false]);
});

test("undo brings a deleted Text Editor back with its text", t => {
    const { page, client, load, get, widgets, type } = openEditorWindow(t);
    const show = () => load([widgetTdl("TextEditor", "TextEditor_1", { text: { fileName: "", fileContent: "" } })], { mode: "editing" });
    const step = name => page.act(() => client.getDisplayWindowFile()[name]());
    const remove = () => page.act(() => {
        widgets().getWidgetEditor().selectAllWidgets(true);
        widgets().getWidgetCreator().removeSelectedWidgets(true);
        assert.equal(get("TextEditor_1"), undefined);
    });
    const state = () => [get("TextEditor_1").getFileContent(), get("TextEditor_1").getModified()];
    show();
    type("draft");
    remove();
    step("undo");
    assert.deepEqual(state(), ["draft", true]);
    type("my ");
    step("redo");
    assert.equal(get("TextEditor_1"), undefined);
    step("undo");
    assert.deepEqual(state(), ["my draft", true]);

    // the next display can have an editor with the same key
    show();
    remove();
    step("undo");
    assert.deepEqual(state(), ["", false]);
});

test("a changed text that is gone with its embedded display is no unsaved change any more", t => {
    const { load, receive, take, get, page, type } = openEditorWindow(t);
    const tab = name => ({ name, tdlFileName: `${name}.tdl`, macros: [], isWebpage: false });
    load([widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_1", { displays: [tab("notes"), tab("empty")] })]);
    /** Open a tab, the main process reads its file. */
    const showTab = (index, widgets) => {
        page.act(() => get("EmbeddedDisplay_1").selectTab(index, true));
        const { currentTdlFolder, ...request } = take("read-embedded-display-tdl").at(-1);
        const tdl = { Canvas: structuredClone(definitions.defaultCanvasTdl), ...widgets };
        receive("read-embedded-display-tdl-reply", { ...request, fullTdlFileName: `/displays/${request.tdlFileName}`, tdl });
    };
    const modified = () => take("set-window-title").map(({ modified }) => modified);
    showTab(0, { TextEditor_1: widgetTdl("TextEditor", "TextEditor_1", { text: { fileName: "", fileContent: "" } }) });
    type("draft");
    assert.deepEqual(modified(), [" [Modified]"]);
    showTab(1, {});
    assert.deepEqual(modified(), [""]);
});

test("a Text Editor in a regular display keeps its text at undo and redo, and the display its title", t => {
    const { page, client, receive, load, loadTool, get, widgets, take, type, shown } = openEditorWindow(t);
    const label = widgetTdl("Label", "Label_1", { style: { left: 20, top: 20, width: 100, height: 40 } });
    load([label, widgetTdl("TextEditor", "Contents", { text: { fileName: "/ioc/a.db" } })], { mode: "editing", canvas: { windowName: "Dashboard" } });
    // it can have any key, and it can be selected
    page.act(() => get("Contents").simpleSelect(true));
    receive("text-file-contents", { displayWindowId: "1-1", widgetKey: "Contents", fileName: "/ioc/a.db", fileContent: "text", readable: true, writable: true });
    assert.equal(get("Contents").getFileContent(), "text");
    page.act(() => widgets().getWidgetEditor().deselectAllWidgets(true));
    take();
    type("my ");
    assert.equal(widgets().getCanvasWidget().getWindowName(), "Dashboard");
    // the title has the mark once, not for each key, and the main process knows that there is something to save
    assert.deepEqual(take("set-window-title").map(({ newTitle, modified }) => [newTitle.endsWith(" [Modified]"), modified]), [[true, " [Modified]"]]);

    get("Label_1").getStyle().left = 99;
    client.getActionHistory().registerAction();
    take();
    for (const [step, left] of [["undo", 20], ["redo", 99]]) {
        page.act(() => client.getDisplayWindowFile()[step]());
        const editor = get("Contents");
        assert.deepEqual([get("Label_1").getStyle().left, editor.getFileContent(), editor.getModified(), editor.getFileName()], [left, "my text", true, "/ioc/a.db"]);
        assert.equal(shown(), "my text");
    }
    assert.deepEqual(take("open-text-file"), []);

    client.getActionHistory().markAsSaved();
    page.act(() => get("Contents").saveFile());
    const [{ saveId }] = take("save-text-file");
    receive("update-text-editor-modified-status", { displayWindowId: "1-1", widgetKey: "Contents", saveId });
    assert.deepEqual(take("set-window-title").map(({ modified }) => modified), [""]);

    // a dropped file belongs to the display, the editor only takes it in its own window
    window.electronAPI = { getFilePath: file => file.path };
    t.after(() => { delete window.electronAPI; });
    const drop = () => new FileDragAndDrop(client).openFiles([{ path: "/a/b.tdl" }]);
    drop();
    assert.deepEqual(take().filter(({ event }) => event.startsWith("open-") || event.startsWith("create-")).map(({ event, data }) => [event, data.openedByHand]), [["open-tdl-file", true]]);
    loadTool("TextEditor", {}, "TDM Text Editor");
    take();
    drop();
    assert.deepEqual(take("create-utility-display-window").map(({ utilityOptions }) => utilityOptions.fileName), ["/a/b.tdl"]);
});
