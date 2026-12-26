// The actions of a button that open a display in the same window, close the window, or quit TDM.
const test = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const { startTdm, until, electron, built } = require("./support/tdm.cjs");
const { openDisplay, widgetTdl, editing, operating } = require("./support/renderer.cjs");
const { verifyIpcDispWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
const { IpcManagerOnDisplayWindow } = require("../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");
const { FileReader } = built("mainProcess/file/FileReader");
const { BrowserWindow } = electron;

const settled = () => new Promise(resolve => setTimeout(resolve, 30));
const linkedDisplay = (openInSameWindow = true) =>
    ({ type: "OpenDisplay", label: "", fileName: "$(D).tdl", externalMacros: [["D", "next"]], useParentMacros: false, openInSameWindow });
const closeAction = quitTDM => ({ type: "CloseDisplayWindow", label: "", quitTDM });

/** The page of a display with one button, and a prompt that can be answered. */
function createPage(t, action, { mode = "desktop", modified = false } = {}) {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const display = openDisplay([widgetTdl("ActionButton", "ActionButton_1", { actions: [action] })], { mode: editing });
    const client = display.root.getDisplayWindowClient();
    const sent = [], errors = [];
    const prompt = {
        box: undefined,
        createElement(name, info) { prompt.box = info; },
        press(text) {
            const { handleClick } = prompt.box.buttons.find(button => button.text === text);
            prompt.box = undefined;
            handleClick?.();
        },
    };
    const files = new DisplayWindowFile(client);
    const ipc = new IpcManagerOnDisplayWindow(client, 4000);
    ipc.sendFromRendererProcess = (event, data) => {
        verifyIpcDispWinToMainProcEvent(event, data);
        sent.push({ event, data });
    };
    ipc.showError = messages => errors.push(messages);
    Object.assign(client, {
        getMainProcessMode: () => mode, getPrompt: () => prompt, getIpcManager: () => ipc, getDisplayWindowFile: () => files,
        getTdlFolder: () => "/displays", getTdlFileName: () => "/displays/this.tdl", setTdlFileName() {}, updateWindowTitle() {},
    });
    if (modified) {
        display.get("ActionButton_1").getStyle().left += 5;
        display.history.registerAction();
    }
    display.setMode(operating);
    sent.length = 0;
    const events = name => sent.filter(({ event }) => event === name).map(({ data }) => data);
    return { ...display, prompt, ipc, files, sent, events, errors, click: () => display.get("ActionButton_1").executeAction(0) };
}

test("a linked display opens in a new window, or in the same one if the option is on", t => {
    for (const mode of ["desktop", "web"]) {
        for (const openInSameWindow of [true, false]) {
            const page = createPage(t, linkedDisplay(openInSameWindow), { mode });
            page.click();
            const [data] = page.events("open-tdl-file");
            assert.deepEqual([data.tdlFileNames, data.macros, data.currentTdlFolder, data.mode, data.editable, data.windowId],
                [["next.tdl"], [["D", "next"]], "/displays", "operating", true, "1-1"]);
            assert.equal(data.inSameWindow === true, openInSameWindow);
            assert.equal(page.prompt.box, undefined, "there is nothing to ask");
            t.mock.timers.reset();
        }
    }
});

test("changes that are not saved are asked for before the display is replaced", async t => {
    const page = createPage(t, linkedDisplay(), { modified: true });
    page.click();
    assert.deepEqual(page.prompt.box.buttons.map(({ text }) => text), ["Save", "Don't Save", "Cancel"]);
    assert.deepEqual(page.prompt.box.humanReadableMessages, ["Save changes to this display before opening another one?"]);
    page.prompt.press("Cancel");
    assert.deepEqual(page.sent, []);

    page.click();
    page.prompt.press("Don't Save");
    assert.equal(page.events("open-tdl-file").length, 1);
    page.sent.length = 0;

    // the user cancels the file dialog, there is no reply. A later save by hand must not open the other display
    page.click();
    page.prompt.press("Save");
    await settled();
    assert.equal(page.events("save-tdl-file")[0].tdlFileName1, "/displays/this.tdl");
    await page.files.saveTdl("");
    const [first, second] = page.events("save-tdl-file").map(({ saveId }) => saveId);
    page.ipc.handleTdlFileSaved({ newTdlFileName: "/displays/this.tdl", saveId: second });
    assert.equal(page.events("open-tdl-file").length, 0);
    page.ipc.handleTdlFileSaved({ newTdlFileName: "/displays/this.tdl", saveId: first });
    assert.equal(page.events("open-tdl-file").length, 1);
    page.ipc.handleTdlFileSaved({ newTdlFileName: "/displays/this.tdl", saveId: first });
    assert.equal(page.events("open-tdl-file").length, 1, "only once");
});

test("'Quit TDM' quits in desktop mode, in web mode only the page is closed", t => {
    const closed = [];
    globalThis.close = () => closed.push("page");
    t.after(() => delete globalThis.close);
    for (const [mode, quitTDM, events, closedPages] of [
        ["desktop", true, ["quit-tdm-process"], 0], ["desktop", false, ["close-window"], 0], ["desktop", undefined, ["close-window"], 0],
        ["web", true, [], 1], ["web", false, [], 1],
    ]) {
        const page = createPage(t, closeAction(quitTDM ?? false), { mode });
        if (quitTDM === undefined) delete page.get("ActionButton_1").getActions()[0].quitTDM;
        page.click();
        assert.deepEqual(page.sent.map(({ event }) => event), events);
        assert.equal(closed.splice(0).length, closedPages);
        t.mock.timers.reset();
    }
});

test("the display confirms that TDM quits although displays are modified", t => {
    const page = createPage(t, closeAction(true));
    const question = { command: "quit-tdm-process-confirm", messageType: "warning", humanReadableMessages: ["?"], rawMessages: [], buttons: [{ text: "OK" }, { text: "Cancel" }] };
    page.ipc.handleDialogShowMessageBox({ info: structuredClone(question) });
    page.prompt.press("Cancel");
    assert.deepEqual(page.sent, []);
    page.ipc.handleDialogShowMessageBox({ info: structuredClone(question) });
    page.prompt.press("OK");
    assert.deepEqual(page.events("quit-tdm-process"), [{ confirmToQuit: true }]);
});

/** Files on the disk and a display that shows the first one. */
async function openFiles(t) {
    const tdm = await startTdm(t);
    const write = (name, windowName) => {
        const tdl = FileReader.getBlankWhiteTdl();
        tdl.Canvas.windowName = windowName;
        const fileName = join(tdm.folder, name);
        writeFileSync(fileName, JSON.stringify(tdl));
        return fileName;
    };
    const first = write("first.tdl", "First"), second = write("second.tdl", "Second");
    const display = await tdm.open(first);
    const { page } = display.getBrowserWindow();
    const link = (tdlFileName, fields = {}) => page.send("open-tdl-file", {
        tdlFileNames: [tdlFileName], mode: "operating", editable: false, macros: [["P", "x"]],
        currentTdlFolder: tdm.folder, windowId: display.getId(), inSameWindow: true, ...fields,
    });
    return { tdm, display, page, link, first, second, write };
}

test("the main process loads the other file into the same window", async t => {
    const { tdm, display, page, link, first, second } = await openFiles(t);
    await tdm.preloaded();
    const windows = BrowserWindow.getAllWindows().length;
    link("second.tdl");
    await until("the display", () => display.getWindowName() === "Second");
    const update = page.events("new-tdl").at(-1);
    assert.deepEqual([update.tdlFileName, update.baseFolder, update.externalMacros, update.initialModeStr, update.editable],
        [second, tdm.folder, [["P", "x"]], "operating", false]);
    assert.equal(BrowserWindow.getAllWindows().length, windows);
    assert.equal(display.isEditable(), false);

    // the window now belongs to the second file
    assert.equal(tdm.windows.checkExistedDisplayWindow(second, [["P", "x"]]), display);
    assert.equal(tdm.windows.checkExistedDisplayWindow(first, []), undefined);

    // for example a converted StripTool file, its window has another context menu
    const plot = FileReader.getBlankWhiteTdl();
    Object.assign(plot.Canvas, { windowName: "Plot", isUtilityWindow: true });
    writeFileSync(join(tdm.folder, "plot.tdl"), JSON.stringify(plot));
    assert.equal(display.isUtilityWindow(), false);
    link("plot.tdl");
    await until("the plot", () => display.getWindowName() === "Plot");
    assert.equal(display.isUtilityWindow(), true);
});

test("a file that cannot be read leaves the display as it is", async t => {
    const { tdm, display, page, link, first } = await openFiles(t);
    writeFileSync(join(tdm.folder, "broken.tdl"), "{ not a display");
    const updates = page.events("new-tdl").length;
    for (const name of ["missing.tdl", "broken.tdl"]) {
        link(name);
        await until("the message", () => page.events("dialog-show-message-box").length === 1);
        const [{ info }] = page.events("dialog-show-message-box");
        assert.deepEqual([info.messageType, info.humanReadableMessages], ["error", [`Failed to open file ${name}`]]);
        page.received.length = 0;
    }
    assert.equal(display.getTdlFileName(), first);
    assert.equal(page.events("new-tdl").length, 0);
    assert.ok(updates > 0);
});

test("the last of two linked displays is shown, whichever file is read faster", async t => {
    const { display, page, link, second, write } = await openFiles(t);
    const slow = write("slow.tdl", "Slow");
    const readTdlFile = FileReader.readTdlFile;
    let release;
    t.mock.method(FileReader, "readTdlFile", async (name, ...rest) => {
        const result = await readTdlFile(name, ...rest);
        if (name === slow) await new Promise(resolve => release = resolve);
        return result;
    });
    link(slow);
    await until("the first file", () => release);
    link(second);
    await until("the display", () => display.getWindowName() === "Second");
    release();
    await settled();
    assert.equal(display.getTdlFileName(), second);
    assert.equal(page.events("new-tdl").at(-1).tdlFileName, second);
});

test("a late Reload or Save As of the previous display does not reach the new one", async t => {
    const { tdm, display, page, link, first, second } = await openFiles(t);
    const readTdlFile = FileReader.readTdlFile;
    let finishReading, finishSaving;
    t.mock.method(FileReader, "readTdlFile", async (name, ...rest) => {
        const result = await readTdlFile(name, ...rest);
        if (name === first) await new Promise(resolve => finishReading = resolve);
        return result;
    });
    t.mock.method(electron.dialog, "showSaveDialog", () => new Promise(resolve => finishSaving = resolve));
    page.send("reload-tdl-file", { displayWindowId: display.getId(), tdlFileName: first, mode: "operating", editable: true, externalMacros: [] });
    const edited = FileReader.getBlankWhiteTdl();
    edited.Canvas.windowName = "Edited";
    page.send("save-tdl-file", { windowId: display.getId(), tdl: edited, tdlFileName1: "", saveId: 1 });
    await until("the file and the dialog", () => finishReading && finishSaving);
    link(second);
    await until("the display", () => display.getWindowName() === "Second");

    const copy = join(tdm.folder, "copy.tdl");
    finishReading();
    finishSaving({ canceled: false, filePath: copy });
    await until("the copy", () => existsSync(copy));
    await settled();
    assert.equal(JSON.parse(readFileSync(copy, "utf-8")).Canvas.windowName, "Edited");
    // otherwise the next save would write the second display into one of the other files
    assert.deepEqual([display.getTdlFileName(), display.getTdl().Canvas.windowName], [second, "Second"]);
    assert.equal(page.events("new-tdl").at(-1).tdlFileName, second);
    assert.equal(page.events("tdl-file-saved").length, 0);

    page.send("save-tdl-file", { windowId: display.getId(), tdl: display.getTdl(), tdlFileName1: second, saveId: 2 });
    await until("the reply", () => page.events("tdl-file-saved").length === 1);
    assert.deepEqual(page.events("tdl-file-saved")[0], { newTdlFileName: second, saveId: 2 });
});

test("a database file opens its table in a new window", async t => {
    const { tdm, display, link, first } = await openFiles(t);
    writeFileSync(join(tdm.folder, "a.db"), 'record(ai, "A") {}');
    const created = t.mock.method(tdm.windows.getUtilityWindowFactory(), "createUtilityDisplayWindow", async () => undefined);
    link("a.db");
    await until("the table", () => created.mock.callCount() === 1);
    assert.equal(display.getTdlFileName(), first);
});

test("a button quits TDM, also after the main window was closed, and asks in its own display", async t => {
    const { tdm, page, second } = await openFiles(t);
    const other = await tdm.open(second);
    const otherPage = other.getBrowserWindow().page;
    otherPage.edit();
    await until("the modified mark", () => other.isModified());
    tdm.mainWindow().close();
    await until("the main window to close", () => tdm.windows.getMainWindowAgent() === undefined);

    page.send("quit-tdm-process", { confirmToQuit: false });
    await until("the question", () => page.events("dialog-show-message-box").length === 1);
    const [{ info }] = page.events("dialog-show-message-box");
    assert.equal(info.command, "quit-tdm-process-confirm");
    assert.ok(info.humanReadableMessages[0].includes(second));
    assert.equal(tdm.isStopped(), false);

    page.send("quit-tdm-process", { confirmToQuit: true });
    await until("the end", () => tdm.isStopped());
    assert.equal(otherPage.events("window-will-be-closed").length, 0, "no second question");
});

test("a button quits TDM at once when nothing is modified", async t => {
    const { tdm, page } = await openFiles(t);
    page.send("quit-tdm-process", { confirmToQuit: false });
    await until("the end", () => tdm.isStopped());
});
