const test = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { writeFileSync } = require("node:fs");
const { startTdm, until, electron, built } = require("./support/tdm.cjs");
const { FileReader } = built("mainProcess/file/FileReader");
const { openTdlFilesAsRequestedByAnotherInstance } = built("mainProcess/global/tdmInstances");
const { BrowserWindow, dialog } = electron;

const settled = () => new Promise(resolve => setTimeout(resolve, 30));
const openWindows = () => BrowserWindow.getAllWindows();
// Electron does this for the menu item Quit and Cmd+Q
const quitByMenu = () => openWindows().forEach(window => { if (!window.isDestroyed()) window.close(); });

/** Open displays, the first ones with changes, and prepare the hidden windows. */
async function openDisplays(tdm, modified, plain = 0) {
    const pages = [];
    for (let i = 0; i < modified + plain; i++) {
        const agent = await tdm.open(`/${i}.tdl`);
        const { page } = agent.getBrowserWindow();
        if (i < modified) {
            page.edit();
            await until("the modified mark", () => agent.isModified());
        }
        pages.push(page);
    }
    await tdm.preloaded();
    await tdm.windows.createPreviewDisplayWindow();
    return pages;
}

function assertStopped(tdm) {
    assert.deepEqual(openWindows(), []);
    assert.equal(tdm.contexts[0].destroyed, 1, "the services stop once");
}

for (const count of [1, 2, 3]) {
    test(`quit with ${count} modified and 2 other displays waits for each answer`, async t => {
        const tdm = await startTdm(t);
        const pages = await openDisplays(tdm, count, 2);
        const modified = pages.slice(0, count);
        quitByMenu();
        await until("the questions", () => modified.every(page => page.isAsking) && openWindows().length === count);
        await settled();
        assert.deepEqual(openWindows(), modified.map(page => page.window));
        assert.equal(tdm.isStopped(), false);

        for (const page of modified) {
            assert.equal(tdm.isStopped(), false);
            page.answer("don't save");
            await until("the window to close", () => page.window.isDestroyed());
        }
        await until("the end", () => tdm.isStopped());
        assertStopped(tdm);
    });
}

test("Cancel keeps the display and all services, and TDM can quit later", async t => {
    const tdm = await startTdm(t);
    const [page] = await openDisplays(tdm, 1, 1);
    quitByMenu();
    await until("the question", () => page.isAsking && openWindows().length === 1);
    page.answer("cancel");
    await settled();
    assert.deepEqual(openWindows(), [page.window]);
    assert.equal(tdm.isStopped(), false);
    assert.equal(tdm.windows.preloadedDisplayWindowAgent, undefined);
    assert.equal(tdm.windows.previewDisplayWindowAgent, undefined);

    // the hidden windows are gone, the next display must not wait for them
    const next = await tdm.open("/next.tdl");
    assert.equal(next.getBrowserWindow().isVisible(), true);
    await tdm.preloaded();

    quitByMenu();
    quitByMenu();
    await until("the question", () => page.isAsking && openWindows().length === 1);
    assert.equal(page.events("window-will-be-closed").length, 2, "the second quit does not repeat the question");
    page.answer("don't save");
    await until("the end", () => tdm.isStopped());
    assertStopped(tdm);
});

test("the main window with a profile that is being edited is asked as well", async t => {
    const tdm = await startTdm(t);
    await openDisplays(tdm, 0, 1);
    const { page } = tdm.mainWindow();
    page.hasChanges = true;
    quitByMenu();
    await until("the question", () => page.isAsking && openWindows().length === 1);
    page.answer("cancel");
    await settled();
    assert.deepEqual(openWindows(), [page.window]);
    assert.equal(tdm.isStopped(), false);
    quitByMenu();
    await until("the question", () => page.isAsking);
    page.answer("don't save");
    await until("the end", () => tdm.isStopped());
    assertStopped(tdm);
});

test("a failed save stops the end of TDM", async t => {
    const tdm = await startTdm(t);
    const [page] = await openDisplays(tdm, 1);
    quitByMenu();
    await until("the question", () => page.isAsking);
    page.answer("save", join(tdm.folder, "no-such-folder", "0.tdl"));
    await until("the error message", () => page.events("dialog-show-message-box").length === 1);
    assert.deepEqual(openWindows(), [page.window]);
    assert.equal(tdm.isStopped(), false);
});

for (const count of [1, 3]) {
    test(`after the question in the main window ${count} modified displays close without another one`, async t => {
        const tdm = await startTdm(t);
        const pages = await openDisplays(tdm, count, 1);
        const mainPage = tdm.mainWindow().page;
        mainPage.send("quit-tdm-process", { confirmToQuit: false });
        await until("the question", () => mainPage.events("dialog-show-message-box").length === 1);
        const [{ info }] = mainPage.events("dialog-show-message-box");
        assert.equal(info.command, "quit-tdm-process-confirm");
        assert.match(info.humanReadableMessages[0], count === 1 ? /^This display window is modified\n/ : /^These display windows are modified\n/);
        assert.equal(tdm.isStopped(), false);
        assert.ok(pages.every(page => !page.window.isDestroyed()));

        mainPage.send("quit-tdm-process", { confirmToQuit: true });
        await until("the end", () => tdm.isStopped());
        assertStopped(tdm);
        assert.ok(pages.slice(0, count).every(page => page.events("window-will-be-closed").length === 0));
    });
}

test("a window that was not in the question asks by itself", async t => {
    const tdm = await startTdm(t);
    const [page, editor] = await openDisplays(tdm, 1, 1);
    // a text editor only knows about its changes in the page
    editor.hasChanges = true;
    const mainPage = tdm.mainWindow().page;
    mainPage.send("quit-tdm-process", { confirmToQuit: false });
    await until("the question", () => mainPage.events("dialog-show-message-box").length === 1);
    mainPage.send("quit-tdm-process", { confirmToQuit: true });
    await until("the question of the editor", () => editor.isAsking && openWindows().length === 1);
    assert.equal(page.window.isDestroyed(), true);
    assert.equal(tdm.isStopped(), false);
    editor.answer("don't save");
    await until("the end", () => tdm.isStopped());
    assertStopped(tdm);
});

test("the answer of a window counts only for the displays that it has shown", async t => {
    const tdm = await startTdm(t);
    const [first, second] = await openDisplays(tdm, 1, 1);
    const mainPage = tdm.mainWindow().page;
    mainPage.send("quit-tdm-process", { confirmToQuit: false });
    await until("the question", () => mainPage.events("dialog-show-message-box").length === 1);
    // another display is changed, and somebody quits TDM there, too
    second.edit();
    await until("the modified mark", () => tdm.windows.getAgent(second.id).isModified());
    second.send("quit-tdm-process", { confirmToQuit: false });
    await until("the second question", () => second.events("dialog-show-message-box").length === 1);

    mainPage.send("quit-tdm-process", { confirmToQuit: true });
    await until("the own question of the second display", () => second.isAsking);
    assert.equal(first.window.isDestroyed(), true);
    assert.equal(second.window.isDestroyed(), false);
    second.answer("don't save");
    await until("the end", () => tdm.isStopped());
    assertStopped(tdm);
});

test("a cancelled question does not keep the displays that are closed later", async t => {
    const tdm = await startTdm(t);
    const [modified, other] = await openDisplays(tdm, 1, 1);
    other.send("quit-tdm-process", { confirmToQuit: false });
    await until("the question", () => other.events("dialog-show-message-box").length === 1);
    // the user cancels it, the main process is not told
    const [question] = tdm.main._windowsToDiscard.values();
    assert.deepEqual(question, [{ displayWindowId: modified.id, changesId: tdm.windows.getAgent(modified.id).getChangesId() }]);
});

/** The main window asks about one modified display, the user goes on in the display. */
async function askAboutDisplay(t) {
    const tdm = await startTdm(t);
    const [page] = await openDisplays(tdm, 1);
    const mainPage = tdm.mainWindow().page;
    mainPage.send("quit-tdm-process", { confirmToQuit: false });
    await until("the question", () => mainPage.events("dialog-show-message-box").length === 1);
    const agent = tdm.windows.getAgent(page.id);
    return {
        tdm, page, agent,
        async edit() {
            page.edit();
            await until("the modified mark", () => agent.isModified());
        },
        async save() {
            page.hasChanges = false;
            page.send("set-window-title", { windowId: page.id, newTitle: "x", modified: "" });
            await until("the title without the mark", () => !agent.isModified());
        },
        confirm: () => mainPage.send("quit-tdm-process", { confirmToQuit: true }),
    };
}

for (const change of ["saved and edited again", "replaced by another one that is edited"]) {
    test(`a display that was ${change} during the question asks by itself`, async t => {
        const { tdm, page, agent, edit, save, confirm } = await askAboutDisplay(t);
        if (change.startsWith("saved")) {
            await save();
        } else {
            const file = join(tdm.folder, "later.tdl");
            writeFileSync(file, JSON.stringify(FileReader.getBlankWhiteTdl()));
            page.send("open-tdl-file", { tdlFileNames: [file], mode: "operating", editable: true, macros: [], windowId: page.id, inSameWindow: true });
            await until("the other display", () => agent.getTdlFileName() === file);
        }
        await edit();
        confirm();
        await until("the question of the display", () => page.isAsking && openWindows().length === 1);
        assert.equal(tdm.isStopped(), false);
        page.answer("don't save");
        await until("the end", () => tdm.isStopped());
        assertStopped(tdm);
    });
}

test("a display that is edited further during the question is not asked about again", async t => {
    const { tdm, page, edit, confirm } = await askAboutDisplay(t);
    await edit();
    confirm();
    await until("the end", () => tdm.isStopped());
    assert.equal(page.events("window-will-be-closed").length, 0);
});

test("nothing is opened after the last window was closed", async t => {
    const tdm = await startTdm(t);
    let finishReading;
    t.mock.method(FileReader, "readTdlFile", () => new Promise(resolve => { finishReading = resolve; }));
    const opened = tdm.windows.createDisplayWindows(["/slow.tdl"], "operating", false, [], undefined, "0");
    tdm.mainWindow().close();
    await until("the end", () => tdm.isStopped());
    const count = BrowserWindow.windows.length;
    finishReading({ tdl: FileReader.getBlankWhiteTdl(), fullTdlFileName: "/slow.tdl" });
    await opened;
    await settled();
    assert.equal(BrowserWindow.windows.length, count);

    // the same while a profile is being started
    const starting = await startTdm(t, { profile: null });
    const channels = starting.main.getChannelAgentsManager();
    let finishStart;
    channels.createAndInitContext = () => new Promise(resolve => { finishStart = resolve; });
    starting.main.initializeFromProfile("Ops", { fileNames: ["/slow.tdl"], macros: [], cwd: "", alsoOpenDefaults: false });
    const created = t.mock.method(starting.windows, "createDisplayWindows");
    const stopped = t.mock.method(starting.main.getWsOpenerServer(), "quit");
    starting.mainWindow().close();
    await until("the end", () => stopped.mock.callCount() === 1);
    finishStart();
    await settled();
    assert.equal(created.mock.callCount(), 0);
});

test("a web page window that cannot be created does not keep TDM running", async t => {
    const tdm = await startTdm(t);
    const { createDisplayWindowAgent } = tdm.windows;
    t.mock.method(tdm.windows, "createDisplayWindowAgent", (...args) => {
        const agent = createDisplayWindowAgent(...args);
        agent.createWebBrowserWindow = async () => { throw new Error("no window"); };
        return agent;
    });
    await tdm.windows.createWebDisplayWindow("http://127.0.0.1:1/");
    assert.deepEqual(Object.keys(tdm.windows.getAgents()), ["0"]);
    tdm.mainWindow().close();
    await until("the end", () => tdm.isStopped());
});

test("crashed and hanging windows do not keep TDM running", async t => {
    const tdm = await startTdm(t);
    const [crashed, , hanging] = await openDisplays(tdm, 1, 3);
    crashed.window.crash();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    hanging.window.webContents.hanging = true;
    quitByMenu();
    for (let i = 0; i < 200 && openWindows().length > 1; i++) await new Promise(setImmediate);
    assert.deepEqual(openWindows(), [hanging.window]);
    assert.equal(tdm.isStopped(), false);
    t.mock.timers.tick(5000);
    for (let i = 0; i < 200 && !tdm.isStopped(); i++) await new Promise(setImmediate);
    assertStopped(tdm);
    assert.equal(dialog.questions.length, 0);
});

test("a page that crashes while its question is open does not stop the end of TDM", async t => {
    const tdm = await startTdm(t);
    const [page] = await openDisplays(tdm, 1);
    quitByMenu();
    await until("the question", () => page.isAsking && openWindows().length === 1);
    page.window.crash();
    await until("the end", () => tdm.isStopped());
    assertStopped(tdm);
});

test("TDM ends with the last window of the user, the hidden windows do not count", async t => {
    const tdm = await startTdm(t);
    const [page] = await openDisplays(tdm, 0, 1);
    tdm.mainWindow().close();
    await settled();
    assert.equal(tdm.windows.getMainWindowAgent(), undefined);
    assert.equal(tdm.isStopped(), false);
    assert.equal(openWindows().length, 3);
    page.window.close();
    await until("the end", () => tdm.isStopped());
    assertStopped(tdm);
});

test("no hidden window is created after the last window was closed", async t => {
    const tdm = await startTdm(t, { page: { rendersAtOnce: false } });
    tdm.open("/a.tdl");
    await until("the display", () => openWindows().length === 2);
    openWindows().forEach(window => window.close());
    await settled();
    assertStopped(tdm);
});

test("closing the main window while it is loading ends TDM", async t => {
    const tdm = await startTdm(t, { loads: false, profile: null, args: { fileNames: ["/a.tdl"] } });
    const stopped = t.mock.method(tdm.main.getWsOpenerServer(), "quit");
    tdm.mainWindow().close();
    await settled();
    assert.equal(stopped.mock.callCount(), 1);
    assert.equal(BrowserWindow.windows.length, 1, "the files of the command line are not opened any more");
});

test("a display from the file manager works although the main window was closed while it was loading", async t => {
    const tdm = await startTdm(t, { loads: false, profile: null });
    const file = join(tdm.folder, "a.tdl");
    writeFileSync(file, JSON.stringify(FileReader.getBlankWhiteTdl()));
    const opened = openTdlFilesAsRequestedByAnotherInstance([file], tdm.main);
    const display = await until("the display", () => openWindows().find(window => window.page?.events("local-font-names").length > 0));
    tdm.mainWindow().close();
    await opened;
    await until("the local fonts", () => display.page.events("local-font-names").at(-1).localFontNames.length > 0);
    assert.equal(tdm.isStopped(), false);
});
