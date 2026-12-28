const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { openDisplay, widgetTdl, editing, operating, fire } = require("./support/renderer.cjs");
const { g_setWidgets1 } = require("../dist/rendererProcess/global/GlobalVariables");
const { Keyboard } = require("../dist/rendererProcess/keyboard_mouse/Keyboard");
const { SidebarLargeInput } = require("../dist/rendererProcess/widgets/BaseWidget/SidebarLargeInput");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
const { rendererWindowState } = require("../dist/rendererProcess/windows/DisplayWindow/WindowState");

let clipboard = "";
let platform = "darwin";
Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { clipboard: { writeText: async text => { clipboard = text; }, readText: async () => clipboard, read: async () => [] } },
});

// The page has one keyboard listener, as in the real window. The tests change its display window.
const client = {};
const keyboard = new Keyboard(new Proxy({}, { get: (_, name) => client.present[name] }));
keyboard.startToListen();

beforeEach(() => {
    clipboard = "";
    platform = "darwin";
    document.activeElement = { tagName: "BODY" };
});

/** Press and release a key. Returns whether the browser and the application menu still see it. */
function press(key, { meta = false, shift = false, ctrl = false, alt = false } = {}) {
    const event = { key, metaKey: meta, shiftKey: shift, ctrlKey: ctrl, altKey: alt };
    let prevented = false;
    fire("keydown", { ...event, preventDefault: () => prevented = true });
    fire("keyup", event);
    return !prevented;
}
const meta = { meta: true };
const ctrl = { ctrl: true };

/** A display with two Labels, the first one is selected in editing mode. */
function open({ mode = editing, web = false, editable = true, utility = false, box = {} } = {}) {
    const display = openDisplay([
        widgetTdl("Label", "Label_1", { style: { left: 100, top: 100, width: 50, height: 20, ...box } }),
        widgetTdl("Label", "Label_2", { style: { left: 300, top: 300, width: 50, height: 20 } }),
    ], { mode });
    const { root } = display;
    const dialogs = { gallery: false, prompt: false, largeInput: false };
    const calls = [];
    const record = (name, result) => (...args) => {
        calls.push([name, ...args]);
        return result;
    };
    client.present = Object.assign(root.getDisplayWindowClient(), {
        getMainProcessMode: () => web ? "web" : "desktop",
        getOsType: () => platform,
        getIsUtilityWindow: () => utility,
        getTdlFileName: () => "/a/b.tdl",
        print: record("print"),
        getSymbolGallery: () => ({ isOpen: () => dialogs.gallery, removeElement() {} }),
        getPrompt: () => ({ removeConfirmation() {}, isOpen: () => dialogs.prompt }),
        takeScreenshot: record("takeScreenshot"),
        getDisplayWindowFile: () => ({
            saveTdl: record("save", Promise.resolve()), manualOpenTdl: record("open"), generateTdl: () => ({}),
            undo: record("undo"), redo: record("redo"), downloadScreenshot: record("downloadScreenshot"),
            askBeforeReplacing: (question, proceed) => proceed(),
        }),
    });
    root.getEditable = () => editable;
    const controller = root.getWindowModeController();
    controller.setMode = record("mode", Promise.resolve());
    const manager = root.getWidgetsManager();
    const start = display.history.getCurrentTdlIndex();
    if (mode === editing) display.get("Label_1").simpleSelect(false);
    return {
        ...display, calls, manager, dialogs,
        box: key => ["left", "top", "width", "height"].map(name => display.get(key).getStyle()[name]),
        keys: () => [...manager.getWidgetsForSave().keys()].filter(key => key !== "Canvas"),
        steps: () => display.history.getCurrentTdlIndex() - start,
        take: () => calls.splice(0),
        sent: () => display.requests.splice(0).map(({ event }) => event),
    };
}

test("a modifier key that was released elsewhere does not turn letters into shortcuts", () => {
    const { calls, keys, steps, manager } = open();
    // Cmd + Tab: the window never gets the keyup event
    fire("keydown", { key: "Meta", metaKey: true });
    for (const key of ["x", "a", "s", "r", "g", "u"]) press(key);
    assert.deepEqual(keys(), ["Label_1", "Label_2"]);
    assert.deepEqual(manager.getSelectedWidgetKeys(), ["Label_1"]);
    assert.deepEqual(calls, []);

    fire("keydown", { key: "Meta", metaKey: true });
    press("ArrowRight");
    assert.equal(steps(), 1, "the arrow keys work again at once");
    press("Backspace");
    assert.deepEqual(keys(), ["Label_2"]);
});

test("a shortcut has exactly its own modifier keys", () => {
    const { calls, box, keys, steps } = open();
    press("ArrowRight", { ctrl: true });
    press("ArrowRight", { alt: true });
    press("Backspace", { ctrl: true });
    press("s", { meta: true, ctrl: true });
    assert.deepEqual([box("Label_1"), keys().length, steps(), calls], [[100, 100, 50, 20], 2, 0, []]);

    press("s", meta);
    press("s", { meta: true, shift: true });
    assert.deepEqual(calls, [["save", "/a/b.tdl"], ["save", ""]]);
});

test("the arrow keys move all selected widgets, or one edge of a single widget", () => {
    const { box, get, steps } = open();
    assert.equal(press("ArrowRight"), false, "the page does not scroll");
    press("ArrowDown");
    assert.deepEqual(box("Label_1"), [101, 101, 50, 20]);
    press("ArrowRight", meta);
    press("ArrowUp", meta);
    assert.deepEqual(box("Label_1"), [101, 101, 51, 19]);
    press("ArrowLeft", { shift: true });
    press("ArrowDown", { shift: true });
    assert.deepEqual(box("Label_1"), [100, 102, 52, 18]);
    assert.equal(steps(), 6);

    get("Label_2").simpleSelect(false);
    press("ArrowRight", meta);
    assert.equal(steps(), 6, "two widgets are not resized");
    press("ArrowUp");
    assert.deepEqual([box("Label_1"), box("Label_2")], [[100, 101, 52, 18], [300, 299, 50, 20]]);
});

test("the Esc key ends a selection rectangle, the release of the mouse button does not select the widgets again", () => {
    const { manager, keys } = open();
    manager.deselectAllWidgets(false);
    manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(50, 50), false);
    manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
    const at = { clientX: 400, clientY: 400 };
    fire("mousemove", { ...at, buttons: 1 });
    assert.deepEqual(manager.getSelectedWidgetKeys(), ["Label_1", "Label_2"]);
    press("Escape");
    assert.deepEqual([manager.getSelectedWidgetKeys(), manager.getRendererWindowStatus()], [[], editing]);
    fire("mousemove", { ...at, buttons: 1 });
    fire("mouseup", at);
    press("Delete");
    assert.deepEqual(keys(), ["Label_1", "Label_2"]);
});

test("a widget cannot be resized to nothing with the arrow keys", () => {
    const { box, steps } = open({ box: { width: 2, height: 2 } });
    for (let i = 0; i < 4; i++) {
        press("ArrowLeft", meta);
        press("ArrowDown", { shift: true });
    }
    assert.deepEqual(box("Label_1"), [100, 101, 1, 1]);
    assert.equal(steps(), 2);
    press("ArrowRight", meta);
    assert.deepEqual(box("Label_1"), [100, 101, 2, 1], "the other side can still grow");
});

test("shortcuts do not edit a running display", async () => {
    clipboard = JSON.stringify([widgetTdl("Label", "Label_new")]);
    const { box, keys, steps, history, manager } = open({ mode: operating });
    // also when the selection is still there for some reason
    manager.getSelectedWidgetKeys = () => ["Label_1"];
    assert.equal(press("a", meta), true, "the text of the page can still be selected");
    for (const key of ["x", "v", "g", "u"]) assert.equal(press(key, meta), true, key);
    for (const key of ["ArrowRight", "ArrowUp", "Backspace", "Delete"]) assert.equal(press(key), true, key);
    await nextTurn();
    assert.deepEqual(keys(), ["Label_1", "Label_2"]);
    assert.deepEqual(box("Label_1"), [100, 100, 50, 20]);
    assert.deepEqual([steps(), history.getModified()], [0, false]);
});

test("Cmd + E does not edit a utility window or a display without permission", () => {
    const toggles = options => {
        const { take } = open(options);
        press("e", meta);
        return take().map(([, mode]) => mode);
    };
    assert.deepEqual(toggles({ mode: operating }), [editing]);
    assert.deepEqual(toggles({ mode: editing }), [operating]);
    assert.deepEqual(toggles({ mode: operating, utility: true }), []);
    assert.deepEqual(toggles({ mode: operating, editable: false }), []);
});

for (const system of ["linux", "win32"]) {
    test(`${system}: Ctrl is the command key of all shortcuts, with and without Caps Lock`, async () => {
        const { take, sent, keys, manager, box, steps } = open();
        platform = system;
        sent();
        for (const key of ["s", "S", "z", "Y"]) press(key, ctrl);
        press("S", { ctrl: true, shift: true });
        assert.deepEqual(take(), [["save", "/a/b.tdl"], ["save", "/a/b.tdl"], ["undo"], ["redo"], ["save", ""]]);
        for (const key of ["o", "E"]) press(key, ctrl);
        assert.deepEqual(take().map(([name]) => name), ["open", "mode"]);
        for (const key of ["n", "p", "R"]) press(key, ctrl);
        assert.deepEqual(sent(), ["create-blank-display-window", "print-display-window", "reload-tdl-file"]);
        press("ArrowRight", ctrl);
        assert.deepEqual([box("Label_1"), steps()], [[100, 100, 51, 20], 1]);

        press("a", ctrl);
        assert.deepEqual(manager.getSelectedWidgetKeys(), ["Label_1", "Label_2"]);
        press("c", ctrl);
        await nextTurn();
        assert.deepEqual(JSON.parse(clipboard).map(({ widgetKey }) => widgetKey), ["Label_1", "Label_2"]);
        press("x", ctrl);
        await nextTurn();
        assert.deepEqual(keys(), []);
        press("v", ctrl);
        await nextTurn();
        assert.equal(keys().length, 2);

        // the key that worked before still works, other combinations do not
        press("s", meta);
        assert.deepEqual(take(), [["save", "/a/b.tdl"]]);
        for (const modifiers of [{ ctrl: true, alt: true }, { ctrl: true, meta: true }, { shift: true }, {}]) press("s", modifiers);
        press("F1", ctrl);
        press("Delete", ctrl);
        assert.deepEqual([take(), keys().length], [[], 2]);
    });
}

test("on macOS Ctrl is not the command key", () => {
    const { calls, sent, manager } = open();
    sent();
    for (const key of ["s", "S", "z", "y", "e", "o", "a", "x", "n", "p", "r"]) assert.equal(press(key, ctrl), true, key);
    assert.deepEqual([calls, sent(), manager.getSelectedWidgetKeys()], [[], [], ["Label_1"]]);
    press("S", { meta: true, shift: true });
    press("Z", meta);
    assert.deepEqual(calls, [["save", ""], ["undo"]]);
});

test("Ctrl and a letter edit the text of an input field on every system", () => {
    for (const system of ["darwin", "linux", "win32"]) {
        const { calls, keys, sent, manager } = open();
        platform = system;
        sent();
        for (const tagName of ["INPUT", "TEXTAREA"]) {
            document.activeElement = { tagName };
            for (const modifiers of [ctrl, meta]) {
                for (const key of ["a", "c", "v", "x", "z", "y", "s", "Backspace", "ArrowLeft"]) assert.equal(press(key, modifiers), true, key);
            }
        }
        document.activeElement = { tagName: "BODY" };
        assert.deepEqual([calls, sent(), keys(), manager.getSelectedWidgetKeys()], [[], [], ["Label_1", "Label_2"], ["Label_1"]], system);
    }
});

test("an event without a key, as a browser sends it when it fills in a form, is ignored", () => {
    for (const system of ["darwin", "linux"]) {
        platform = system;
        const { calls, keys } = open({ web: true });
        fire("keydown", {});
        fire("keyup", {});
        fire("keydown", { ctrlKey: true });
        assert.deepEqual([calls, keys()], [[], ["Label_1", "Label_2"]]);
    }
});

test("Ctrl + A, Z and Y change the widgets and not the text of the page", () => {
    platform = "linux";
    open();
    assert.deepEqual(["a", "z", "y"].map(key => press(key, ctrl)), [false, false, false]);
    assert.deepEqual(["c", "x", "v", "s"].map(key => press(key, ctrl)), [true, true, true, true]);
    open({ mode: operating });
    assert.deepEqual(["a", "c", "z", "y"].map(key => press(key, ctrl)), [true, true, true, true], "the user can select and copy text");
});

test("in a browser on Linux and Windows Ctrl keeps the commands of the browser", async () => {
    platform = "win32";
    const { calls, sent, manager, keys } = open({ web: true });
    sent();
    for (const key of ["d", "e", "g", "n", "o", "p", "r", "s", "S", "t", "u", "y"]) assert.equal(press(key, ctrl), true, key);
    assert.equal(press("S", { ctrl: true, shift: true }), true);
    assert.deepEqual([calls, sent()], [[], []]);

    assert.equal(press("a", ctrl), true);
    assert.deepEqual(manager.getSelectedWidgetKeys(), ["Label_1", "Label_2"]);
    press("x", ctrl);
    await nextTurn();
    assert.deepEqual(keys(), []);
    press("z", ctrl);
    assert.deepEqual(calls, [["undo"]]);
});

test("Cmd + S saves in editing mode and in utility windows only", () => {
    const saves = options => {
        const { take } = open(options);
        press("s", meta);
        press("s", { meta: true, shift: true });
        return take().map(([, name]) => name);
    };
    assert.deepEqual(saves({ mode: editing }), ["/a/b.tdl", ""]);
    assert.deepEqual(saves({ mode: operating }), [""], "Save Display As is in the menu of both modes");
    assert.deepEqual(saves({ mode: operating, utility: true }), ["/a/b.tdl", ""]);
    const { calls } = open({ mode: operating, web: true });
    assert.equal(press("s", meta), false, "the browser does not save the page either");
    assert.deepEqual(calls, []);
});

test("undo, redo and print have a shortcut", () => {
    const { take, sent } = open();
    press("z", meta);
    press("y", meta);
    assert.deepEqual(take(), [["undo"], ["redo"]]);
    sent();
    press("p", meta);
    assert.deepEqual(sent(), ["print-display-window"]);
});

test("a display that cannot be written tells the user when it is saved", async () => {
    const { get, sent } = open();
    const messages = [];
    const file = new DisplayWindowFile(client.present);
    client.present.getDisplayWindowFile = () => file;
    client.present.getIpcManager().showError = ([message]) => messages.push(message);
    get("Label_1").getTdlCopy = () => { throw new Error("broken widget"); };
    sent();
    press("s", meta);
    await nextTurn();
    assert.deepEqual(messages, ["Failed to save the display."]);
    assert.deepEqual(sent(), []);
});

test("in a browser a shortcut replaces the action of the browser", t => {
    const { take, sent, manager } = open({ web: true });
    for (const key of ["s", "d", "o", "e", "g", "u", "r", "y", "p"]) {
        assert.equal(press(key, meta), false, key);
    }
    assert.ok(take().some(([name]) => name === "print"), "the page prints itself");
    for (const key of ["c", "a", "z"]) assert.equal(press(key, meta), true, key);
    assert.equal(press("s"), true);

    take();
    sent();
    assert.deepEqual(["F6", "F7", "F8"].map(key => press(key)), [false, false, true]);
    assert.deepEqual(take(), [["takeScreenshot"], ["downloadScreenshot"]]);
    assert.deepEqual(sent(), [], "the main process has no picture of the page");
    const help = t.mock.method(manager.getUtilityWindows(), "openHelpWindow", () => {});
    assert.equal(press("F1"), false);
    assert.equal(press("F1", { ctrl: true }), true, "not a shortcut");
    assert.equal(help.mock.callCount(), 1, "the same page as from the menu");

    open();
    for (const key of ["s", "p", "r"]) assert.equal(press(key, meta), true, "the application menu gets " + key);
    assert.equal(press("F6"), true);
});

test("keys do nothing to a display that is edited behind a dialog", t => {
    const { dialogs, keys, box, steps, calls, sent } = open();
    t.mock.method(SidebarLargeInput, "isOpen", () => dialogs.largeInput);
    sent();
    for (const name of ["gallery", "prompt", "largeInput"]) {
        dialogs[name] = true;
        for (const key of ["Delete", "Backspace", "ArrowRight"]) press(key);
        for (const key of ["d", "e", "g", "v", "x", "z"]) press(key, meta);
        assert.deepEqual([keys(), box("Label_1"), steps(), calls, sent()], [["Label_1", "Label_2"], [100, 100, 50, 20], 0, [], []], name);
        // a picture of the dialog can still be taken
        press("F7");
        assert.deepEqual(sent(), ["take-screenshot"], name);
        dialogs[name] = false;
    }
    press("ArrowRight");
    assert.deepEqual(box("Label_1"), [101, 100, 50, 20]);
});

test("a dialog of a running display does not switch its shortcuts off", () => {
    const { dialogs, calls } = open({ mode: operating });
    dialogs.prompt = true;
    press("e", meta);
    assert.equal(calls[0][0], "mode");
});

test("keys do nothing before the first display is there, or while text is typed", () => {
    const { calls, manager, sent } = open();
    sent();
    document.activeElement = { tagName: "INPUT" };
    press("s", meta);
    press("F6");
    document.activeElement = { tagName: "BODY" };
    g_setWidgets1(undefined);
    for (const key of ["c", "s", "e", "t", "r", "d"]) press(key, meta);
    for (const key of ["ArrowRight", "Delete", "Escape", "F1", "F2", "F7"]) press(key);
    g_setWidgets1(manager);
    assert.deepEqual([calls, sent()], [[], []]);
});
