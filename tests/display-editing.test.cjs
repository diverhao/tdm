const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const { openDisplay, widgetTdl, editing, operating, fire, listenerCount, definitions } = require("./support/renderer.cjs");
const { Root } = require("../dist/rendererProcess/helperWidgets/Root/Root");
const { Macros } = require("../dist/common/Macros");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
const { rendererWindowState } = require("../dist/rendererProcess/windows/DisplayWindow/WindowState");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");

let clipboard = "";
let clipboardFails = false;
let clipboardItems = [];
Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
        clipboard: {
            async writeText(text) {
                if (clipboardFails) throw new Error("the window is not focused");
                clipboard = text;
            },
            readText: async () => clipboard,
            read: async () => clipboardItems,
        },
    },
});

const resizes = [];
beforeEach(() => {
    clipboard = "";
    clipboardFails = false;
    clipboardItems = [];
    resizes.length = 0;
    Object.assign(globalThis, {
        innerWidth: 1000, innerHeight: 600, outerWidth: 1000, outerHeight: 630, devicePixelRatio: 2, electronAPI: undefined,
        resizeTo: (width, height) => resizes.push([width, height]),
    });
    Object.assign(document.documentElement, { scrollLeft: 0, scrollTop: 0 });
});

const box = (left, top, width, height) => ({ style: { left, top, width, height } });
const boxOf = widget => ["left", "top", "width", "height"].map(name => widget.getStyle()[name]);
const label = (name, ...position) => widgetTdl("Label", "Label_" + name, box(...position));
const mouse = (x, y, button = 0) => ({ clientX: x, clientY: y, button });

/** A display in editing mode with the parts that edit it. */
function edit(widgets, canvas = {}) {
    const display = openDisplay(widgets, { mode: editing });
    const manager = display.root.getWidgetsManager();
    const canvasWidget = manager.getCanvasWidget();
    if (canvas.grid) {
        canvasWidget.setXGridSize(canvas.grid[0]);
        canvasWidget.setYGridSize(canvas.grid[1]);
    }
    if (canvas.snap) canvasWidget.setWidgetEdgeSnapSize(canvas.snap);
    display.history.registerAction();
    const start = display.history.getCurrentTdlIndex();
    return {
        ...display, manager, canvas: canvasWidget,
        creator: manager.getWidgetCreator(), editor: manager.getWidgetEditor(), selection: manager.getGroupSelection2Widget(),
        keys: () => [...manager.getWidgetsForSave().keys()].filter(key => key !== "Canvas"),
        select: (...keys) => {
            manager.deselectAllWidgets(false);
            keys.forEach(key => display.get(key).simpleSelect(false));
            manager.updateSidebar(false);
        },
        actions: () => display.history.getCurrentTdlIndex() - start,
        state: () => manager.getRendererWindowStatus(),
    };
}

/** A Group with one Label on each of its two tabs, the second tab is closed. */
const twoTabs = (left = 100, top = 100) => [
    widgetTdl("Group", "Group_g", {
        ...box(left, top, 300, 200),
        items: [["A", "Label_a"], ["B", "Label_b"]].map(([name, widgetKey]) => ({ name, backgroundColor: "rgba(255,255,255,1)", widgetKeys: [widgetKey] })),
    }),
    label("a", left + 20, top + 30, 50, 20),
    label("b", left + 40, top + 50, 50, 20),
];

test("an action without a change keeps redo, the modified mark and the history", () => {
    const { get, history, actions } = edit([label("a", 0, 0, 50, 20), ...twoTabs().slice(0, 1)]);
    get("Label_a").getStyle().left = 7;
    history.registerAction();
    history.registerAction();
    assert.equal(actions(), 1);
    history.popTdl();
    get("Label_a").getStyle().left = 0;
    assert.equal(history.getModified(), false);
    history.registerAction();
    assert.equal(history.getModified(), false);
    assert.equal(history.unpopTdl().Label_a.style.left, 7);
});

test("opening a tab, or loading a Group again, is not an edit", () => {
    const { root, get, history, actions } = edit(twoTabs());
    const group = get("Group_g");
    group.setSelectedItem(group.getItems()[1]);
    group.updateAppearance();
    history.registerAction();
    assert.equal(actions(), 0);

    group.getItems()[1].setName("changed");
    history.registerAction();
    assert.equal(actions(), 1);
    const tdl = history.popTdl();
    const undone = new Root(tdl, root.getDisplayWindowClient(), editing, true, new Macros([]));
    const modified = history.getModified();
    history.getDisplayWindowClient().getDisplayWindowFile = () => ({
        generateTdl: () => Object.fromEntries([...undone.getWidgetsManager().getWidgetsForSave()].map(([key, widget]) => [key, widget.getTdlCopy(false)])),
    });
    history.registerAction();
    assert.equal(actions(), 0);
    assert.equal(history.getModified(), modified);
});

test("a display that cannot be written leaves the history as it was", () => {
    const { get, history, actions } = edit([label("a", 0, 0, 50, 20)]);
    const widget = get("Label_a");
    widget.getStyle().left = 5;
    history.registerAction();
    const getTdlCopy = widget.getTdlCopy;
    widget.getTdlCopy = () => { throw new Error("broken"); };
    assert.throws(() => history.registerAction());
    widget.getTdlCopy = getTdlCopy;
    assert.equal(actions(), 1);
    assert.equal(history.popTdl().Label_a.style.left, 0);
});

test("a widget drawn with the mouse is one action", () => {
    for (const [grid, expected] of [[[1, 1], [20, 30, 81, 42]], [[0, 0], [20, 30, 81, 42]], [[10, 10], [20, 30, 80, 40]]]) {
        const { creator, keys, get, actions, state, history } = edit([], { grid });
        const idle = ["mousedown", "mousemove", "mouseup", "keydown"].map(listenerCount);
        creator.getMouseCreator().createWidgetFromMouse("Label");
        assert.equal(state(), rendererWindowState.creatingWidget);
        fire("mousedown", mouse(101, 72));
        fire("mousemove", mouse(20, 30));
        fire("mouseup", mouse(20, 30));
        assert.equal(actions(), 1);
        assert.deepEqual(boxOf(get(keys()[0])), expected);
        assert.equal(state(), editing);
        assert.equal(history.getModified(), true);
        assert.deepEqual(["mousedown", "mousemove", "mouseup", "keydown"].map(listenerCount), idle);
        assert.deepEqual(Object.keys(history.popTdl()), ["Canvas"]);
    }
});

test("a creation is cancelled with Escape, another button, a mode change and a new display", () => {
    const names = ["mousedown", "mousemove", "mouseup", "keydown", "click", "dblclick"];
    const cancels = {
        "Escape": () => fire("keydown", { key: "Escape" }),
        "right button": () => fire("mousedown", mouse(60, 60, 2)),
        "mode change": ({ root }) => root.getWindowModeController().setMode(operating, false, false),
        "new display": ({ root }) => new Root({ Canvas: structuredClone(definitions.defaultCanvasTdl) }, root.getDisplayWindowClient(), operating, true, new Macros([])),
    };
    for (const type of ["Label", "Polyline"]) {
        for (const [name, cancel] of Object.entries(cancels)) {
            for (const started of [false, true]) {
                const display = edit([]);
                const idle = names.map(listenerCount);
                display.creator.getMouseCreator().createWidgetFromMouse(type);
                if (started) {
                    fire("mousedown", mouse(10, 10));
                    if (type === "Polyline") fire("click", mouse(10, 10));
                    fire("mousemove", mouse(50, 50));
                    assert.equal(display.keys().length, 1);
                }
                cancel(display);
                const message = `${type}, ${name}, ${started ? "started" : "not started"}`;
                assert.deepEqual(display.keys(), [], message);
                assert.equal(display.actions(), 0, message);
                assert.equal(display.state(), name === "mode change" ? operating : editing, message);
                assert.equal(document.body.style.cursor, "default", message);
                assert.deepEqual(names.map(listenerCount), idle, message);
            }
        }
    }
});

test("a Polyline needs two points", () => {
    const { creator, keys, get, actions, state } = edit([]);
    const click = (x, y) => {
        fire("mousedown", mouse(x, y));
        fire("mouseup", mouse(x, y));
        fire("click", mouse(x, y));
    };
    creator.getMouseCreator().createWidgetFromMouse("Polyline");
    click(10, 10);
    fire("mousemove", mouse(60, 40));
    click(60, 40);
    fire("mousemove", mouse(90, 80));
    click(90, 80);
    click(90, 80);
    fire("dblclick", mouse(90, 80));
    assert.equal(actions(), 1);
    assert.equal(get(keys()[0]).getPointsRelativeX().length, 3);
    assert.equal(get(keys()[0]).isSelected(), true);

    creator.getMouseCreator().createWidgetFromMouse("Polyline");
    click(10, 10);
    click(10, 10);
    fire("dblclick", mouse(10, 10));
    assert.equal(keys().length, 1);
    assert.equal(actions(), 1);
    assert.equal(state(), editing);
});

test("the points of a Polyline are where the mouse was clicked, not where it was seen last", () => {
    for (const moves of [true, false]) {
        const { creator, keys, get, actions } = edit([]);
        creator.getMouseCreator().createWidgetFromMouse("Polyline");
        fire("click", mouse(50, 50));
        if (moves) fire("mousemove", mouse(110, 135));
        fire("click", mouse(120, 150));
        if (moves) fire("mousemove", mouse(190, 170));
        fire("click", mouse(200, 60));
        fire("click", mouse(200, 60));
        fire("dblclick", mouse(200, 60));
        const tdl = get(keys()[0]).getTdlCopy(false);
        assert.deepEqual([tdl.style.left, tdl.style.top, tdl.pointsX, tdl.pointsY], [50, 50, [0, 70, 150], [0, 100, 10]]);
        assert.equal(actions(), 1);
    }
});

test("a widget that is still being drawn is in no step of the history", () => {
    const { root, manager, creator, editor, history, actions } = edit([label("a", 0, 0, 50, 20)]);
    const file = new DisplayWindowFile(root.getDisplayWindowClient());
    history.getDisplayWindowClient().getDisplayWindowFile = () => file;
    const pressArrow = () => {
        editor.moveWidgetsInXY(manager.getSelectedWidgetKeys(), 1, 0, false);
        history.registerAction();
    };
    creator.getMouseCreator().createWidgetFromMouse("Label");
    fire("mousedown", mouse(100, 100));
    pressArrow();
    assert.equal(actions(), 0);
    editor.selectAllWidgets(false);
    pressArrow();
    fire("keydown", { key: "Escape" });
    assert.equal(actions(), 1, "the other widget was moved");
    assert.deepEqual(Object.keys(history.popTdl()), ["Canvas", "Label_a"]);
    assert.deepEqual(Object.keys(history.unpopTdl()), ["Canvas", "Label_a"]);

    creator.getMouseCreator().createWidgetFromMouse("Label");
    fire("mousedown", mouse(100, 100));
    fire("mouseup", mouse(200, 200));
    assert.equal(actions(), 2);
});

test("a selection rectangle ends with the editing mode", () => {
    const { root, manager, state, get } = edit([label("a", 20, 20, 50, 20)]);
    const idle = listenerCount("mouseup");
    const start = () => {
        manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(0, 0), false);
        manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
    };
    start();
    fire("mousemove", mouse(200, 200));
    assert.equal(get("Label_a").isSelected(), true);
    fire("mousemove", mouse(30, 200));
    assert.equal(get("Label_a").isSelected(), false);
    fire("mouseup", mouse(30, 200));
    assert.equal(state(), editing);

    start();
    root.getWindowModeController().setMode(operating, false, false);
    fire("mouseup", mouse(30, 200));
    assert.equal(state(), operating);
    assert.equal(listenerCount("mouseup"), idle);
});

test("the selection rectangle takes the closed tabs with their Group, but nothing hidden alone", () => {
    const { manager, get } = edit(twoTabs());
    manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(110, 110), false);
    manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
    fire("mousemove", mouse(390, 290));
    assert.deepEqual(manager.getSelectedWidgetKeys(), ["Label_a"]);
    fire("mouseup", mouse(390, 290));
    manager.deselectAllWidgets(false);

    manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(0, 0), false);
    manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
    fire("mousemove", mouse(500, 500));
    assert.deepEqual(manager.getSelectedWidgetKeys().sort(), ["Group_g", "Label_a", "Label_b"]);
    fire("mousemove", mouse(50, 50));
    assert.deepEqual(manager.getSelectedWidgetKeys(), []);
    assert.equal(get("Label_b").isHidden(), true);
    fire("mouseup", mouse(50, 50));
});

test("the selection rectangle takes a group of the user with its member on a closed tab, as a click does", () => {
    const [frame, a, b] = twoTabs();
    const { manager, get, creator, keys, history } = edit([frame, { ...a, groupNames: ["group-1"] }, b, { ...label("c", 500, 130, 50, 20), groupNames: ["group-1"] }]);
    get("Group_g").setSelectedItem(get("Group_g").getItems()[1]);
    get("Group_g").updateAppearance();
    history.registerAction();
    manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(480, 100), false);
    manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
    fire("mousemove", mouse(600, 200));
    assert.deepEqual(manager.getSelectedWidgetKeys().sort(), ["Label_a", "Label_c"]);
    fire("mousemove", mouse(490, 200));
    assert.deepEqual(manager.getSelectedWidgetKeys(), []);
    fire("mouseup", mouse(600, 200));
    creator.removeSelectedWidgets(false);
    assert.deepEqual(keys(), ["Group_g", "Label_b"]);
});

test("the selection rectangle takes widgets at the edge of the display, but not those that are partly outside of it", () => {
    const turned = widgetTdl("Label", "Label_turned", { style: { left: 0, top: 100, width: 40, height: 40, transform: "rotate(90deg)" } });
    const grouped = (name, ...position) => ({ ...label(name, ...position), groupNames: ["group-1"] });
    const { manager, get } = edit([
        label("left", 0, 20, 50, 20), label("top", 60, 0, 50, 20), label("corner", 250, 180, 50, 20), label("across", 251, 150, 50, 20), turned,
        grouped("one", 0, 60, 20, 20), grouped("two", 30, 60, 20, 20),
    ]);
    const select = (x, y) => {
        manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(0, 0), false);
        manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
        fire("mousemove", mouse(x, y));
        const keys = manager.getSelectedWidgetKeys().map(key => key.split("_")[1]);
        fire("mouseup", mouse(x, y));
        manager.deselectAllWidgets(false);
        return keys;
    };
    assert.deepEqual(select(300, 200), ["left", "top", "corner", "turned", "one", "two"]);
    assert.deepEqual(select(49, 200), ["turned"]);
    // the members of a group on a closed tab follow the ones that are visible
    get("Label_two").hide(false);
    assert.deepEqual(select(25, 90), ["one", "two"]);
});

test("a selection rectangle over many groups goes over the display only a few times", () => {
    const names = Array.from({ length: 400 }, (_, ii) => ii);
    const { manager } = edit(names.map(name => ({ ...label(name, 10, 10, 5, 5), groupNames: [`group-${name >> 1}`] })));
    manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(0, 0), false);
    manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
    let calls = 0;
    const { getWidgets2 } = manager;
    manager.getWidgets2 = () => { calls++; return getWidgets2(); };
    fire("mousemove", mouse(100, 100));
    assert.equal(manager.getSelectedWidgetKeys().length, 400);
    fire("mousemove", mouse(5, 5));
    assert.equal(manager.getSelectedWidgetKeys().length, 0);
    fire("mouseup", mouse(5, 5));
    assert.ok(calls < 10, `${calls} times`);
});

test("a Group inside another one takes its closed tabs along when it is selected alone", () => {
    const inner = twoTabs();
    const outer = widgetTdl("Group", "Group_o", {
        ...box(50, 50, 500, 400),
        items: [{ name: "O", backgroundColor: "rgba(255,255,255,1)", widgetKeys: ["Group_g"] }],
    });
    for (const widgets of [[outer, ...inner], [...inner, outer]]) {
        const { manager } = edit(widgets);
        manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(70, 70), false);
        manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
        fire("mousemove", mouse(450, 350));
        assert.deepEqual(manager.getSelectedWidgetKeys().sort(), ["Group_g", "Label_a", "Label_b"]);
        fire("mouseup", mouse(450, 350));
    }
});

test("a running display cannot be edited", async () => {
    const { manager, creator, editor, keys, setMode, actions } = edit([label("a", 0, 0, 50, 20), label("b", 0, 50, 50, 20)]);
    editor.selectAllWidgets(false);
    await creator.copySelectedWidgets();
    manager.deselectAllWidgets(false);
    setMode(operating);
    editor.selectAllWidgets(false);
    assert.deepEqual(manager.getSelectedWidgetKeys(), []);
    creator.removeSelectedWidgets(false, ["Label_a"]);
    await creator.pasteSelectedWidgets(false);
    await creator.duplicateSelectedWidgets();
    await creator.cutSelectedWidgets(false);
    creator.groupSelectedWidgets();
    creator.getMouseCreator().createWidgetFromMouse("Label");
    assert.deepEqual(keys(), ["Label_a", "Label_b"]);
    assert.equal(actions(), 0);
    assert.equal(manager.isEditing(), false);
});

test("a display that starts to run while the clipboard is read stays as it is", async () => {
    const { creator, select, keys, setMode, actions } = edit([label("a", 0, 0, 50, 20)]);
    select("Label_a");
    const cut = creator.cutSelectedWidgets(false);
    setMode(operating);
    await cut;
    assert.deepEqual(keys(), ["Label_a"]);
    setMode(editing);
    const paste = creator.pasteSelectedWidgets(false);
    setMode(operating);
    await paste;
    assert.deepEqual(keys(), ["Label_a"]);
    assert.equal(actions(), 0);
});

test("a selected Repeater is saved with its templates and not with its rows", async () => {
    const { root, get, keys } = edit([
        widgetTdl("Repeater", "Repeater_r", { ...box(0, 0, 200, 100), widgetKeys: ["Label_t"], widgetsMacros: [[["N", "1"]], [["N", "2"]]] }),
        label("t", 10, 10, 50, 20),
    ]);
    await root.getWindowModeController().setMode(operating, false, false);
    assert.equal(get("Repeater_r").getDynamicWidgetKeys().length, 2);
    get("Repeater_r").simpleSelect(false);
    assert.deepEqual(keys().sort(), ["Label_t", "Repeater_r"]);
});

test("the clipboard is written only when something is selected, and a failed cut deletes nothing", async () => {
    const { creator, select, manager, keys, actions } = edit([label("a", 0, 0, 50, 20), label("b", 0, 50, 50, 20)]);
    clipboard = "SYS:PV";
    assert.equal(await creator.copySelectedWidgets(), false);
    await creator.cutSelectedWidgets(false);
    await creator.duplicateSelectedWidgets();
    assert.equal(clipboard, "SYS:PV");
    assert.equal(actions(), 0);

    select("Label_a");
    clipboardFails = true;
    await creator.cutSelectedWidgets(false);
    await creator.duplicateSelectedWidgets();
    assert.deepEqual(keys(), ["Label_a", "Label_b"]);
    assert.equal(actions(), 0);

    clipboardFails = false;
    const cut = creator.cutSelectedWidgets(false);
    select("Label_b");
    await cut;
    assert.deepEqual(keys(), ["Label_b"], "the copied widget is removed, not the one selected meanwhile");
    assert.deepEqual(manager.getSelectedWidgetKeys(), ["Label_b"]);
    assert.equal(actions(), 1);
});

test("text that is not a widget is not pasted, but the selection is redrawn", async () => {
    const { root, creator, select, manager, keys, actions } = edit([label("a", 0, 0, 50, 20)]);
    let flushes = 0;
    root._setWidgets = () => flushes++;
    for (const text of ["SYS:PV", "[1, 2]", '[{"type":"x"}]', "null", ""]) {
        clipboard = text;
        select("Label_a");
        flushes = 0;
        await creator.pasteSelectedWidgets(false);
        assert.deepEqual(manager.getSelectedWidgetKeys(), []);
        assert.equal(flushes, 1, text);
    }
    assert.deepEqual(keys(), ["Label_a"]);
    assert.equal(actions(), 0);
});

test("widgets of a hand-written text are pasted, also those before a broken one", async () => {
    const { creator, manager, keys, actions } = edit([]);
    clipboard = JSON.stringify([{ type: "Label", style: { left: 5, top: 6, width: 50, height: 20 } }, { type: "Label", style: { left: 50, top: 60 } }]);
    await creator.pasteSelectedWidgets(false);
    assert.equal(keys().length, 2);
    assert.equal(actions(), 1);

    const { createBaseWidget } = creator;
    let created = 0;
    creator.createBaseWidget = (...args) => {
        if (++created === 2) throw new Error("broken");
        return createBaseWidget(...args);
    };
    await creator.pasteSelectedWidgets(false);
    assert.equal(keys().length, 3);
    assert.equal(manager.getSelectedWidgetKeys().length, 1);
    assert.equal(actions(), 2);
});

test("a pasted Group has its own widgets on its tabs", async () => {
    const { creator, manager, select, get, keys, actions } = edit(twoTabs());
    const original = get("Group_g");
    original.setSelectedItem(original.getItems()[1]);
    original.updateAppearance();
    select("Group_g", "Label_a", "Label_b");
    await creator.duplicateSelectedWidgets();
    assert.equal(actions(), 1);
    assert.equal(keys().length, 6);
    assert.equal(manager.getSelectedWidgetKeys().length, 3);

    const copy = get(keys().find(key => key.startsWith("Group_") && key !== "Group_g"));
    const [[a], [b]] = copy.getItems().map(item => item.getWidgetKeys());
    assert.deepEqual([a, b].map(key => boxOf(get(key))), [[130, 140, 50, 20], [150, 160, 50, 20]]);
    assert.deepEqual([a, b, "Label_a", "Label_b"].map(key => get(key).isHidden()), [false, true, true, false]);

    copy.setSelectedItem(copy.getItems()[1]);
    copy.updateAppearance();
    assert.deepEqual([a, b, "Label_a", "Label_b"].map(key => get(key).isHidden()), [true, false, true, false]);
    copy.removeItem(1);
    assert.equal(get(b), undefined);
    assert.ok(get("Label_b"), "the widget of the original stays");
});

test("copies have the order of the originals, whatever was selected first", async () => {
    const container = (name, position, keys) => widgetTdl("Group", "Group_" + name, { ...box(...position), items: [{ name: "A", backgroundColor: "red", widgetKeys: keys }] });
    const { creator, select, manager, selection, get, keys } = edit([
        container("outer", [0, 0, 200, 200], ["Group_inner", "Label_a", "Label_b"]), container("inner", [10, 10, 100, 100], ["Label_a", "Label_b"]),
        label("a", 20, 20, 50, 20), label("b", 30, 20, 50, 20),
    ]);
    select("Label_b", "Label_a", "Group_inner", "Group_outer");
    assert.deepEqual(selection.getWidgetsInDisplayOrder().map(widget => widget.getWidgetKey()), ["Group_outer", "Group_inner", "Label_a", "Label_b"]);
    await creator.duplicateSelectedWidgets();
    const order = ["200", "100", "30", "40"];
    const sizes = names => names.map(key => `${key.startsWith("Group") ? get(key).getStyle().width : get(key).getStyle().left}`);
    assert.deepEqual(sizes(keys().slice(4)), order);
    assert.deepEqual(sizes(selection.getWidgetsInDisplayOrder().map(widget => widget.getWidgetKey())), order);
    manager.deselectAllWidgets(false);
    assert.deepEqual(sizes(keys().slice(4)), order);
});

test("copies of grouped widgets are groups of their own", async () => {
    const { creator, manager, select, get, keys } = edit(["a", "b", "c", "d"].map((name, ii) => label(name, 0, 30 * ii, 50, 20)));
    select("Label_a", "Label_b");
    creator.groupSelectedWidgets();
    select("Label_a", "Label_b", "Label_c");
    creator.groupSelectedWidgets();
    const original = get("Label_a").getGroupNames();
    select("Label_a", "Label_b", "Label_c", "Label_d");
    await creator.duplicateSelectedWidgets();
    const copies = keys().slice(4);
    assert.deepEqual(copies.map(key => get(key).getGroupNames().length), [2, 2, 1, 0]);
    const selectedWith = key => {
        manager.deselectAllWidgets(false);
        get(key).simpleSelectGroup(false);
        return manager.getSelectedWidgetKeys();
    };
    assert.deepEqual(selectedWith(copies[0]), copies.slice(0, 3));
    creator.ungroupSelectedWidgets();
    assert.deepEqual(selectedWith(copies[0]), copies.slice(0, 2));
    assert.deepEqual(selectedWith("Label_a"), ["Label_a", "Label_b", "Label_c"]);
    assert.deepEqual(get("Label_a").getGroupNames(), original);
    // one widget is no group
    select("Label_a");
    await creator.duplicateSelectedWidgets();
    assert.deepEqual(get(keys().at(-1)).getGroupNames(), []);
});

test("Duplicate copies the selected widgets, whatever is on the clipboard then", async () => {
    const { creator, manager, select, get, keys, actions } = edit([label("a", 10, 10, 50, 20)]);
    select("Label_a");
    const duplicate = creator.duplicateSelectedWidgets();
    clipboard = "SYS:PV";
    await duplicate;
    assert.equal(keys().length, 2);
    assert.deepEqual(boxOf(get(keys()[1])), [20, 20, 50, 20]);
    assert.deepEqual(manager.getSelectedWidgetKeys(), [keys()[1]]);
    assert.equal(actions(), 1);
});

test("Cut does not delete a widget that was changed after it was copied", async () => {
    const { creator, select, get, keys } = edit([label("a", 10, 10, 50, 20), label("b", 10, 50, 50, 20)]);
    select("Label_a", "Label_b");
    const cut = creator.cutSelectedWidgets(false);
    get("Label_a").move(1, 0, false);
    await cut;
    assert.deepEqual(keys(), ["Label_a"]);
});

test("only the pasted widgets are selected, also when another one was selected in between", async () => {
    const { creator, manager, select, keys } = edit([label("a", 10, 10, 50, 20)]);
    select("Label_a");
    await creator.copySelectedWidgets();
    const paste = creator.pasteSelectedWidgets(false);
    select("Label_a");
    await paste;
    assert.deepEqual(manager.getSelectedWidgetKeys(), [keys()[1]]);
});

test("each image on the clipboard is pasted once, at the menu", async () => {
    const image = (...types) => ({ types, getType: async type => new Blob(["x"], { type }) });
    const { root, creator, manager, get, actions } = edit([]);
    root.getDisplayWindowClient().getContextMenu = () => ({ hideElement() {}, getContextMenuCursorPosition: () => [100, 120] });
    clipboardItems = [image("text/html", "image/png", "image/jpeg"), image("image/jpeg"), image("text/plain")];
    await creator.pasteSelectedWidgets(true);
    const pasted = manager.getSelectedWidgetKeys().map(get);
    assert.deepEqual(pasted.map(widget => widget.getText().fileName), ["data:image/png;base64,eA==", "data:image/jpeg;base64,eA=="]);
    assert.deepEqual(pasted.map(boxOf), [[100, 120, 100, 100], [100, 120, 100, 100]]);
    await creator.pasteSelectedWidgets(false);
    assert.deepEqual(boxOf(get(manager.getSelectedWidgetKeys()[0])), [0, 0, 100, 100]);
    assert.equal(actions(), 2);
});

test("many widgets are deleted in one go", async () => {
    const names = Array.from({ length: 300 }, (_, ii) => `${ii}`);
    const { creator, selection, select, manager, keys, actions } = edit([...names.map(name => label(name, 0, 0, 5, 5)), label("rest", 0, 0, 5, 5)]);
    for (const remove of [() => creator.removeSelectedWidgets(false), () => creator.cutSelectedWidgets(false)]) {
        select(...names.splice(0, 150).map(name => "Label_" + name));
        let calls = 0;
        const { calcAndSetSidebar } = selection;
        selection.calcAndSetSidebar = flush => { calls++; calcAndSetSidebar(flush); };
        await remove();
        selection.calcAndSetSidebar = calcAndSetSidebar;
        assert.ok(calls < 5, `${calls} times`);
        assert.deepEqual(manager.getSelectedWidgetKeys(), []);
    }
    assert.deepEqual(keys(), ["Label_rest"]);
    assert.equal(actions(), 2);
});

test("widgets are pasted where the menu of this command was, also if another menu is opened or the page is scrolled meanwhile", async () => {
    const { root, creator, manager, get } = edit([label("a", 30, 40, 50, 20)]);
    let position = [120, 250];
    root.getDisplayWindowClient().getContextMenu = () => ({ hideElement() {}, getContextMenuCursorPosition: () => position });
    clipboard = JSON.stringify([label("b", 0, 0, 50, 20)]);
    const pasting = creator.pasteSelectedWidgets(true);
    position = [490, 360];
    document.documentElement.scrollTop = 400;
    await pasting;
    assert.deepEqual(manager.getSelectedWidgetKeys().map(key => boxOf(get(key))), [[120, 250, 50, 20]]);
});

test("widgets are pasted at the menu, also in a scrolled display", async () => {
    const { root, creator, select, manager, get } = edit([label("a", 30, 40, 50, 20), label("b", 100, 90, 50, 20)]);
    root.getDisplayWindowClient().getContextMenu = () => ({ hideElement() {}, getContextMenuCursorPosition: () => [50, 60] });
    document.documentElement.scrollTop = 400;
    select("Label_a", "Label_b");
    await creator.copySelectedWidgets();
    await creator.pasteSelectedWidgets(true);
    assert.deepEqual(manager.getSelectedWidgetKeys().map(key => boxOf(get(key))), [[50, 460, 50, 20], [120, 510, 50, 20]]);
});

test("the sidebar of several widgets applies the typed numbers and registers each change once", () => {
    const { get, select, selection, actions, history } = edit([label("a", 100, 100, 80, 40), label("b", 220, 100, 80, 40)], { grid: [10, 10] });
    const boxes = () => ["Label_a", "Label_b"].map(key => boxOf(get(key)));
    select("Label_a", "Label_b");
    selection.updateFromSidebar(undefined, "width", 253);
    assert.deepEqual(boxes(), [[100, 100, 101, 40], [252, 100, 101, 40]]);
    selection.updateFromSidebar(undefined, "height", 60);
    selection.updateFromSidebar(undefined, "left", 0);
    selection.updateFromSidebar(undefined, "top", 5);
    assert.deepEqual(boxes(), [[0, 5, 101, 60], [152, 5, 101, 60]]);
    assert.equal(actions(), 4);

    for (const name of ["left", "top", "width", "height"]) selection.updateFromSidebar(undefined, name, NaN);
    selection.updateFromSidebar(undefined, "left", 0);
    assert.deepEqual(boxes(), [[0, 5, 101, 60], [152, 5, 101, 60]]);
    assert.equal(actions(), 4);
    assert.equal(history.popTdl().Label_a.style.top, 100);
});

test("widgets far outside of the window are moved like all others", () => {
    const { get, select, selection } = edit([label("a", 12000, 13000, 50, 25), label("b", 12100, 13010, 50, 25), label("c", -12000, -13000, 50, 25)]);
    const shown = () => [selection._leftShown, selection._topShown, selection._widthShown, selection._heightShown];
    select("Label_a");
    assert.deepEqual(shown(), [12000, 13000, 50, 25]);
    select("Label_c");
    assert.deepEqual(shown(), [-12000, -13000, 50, 25]);
    select("Label_a", "Label_b");
    selection.updateFromSidebar(undefined, "left", 50);
    assert.deepEqual([get("Label_a"), get("Label_b")].map(widget => widget.getStyle().left), [50, 150]);
    select();
    assert.deepEqual(shown(), [0, 0, 0, 0]);
});

test("a widget with an outline in its file is not selected when it is opened", () => {
    const { get, select, manager, keys } = edit([{ ...label("a", 0, 0, 50, 20), style: { ...label("a", 0, 0, 50, 20).style, outlineStyle: "solid" } }]);
    assert.equal(get("Label_a").showResizers(), false);
    get("Label_a").simpleDeselect(false);
    assert.deepEqual(keys(), ["Label_a"]);
    select("Label_a");
    assert.deepEqual(manager.getSelectedWidgetKeys(), ["Label_a"]);
});

test("the font size buttons skip widgets without a font", () => {
    const { get, select, selection, actions } = edit([label("a", 0, 0, 50, 20), widgetTdl("Rectangle", "Rectangle_r", box(0, 50, 50, 20))]);
    const fontSize = get("Label_a").getStyle().fontSize;
    delete get("Rectangle_r").getStyle().fontSize;
    select("Label_a", "Rectangle_r");
    selection.getSidebar().changeFontSize(1);
    assert.equal(get("Label_a").getStyle().fontSize, fontSize + 1);
    assert.equal("fontSize" in get("Rectangle_r").getStyle(), false);
    assert.equal(actions(), 1);
    select("Rectangle_r");
    selection.getSidebar().changeFontSize(1);
    assert.equal(actions(), 1);
});

test("a resize handle stops one pixel before the opposite edge", () => {
    const { get, select, selection } = edit([label("a", 100, 100, 80, 40)]);
    const drag = (index, from, to) => {
        select("Label_a");
        selection.reset(false);
        selection.saveInitValues(...from);
        selection.resize(...to, index, false);
        selection.reset(false);
    };
    drag("E", [180, 140], [20, 20]);
    assert.deepEqual(boxOf(get("Label_a")), [100, 100, 1, 1]);
    drag("E", [101, 101], [151, 131]);
    assert.deepEqual(boxOf(get("Label_a")), [100, 100, 51, 31]);
    drag("A", [100, 100], [500, 500]);
    assert.deepEqual(boxOf(get("Label_a")), [150, 130, 1, 1]);
    // a widget that was damaged before
    Object.assign(get("Label_a").getStyle(), { width: 0, height: -5 });
    drag("E", [150, 130], [200, 180]);
    assert.deepEqual(boxOf(get("Label_a")), [150, 130, 1, 1]);
});

test("each direction has its own grid, for moving and for resizing", () => {
    const { get, select, selection } = edit([label("a", 100, 100, 80, 40)], { grid: [10, 1] });
    select("Label_a");
    selection.reset(false);
    selection.saveInitValues(180, 140);
    selection.resize(163, 133, "E", false);
    assert.deepEqual(boxOf(get("Label_a")), [100, 100, 60, 33]);
    selection.reset(false);
    selection.move(7, 7, false);
    assert.deepEqual([selection.getStyle().left, selection.getStyle().top], [10, 7]);
});

test("a dragged widget snaps to the nearest visible edge, also to an edge at 0", () => {
    const drag = (others, dx) => {
        const { select, selection } = edit([label("a", 60, 500, 33, 20), ...others], { snap: 10 });
        select("Label_a");
        selection.reset(false);
        // the first movement snaps like all others
        selection.move(dx, 0, false);
        const left = 60 + selection.getStyle().left;
        selection.move(1, 0, false);
        selection.move(-1, 0, false);
        assert.equal(60 + selection.getStyle().left, left);
        return left;
    };
    const near = label("near", 100, 0, 200, 20), far = label("far", 110, 50, 300, 20);
    assert.equal(drag([near, far], 44), 100);
    assert.equal(drag([far, near], 44), 100);
    assert.equal(drag([label("zero", 0, 0, 200, 20)], -56), 0);
    assert.equal(drag([{ ...near, style: { ...near.style, display: "none" } }], 44), 104);
    assert.equal(drag([near], -20), 40);
});

test("a dragged widget snaps to its nearer edge, to the left or top one if both are as near", () => {
    const drag = (references, dx, dy) => {
        const { select, selection } = edit([label("a", 20, 20, 40, 40), ...references], { snap: 6 });
        select("Label_a");
        selection.reset(false);
        selection.move(dx, dy, false);
        return [20 + selection.getStyle().left, 20 + selection.getStyle().top];
    };
    // the right or bottom edge is at 90 already, the left or top one is 4 pixels from 54
    assert.deepEqual(drag([label("end", 10, 300, 80, 10), label("start", 54, 400, 90, 10)], 30, 0), [50, 20]);
    assert.deepEqual(drag([label("end", 300, 10, 10, 80), label("start", 400, 54, 10, 90)], 0, 30), [20, 50]);
    // 2 pixels to the left, or 2 to the right
    assert.deepEqual(drag([label("end", 10, 300, 82, 10), label("start", 48, 400, 90, 10)], 30, 0), [48, 20]);
});

test("align, distribute and match size keep the layout inside a Group", () => {
    const setup = () => {
        const display = edit([...twoTabs(), label("c", 20, 400, 60, 20), label("d", 500, 420, 60, 40)]);
        display.select("Group_g", "Label_a", "Label_b", "Label_c");
        return display;
    };
    const boxes = ({ get }) => ["Group_g", "Label_a", "Label_b", "Label_c"].map(key => boxOf(get(key)));

    let display = setup();
    display.editor.alignSelectedWidgets("left", false);
    assert.deepEqual(boxes(display), [[20, 100, 300, 200], [40, 130, 50, 20], [60, 150, 50, 20], [20, 400, 60, 20]]);
    assert.equal(display.actions(), 1);
    display.editor.alignSelectedWidgets("left", false);
    assert.equal(display.actions(), 1, "they are aligned already");

    display = setup();
    display.editor.alignSelectedWidgets("middle", false);
    assert.deepEqual(boxes(display), [[100, 205, 300, 200], [120, 235, 50, 20], [140, 255, 50, 20], [20, 295, 60, 20]]);

    display = setup();
    display.editor.matchWidgetsSize("width", false);
    assert.deepEqual(boxes(display), [[100, 100, 180, 200], [120, 130, 50, 20], [140, 150, 50, 20], [20, 400, 180, 20]]);

    display = setup();
    display.editor.distributeSelectedWidgets("left", false);
    assert.equal(display.actions(), 0, "the Group and a Label are two widgets");
    display.select("Group_g", "Label_a", "Label_b", "Label_c", "Label_d");
    display.editor.distributeSelectedWidgets("left", false);
    assert.deepEqual(boxes(display), [[260, 100, 300, 200], [280, 130, 50, 20], [300, 150, 50, 20], [20, 400, 60, 20]]);
    assert.equal(display.actions(), 1);
});

test("Groups of the same size and place are arranged as one", () => {
    const group = (name, other) => widgetTdl("Group", name, {
        ...box(100, 100, 300, 200), items: [{ name: "A", backgroundColor: "rgba(255,255,255,1)", widgetKeys: [other] }],
    });
    const { select, editor, get } = edit([group("Group_1", "Group_2"), group("Group_2", "Group_1"), label("c", 20, 400, 60, 20)]);
    select("Group_1", "Group_2", "Label_c");
    editor.alignSelectedWidgets("left", false);
    assert.deepEqual(["Group_1", "Group_2", "Label_c"].map(key => get(key).getStyle().left), [20, 20, 20]);
});

test("distributed widgets have equal distances, in whole pixels", () => {
    const expected = { left: [0, 50, 100], center: [0, 40, 100], right: [0, 30, 100], top: [10, 30, 50], middle: [10, 23, 50], bottom: [10, 15, 50] };
    for (const [direction, positions] of Object.entries(expected)) {
        const { get, select, editor } = edit([label("a", 0, 10, 20, 10), label("b", 7, 12, 60, 30), label("c", 100, 50, 60, 20)]);
        select("Label_c", "Label_a", "Label_b");
        editor.distributeSelectedWidgets(direction, false);
        const name = ["left", "center", "right"].includes(direction) ? "left" : "top";
        assert.deepEqual(["a", "b", "c"].map(key => get("Label_" + key).getStyle()[name]), positions, direction);
    }
});

test("match size gives finite sizes for every grid", () => {
    for (const [grid, width] of [[0, 4], [1, 4], [10, 10]]) {
        const { get, select, editor } = edit([label("a", 0, 0, 4, 20), label("b", 0, 50, 4, 20)], { grid: [grid, grid] });
        select("Label_a", "Label_b");
        editor.matchWidgetsSize("width", false);
        assert.equal(get("Label_a").getStyle().width, width);
    }
});

test("dragging in the color picker is one action", () => {
    const { canvas, history, actions } = edit([]);
    for (let blue = 0; blue < 5; blue++) canvas.updateFromSidebar(null, "background-color", [10, 20, blue, 100]);
    assert.equal(actions(), 0);
    history.registerAction();
    assert.equal(actions(), 1);
    assert.notEqual(history.popTdl().Canvas.style.backgroundColor, canvas.getStyle().backgroundColor);
});

/** A display in a window with a sidebar of 200 pixels, on a screen that is 1400 pixels wide. */
function openWindow(t, width, zoom = 1) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const display = edit([]);
    const { canvas, root } = display;
    // its timers belong to this test
    t.after(() => canvas.dispose());
    let factor = zoom;
    globalThis.electronAPI = { getZoomFactor: () => factor };
    // the frame has a height of 30 pixels
    const setInner = (outerWidth, outerHeight) => {
        Object.assign(globalThis, { outerWidth, outerHeight, innerWidth: Math.round(outerWidth / factor), innerHeight: Math.round((outerHeight - 30) / factor) });
        fire("resize");
    };
    globalThis.resizeTo = (newWidth, newHeight) => setInner(Math.min(newWidth, 1400), Math.min(newHeight, 1000));
    Object.assign(canvas.getStyle(), { width, height: 500 });
    canvas.fitWindow();
    return {
        ...display, setInner,
        size: () => [canvas.getStyle().width, canvas.getStyle().height],
        settle() {
            // each timer starts when the one before it ends
            for (let step = 0; step < 10; step++) t.mock.timers.tick(100);
        },
        setZoom(newFactor) {
            factor = newFactor;
            globalThis.devicePixelRatio = 2 * newFactor;
            setInner(outerWidth, outerHeight);
        },
        setMode: mode => root.getWindowModeController().setMode(mode, false, false),
    };
}

test("a small screen does not change the size of the display", t => {
    const { size, settle, setMode, canvas, actions, setInner } = openWindow(t, 2400);
    assert.equal(innerWidth, 1400);
    assert.deepEqual(size(), [2400, 500]);
    // the page was busy with drawing the display for three seconds
    t.mock.timers.tick(3000);
    setInner(1390, 530);
    assert.deepEqual(size(), [2400, 500], "a second event of the window manager");
    settle();
    setMode(operating);
    setMode(editing);
    settle();
    assert.deepEqual(size(), [2400, 500]);

    canvas.updateFromSidebar(null, "width", 900);
    assert.deepEqual([innerWidth, ...size()], [1100, 900, 500]);
    canvas.updateFromSidebar(null, "width", NaN);
    canvas.updateFromSidebar(null, "height", 0);
    assert.deepEqual(size(), [900, 500]);
    // the size had been changed without an action before
    assert.equal(actions(), 1);
    settle();

    // the user drags the lower edge, then the right one
    setInner(1100, 630);
    assert.deepEqual(size(), [900, 600]);
    setInner(1000, 630);
    assert.deepEqual(size(), [800, 600]);
});

test("a resize by the user in editing mode is one action, other changes of the window are none", t => {
    const { size, settle, setZoom, setMode, setInner, actions, history, root } = openWindow(t, 600);
    history.registerAction();
    const start = actions();
    settle();
    assert.equal(actions(), start, "the window got the size of the display");
    for (let step = 1; step <= 5; step++) {
        setInner(outerWidth + 10, outerHeight + 10);
        t.mock.timers.tick(100);
    }
    assert.deepEqual([size(), actions()], [[650, 550], start]);
    settle();
    assert.equal(actions(), start + 1);
    assert.equal(history.getModified(), true);
    settle();
    assert.equal(actions(), start + 1);

    setInner(outerWidth - 10, outerHeight);
    setInner(outerWidth + 10, outerHeight);
    settle();
    assert.equal(actions(), start + 1, "the window has its old size again");
    setZoom(2);
    settle();
    setZoom(1);
    setMode(operating);
    settle();
    setInner(outerWidth + 50, outerHeight);
    settle();
    assert.equal(actions(), start + 1, "zoom, and a resize in operating mode");
    setMode(editing);
    settle();

    // the resize is registered before the next step, and not in another mode
    const present = actions();
    setInner(outerWidth + 30, outerHeight);
    setMode(operating);
    assert.equal(actions(), present + 1);
    settle();
    assert.equal(actions(), present + 1);
    setMode(editing);
    settle();
    setInner(outerWidth + 30, outerHeight);
    const { width } = root.getWidgetsManager().getCanvasWidget().getStyle();
    new Root({ Canvas: structuredClone(definitions.defaultCanvasTdl) }, root.getDisplayWindowClient(), editing, true, new Macros([]));
    settle();
    assert.equal(actions(), present + 1, "the display with the new size is gone");
    assert.notEqual(history.popTdl().Canvas.style.width, width);
});

test("a size that the display got while it was running is in the history when it is saved", async t => {
    const { root, history, requests, size, settle, setMode, setInner } = openWindow(t, 600);
    const file = new DisplayWindowFile(root.getDisplayWindowClient());
    history.getDisplayWindowClient().getDisplayWindowFile = () => file;
    history.registerAction();
    history.markAsSaved();
    settle();
    setMode(operating);
    settle();
    setInner(outerWidth + 50, outerHeight);
    setMode(editing);
    settle();
    assert.equal(history.getModified(), false, "a larger window alone is no reason to ask before closing");
    history.finishSaving(await file.saveTdl("/a.tdl"));
    const { tdl } = requests.at(-1).data;
    assert.deepEqual([size()[0], tdl.Canvas.style.width, history.getModified()], [650, 650, false]);
    assert.equal(history.popTdl().Canvas.style.width, 600);
    assert.equal(history.getModified(), true);
});

test("a cancelled Save As of a running display does not make it modified, also if its window was resized", async t => {
    const { root, history, requests, settle, setMode, setInner } = openWindow(t, 600);
    const file = new DisplayWindowFile(root.getDisplayWindowClient());
    history.getDisplayWindowClient().getDisplayWindowFile = () => file;
    history.registerAction();
    history.markAsSaved();
    settle();
    setMode(operating);
    settle();
    setInner(outerWidth + 50, outerHeight);
    // the main process sends no answer when the user cancels the file dialog
    await file.saveTdl("");
    assert.equal(requests.at(-1).data.tdl.Canvas.style.width, 650);
    assert.equal(history.getModified(), false);
});

test("a window that is narrower than the sidebar leaves at least one pixel of the display", t => {
    const { size, settle, setInner } = openWindow(t, 600);
    settle();
    setInner(160, 30);
    assert.deepEqual(size(), [1, 1]);
});

test("the Canvas is found whatever its key in the file is, and the display gets its channels", () => {
    const { root, get } = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["$(P)x"] })], { canvas: { widgetKey: "page", key: "page", macros: [["P", "A:"]] } });
    assert.deepEqual(get("TextUpdate_1").getChannelNames(), ["A:x"]);
    assert.equal(root.getWidgetsManager().getWidget2("Canvas").getTdlCopy().widgetKey, "Canvas");
});

test("widgets whose keys are numbers can be brought to the front, and they stay there in the file", () => {
    const text = (key, contents) => widgetTdl("Label", key, { ...box(20, 20, 50, 20), text: { text: contents } });
    const { root, history, editor, manager, keys } = edit([text("1", "one"), text("2", "two"), text("Label_3", "three"),
        widgetTdl("Group", "Group_g", { ...box(0, 0, 300, 200), items: [{ name: "A", backgroundColor: "rgba(255,255,255,1)", widgetKeys: ["1", "2"] }] })]);
    const contents = tdl => Object.values(tdl).filter(({ type }) => type === "Label").map(({ text }) => text.text);
    const saved = () => JSON.parse(JSON.stringify(history.getDisplayWindowClient().getDisplayWindowFile().generateTdl()));
    const [one, two, three] = keys();
    assert.deepEqual([contents(saved()), three, history.getModified()], [["one", "two", "three"], "Label_3", false]);
    assert.deepEqual(saved().Group_g.items[0].widgetKeys, [one, two]);
    manager.getBaseWidget(one).simpleSelect(false);
    editor.moveSelectedWidgetsInZ("front", false);
    assert.deepEqual([contents(saved()), history.getModified()], [["two", "three", "one"], true]);
    assert.deepEqual(contents(history.popTdl()), ["one", "two", "three"]);

    // a widget without a key has the name of its entry in the file
    const { widgetKey, key, ...withoutKey } = text("1", "one");
    const { Group_g: group, Canvas } = saved();
    const tdl = { 1: withoutKey, 2: null, Group_g: { ...group, items: [{ ...group.items[0], widgetKeys: ["1"] }] }, Canvas };
    const opened = new Root(tdl, root.getDisplayWindowClient(), editing, true, new Macros([])).getWidgetsManager();
    const [member] = opened.getBaseWidget("Group_g").getItems()[0].getWidgetKeys();
    assert.equal(opened.getBaseWidget(member).getText().text, "one");
    assert.equal(opened.getBaseWidgets().size, 3);
});

test("a resize while the mouse works on a widget waits until the widget is complete", t => {
    const { creator, setInner, settle, actions, history, size } = openWindow(t, 600);
    settle();
    history.registerAction();
    const start = actions();
    creator.getMouseCreator().createWidgetFromMouse("Label");
    fire("mousedown", mouse(10, 10));
    fire("mousemove", mouse(60, 60));
    setInner(outerWidth + 40, outerHeight);
    settle();
    assert.equal(actions(), start);
    fire("keydown", { key: "Escape" });
    settle();
    assert.equal(actions(), start + 1);
    const [width] = size();
    assert.equal(history.popTdl().Canvas.style.width, width - 40);
    assert.deepEqual(Object.keys(history.unpopTdl()), ["Canvas"], "without the widget that was given up");
});

test("a resize of a utility window is not an edit", t => {
    const { canvas, setInner, settle, actions } = openWindow(t, 600);
    settle();
    canvas.isUtilityWindow = () => true;
    setInner(outerWidth + 50, outerHeight);
    settle();
    assert.equal(actions(), 0);
});

test("zooming does not change the size of the display", t => {
    const { size, settle, setZoom, setMode, setInner } = openWindow(t, 600);
    settle();
    setZoom(2);
    assert.deepEqual([innerWidth, ...size()], [400, 600, 500]);
    setMode(operating);
    assert.equal(innerWidth, 600, "the window is large enough for the zoomed display");
    settle();
    setMode(editing);
    settle();
    assert.deepEqual([innerWidth, ...size()], [700, 600, 500]);
    // a resize by the user, in pixels of the screen
    setInner(outerWidth - 200, outerHeight);
    assert.deepEqual(size(), [500, 500]);
    setZoom(1);
    assert.deepEqual(size(), [500, 500]);
});

test("the background fills the window, also when it is larger than the display", t => {
    const { canvas, settle, setZoom, setMode } = openWindow(t, 600);
    const shown = () => Object.values(canvas.getShownSize());
    settle();
    assert.deepEqual(shown(), [600, 500]);
    setZoom(0.5);
    assert.deepEqual([innerWidth, ...shown()], [1600, 1400, 1000]);

    const { resizeTo } = globalThis;
    let resize;
    globalThis.resizeTo = (...newSize) => { resize = () => resizeTo(...newSize); };
    setMode(operating);
    assert.deepEqual([innerWidth, ...shown()], [1600, 600, 500], "the window follows later");
    resize();
    assert.deepEqual([innerWidth, ...shown()], [600, 600, 500]);
});

test("the frame of a window is not measured while the window changes its size", t => {
    const file = require.resolve("../dist/rendererProcess/helperWidgets/Canvas/measureWindowFrame");
    delete require.cache[file];
    const { measureWindowFrame } = require(file);
    let now = 1000;
    t.mock.method(performance, "now", () => now);
    const measure = (sizes, zoom = 1) => {
        Object.assign(globalThis, sizes);
        return Object.values(measureWindowFrame(zoom));
    };
    assert.deepEqual(measure({ outerWidth: 800, outerHeight: 530, innerWidth: 800, innerHeight: 500 }), [0, 30]);
    // the outer size is that of the first display already, the next one comes before the page has its new size
    now += 5;
    assert.deepEqual(measure({ outerWidth: 500 }), [0, 30]);
    now += 2900;
    assert.deepEqual(measure({ innerWidth: 500, outerHeight: 900 }), [0, 30], "each new size takes its time");
    now += 3100;
    assert.deepEqual(measure({ outerWidth: 506, outerHeight: 420, innerWidth: 250, innerHeight: 200 }, 2), [6, 20], "another frame, e.g. after full screen");
});

test("a Canvas with only its style is still the Canvas", () => {
    const { root } = edit([]);
    const { style } = definitions.defaultCanvasTdl;
    const reopened = new Root({ Canvas: { style: { ...style, width: 321 } } }, root.getDisplayWindowClient(), editing, true, new Macros([]));
    const canvas = reopened.getWidgetsManager().getCanvasWidget();
    assert.deepEqual([canvas.getWidgetKey(), canvas.getStyle().width], ["Canvas", 321]);
    assert.equal(canvas.inputTdlVerifyResult, "");
    assert.equal(reopened.getWidgetsManager().getBaseWidgets().size, 0);
});

test("an invalid color or grid of the Canvas does not change its macros", () => {
    const { root } = edit([]);
    const open = canvas => {
        const tdl = { Canvas: { ...structuredClone(definitions.defaultCanvasTdl), macros: [["P", "OWN"]], phoebus: true, ...canvas } };
        return new Root(tdl, root.getDisplayWindowClient(), editing, true, new Macros([["P", "OUTSIDE"]])).getWidgetsManager().getCanvasWidget();
    };
    for (const wrong of [{ yGridSize: null }, { style: { ...definitions.defaultCanvasTdl.style, backgroundColor: 5 } }]) {
        const canvas = open(wrong);
        assert.notEqual(canvas.inputTdlVerifyResult, "");
        assert.equal(canvas.getAllMacros().apply("$(P)"), "OWN");
        assert.deepEqual([canvas.getTdlCopy().macros, canvas.getTdlCopy().phoebus], [[["P", "OWN"]], true]);
    }
    assert.equal(open({ macros: "P=1" }).getAllMacros().apply("$(P)"), "OUTSIDE");
});

test("a display runs on until its file was read again", () => {
    const { root, creator, requests, manager } = edit([label("a", 0, 0, 50, 20)]);
    let released = 0;
    root.getChannelsManager().destroyAllChannels = () => released++;
    creator.reloadTdlFile();
    assert.equal(requests.length, 0, "there is no file");
    root.getDisplayWindowClient().getTdlFileName = () => "/a/b.tdl";
    root.getDisplayWindowClient().getDisplayWindowFile = () => ({ askBeforeReplacing: (question, proceed) => proceed() });
    creator.reloadTdlFile();
    assert.deepEqual(requests.map(({ event, data }) => [event, data.tdlFileName, data.mode]), [["reload-tdl-file", "/a/b.tdl", "editing"]]);
    assert.equal(released, 0);
    new Root({ Canvas: structuredClone(definitions.defaultCanvasTdl) }, root.getDisplayWindowClient(), editing, true, new Macros([]));
    assert.equal(released, 1);
    assert.equal(manager.getBaseWidgets().size, 1);
});

test("utility windows get the first channel of the widget, or none", () => {
    const { manager, requests, get } = edit([label("a", 0, 0, 50, 20), widgetTdl("TextUpdate", "TextUpdate_t", { channelNames: ["SYS:PV"] })]);
    get("TextUpdate_t").getChannelNames = () => ["SYS:PV", "SYS:OTHER"];
    const windows = manager.getUtilityWindows();
    windows.openChannelGraphWindow(["Label_a"]);
    windows.openChannelGraphWindow(["TextUpdate_t"]);
    windows.openChannelGraphWindow([], "SYS:NAME");
    windows.openChannelGraphWindow();
    windows.openProbeWindow([], "SYS:NAME");
    windows.openProbeWindow(["Canvas"]);
    windows.openDataViewerWindow(["TextUpdate_t"]);
    windows.openPvMonitorWindow([""]);
    windows.openPvTableWindow(["TextUpdate_t"]);
    windows.openPvTableWindow(undefined, ["SYS:B", "SYS:B"]);
    assert.deepEqual(requests.map(({ data }) => [data.utilityType, data.utilityOptions.channelNames]), [
        ["ChannelGraph", []], ["ChannelGraph", ["SYS:PV"]], ["ChannelGraph", ["SYS:NAME"]], ["ChannelGraph", []],
        ["Probe", ["SYS:NAME"]], ["Probe", []], ["DataViewer", ["SYS:PV"]], ["PvMonitor", []],
        ["PvTable", ["SYS:PV", "SYS:OTHER"]], ["PvTable", ["SYS:B"]],
    ]);

    // an XY Plot without a PV for x, and the number that a formula has in front of its PV
    requests.length = 0;
    for (const names of [["", "SYS:Y"], ["5", "SYS:Y"], [""]]) {
        get("TextUpdate_t").getChannelNames = () => names;
        for (const open of ["openProbeWindow", "openPvMonitorWindow", "openDataViewerWindow", "openChannelGraphWindow"]) windows[open](["TextUpdate_t"]);
    }
    assert.deepEqual(requests.map(({ data }) => data.utilityOptions.channelNames), [...Array(8).fill(["SYS:Y"]), ...Array(4).fill([])]);
});

test("a widget of a newer version is named in the error", () => {
    assert.throws(() => normalizeWidgetTdl({ type: "Hologram", widgetKey: "Hologram_1" }), /Unrecognized widget type Hologram/);
});
