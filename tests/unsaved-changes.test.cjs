const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, operating, fire, Log } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const { verifyIpcDispWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");
const { ActionHistory } = require("../dist/rendererProcess/history/ActionHistory");
const { IpcManagerOnDisplayWindow } = require("../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");
const globals = require("../dist/rendererProcess/global/GlobalVariables");
const { g_setWidgets1 } = globals;
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");

/** A history whose display has one property, the text of a widget. */
function createHistory() {
    let text = "0";
    const titles = [];
    const history = new ActionHistory({
        getDisplayWindowFile: () => ({ generateTdl: () => ({ Canvas: { text } }) }),
        updateWindowTitle: () => titles.push(history.getModified()),
    });
    history.registerAction(true);
    return {
        history, titles,
        startSaving: () => history.startSaving({ Canvas: { text } }),
        edit(newText) {
            text = newText;
            history.registerAction();
        },
        undo: () => text = history.popTdl().Canvas.text,
        redo: () => text = history.unpopTdl().Canvas.text,
    };
}

test("a display is modified when its content is not the saved one", () => {
    const { history, titles, edit, undo, redo } = createHistory();
    assert.equal(history.getModified(), false);
    edit("1");
    edit("2");
    assert.equal(history.getModified(), true);
    assert.deepEqual(titles, [true]);

    history.markAsSaved();
    assert.equal(history.getModified(), false);
    undo();
    assert.equal(history.getModified(), true, "the file has the content before the undo");
    redo();
    assert.equal(history.getModified(), false);

    undo();
    undo();
    edit("3");
    edit("4");
    assert.equal(history.getModified(), true, "the saved content was cut off, although the position is the same");

    history.clearHistory();
    assert.equal(history.getModified(), false);
});

test("changes made while the display is being saved are not in the file", () => {
    const { history, startSaving, edit, undo } = createHistory();
    edit("1");
    const first = startSaving();
    edit("2");
    history.finishSaving(first);
    assert.equal(history.getModified(), true);
    undo();
    assert.equal(history.getModified(), false);

    // the saved content is cut off before the file is written
    edit("3");
    const second = startSaving();
    undo();
    edit("4");
    history.finishSaving(second);
    assert.equal(history.getModified(), true);

    history.finishSaving(startSaving());
    assert.equal(history.getModified(), false);
});

test("the display belongs to the file that was written last", () => {
    const { history, startSaving, edit, undo } = createHistory();
    edit("1");
    const saveAs = startSaving();
    // the dialog of Save As is still open when the display is saved in its old file
    edit("2");
    history.finishSaving(startSaving());
    assert.equal(history.getModified(), false);
    history.finishSaving(saveAs);
    assert.equal(history.getModified(), true, "the new file has the older content");
    undo();
    assert.equal(history.getModified(), false);

    // both requests have the same content, the user goes on editing before the second reply
    const [older, newer] = [startSaving(), startSaving()];
    history.finishSaving(newer);
    edit("3");
    history.finishSaving(older);
    assert.equal(history.getModified(), true, "the newest change is in no file");
    undo();
    assert.equal(history.getModified(), false);

    // another display was loaded before the user answered the dialog
    const late = startSaving();
    history.clearHistory();
    history.registerAction(true);
    history.finishSaving(late);
    assert.equal(history.getModified(), true);
});

/** The page with a real display, a prompt that can be answered, and the messages to the main process. */
function createPage(t) {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const { root, history, get } = openDisplay([widgetTdl("Label", "Label_1")], { mode: editing });
    const answers = [];
    const prompt = {
        box: undefined,
        createElement(name, info) { prompt.box = info; },
        removeConfirmation() {},
        press(text) {
            const { handleClick } = prompt.box.buttons.find(button => button.text === text);
            prompt.box = undefined;
            handleClick();
        },
        escape() {
            const { onDismiss } = prompt.box;
            prompt.box = undefined;
            onDismiss();
        },
    };
    const client = {
        getWindowId: () => "1-1", getTdlFileName: () => "/a/b.tdl", getActionHistory: () => history, getPrompt: () => prompt,
        getIsUtilityWindow: () => false, getDisplayWindowFile: () => file, getVideoRecorder: () => video,
    };
    const video = { isBusy: () => false };
    const file = new DisplayWindowFile(client);
    const ipc = new IpcManagerOnDisplayWindow(client, 4000);
    ipc.sendFromRendererProcess = (event, data) => {
        verifyIpcDispWinToMainProcEvent(event, data);
        answers.push(data);
    };
    return { prompt, answers, history, root, get, ipc, video, close: () => ipc.handleWindowWillBeClosed({}) };
}

test("closing asks only for a modified display, and every way out of the prompt answers", t => {
    const { prompt, answers, history, close } = createPage(t);
    close();
    assert.equal(prompt.box, undefined);
    assert.deepEqual(answers.splice(0).map(answer => answer.select), ["don't save"]);

    history.getModified = () => true;
    close();
    assert.deepEqual(answers, [], "the window stays open until the user answers");
    prompt.escape();
    close();
    prompt.press("Cancel");
    close();
    prompt.press("Don't Save");
    close();
    prompt.press("Save");
    assert.deepEqual(answers.map(answer => answer.select), ["cancel", "cancel", "don't save", "save"]);
    assert.equal(answers[3].fileName, "/a/b.tdl");
    assert.deepEqual(Object.keys(JSON.parse(answers[3].fileContent)), ["Canvas", "Label_1"]);
});

test("a window that records a video closes when the video is saved, or when the user gives it up", async t => {
    const { prompt, answers, history, video, close } = createPage(t);
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const selected = async () => { await new Promise(setImmediate); return answers.splice(0).map(answer => answer.select); };
    let finish, count = 0;
    Object.assign(video, { isBusy: () => true, finish: () => { count++; return new Promise(resolve => { finish = resolve; }); } });
    history.getModified = () => true;
    close();
    prompt.press("Cancel");
    assert.deepEqual([await selected(), count], [["cancel"], 0], "the recording goes on");
    for (const button of ["Don't Save", "Save"]) {
        close();
        prompt.press(button);
        assert.deepEqual(await selected(), []);
        finish(true);
        assert.deepEqual(await selected(), [button.toLowerCase()]);
    }
    close();
    prompt.press("Save");
    finish(false);
    assert.deepEqual(await selected(), ["cancel"], "the window stays with the message that the video cannot be saved");

    history.getModified = () => false;
    for (const [button, answer] of [["Cancel", "cancel"], ["Don't Save", "don't save"]]) {
        close();
        t.mock.timers.tick(9999);
        assert.deepEqual([await selected(), prompt.box], [[], undefined]);
        t.mock.timers.tick(1);
        assert.deepEqual(await selected(), []);
        assert.match(prompt.box.humanReadableMessages[0], /video .* not saved yet/);
        prompt.press(button);
        assert.deepEqual(await selected(), [answer]);
    }

    // the display is edited while the video is being saved
    close();
    history.getModified = () => true;
    t.mock.timers.tick(10000);
    await selected();
    prompt.press("Don't Save");
    assert.deepEqual(await selected(), [], "only the video was given up");
    assert.match(prompt.box.humanReadableMessages[0], /^Save changes to this display/);
    prompt.press("Save");
    assert.deepEqual(await selected(), ["save"], "nobody waits for the video again");
});

test("an edit after the last question, while the end of a video is being saved, is not lost", async t => {
    const { page, client, edit, receive, take } = openEditingWindow(t);
    let isBusy = true, finish;
    t.mock.method(client.getVideoRecorder(), "isBusy", () => isBusy);
    t.mock.method(client.getVideoRecorder(), "finish", () => new Promise(resolve => {
        finish = () => { isBusy = false; resolve(true); };
    }));
    const close = () => receive("window-will-be-closed", {});
    const answers = async () => {
        await page.settle();
        return take("window-will-be-closed-user-select").map(({ select, saveId, fileContent }) =>
            ({ select, saveId, left: fileContent && JSON.parse(fileContent).Label_1.style.left }));
    };
    // there was nothing to ask when the window was closed
    close();
    edit(30);
    finish();
    assert.deepEqual(await answers(), []);
    assert.match(page.text(), /Save changes to this display before closing/);
    page.click("Cancel");
    assert.deepEqual((await answers()).map(({ select }) => select), ["cancel"]);

    isBusy = true;
    close();
    page.click("Save");
    edit(40);
    finish();
    const [{ select, saveId, left }] = await answers();
    assert.deepEqual([select, left], ["save", 30]);
    // with this number the main process tells what is saved, and asks again before it closes the window
    receive("tdl-file-saved", { newTdlFileName: "/displays/a.tdl", saveId });
    close();
    assert.match(page.text(), /Save changes to this display before closing/);
});

test("reloading asks only for a modified display", t => {
    const { prompt, answers, history, root, get, ipc } = createPage(t);
    const creator = root.getWidgetsManager().getWidgetCreator();
    const client = root.getDisplayWindowClient();
    client.getDisplayWindowFile = () => ipc.getDisplayWindowClient().getDisplayWindowFile();
    client.getTdlFileName = () => "/a/b.tdl";
    client.getIpcManager = () => ipc;
    const reloads = () => answers.splice(0).filter(answer => answer.mode !== undefined).length;
    creator.reloadTdlFile();
    assert.equal(prompt.box, undefined);
    assert.equal(reloads(), 1);

    get("Label_1").getStyle().left = 77;
    history.registerAction();
    for (const [button, count] of [["Cancel", 0], ["Don't Save", 1]]) {
        creator.reloadTdlFile();
        assert.match(prompt.box.humanReadableMessages[0], /^Save changes .* before reloading/);
        assert.equal(reloads(), 0, "the user has not answered yet");
        prompt.press(button);
        assert.equal(reloads(), count, button);
    }
});

test("a display that is saved before it is reloaded is not reloaded over newer edits", async t => {
    const { prompt, answers, history, root, get, ipc } = createPage(t);
    const client = root.getDisplayWindowClient();
    const file = ipc.getDisplayWindowClient().getDisplayWindowFile();
    Object.assign(client, { getDisplayWindowFile: () => file, getTdlFileName: () => "/a/b.tdl", getIpcManager: () => ipc });
    Object.assign(ipc.getDisplayWindowClient(), { getIpcManager: () => ipc, getMainProcessMode: () => "desktop", setTdlFileName() {}, updateWindowTitle() {} });
    const edit = left => {
        get("Label_1").getStyle().left = left;
        history.registerAction();
    };
    const isReload = ({ mode }) => mode !== undefined;
    const save = async () => {
        prompt.press("Save");
        await new Promise(setImmediate);
        return answers.findLast(({ saveId }) => saveId !== undefined).saveId;
    };
    const isSaved = saveId => ipc.handleTdlFileSaved({ newTdlFileName: "/a/b.tdl", saveId });

    edit(77);
    root.getWidgetsManager().getWidgetCreator().reloadTdlFile();
    const first = await save();
    // the file is read-only: the user edits the display before choosing another name in the file dialog
    edit(78);
    isSaved(first);
    assert.equal(answers.some(isReload), false);
    assert.match(prompt.box.humanReadableMessages[0], /before reloading/);
    isSaved(await save());
    assert.equal(answers.filter(isReload).length, 1);
    assert.equal(prompt.box, undefined);
});

test("a resize that has just ended is a change when the display is saved, closed or reloaded", t => {
    const { prompt, answers, history, root, close } = createPage(t);
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    globalThis.innerWidth += 40;
    fire("resize");
    assert.equal(history.getModified(), false, "the user may still drag the edge of the window");
    close();
    assert.notEqual(prompt.box, undefined);
    prompt.press("Save");
    assert.equal(JSON.parse(answers[0].fileContent).Canvas.style.width, root.getWidgetsManager().getCanvasWidget().getStyle().width);
    const steps = history.getCurrentTdlIndex();
    t.mock.timers.tick(5000);
    assert.equal(history.getCurrentTdlIndex(), steps, "it is registered only once");
});

test("a display that cannot be saved can still be closed", t => {
    const { prompt, answers, history, get, close } = createPage(t);
    t.mock.method(Log, "error", () => {});
    history.getModified = () => true;
    get("Label_1").getTdlCopy = () => { throw new Error("broken"); };
    close();
    assert.deepEqual(prompt.box.buttons.map(button => button.text), ["Don't Save", "Cancel"]);
    prompt.press("Don't Save");
    assert.deepEqual(answers.map(answer => answer.select), ["don't save"]);
});

test("a window whose first display could not be loaded can be closed", t => {
    const { prompt, answers, root, close } = createPage(t);
    t.after(() => g_setWidgets1(root.getWidgetsManager()));
    g_setWidgets1(undefined);
    close();
    assert.equal(prompt.box, undefined);
    assert.deepEqual(answers.map(answer => answer.select), ["don't save"]);
});

test("closing the window of a Data Viewer asks for its data, a display with one does not", t => {
    const { page, receive, take, load, get } = openWindow(t);
    const plot = () => widgetTdl("DataViewer", "DataViewer_1", { channelNames: ["a"] });
    const answers = () => take("window-will-be-closed-user-select").map(({ select, dataType, fileContent }) => [select, dataType, fileContent]);
    for (const [canvas, hasData, isAsked] of [
        [{ windowName: "TDM Data Viewer", isUtilityWindow: true }, false, false], [{ windowName: "TDM Data Viewer", isUtilityWindow: false }, true, false],
        [{ windowName: "TDM Data Viewer", isUtilityWindow: true }, true, true],
    ]) {
        load([plot()], { canvas });
        Object.assign(get("DataViewer_1"), { hasData: () => hasData });
        receive("window-will-be-closed", {});
        assert.equal(answers().length, isAsked ? 0 : 1);
    }
    // the samples go on while the question is open
    get("DataViewer_1").getPlot().prepareExportData = () => ({ a: [[1], [2]] });
    page.click("Save");
    assert.deepEqual(answers().map(([select, dataType, contents]) => [select, dataType, JSON.parse(contents)]), [["save", "data-viewer", { a: [[1], [2]] }]]);

    // too much data for one text
    t.mock.method(Log, "error", () => {});
    get("DataViewer_1").getPlot().prepareExportData = () => { throw new RangeError("Invalid string length"); };
    receive("window-will-be-closed", {});
    page.click("Save");
    assert.deepEqual(answers().map(([select]) => select), ["cancel"], "the main process must not wait for ever");
    assert.match(page.text(), /Failed to save data or file\..*Invalid string length/s);
});

test("a title of a Data Viewer that is being edited is not lost when the window is closed", t => {
    const { page, receive, take, load, get } = openWindow(t);
    load([widgetTdl("DataViewer", "DataViewer_1", { channelNames: ["a"] })]);
    const plot = get("DataViewer_1").getPlot();
    receive("window-will-be-closed", {});
    assert.deepEqual(take("window-will-be-closed-user-select").map(({ select }) => select), ["don't save"]);
    plot.changeTitle("Beam");
    receive("window-will-be-closed", {});
    page.click("Save");
    assert.equal(JSON.parse(take("window-will-be-closed-user-select")[0].fileContent).DataViewer_1.text.title, "Beam");
});

const label = (key, style) => widgetTdl("Label", key, { style: { left: 20, top: 20, width: 100, height: 40, ...style } });
const mouse = (x, y, buttons = 1) => ({ clientX: x, clientY: y, button: 0, buttons });

/** A window with a display in editing mode. The test is the main process and the user. */
function openEditingWindow(t, options) {
    const window = openWindow(t, options);
    window.load([label("Label_1")], { mode: "editing" });
    const { page, take, receive, client, get } = window;
    return {
        ...window,
        edit(left) {
            get("Label_1").getStyle().left = left;
            client.getActionHistory().registerAction();
        },
        /** Save with the keyboard. The promises of the page are settled afterwards. */
        async save() {
            document.activeElement = document.body;
            page.press("s", { metaKey: true });
            page.send(document.body, "keyup", { key: "Meta" });
            await page.settle();
        },
        requests: () => take("save-tdl-file").map(({ tdl, tdlFileName1, saveId, overwrite }) => ({ left: tdl.Label_1?.style.left, width: tdl.Label_1?.style.width, tdl, name: tdlFileName1, saveId, overwrite })),
        ask: saveId => receive("ask-before-overwriting", { tdlFileName: "/displays/a.tdl", messages: ["File /displays/a.tdl was changed."], saveId }),
        isModified: () => client.getActionHistory().getModified(),
    };
}

test("the page forgets a save request when the user cancels the file dialog, and keeps the newer ones", async t => {
    const { client, edit, receive, isModified } = openEditingWindow(t);
    const history = client.getActionHistory();
    const saveIds = [];
    for (const left of [30, 40]) {
        edit(left);
        saveIds.push(await client.getDisplayWindowFile().saveTdl(""));
    }
    receive("tdl-file-not-saved", { saveId: saveIds[0] });
    assert.deepEqual([[...history._savesInProgress.keys()], isModified()], [[saveIds[1]], true]);
    receive("tdl-file-saved", { newTdlFileName: "/displays/b.tdl", saveId: saveIds[1] });
    assert.deepEqual([history._savesInProgress.size, isModified()], [0, false]);
});

for (const isDesktop of [true, false]) {
    test(`a file that somebody else has changed is overwritten only when the user says so, in ${isDesktop ? "desktop" : "web"} mode`, async t => {
        const { page, edit, save, requests, ask, isModified, receive, load } = openEditingWindow(t, { isDesktop });
        edit(30);
        await save();
        const [first] = requests();
        assert.deepEqual([first.left, first.name, first.overwrite], [30, "/displays/a.tdl", false]);

        ask(first.saveId);
        assert.match(page.text(), /File \/displays\/a\.tdl was changed\./);
        page.click("Cancel");
        await page.settle();
        assert.deepEqual([requests(), isModified()], [[], true]);

        ask(first.saveId);
        page.click("Overwrite");
        await page.settle();
        const [second] = requests();
        assert.deepEqual([second.left, second.name, second.overwrite], [30, "/displays/a.tdl", true]);
        receive("tdl-file-saved", { newTdlFileName: "/displays/a.tdl", saveId: second.saveId });
        assert.equal(isModified(), false);

        edit(40);
        await save();
        ask(requests()[0].saveId);
        page.click("Save As");
        await page.settle();
        if (!isDesktop) {
            // the file name is typed in the page, the main process shows a dialog in desktop mode
            page.type(page.all("input").at(-1), "/displays/b.tdl");
            page.click("OK");
            await page.settle();
        }
        const [third] = requests();
        assert.deepEqual([third.left, third.name, third.overwrite], [40, isDesktop ? "" : "/displays/b.tdl", false]);

        // the question belongs to a display that is not in this window any more
        ask(third.saveId);
        load([label("Label_2")]);
        page.click("Overwrite");
        await page.settle();
        assert.deepEqual(requests(), []);
    });
}

test("what waits for the end of saving also waits when the user is asked before the file is overwritten", async t => {
    const { page, edit, requests, ask, receive, client } = openEditingWindow(t);
    const done = [];
    edit(30);
    page.act(() => client.getDisplayWindowFile().askBeforeReplacing("Save changes first?", () => done.push("replaced")));
    page.click("Save");
    await page.settle();
    ask(requests()[0].saveId);
    page.click("Overwrite");
    await page.settle();
    const [{ saveId }] = requests();
    assert.deepEqual(done, []);
    receive("tdl-file-saved", { newTdlFileName: "/displays/a.tdl", saveId });
    assert.deepEqual(done, ["replaced"]);
});

test("the question before overwriting a file is also asked when the window closes", t => {
    const { page, edit, ask, receive, take } = openEditingWindow(t);
    const answers = () => take("window-will-be-closed-user-select").map(({ select, fileName, fileContent, overwrite }) =>
        [select, fileName, fileContent === "" ? "" : JSON.parse(fileContent).Label_1.style.left, overwrite]);
    edit(30);
    for (const [button, expected] of [
        ["Overwrite", ["save", "/displays/a.tdl", 30, true]], ["Cancel", ["cancel", "", "", false]], ["Save As", ["save", "", 30, false]],
    ]) {
        receive("window-will-be-closed", {});
        page.click("Save");
        assert.deepEqual(answers(), [["save", "/displays/a.tdl", 30, false]]);
        ask();
        page.click(button);
        assert.deepEqual(answers(), [expected]);
    }
    receive("window-will-be-closed", {});
    page.click("Save");
    ask();
    page.press("Escape");
    assert.deepEqual(answers().map(([select]) => select), ["save", "cancel"], "the window must not wait for ever");

    // after a reconnection the main process asks again, although the first question is still open
    receive("window-will-be-closed", {});
    receive("window-will-be-closed", {});
    page.click("Save");
    ask();
    page.click("Overwrite");
    assert.deepEqual(answers().map(([select, , , overwrite]) => [select, overwrite]), [["cancel", false], ["save", false], ["save", true]]);
});

test("a display without a file is checked for newer changes after its window has asked for a file name", t => {
    const { page, edit, receive, take, client, isModified } = openEditingWindow(t);
    const answers = () => take("window-will-be-closed-user-select").map(({ select, fileName, fileContent, saveId }) =>
        ({ select, fileName, left: fileContent && JSON.parse(fileContent).Label_1.style.left, saveId }));
    client.setTdlFileName("");
    edit(30);
    receive("window-will-be-closed", {});
    page.click("Save");
    const [first] = answers();
    assert.deepEqual([first.select, first.fileName, first.left, typeof first.saveId], ["save", "", 30, "number"]);

    // the file dialog is not modal
    edit(40);
    receive("tdl-file-saved", { newTdlFileName: "/displays/new.tdl", saveId: first.saveId });
    assert.equal(isModified(), true);
    receive("window-will-be-closed", {});
    page.click("Save");
    assert.deepEqual(answers(), [{ select: "save", fileName: "/displays/new.tdl", left: 40, saveId: undefined }]);

    // a display of a web server needs a name, too
    for (const name of ["", "https://a.org/displays/a.tdl", "/displays/a.bob"]) {
        client.setTdlFileName(name);
        receive("window-will-be-closed", {});
        page.click("Save");
        const [{ saveId }] = answers();
        receive("tdl-file-saved", { newTdlFileName: "/displays/new.tdl", saveId });
        receive("window-will-be-closed", {});
        assert.deepEqual(answers().map(({ select }) => select), ["don't save"], "there is nothing newer");
        edit(name.length + 50);
    }
});

test("a display whose window was resized while it was running is asked about only once", t => {
    const { page, edit, receive, take, client, get, isModified } = openEditingWindow(t);
    client.setTdlFileName("");
    edit(30);
    const setMode = mode => page.act(() => void globals.g_widgets1.getRoot().getWindowModeController().setMode(mode, true, true));
    setMode(operating);
    // there is no undo step for this
    globals.g_widgets1.getCanvasWidget().getStyle().width += 60;
    setMode(editing);
    receive("window-will-be-closed", {});
    page.click("Save");
    const [{ saveId }] = take("window-will-be-closed-user-select");
    receive("tdl-file-saved", { newTdlFileName: "/displays/new.tdl", saveId });
    assert.equal(isModified(), false);
    receive("window-will-be-closed", {});
    assert.deepEqual(take("window-will-be-closed-user-select").map(({ select }) => select), ["don't save"]);
});

test("a display that comes into the window behind the closing question does not get the file of the previous one", t => {
    const { page, edit, receive, take, client, load } = openEditingWindow(t);
    client.setTdlFileName("");
    edit(30);
    receive("window-will-be-closed", {});
    load([label("Label_2")]);
    page.click("Save");
    const [{ select, fileContent, saveId }] = take("window-will-be-closed-user-select");
    assert.deepEqual([select, JSON.parse(fileContent).Label_1.style.left, saveId], ["save", 30, undefined]);
});

test("a display that cannot be sent to the main process does not count as being saved", async t => {
    const { page, edit, save, requests, isModified, socket } = openEditingWindow(t);
    edit(30);
    socket.readyState = 3;
    await save();
    assert.deepEqual([requests(), isModified()], [[], true]);
    assert.match(page.text(), /Failed to save the display/);
});

test("the main process knows which display is modified, also in web mode", t => {
    for (const isDesktop of [true, false]) {
        const { edit, take } = openEditingWindow(t, { isDesktop });
        edit(30);
        assert.deepEqual(take("set-window-title").map(({ modified }) => modified), [" [Modified]"]);
        t.mock.timers.reset();
    }
});

test("the settings of a tool are not doubled when its saved display is shown again", t => {
    const { receive, loadTool, widgets } = openWindow(t);
    loadTool("PvTable", { channelNames: ["a"] });
    const newTdl = widgets().getRoot().getDisplayWindowClient().getDisplayWindowFile().generateTdl();
    receive("new-tdl", {
        newTdl, tdlFileName: "/displays/table.tdl", initialModeStr: "operating", editable: true, externalMacros: [], updateId: 9,
        utilityType: "PvTable", utilityOptions: { channelNames: ["a"] },
    });
    assert.deepEqual([...widgets().getBaseWidgets().keys()].filter(key => key.startsWith("PvTable")).length, 1);
});

test("a display that is saved while the mouse changes it is written when the mouse is ready", async t => {
    const { page, get, save, requests, isModified, receive, tick, client, widgets } = openEditingWindow(t);
    const send = (type, event) => page.send(document.body, type, event);
    const finish = async () => {
        tick(100);
        await page.settle();
    };
    /** The main process has written the file: it has the present display, and undo is a change again. */
    const checkSaved = async (key, width) => {
        const [{ tdl, saveId }, ...others] = requests();
        assert.deepEqual([tdl[key]?.style.width, others], [width, []]);
        receive("tdl-file-saved", { newTdlFileName: "/displays/a.tdl", saveId });
        assert.equal(isModified(), false);
        assert.equal(client.getDisplayWindowFile().generateTdl()[key]?.style.width, width);
    };

    // the right side of the label
    get("Label_1").simpleSelect(true);
    send("mousedown", mouse(120, 40));
    get("Label_1")._handleMouseDownOnResizer({ ...mouse(120, 40), preventDefault() {} }, "D");
    send("mousemove", mouse(151, 40));
    await save();
    await finish();
    assert.deepEqual(requests(), [], "the user still drags the side");
    send("mousemove", mouse(161, 40));
    send("mouseup", mouse(161, 40, 0));
    await finish();
    const { width } = get("Label_1").getStyle();
    assert.ok(width > 130, width);
    await checkSaved("Label_1", width);
    page.act(() => client.getDisplayWindowFile().undo());
    assert.equal(get("Label_1").getStyle().width, 100);
    assert.equal(isModified(), true, "the file has another width");
    page.act(() => client.getDisplayWindowFile().redo());
    assert.equal(isModified(), false);

    // a value that is dragged in the sidebar
    send("mousedown", mouse(700, 40));
    get("Label_1").getStyle().width = 77;
    await save();
    await finish();
    assert.deepEqual(requests(), []);
    get("Label_1").getStyle().width = 88;
    client.getActionHistory().registerAction();
    send("mouseup", mouse(700, 40, 0));
    await finish();
    await checkSaved("Label_1", 88);

    // a line is drawn with several clicks, the user gives up
    widgets().getWidgetCreator().getMouseCreator().createWidgetFromMouse("Polyline");
    await save();
    await finish();
    assert.equal(requests().length, 1, "nothing is drawn yet");
    for (const x of [200, 300]) {
        send("mousedown", mouse(x, 200));
        send("mouseup", mouse(x, 200, 0));
        send("click", mouse(x, 200, 0));
    }
    await save();
    await finish();
    assert.deepEqual(requests(), []);
    page.press("Escape");
    await finish();
    const [{ tdl }] = requests();
    assert.deepEqual(Object.keys(tdl), ["Canvas", "Label_1"]);

    // the button goes up where the page does not see it
    send("mousedown", mouse(10, 10));
    await save();
    send("mousemove", mouse(10, 10, 0));
    await finish();
    assert.equal(requests().length, 1);

    // Ctrl + click on a Mac opens the menu, which has an entry to save the display
    send("mousedown", { ...mouse(10, 10), ctrlKey: true });
    send("contextmenu", { ...mouse(10, 10), ctrlKey: true, preventDefault() {} });
    await save();
    await finish();
    assert.equal(requests().length, 1);
});

test("another display that comes while the mouse is down is not saved to the file of the previous one", async t => {
    const { page, save, requests, load, tick } = openEditingWindow(t);
    page.send(document.body, "mousedown", mouse(10, 10));
    await save();
    load([label("Label_2")]);
    page.send(document.body, "mouseup", mouse(10, 10, 0));
    tick(100);
    await page.settle();
    assert.deepEqual(requests(), []);
});

/** @returns whether the web browser asks the user */
const leave = () => {
    let isAsked = false;
    fire("beforeunload", { preventDefault() { isAsked = true; } });
    return isAsked;
};

test("a web browser asks before it leaves a page with unsaved changes", async t => {
    const { edit, save, requests, receive, client } = openEditingWindow(t, { isDesktop: false });
    assert.equal(leave(), false);
    edit(30);
    assert.equal(leave(), true);
    await save();
    assert.equal(leave(), true, "the file is not written yet");
    receive("tdl-file-saved", { newTdlFileName: "/displays/a.tdl", saveId: requests()[0].saveId });
    assert.equal(leave(), false);

    // a resize that is not an undo step yet, in a display that cannot be saved
    t.mock.method(client.getDisplayWindowFile(), "registerPendingEdits", () => { throw new Error("broken"); });
    assert.equal(leave(), true);
});

test("what is changed in a running PV Table is not lost when a later edit is undone", t => {
    const { page, client, get, load, tick, receive } = openWindow(t);
    const table = widgetTdl("PvTable", "PvTable_1", { channelNames: ["a", "b"], channelValues: [], channelSelects: [true, true] });
    load([label("Label_1"), table], { mode: "operating" });
    const history = client.getActionHistory();
    const setMode = mode => { page.act(() => void globals.g_widgets1.getRoot().getWindowModeController().setMode(mode, true, true)); tick(0); };
    setMode(editing);
    assert.equal(history.getCurrentTdlIndex(), 0, "nothing was changed");
    setMode(operating);
    page.act(() => {
        get("PvTable_1").setChannelNames(["b", "c"]);
        get("PvTable_1").getRows().toggleSelected(0);
    });
    setMode(editing);
    assert.equal(history.getModified(), true);

    get("Label_1").getStyle().left = 77;
    history.registerAction();
    page.act(() => client.getDisplayWindowFile().undo());
    const { channelNames, channelSelects } = get("PvTable_1").getTdlCopy();
    assert.deepEqual([channelNames, channelSelects], [["b", "c"], [false, true]]);
    assert.notEqual(get("Label_1").getStyle().left, 77);
    page.act(() => client.getDisplayWindowFile().undo());
    assert.deepEqual(get("PvTable_1").getTdlCopy().channelNames, ["a", "b"]);

    // what is saved while the display runs is no unsaved change when it is edited again
    setMode(operating);
    page.act(() => get("PvTable_1").setChannelNames(["d"]));
    const saveId = history.startSaving(client.getDisplayWindowFile().generateTdl());
    receive("tdl-file-saved", { newTdlFileName: "/displays/a.tdl", saveId });
    setMode(editing);
    assert.equal(history.getModified(), false);
    page.act(() => client.getDisplayWindowFile().undo());
    assert.deepEqual([history.getModified(), get("PvTable_1").getTdlCopy().channelNames], [true, ["a", "b"]]);
});

test("closing a running display asks about changed rows and snapshots of a PV Table, not about check marks", async t => {
    const { page, client, get, load, receive, take } = openWindow(t);
    const table = fields => widgetTdl("PvTable", "PvTable_1", { channelNames: ["loc://a = 7", "loc://b"], channelValues: [], channelSelects: [true, true], ...fields });
    const question = "Save changes to this display before closing?";
    const close = () => {
        receive("window-will-be-closed", {});
        return [page.has(question), take("window-will-be-closed-user-select").map(({ select }) => select)];
    };
    const change = action => page.act(() => action(get("PvTable_1")));
    load([table()], { mode: "operating" });
    change(widget => widget.getRows().toggleSelected(0));
    assert.deepEqual(close(), [false, ["don't save"]]);

    for (const [what, action] of [
        ["a row", widget => widget.setChannelNames(["loc://a = 7", "loc://b", "c"])], ["the order", widget => widget.getRows().swap(0, 1)],
        ["a column", widget => widget.setFieldNames(["EGU"])],
        ["a snapshot", widget => widget.getRows().takeSnapshot({ expandName: name => name, addProtocol: name => name }, () => 7)],
    ]) {
        load([table()], { mode: "operating" });
        change(action);
        assert.deepEqual(close(), [true, []], what);
        assert.match(page.text(), /A PV Table was changed while the display was running/, what);
        page.click("Cancel");
        assert.deepEqual(take("window-will-be-closed-user-select").map(({ select }) => select), ["cancel"], what);
        assert.equal(client.getActionHistory().getModified(), false, `${what}: the question alone does not make the display modified`);
        assert.equal(leave(), false, "in desktop mode the main process asks");
        assert.deepEqual(close(), [true, []], what);
        page.click("Don't Save");
        assert.deepEqual(take("window-will-be-closed-user-select").map(({ select }) => select), ["don't save"], what);
    }

    // nobody can save a display that is not editable
    t.mock.method(globals.g_widgets1.getRoot(), "getEditable", () => false);
    assert.deepEqual(close(), [false, ["don't save"]]);

    // it is saved with the changes, and there is no second question
    load([table()], { mode: "operating" });
    change(widget => widget.setChannelNames(["c"]));
    assert.deepEqual(close(), [true, []]);
    page.click("Save");
    const [{ select, fileName, fileContent }] = take("window-will-be-closed-user-select");
    assert.deepEqual([select, fileName, JSON.parse(fileContent).PvTable_1.channelNames], ["save", "/displays/a.tdl", ["c"]]);
});

for (const [what, event, question, start] of [
    ["is reloaded", "reload-tdl-file", "Save changes to this display before reloading it?", () => globals.g_widgets1.getWidgetCreator().reloadTdlFile()],
    ["makes room for a linked display", "open-tdl-file", "Save changes to this display before opening another one?", client => client.getDisplayWindowFile().openTdlFileInThisWindow("b.tdl", {})],
]) {
    test(`a running display with a changed PV Table asks before it ${what}`, async t => {
        const { page, client, get, load, receive, take } = openWindow(t);
        load([widgetTdl("PvTable", "PvTable_1", { channelNames: ["a"], channelValues: [], channelSelects: [true] })], { mode: "operating" });
        const change = action => page.act(() => action(get("PvTable_1")));
        const replace = () => {
            page.act(() => start(client));
            return [page.has(question), take(event).length];
        };
        assert.deepEqual(replace(), [false, 1]);
        change(widget => widget.getRows().toggleSelected(0));
        assert.deepEqual(replace(), [false, 1], "a check mark alone");

        change(widget => widget.setChannelNames(["a", "b"]));
        assert.deepEqual(replace(), [true, 0]);
        assert.match(page.text(), /A PV Table was changed while the display was running/);
        page.click("Cancel");
        assert.deepEqual([take(event).length, get("PvTable_1").getTdlCopy().channelNames], [0, ["a", "b"]]);
        assert.deepEqual(replace(), [true, 0]);
        page.click("Don't Save");
        assert.equal(take(event).length, 1);

        // after "Save" it goes on when the file is written, but not over a row that was added since then
        assert.deepEqual(replace(), [true, 0]);
        const save = async () => {
            page.click("Save");
            await page.settle();
            const [{ saveId, tdl }] = take("save-tdl-file");
            return [tdl.PvTable_1.channelNames, () => receive("tdl-file-saved", { newTdlFileName: "/displays/a.tdl", saveId })];
        };
        const [firstNames, finishFirst] = await save();
        change(widget => widget.setChannelNames(["a", "b", "c"]));
        finishFirst();
        assert.deepEqual([firstNames, page.has(question), take(event).length], [["a", "b"], true, 0]);
        const [secondNames, finishSecond] = await save();
        assert.equal(take(event).length, 0, "the file is not written yet");
        finishSecond();
        assert.deepEqual([secondNames, page.has(question), take(event).length], [["a", "b", "c"], false, 1]);
    });
}

test("a web browser asks before it leaves a running display with a changed PV Table", t => {
    const { page, get, load } = openWindow(t, { isDesktop: false });
    load([widgetTdl("PvTable", "PvTable_1", { channelNames: ["a"], channelValues: [], channelSelects: [true] })], { mode: "operating" });
    assert.equal(leave(), false);
    page.act(() => get("PvTable_1").setChannelNames(["a", "b"]));
    assert.equal(leave(), true);
});

test("a table that has changed by itself is no reason for a question when the display is closed", t => {
    const { load, receive, take, page, get } = openWindow(t);
    // the values belong to another device than the one that the macros of this window select
    load([widgetTdl("PvTable", "PvTable_1", {
        channelNames: ["$(DEVICE):set"], channelValues: [5], channelSelects: [true], channelValueNames: ["ca://A:set"], macros: [["DEVICE", "B"]],
    })], { mode: "operating" });
    assert.deepEqual(get("PvTable_1").getRows().getValues(), [undefined]);
    receive("window-will-be-closed", {});
    assert.deepEqual([page.has("Save changes to this display before closing?"), take("window-will-be-closed-user-select").map(({ select }) => select)], [false, ["don't save"]]);
});

/** A running PV Table. "Save As" is sent to the main process, and the user takes his time to choose the file. */
function openRunningTable(t) {
    const { page, client, get, load, tick, receive, take } = openWindow(t);
    load([widgetTdl("PvTable", "PvTable_1", { channelNames: ["old"], channelValues: [], channelSelects: [true] })]);
    return {
        change: name => page.act(() => get("PvTable_1").setChannelNames([name])),
        async saveAs() {
            client.getDisplayWindowFile().saveTdl("");
            await page.settle();
            const [{ saveId }] = take("save-tdl-file");
            return () => receive("tdl-file-saved", { newTdlFileName: "/displays/b.tdl", saveId });
        },
        edit() {
            page.act(() => void globals.g_widgets1.getRoot().getWindowModeController().setMode(editing, true, true));
            tick(0);
        },
        undo: () => page.act(() => client.getDisplayWindowFile().undo()),
        state: () => [...get("PvTable_1").getTdlCopy().channelNames, client.getActionHistory().getModified() ? "modified" : "saved"],
        titles: () => take("set-window-title").map(({ modified }) => modified),
    };
}

test("a change of a running display after 'Save As' was sent does not count as saved", async t => {
    const { change, saveAs, edit, undo, state, titles } = openRunningTable(t);
    change("first");
    const finishSaving = await saveAs();
    change("second");
    finishSaving();
    assert.deepEqual(titles(), [""]);
    edit();
    assert.deepEqual(state(), ["second", "modified"]);
    undo();
    assert.deepEqual(state(), ["first", "saved"]);
    undo();
    assert.deepEqual(state(), ["old", "modified"]);
});

test("the file of 'Save As' is chosen after the display is edited again", async t => {
    const { change, saveAs, edit, undo, state } = openRunningTable(t);
    change("first");
    const finishSaving = await saveAs();
    edit();
    finishSaving();
    assert.deepEqual(state(), ["first", "saved"]);
    undo();
    assert.deepEqual(state(), ["old", "modified"]);
});

test("no step of the history has the file if the running display was changed after 'Save As' and is edited again", async t => {
    const { change, saveAs, edit, undo, state } = openRunningTable(t);
    change("first");
    const finishSaving = await saveAs();
    change("second");
    edit();
    finishSaving();
    assert.deepEqual(state(), ["second", "modified"]);
    undo();
    assert.deepEqual(state(), ["old", "modified"]);
});

test("a change of a running display that is taken back after 'Save As' was sent is in the file, not in the display", async t => {
    const { change, saveAs, edit, state } = openRunningTable(t);
    change("first");
    const finishSaving = await saveAs();
    change("old");
    edit();
    finishSaving();
    assert.deepEqual(state(), ["old", "modified"]);
});

test("a web page that is closed by its button asks about the display only once", t => {
    const { page, edit, tick, get, load } = openEditingWindow(t, { isDesktop: false });
    const present = Object.getOwnPropertyDescriptor(window, "close");
    t.after(() => present === undefined ? delete window.close : Object.defineProperty(window, "close", present));
    const asked = [];
    window.close = () => asked.push(leave());
    const button = widgetTdl("ActionButton", "ActionButton_1", { actions: [{ type: "CloseDisplayWindow", label: "Close", quitTDM: false }] });
    load([label("Label_1"), button], { mode: "editing" });
    const close = answer => {
        page.act(() => get("ActionButton_1").closeDisplayWindow(0));
        page.click(answer);
        return asked.splice(0);
    };
    edit(30);
    assert.deepEqual(close("Cancel"), []);
    assert.deepEqual(close("Don't Save"), [false]);
    // the browser did not close this page
    tick(1000);
    assert.equal(leave(), true);

    // the same for a table that was changed while the display runs
    load([button, widgetTdl("PvTable", "PvTable_1", { channelNames: ["a"], channelValues: [], channelSelects: [true] })], { mode: "operating" });
    page.act(() => get("PvTable_1").setChannelNames(["b"]));
    assert.deepEqual(close("Cancel"), []);
    assert.deepEqual(close("Don't Save"), [false]);
});

test("in desktop mode the main process asks, a question of the browser would keep the window open", t => {
    openEditingWindow(t).edit(30);
    fire("beforeunload", { preventDefault: () => assert.fail("the page must not prevent it") });
});

test("the edited program of a Seq Graph tool is not lost without a question, other tools close freely", t => {
    const { page, client, loadTool, get } = openWindow(t, { isDesktop: false });
    const reload = () => {
        let isDone = false;
        page.act(() => client.getDisplayWindowFile().askBeforeReplacing("Save changes to this display before reloading it?", () => { isDone = true; }));
        return isDone;
    };
    const key = loadTool("SeqGraph", {});
    assert.deepEqual([leave(), reload()], [false, true]);
    // the text area still has the focus
    get(key).getText().seqContent = "ss a { state b { } }";
    assert.deepEqual([leave(), reload()], [true, false]);
    assert.ok(page.has("Save changes to this display before reloading it?"));
    page.click("Cancel");
    for (const utilityType of ["DataViewer", "Calculator"]) {
        loadTool(utilityType, { channelNames: [] });
        client.getActionHistory().registerAction();
        assert.deepEqual([leave(), reload()], [false, true], utilityType);
    }
});

test("the title follows each change of the macros, other changes only the first time", () => {
    let canvas = { macros: [["SYS", "A"]], style: { width: 1 } };
    const titles = [];
    const history = new ActionHistory({
        getDisplayWindowFile: () => ({ generateTdl: () => ({ Canvas: canvas }) }),
        updateWindowTitle: () => titles.push(canvas.macros.join()),
    });
    history.registerAction(true);
    for (const change of [{ macros: [["SYS", "B"]] }, { macros: [["SYS", "C"]] }, { style: { width: 2 } }, { macros: [] }]) {
        canvas = { ...canvas, ...change };
        history.registerAction();
    }
    assert.deepEqual(titles, ["SYS,B", "SYS,C", ""]);
});
