// How the page of a display shows, saves and opens display files, in desktop mode and in a web browser.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl, definitions, editing, operating, Log } = require("./support/renderer.cjs");
const { openDisplayPage } = require("./support/display-page.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const { verifyIpcDispWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");

/** A page whose user answers the questions with `answers`, undefined is Cancel. */
function open(t, { mode = editing, processMode = "web", answers = [], widgets = [widgetTdl("Label", "Label_1")] } = {}) {
    const questions = [], errors = [], titles = [];
    let fileName = "", titleType;
    const display = openDisplayPage(t, widgets, {
        mode,
        client: {
            getMainProcessMode: () => processMode, getTdlFileName: () => fileName, setTdlFileName: name => { fileName = name; },
            getWindowTitleType: () => titleType, setWindowTitleType: type => { titleType = type; }, updateWindowTitle: () => titles.push([titleType, fileName]),
            getPrompt: () => ({ removeConfirmation() {}, showInputBox: async question => { questions.push(question); return answers.shift(); } }),
        },
    });
    Object.assign(display.client.getIpcManager(), { showError: (...messages) => errors.push(messages.flat().join(" ")), handleDialogShowMessageBox() {} });
    const sent = name => display.requests.filter(({ event }) => event === name).map(({ event, data }) => {
        verifyIpcDispWinToMainProcEvent(event, JSON.parse(JSON.stringify(data)));
        return data;
    });
    return { ...display, questions, errors, titles, sent };
}

test("in a browser a converted display is saved under a new name, or not at all", async t => {
    const { file, questions, sent, tdl } = open(t, { answers: [undefined, "/ops/pump.tdl", "/ops/new.tdl"] });
    assert.equal(await file.saveTdl("/ops/pump.bob"), undefined);
    assert.deepEqual([questions[0].defaultContent, sent("save-tdl-file")], ["/ops/pump.tdl", []]);
    const saveId = await file.saveTdl("/ops/pump.bob");
    await file.saveTdl("");
    assert.equal(questions.length, 3);
    // a display file keeps its name without a question
    await file.saveTdl("/ops/a.tdl");
    assert.equal(questions.length, 3);
    const requests = sent("save-tdl-file");
    assert.deepEqual(requests.map(({ tdlFileName1 }) => tdlFileName1), ["/ops/pump.tdl", "/ops/new.tdl", "/ops/a.tdl"]);
    assert.deepEqual([requests[0].saveId, Object.keys(requests[0].tdl)], [saveId, Object.keys(tdl())]);
});

test("a file on the server opens by its name", async t => {
    const { file, questions, sent } = open(t, { answers: [undefined, "/ops/a.tdl"], mode: operating });
    await file.openServerTdlFileInWebMode();
    assert.deepEqual([questions.length, sent("open-tdl-file")], [1, []]);
    await file.openServerTdlFileInWebMode();
    await file.openServerTdlFileInWebMode("b.tdl", { macros: [["P", "1"]], currentTdlFolder: "/ops", editable: false });
    assert.equal(questions.length, 2);
    // only the first one gets the macros of the command line, the other one is a link
    const fields = ({ tdlFileNames, mode, editable, macros, currentTdlFolder, openedByHand }) => [tdlFileNames, mode, editable, macros, currentTdlFolder, openedByHand];
    assert.deepEqual(sent("open-tdl-file").map(fields), [
        [["/ops/a.tdl"], "operating", true, [], undefined, true], [["b.tdl"], "operating", false, [["P", "1"]], "/ops", false],
    ]);

    const desktop = open(t, { processMode: "desktop", answers: ["/ops/a.tdl"] });
    await desktop.file.openServerTdlFileInWebMode();
    await desktop.file.openLocalTdlFileInWebMode();
    assert.deepEqual([desktop.questions, desktop.requests.filter(({ event }) => event === "open-tdl-file")], [[], []]);
});

test("a browser with file dialogs uses them, and closing a dialog is no error", async t => {
    t.mock.method(Log, "error", () => {});
    const { file, sent, errors } = open(t);
    t.after(() => { delete globalThis.showOpenFilePicker; delete globalThis.showSaveFilePicker; });
    const abort = () => Promise.reject(new DOMException("The user aborted a request.", "AbortError"));
    const tdl = { Canvas: structuredClone(definitions.defaultCanvasTdl) };

    globalThis.showOpenFilePicker = abort;
    await file.openLocalTdlFileInWebMode();
    assert.deepEqual([sent("open-tdl-file"), errors], [[], []]);
    globalThis.showOpenFilePicker = async () => [{ getFile: async () => new File([JSON.stringify(tdl)], "a.tdl") }];
    await file.openLocalTdlFileInWebMode();
    const [request] = sent("open-tdl-file");
    // the name is empty, because it would be a file on the server
    assert.deepEqual([request.tdl, request.tdlFileNames, request.mode, request.openedByHand], [tdl, [""], "editing", true]);
    globalThis.showOpenFilePicker = () => Promise.reject(new Error("not allowed"));
    await file.openLocalTdlFileInWebMode();
    assert.equal(errors.splice(0).length, 1);

    const written = [];
    let suggested;
    globalThis.showSaveFilePicker = async options => {
        suggested = options.suggestedName;
        return { createWritable: async () => ({ write: async blob => written.push(await blob.text()), close: async () => written.push("closed") }) };
    };
    assert.equal(await file.downloadData(new Blob(["data"]), "/ops/a.tdl"), true);
    assert.deepEqual([suggested, written], ["a.tdl", ["data", "closed"]]);
    globalThis.showSaveFilePicker = abort;
    assert.equal(await file.downloadData(new Blob(["data"]), "a.tdl"), false);
    assert.deepEqual(errors, []);
    globalThis.showSaveFilePicker = () => Promise.reject(new Error("disk full"));
    assert.equal(await file.downloadData(new Blob(["data"]), "a.tdl"), false);
    assert.match(errors[0], /disk full/);
});

test("a new display replaces the present one on the page, with its title, macros and an empty history", t => {
    const { file, page, manager, history, titles } = open(t, { processMode: "desktop" });
    page.act(() => { manager().getBaseWidget("Label_1").getStyle().left = 7; history.registerAction(); });
    assert.equal(history.getModified(), true);
    const label = widgetTdl("Label", "Label_2", { text: { text: "Pressure $(P)" } });
    const show = (windowName, fileName, mode, macros = []) => page.act(() =>
        file.updateTdl({ Canvas: { ...structuredClone(definitions.defaultCanvasTdl), windowName, macros: [["P", "canvas"]] }, Label_2: structuredClone(label) }, fileName, mode, true, macros, true));

    show("Vacuum", "/ops/v.tdl", "operating");
    assert.deepEqual([page.text(), history.getModified(), history.getCurrentTdlIndex()], ["Pressure canvas", false, 0]);
    assert.deepEqual(titles.at(-1), ["window-name", "/ops/v.tdl"]);
    assert.equal(manager().isEditing(), false);

    // the macros that the user or a button gives win
    show(" ", "/ops/w.tdl", "operating", [["P", "2"]]);
    assert.deepEqual([page.text(), titles.at(-1)], ["Pressure 2", ["file-name", "/ops/w.tdl"]]);
    show("", "/ops/w.tdl", "editing");
    assert.deepEqual([page.text().endsWith("Pressure canvas"), manager().isEditing()], [true, true]);
});

test("undo and redo show the display of that step, and only while it is edited", t => {
    const display = open(t, { processMode: "desktop" });
    const { file, page, manager, history } = display;
    display.select("Label_1");
    for (const text of ["one", "two"]) display.edit("Text/Text", text);
    const shown = () => ["one", "two"].filter(text => page.has(text));
    assert.deepEqual(shown(), ["two"]);
    page.act(file.undo);
    assert.deepEqual([shown(), history.getModified()], [["one"], true]);
    page.act(file.undo);
    assert.deepEqual([shown(), history.getModified()], [[], false]);
    page.act(file.undo);
    page.act(file.redo);
    page.act(file.redo);
    page.act(file.redo);
    assert.deepEqual([shown(), history.getModified()], [["two"], true]);

    page.act(() => { manager().getRoot().getWindowState().setState(operating); });
    page.act(file.undo);
    assert.deepEqual(shown(), ["two"]);
});

test("the address of a web page has the whole name of its file, whatever characters are in there", t => {
    const { client, load } = openWindow(t, { isDesktop: false });
    load([]);
    let address = "";
    t.mock.method(globalThis.history, "replaceState", (state, title, url) => { address = url; });
    for (const fileName of ["/lab/run+A&B#1.tdl", "/lab/100% a?b=c.tdl", "/lab/\u03b1.tdl"]) {
        client.setTdlFileName(fileName);
        client.updateWindowTitle();
        const { searchParams, hash } = new URL(address, "http://localhost");
        assert.deepEqual([[...searchParams.keys()], searchParams.get("file"), hash], [["displayWindowId", "file"], fileName, ""]);
    }
});

test("a page of the web server works in web mode, also in a window of TDM", t => {
    const { client } = openWindow(t);
    assert.equal(client.getMainProcessMode(), "desktop");
    globalThis.pageToken = "abc";
    t.after(() => { delete globalThis.pageToken; });
    assert.equal(client.getMainProcessMode(), "web");
});
