const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, fire, Log } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const { verifyIpcDispWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");
const { ActionHistory } = require("../dist/rendererProcess/history/ActionHistory");
const { IpcManagerOnDisplayWindow } = require("../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");
const { g_setWidgets1 } = require("../dist/rendererProcess/global/GlobalVariables");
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
    const { history, edit, undo } = createHistory();
    edit("1");
    const first = history.startSaving();
    edit("2");
    history.finishSaving(first);
    assert.equal(history.getModified(), true);
    undo();
    assert.equal(history.getModified(), false);

    // the saved content is cut off before the file is written
    edit("3");
    const second = history.startSaving();
    undo();
    edit("4");
    history.finishSaving(second);
    assert.equal(history.getModified(), true);

    history.finishSaving(history.startSaving());
    assert.equal(history.getModified(), false);
});

test("the display belongs to the file that was written last", () => {
    const { history, edit, undo } = createHistory();
    edit("1");
    const saveAs = history.startSaving();
    // the dialog of Save As is still open when the display is saved in its old file
    edit("2");
    history.finishSaving(history.startSaving());
    assert.equal(history.getModified(), false);
    history.finishSaving(saveAs);
    assert.equal(history.getModified(), true, "the new file has the older content");
    undo();
    assert.equal(history.getModified(), false);

    // both requests have the same content, the user goes on editing before the second reply
    const [older, newer] = [history.startSaving(), history.startSaving()];
    history.finishSaving(newer);
    edit("3");
    history.finishSaving(older);
    assert.equal(history.getModified(), true, "the newest change is in no file");
    undo();
    assert.equal(history.getModified(), false);

    // another display was loaded before the user answered the dialog
    const late = history.startSaving();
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
        getIsUtilityWindow: () => false, getDisplayWindowFile: () => file,
    };
    const file = new DisplayWindowFile(client);
    const ipc = new IpcManagerOnDisplayWindow(client, 4000);
    ipc.sendFromRendererProcess = (event, data) => {
        verifyIpcDispWinToMainProcEvent(event, data);
        answers.push(data);
    };
    return { prompt, answers, history, root, get, ipc, close: () => ipc.handleWindowWillBeClosed({}) };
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
        get("DataViewer_1").getPlot().prepareExportData = () => ({ a: [[1], [2]] });
        receive("window-will-be-closed", {});
        assert.equal(answers().length, isAsked ? 0 : 1);
    }
    page.click("Save");
    assert.deepEqual(answers().map(([select, dataType, contents]) => [select, dataType, JSON.parse(contents)]), [["save", "data-viewer", { a: [[1], [2]] }]]);
});
