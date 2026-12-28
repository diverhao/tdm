const test = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { readFileSync, writeFileSync } = require("node:fs");
const { startTdm, until, profilesJson, electron, built } = require("./support/tdm.cjs");
const { FileReader } = built("mainProcess/file/FileReader");
const { WrittenWords } = built("common/WrittenWords");
const { openTdlFilesAsRequestedByAnotherInstance } = built("mainProcess/global/tdmInstances");
const { BrowserWindow, Menu, app, dialog } = electron;

const pageOf = agent => agent.getBrowserWindow().page;
const settled = () => new Promise(resolve => setTimeout(resolve, 30));

test("a display without changes closes on the first click, without a question", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const window = display.getBrowserWindow();
    window.close();
    await until("the window to close", () => window.isDestroyed());
    assert.equal(tdm.windows.getAgent(display.getId()), undefined);
    assert.equal(display.getBrowserWindow(), undefined);
    assert.equal(tdm.isStopped(), false);
});

test("the mouse wheel never zooms into the wrong direction", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const { page, webContents } = display.getBrowserWindow();
    const factors = [];
    webContents.setZoomFactor = factor => factors.push(factor);
    // the menu has 25 % to 500 %
    for (const [factor, zoomDirection] of [[5, "in"], [2.5, "in"], [2, "in"], [1.5, "in"], [5, "out"], [0.25, "out"]]) {
        webContents.getZoomFactor = () => factor;
        const count = factors.length;
        page.send("zoom-window", { displayWindowId: display.getId(), zoomDirection });
        await until("the zoom", () => factors.length > count);
    }
    assert.deepEqual(factors, [5, 2.5, 2, 1.55, 4.95, 0.25]);
});

test("TDM ends after the release of a push button that was held down in its last window", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    tdm.mainWindow().close();
    await until("the main window to close", () => tdm.mainWindow() === undefined);
    const writes = [];
    let connect;
    const connected = new Promise(resolve => {
        connect = () => resolve({ getAccessRight: () => 3, put: async value => writes.push([value, tdm.isStopped()]) });
    });
    tdm.main.getChannelAgentsManager().getConnection = () => ({
        retain() {}, release() {}, cancelRequests() {}, connect: () => connected, getWrittenWords: () => new WrittenWords(),
    });
    display.getDisplayWindowChannelsManager().getHeldPushButtons().hold({ widgetKey: "BooleanButton_1", channelName: "ca://A", value: 0 });
    const quit = t.mock.method(app, "quit", () => {});
    display.getBrowserWindow().destroy();
    // Electron ends the program after the last window is closed
    const event = { preventDefault: t.mock.fn() };
    app.emit("will-quit", event);
    await settled();
    assert.deepEqual([event.preventDefault.mock.callCount(), tdm.isStopped(), quit.mock.callCount()], [1, false, 0]);
    connect();
    await until("the end", () => tdm.isStopped());
    assert.deepEqual([writes, quit.mock.callCount(), app.listenerCount("will-quit")], [[[0, false]], 1, 0]);
});

test("more clicks on the close button do not discard the changes while the question is open", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const page = pageOf(display);
    page.hasChanges = true;
    for (let i = 0; i < 3; i++) page.window.close();
    await until("the question", () => page.isAsking);
    page.window.close();
    await settled();
    assert.equal(page.window.isDestroyed(), false);
    assert.equal(page.events("window-will-be-closed").length, 1);

    page.answer("cancel");
    await settled();
    assert.equal(page.window.isDestroyed(), false);
    page.window.close();
    await until("the second question", () => page.isAsking);
    page.answer("don't save");
    await until("the window to close", () => page.window.isDestroyed());
});

test("Save closes the window only if the file is saved", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const page = pageOf(display);
    page.hasChanges = true;

    page.window.close();
    await until("the question", () => page.isAsking);
    page.answer("save", join(tdm.folder, "no-such-folder", "a.tdl"));
    await until("the error message", () => page.events("dialog-show-message-box").length === 1);
    assert.equal(page.window.isDestroyed(), false);

    // an exception while saving must not make the window close without a question
    const file = display.getDisplayWindowFile();
    const saveFile = file.saveFile;
    file.saveFile = async () => { throw new Error("disk is gone"); };
    page.window.close();
    await until("the second question", () => page.isAsking);
    page.answer("save", join(tdm.folder, "a.tdl"));
    await until("the second error message", () => page.events("dialog-show-message-box").length === 2);
    file.saveFile = saveFile;

    page.window.close();
    await until("the third question", () => page.isAsking);
    page.answer("save", join(tdm.folder, "a.tdl"));
    await until("the window to close", () => page.window.isDestroyed());
    assert.equal(readFileSync(join(tdm.folder, "a.tdl"), "utf8"), "{}");
});

test("changes that are made while the file dialog of a closing window is open are asked for again", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("");
    const page = pageOf(display);
    const file = join(tdm.folder, "a.tdl");
    let finishSaving;
    t.mock.method(dialog, "showSaveDialog", () => new Promise(resolve => finishSaving = resolve));
    page.hasChanges = true;
    page.window.close();
    await until("the question", () => page.isAsking);
    page.answer("save", "", { saveId: 4 });
    await until("the dialog", () => finishSaving);
    finishSaving({ canceled: false, filePath: file });
    await until("the second question", () => page.isAsking);
    assert.deepEqual(page.events("tdl-file-saved"), [{ newTdlFileName: file, saveId: 4 }]);
    assert.equal(readFileSync(file, "utf8"), "{}");
    assert.deepEqual([page.window.isDestroyed(), display.getTdlFileName()], [false, file]);

    // the name is known now
    page.answer("save", file);
    await until("the window to close", () => page.window.isDestroyed());

    // without newer changes the page has nothing to ask
    const other = pageOf(await tdm.open(""));
    other.hasChanges = true;
    other.window.close();
    await until("the question", () => other.isAsking);
    other.hasChanges = false;
    finishSaving = undefined;
    other.answer("save", "", { saveId: 1 });
    await until("the dialog", () => finishSaving);
    finishSaving({ canceled: false, filePath: join(tdm.folder, "b.tdl") });
    await until("the window to close", () => other.window.isDestroyed());
});

test("a window that closes does not overwrite what somebody else has saved without a question", async t => {
    const tdm = await startTdm(t);
    const file = join(tdm.folder, "a.tdl");
    writeFileSync(file, JSON.stringify(FileReader.getBlankWhiteTdl()));
    const display = await tdm.open(file, (await FileReader.readTdlFile(file)).tdl);
    const page = pageOf(display);
    page.hasChanges = true;
    const save = overwrite => page.send("window-will-be-closed-user-select", {
        displayWindowId: page.id, widgetKey: "", select: "save", fileName: file, fileContent: "{}", dataType: "tdl", overwrite,
    });
    const questions = () => page.events("ask-before-overwriting");
    writeFileSync(file, "other work");

    page.window.close();
    await until("the first question", () => page.isAsking);
    save();
    await until("the second question", () => questions().length === 1);
    assert.deepEqual([questions()[0].tdlFileName, questions()[0].saveId], [file, undefined]);
    page.window.close();
    await settled();
    assert.equal(page.window.isDestroyed(), false, "the window waits for the answer");
    assert.equal(page.events("window-will-be-closed").length, 1);
    page.answer("cancel");
    await settled();
    assert.equal(readFileSync(file, "utf8"), "other work");

    page.window.close();
    await until("the first question again", () => page.isAsking);
    save(true);
    await until("the window to close", () => page.window.isDestroyed());
    assert.equal(readFileSync(file, "utf8"), "{}");
});

test("the main window waits for the decision about a profile that is being edited", async t => {
    const tdm = await startTdm(t);
    await tdm.open("/a.tdl");
    const window = tdm.mainWindow();
    const { page } = window;
    page.hasChanges = true;
    for (let i = 0; i < 3; i++) window.close();
    await until("the question", () => page.isAsking);
    window.close();
    await settled();
    assert.equal(window.isDestroyed(), false);
    assert.equal(page.events("window-will-be-closed").length, 1);
    page.answer("cancel");
    await settled();
    assert.equal(window.isDestroyed(), false);

    // the user cannot save, the window and the edits stay
    const file = tdm.windows.getMainWindowAgent().getMainWindowFile();
    const { saveProfiles } = file;
    file.saveProfiles = async () => false;
    window.close();
    await until("the second question", () => page.isAsking);
    page.modifiedProfiles = profilesJson("Ops", "New");
    page.answer("save");
    await settled();
    assert.equal(window.isDestroyed(), false);

    file.saveProfiles = saveProfiles;
    window.close();
    await until("the third question", () => page.isAsking);
    page.answer("save");
    await until("the window to close", () => window.isDestroyed());
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(tdm.settings, "utf8"))), ["For All Profiles", "Ops", "New"]);
    assert.equal(tdm.windows.getMainWindowAgent(), undefined);
    assert.equal(tdm.isStopped(), false, "the display is still open");
});

test("a main window that cannot answer closes without a question", async t => {
    const tdm = await startTdm(t);
    await tdm.open("/a.tdl");
    // the page crashes while its question is open
    let window = tdm.mainWindow();
    window.page.hasChanges = true;
    window.close();
    await until("the question", () => window.page.isAsking);
    window.crash();
    assert.equal(window.isDestroyed(), true);

    const reopen = async () => {
        await tdm.windows.bringUpMainWindow();
        window = await until("the main window", () => tdm.mainWindow()?.page?.events("after-main-window-gui-created").length > 0 && tdm.mainWindow());
    };
    await reopen();
    window.page.socket.terminate();
    await until("the lost connection", () => tdm.main.getIpcManager().getClients()["0"] === undefined);
    window.close();
    assert.equal(window.isDestroyed(), true);

    await reopen();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    window.webContents.hanging = true;
    window.close();
    t.mock.timers.tick(4900);
    await new Promise(setImmediate);
    assert.equal(window.isDestroyed(), false);
    t.mock.timers.tick(200);
    await new Promise(setImmediate);
    await new Promise(setImmediate);
    assert.equal(window.isDestroyed(), true);
    assert.equal(dialog.questions.length, 0);
});

test("the native menu of an input field has only the text commands", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const menus = [];
    t.mock.method(Menu.prototype, "popup", function () { menus.push(this.items.map(({ label }) => label)); });
    const { webContents } = display.getBrowserWindow();
    webContents.emit("context-menu", {}, { isEditable: true });
    webContents.emit("context-menu", {}, { isEditable: false });
    assert.deepEqual(menus, [["Cut", "Copy", "Paste"]]);
});

test("a window with a crashed page closes on the first click, a hidden one is removed", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    await tdm.preloaded();
    const page = pageOf(display);
    page.edit();
    await until("the modified mark", () => display.isModified());
    page.window.crash();
    assert.equal(page.window.isDestroyed(), false);
    page.window.close();
    assert.equal(page.window.isDestroyed(), true);
    assert.equal(dialog.questions.length, 0);

    const hidden = tdm.windows.preloadedDisplayWindowAgent.getBrowserWindow();
    hidden.crash();
    assert.equal(hidden.isDestroyed(), true);
    assert.equal(tdm.windows.preloadedDisplayWindowAgent, undefined);
    const next = await tdm.open("/b.tdl");
    assert.equal(next.getBrowserWindow().isVisible(), true);
});

test("a file is opened only once, unless the page of its window has crashed", async t => {
    const tdm = await startTdm(t);
    const first = await tdm.open("/a.tdl");
    assert.equal(await tdm.open("/a.tdl"), undefined);
    first.getBrowserWindow().crash();
    const second = await tdm.open("/a.tdl");
    assert.notEqual(second.getId(), first.getId());
    assert.equal(first.getBrowserWindow().isDestroyed(), false, "the user still sees which display was lost");
    assert.equal(await tdm.open("/a.tdl"), undefined);
});

test("a hanging page: a window without changes closes by itself, otherwise the system asks", async t => {
    const tdm = await startTdm(t);
    const [plain, edited] = [await tdm.open("/a.tdl"), await tdm.open("/b.tdl")];
    pageOf(edited).edit();
    await until("the modified mark", () => edited.isModified());
    const windows = [plain, edited].map(agent => agent.getBrowserWindow());

    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const window of windows) {
        window.webContents.hanging = true;
        window.close();
    }
    t.mock.timers.tick(4900);
    await new Promise(setImmediate);
    assert.deepEqual(windows.map(window => window.isDestroyed()), [false, false]);
    t.mock.timers.tick(200);
    await new Promise(setImmediate);
    assert.deepEqual(windows.map(window => window.isDestroyed()), [true, false]);
    assert.equal(dialog.questions.length, 1);

    // the user has pressed Cancel, and decides differently the next time
    let answer;
    dialog.answer = new Promise(resolve => { answer = resolve; });
    windows[1].emit("unresponsive");
    windows[1].close();
    windows[1].close();
    await new Promise(setImmediate);
    assert.equal(dialog.questions.length, 2, "one question at a time");
    answer(0);
    await new Promise(setImmediate);
    await new Promise(setImmediate);
    assert.equal(windows[1].isDestroyed(), true);
});

test("a window without connection does not lose its changes silently", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const page = pageOf(display);
    page.edit();
    await until("the modified mark", () => display.isModified());
    page.socket.terminate();
    await until("the lost connection", () => tdm.main.getIpcManager().getClients()[display.getId()] === undefined);
    page.window.close();
    await settled();
    assert.equal(dialog.questions.length, 1);
    assert.equal(page.window.isDestroyed(), false);

    // the page is asked again when it has a new connection
    await page.connect(true);
    await until("the new connection", () => tdm.main.getIpcManager().getClients()[display.getId()] !== undefined);
    page.window.close();
    await until("the question", () => page.isAsking);
    // the answer gets lost with this connection
    page.isAsking = false;
    page.socket.terminate();
    await until("the lost connection", () => tdm.main.getIpcManager().getClients()[display.getId()] === undefined);
    await page.connect(true);
    await until("the new connection", () => tdm.main.getIpcManager().getClients()[display.getId()] !== undefined);
    page.window.close();
    await until("the question again", () => page.isAsking);
});

test("a window whose page may have changes that it could not report asks before it closes", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const page = pageOf(display);
    const isConnected = id => tdm.main.getIpcManager().getClients()[id] !== undefined;
    page.socket.terminate();
    await until("the lost connection", () => !isConnected(display.getId()));
    assert.equal(display.isModified(), false);
    page.window.close();
    await settled();
    assert.deepEqual([dialog.questions.length, page.window.isDestroyed()], [1, false]);
    dialog.answer = 0;
    page.window.close();
    await until("the window to close", () => page.window.isDestroyed());
});

test("a main window without connection asks as long as the profiles can be edited", async t => {
    const tdm = await startTdm(t, { profile: null });
    const { page } = tdm.mainWindow();
    page.socket.terminate();
    await until("the lost connection", () => tdm.main.getIpcManager().getClients()["0"] === undefined);
    page.window.close();
    await settled();
    assert.deepEqual([dialog.questions.length, page.window.isDestroyed()], [1, false]);
    dialog.answer = 0;
    page.window.close();
    await until("the main window to close", () => page.window.isDestroyed());
});

test("a main window without connection closes without a question after the user has chosen a profile", async t => {
    const tdm = await startTdm(t);
    await tdm.open("/a.tdl");
    const { page } = tdm.mainWindow();
    page.socket.terminate();
    await until("the lost connection", () => tdm.main.getIpcManager().getClients()["0"] === undefined);
    page.window.close();
    assert.deepEqual([dialog.questions.length, page.window.isDestroyed()], [0, true]);
});

for (const state of ["has no connection", "hangs"]) {
    test(`a main window that ${state} asks although a file from outside has started a profile, its editor may be open`, async t => {
        const tdm = await startTdm(t, { profile: null });
        const { page } = tdm.mainWindow();
        const file = join(tdm.folder, "a.tdl");
        writeFileSync(file, JSON.stringify(FileReader.getBlankWhiteTdl()));
        await openTdlFilesAsRequestedByAnotherInstance([file], tdm.main);
        await until("the profile", () => page.events("after-profile-selected").length === 1);
        if (state === "hangs") {
            t.mock.timers.enable({ apis: ["setTimeout"] });
            page.window.webContents.hanging = true;
            page.window.close();
            t.mock.timers.tick(5100);
        } else {
            page.socket.terminate();
            await until("the lost connection", () => tdm.main.getIpcManager().getClients()["0"] === undefined);
            page.window.close();
        }
        for (let i = 0; i < 4; i++) await new Promise(setImmediate);
        assert.deepEqual([dialog.questions.length, page.window.isDestroyed()], [1, false]);
    });
}

test("the next display uses the hidden window, and only then the next hidden window is created", async t => {
    const tdm = await startTdm(t);
    // the main window only: no hidden window until it is needed
    assert.equal(BrowserWindow.windows.length, 1);
    const first = await tdm.open("/a.tdl");
    await tdm.preloaded();
    const hidden = tdm.windows.preloadedDisplayWindowAgent;
    assert.equal(hidden.getBrowserWindow().isVisible(), false);

    pageOf(hidden).rendersAtOnce = false;
    const focusCount = app.focusCount;
    const opening = tdm.open("/b.tdl");
    await until("the display to arrive", () => pageOf(hidden).events("new-tdl").length === 2);
    assert.equal(BrowserWindow.windows.length, 3, "nothing else starts while the display is rendering");
    assert.equal(hidden.getBrowserWindow().isVisible(), false);
    pageOf(hidden).render(pageOf(hidden).events("new-tdl")[1]);
    assert.equal(await opening, hidden);
    assert.equal(hidden.getBrowserWindow().isVisible(), true);
    await tdm.preloaded();
    assert.notEqual(tdm.windows.preloadedDisplayWindowAgent, hidden);
    assert.equal(BrowserWindow.windows.length, 4);
    // a display comes to the front, a window that is created in the background does not
    assert.equal(app.focusCount - focusCount, process.platform === "darwin" ? 1 : 0);
    assert.deepEqual([first.getTdlFileName(), hidden.getTdlFileName()], ["/a.tdl", "/b.tdl"]);
});

test("a page that never reports its display does not stop the next hidden window", async t => {
    const tdm = await startTdm(t, { page: { rendersAtOnce: false } });
    t.mock.timers.enable({ apis: ["setTimeout"] });
    tdm.open("/a.tdl");
    t.mock.timers.tick(900);
    assert.equal(tdm.windows.preloadedDisplayWindowAgent, undefined);
    t.mock.timers.tick(200);
    assert.notEqual(tdm.windows.preloadedDisplayWindowAgent, undefined);
});

test("only the reply to the latest display counts", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const page = pageOf(display);
    page.rendersAtOnce = false;
    const lifeCycle = display.getDisplayWindowLifeCycleManager();
    const [large, small] = [lifeCycle.updateTdl(), lifeCycle.updateTdl()];
    assert.equal(await large, false, "a replaced display settles at once");
    await until("both displays", () => page.events("new-tdl").length === 3);
    const [, first, second] = page.events("new-tdl");
    const done = small.then(() => "rendered");
    page.render(first);
    assert.equal(await Promise.race([done, settled()]), undefined);
    page.render(second);
    assert.equal(await done, "rendered");

    // a window that closes in the meantime does not keep anybody waiting
    const pending = lifeCycle.updateTdl();
    page.window.destroy();
    assert.equal(await pending, false);
    assert.equal(await lifeCycle.updateTdl(), false);
});

test("a display that was on its way when the connection was lost is sent again", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const page = pageOf(display);
    page.socket.terminate();
    await until("the lost connection", () => tdm.main.getIpcManager().getClients()[display.getId()] === undefined);
    const updated = display.getDisplayWindowLifeCycleManager().updateTdl();
    await page.connect(true);
    assert.equal(await updated, true);
    assert.equal(page.events("new-tdl").length, 2);
    // the first display comes together with the profile, a page that got neither needs both
    assert.equal(page.events("selected-profile-contents").length, 2);
});

test("a display that can be edited is the same with and without a hidden window", async t => {
    const tdm = await startTdm(t);
    const options = { mode: "editing", editable: false };
    const fresh = await tdm.open("/a.tdl", undefined, options);
    await tdm.preloaded();
    const hidden = tdm.windows.preloadedDisplayWindowAgent;
    const prepared = await tdm.open("/b.tdl", undefined, options);
    assert.equal(prepared, hidden);
    assert.deepEqual([fresh.isEditable(), prepared.isEditable()], [true, true]);
});

test("a hidden window whose page cannot be loaded is removed, and its display is reported", async t => {
    const tdm = await startTdm(t);
    const { load } = BrowserWindow;
    t.after(() => { BrowserWindow.load = load; });
    let fail;
    BrowserWindow.load = (window, url) => window.options.show ? load(window, url) : new Promise((_, reject) => { fail = () => reject(new Error("ERR_FAILED")); });
    await tdm.open("/a.tdl");
    const hidden = await until("the hidden window", () => fail && tdm.windows.preloadedDisplayWindowAgent);
    const failFirst = fail;
    // the file gets the hidden window, which is still loading
    tdm.open("/b.tdl");
    assert.equal(tdm.windows.preloadedDisplayWindowAgent, undefined);
    const { page } = tdm.mainWindow();
    failFirst();
    await until("the message", () => page.events("dialog-show-message-box").length === 1);
    assert.deepEqual(page.events("dialog-show-message-box")[0].info.humanReadableMessages, ["Failed to open file /b.tdl"]);
    assert.equal(tdm.windows.getAgent(hidden.getId()), undefined);

    // one that nobody uses yet goes away silently
    const next = await until("the next hidden window", () => fail !== failFirst && tdm.windows.preloadedDisplayWindowAgent);
    fail();
    await until("the end of the hidden window", () => tdm.windows.getAgent(next.getId()) === undefined);
    assert.equal(tdm.windows.preloadedDisplayWindowAgent, undefined);
    assert.equal(page.events("dialog-show-message-box").length, 1);
});

for (const name of ["main window", "display"]) {
    test(`a late check of the old connection does not close a ${name} that is asking the user`, async t => {
        const tdm = await startTdm(t, { profile: name === "display" ? "Ops" : null });
        const display = name === "display" ? await tdm.open("/a.tdl") : undefined;
        const window = display?.getBrowserWindow() ?? tdm.mainWindow();
        const { page } = window;
        page.hasChanges = true;
        const id = display?.getId() ?? "0";
        t.mock.timers.enable({ apis: ["setTimeout"] });
        const turns = async isReady => { for (let i = 0; i < 2000 && !isReady(); i++) await new Promise(setImmediate); assert.ok(isReady()); };
        // the page neither answers nor shows the question
        window.webContents.hanging = true;
        window.close();
        await new Promise(setImmediate);
        window.webContents.hanging = false;
        const oldClient = tdm.main.getIpcManager().getClients()[id];
        const oldSocket = page.socket;
        await page.connect(true);
        await turns(() => ![undefined, oldClient].includes(tdm.main.getIpcManager().getClients()[id]));
        oldSocket.terminate();
        page.isAsking = false;
        window.close();
        await turns(() => page.isAsking);
        t.mock.timers.tick(5000);
        for (let i = 0; i < 20; i++) await new Promise(setImmediate);
        assert.equal(window.isDestroyed(), false);
        assert.equal(dialog.questions.length, 0);
    });
}

test("a hidden window that lost its connection is replaced instead of swallowing the display", async t => {
    const tdm = await startTdm(t);
    await tdm.open("/a.tdl");
    await tdm.preloaded();
    const hidden = tdm.windows.preloadedDisplayWindowAgent;
    pageOf(hidden).socket.terminate();
    await until("the lost connection", () => tdm.main.getIpcManager().getClients()[hidden.getId()] === undefined);
    const display = await tdm.open("/b.tdl");
    assert.notEqual(display, hidden);
    assert.equal(display.getBrowserWindow().isVisible(), true);
    assert.equal(tdm.windows.getAgent(hidden.getId()), undefined);
});

test("a file in the preview window is not an open display", async t => {
    const tdm = await startTdm(t);
    assert.equal(tdm.windows.previewDisplayWindowAgent, undefined);
    const [preview, same] = await Promise.all([tdm.windows.createPreviewDisplayWindow(), tdm.windows.createPreviewDisplayWindow()]);
    assert.equal(preview, same, "all File Browsers share one window");
    preview.setTdlFileName("/a.tdl");
    preview.setMacros([]);

    const display = await tdm.open("/a.tdl");
    assert.notEqual(display, preview);
    assert.equal(preview.getBrowserWindow().isVisible(), false);
    assert.equal(await tdm.open("/a.tdl"), undefined, "an open display only comes to the front");
    if (process.platform === "darwin") {
        const labels = app.dockMenu.items.map(item => item.label);
        assert.deepEqual(labels, ["Main Window", "/a.tdl", undefined, "New TDM"]);
    }
    const info = await tdm.main.getRuntimeInfo({ withThumbnail: false });
    assert.equal(info.find(row => row["Window ID"] === preview.getId()).Visible, "No");

    preview.getBrowserWindow().crash();
    assert.equal(tdm.windows.previewDisplayWindowAgent, undefined);
    assert.notEqual(await tdm.windows.createPreviewDisplayWindow(), undefined, "a new one replaces a crashed one");
});

test("the preview window is created with the first File Browser, as a window or as a widget", async t => {
    const tdm = await startTdm(t);
    const tdl = FileReader.getBlankWhiteTdl();
    await tdm.open("/a.tdl", tdl);
    await settled();
    assert.equal(tdm.windows.previewDisplayWindowAgent, undefined);
    await tdm.open("/b.tdl", { ...tdl, FileBrowser_1: { type: "FileBrowser", widgetKey: "FileBrowser_1" } });
    await until("the preview window", () => tdm.windows.previewDisplayWindowAgent !== undefined);
});

test("utility windows have the same menu with and without a hidden window", async t => {
    const tdm = await startTdm(t);
    const factory = tdm.windows.getUtilityWindowFactory();
    const reloadable = async () => {
        await factory.createUtilityDisplayWindow("Probe", {}, "0");
        const agents = Object.values(tdm.windows.getAgents()).filter(agent => agent.getUtilityType?.() === "Probe");
        return agents.map(agent => agent.isReloadable());
    };
    assert.deepEqual(await reloadable(), [false]);
    await tdm.preloaded();
    assert.deepEqual(await reloadable(), [false, false]);
});

test("files that cannot be opened are reported, and the hidden window is still there", async t => {
    const tdm = await startTdm(t);
    await tdm.open("/a.tdl");
    await tdm.preloaded();
    const hidden = tdm.windows.preloadedDisplayWindowAgent;
    const count = Object.keys(tdm.windows.getAgents()).length;
    const noDisplay = join(tdm.folder, "list.tdl");
    writeFileSync(noDisplay, "{}");
    const missing = join(tdm.folder, "missing.tdl");
    await tdm.windows.createDisplayWindows([noDisplay, missing, join(tdm.folder, "missing.db")], "operating", false, [], undefined, "0");
    await until("the message", () => tdm.mainWindow().page.events("dialog-show-message-box").length === 1);
    const [{ info }] = tdm.mainWindow().page.events("dialog-show-message-box");
    assert.equal(info.humanReadableMessages.length, 3);
    assert.ok(info.humanReadableMessages.some(text => text.includes(missing)));

    assert.equal(await tdm.windows.createDisplayWindow({ tdl: {}, tdlFileName: "/x.tdl", mode: "operating", editable: false, macros: [], hide: false }), undefined);
    assert.equal(tdm.windows.preloadedDisplayWindowAgent, hidden);
    assert.equal(Object.keys(tdm.windows.getAgents()).length, count);
});

test("a File Browser for one file is about to close, so its parent shows that the file cannot be opened", async t => {
    const tdm = await startTdm(t);
    const missing = join(tdm.folder, "missing.tdl");
    const parent = await tdm.open("/b.tdl");
    const before = new Set(Object.keys(tdm.windows.getAgents()));
    await tdm.windows.getUtilityWindowFactory().createUtilityDisplayWindow("FileBrowser", { path: "/", modal: true, parentDisplayWindowId: parent.getId() }, parent.getId());
    const browser = Object.values(tdm.windows.getAgents()).find(agent => !before.has(agent.getId()) && agent.getUtilityType?.() === "FileBrowser");
    // the answer comes before or after the end of the window
    await tdm.windows.createDisplayWindows([missing], "operating", false, [], undefined, browser.getId());
    browser.getDisplayWindowLifeCycleManager().handleWindowClosed();
    const shown = await until("the message in the parent", () => parent.getBrowserWindow().page.events("dialog-show-message-box")[0]);
    assert.deepEqual(shown.info.humanReadableMessages, [`Failed to open file ${missing}`]);
});

test("a web page window that cannot be loaded is cleaned up when it is closed", async t => {
    const tdm = await startTdm(t);
    const load = BrowserWindow.load;
    BrowserWindow.load = async () => { throw new Error("ERR_CONNECTION_REFUSED"); };
    t.after(() => { BrowserWindow.load = load; });
    await tdm.windows.createWebDisplayWindow("http://127.0.0.1:1/");
    const window = BrowserWindow.windows.at(-1);
    assert.equal(window.isVisible(), true);
    assert.equal(window.webContents.listenerCount("context-menu"), 1);
    assert.equal(Object.keys(tdm.windows.getAgents()).length, 2);
    window.close();
    assert.deepEqual(Object.keys(tdm.windows.getAgents()), ["0"]);
});

// Electron reports the end of loading before the window is closed
const loadUntilClose = window => new Promise((_, reject) => window.once("close", () => reject(new Error("ERR_FAILED"))));
const failToLoad = async () => { throw new Error("ERR_FILE_NOT_FOUND"); };
for (const [name, load, isReported] of [
    ["a window that is closed while it is loading is no error", loadUntilClose, false],
    ["a page that cannot be loaded is reported", failToLoad, true],
]) {
    test(name, async t => {
        const tdm = await startTdm(t);
        const error = t.mock.method(built("common/Log").Log, "error", () => {});
        BrowserWindow.load = load;
        const opened = tdm.open("/a.tdl");
        const window = BrowserWindow.windows.at(-1);
        await settled();
        window.close();
        assert.equal(await opened, undefined);
        assert.equal(error.mock.callCount() > 0, isReported);
    });
}

test("all pages are found in an installation folder whose name has the special characters of an address", async t => {
    const path = require("node:path"), { fileURLToPath } = require("node:url"), { join } = path;
    const root = join(__dirname, ".."), folder = path.resolve("/opt/TDM%20 #2?$&");
    t.mock.method(path, "join", (...parts) => {
        const result = join(...parts);
        return result === root || /Window\.html$/.test(result) ? folder + result.slice(root.length) : result;
    });
    const tdm = await startTdm(t);
    const urls = [], { load } = BrowserWindow;
    BrowserWindow.load = async (window, url) => {
        urls.push(new URL(url));
        if (url.includes("ipcServerPort")) await load(window, url);
    };
    await tdm.open("/a.tdl");
    tdm.main.getIpcManager().handleOpenWebpage({}, { url: "file://${tdm_root}/dist/webpack/HelpWindow.html" });
    tdm.main.getIpcManager().handleOpenWebpage({}, { url: "https://host/$&?a=%20#b" });
    tdm.mainWindow().close();
    await until("the main window to close", () => tdm.mainWindow() === undefined);
    await tdm.windows.createMainWindow();
    assert.equal(urls.find(({ protocol }) => protocol === "https:").href, "https://host/$&?a=%20#b");
    for (const [name, page, parameters] of [
        ["DisplayWindow", "mainProcess/windows/DisplayWindow/DisplayWindow.html", ["ipcServerPort", "displayWindowId", "hostname"]],
        ["MainWindow", "mainProcess/windows/MainWindow/MainWindow.html", ["ipcServerPort", "mainWindowId"]],
        ["HelpWindow", "webpack/HelpWindow.html", []],
    ]) {
        const url = urls.find(({ pathname }) => pathname.endsWith(name + ".html"));
        assert.equal(fileURLToPath(url), join(folder, "dist", page));
        assert.deepEqual([...url.searchParams.keys()], parameters);
    }
});
