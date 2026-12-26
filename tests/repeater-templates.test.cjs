// A Repeater finds its template widgets by itself: before the display starts to operate and before it is saved.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, operating } = require("./support/renderer.cjs");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");

globalThis.resizeTo ??= () => {};

const label = (key, left, top) => widgetTdl("Label", `Label_${key}`, { style: { left, top, width: 10, height: 10 }, text: { text: key } });
const repeater = (widgetKeys, key = "r", left = 0) => widgetTdl("Repeater", `Repeater_${key}`, {
    style: { left, top: 0, width: 100, height: 100 }, widgetKeys, widgetsMacros: [[["ID", "1"]], [["ID", "2"]]],
});

function open(widgets, mode = editing) {
    const display = openDisplay(widgets, { mode });
    const manager = display.root.getWidgetsManager();
    const client = display.root.getDisplayWindowClient();
    const files = new DisplayWindowFile(client);
    client.getDisplayWindowFile = () => files;
    return {
        ...display, manager, files,
        setMode: mode => display.root.getWindowModeController().setMode(mode, false, true),
        templates: (key = "r") => files.generateTdl()[`Repeater_${key}`].widgetKeys,
        shown: () => [...manager.getBaseWidgets().values()].filter(widget => widget?.getType() === "Label").map(widget => widget.getText().text),
    };
}

test("widgets that were moved, added or removed are noticed without a click on the Repeater", async () => {
    const display = open([repeater(["Label_a"]), label("a", 10, 10), label("b", 200, 10)]);
    Object.assign(display.get("Label_a").getStyle(), { left: 300 });
    Object.assign(display.get("Label_b").getStyle(), { left: 20 });
    await display.setMode(operating);
    assert.deepEqual(display.shown(), ["a", "b", "b"]);
    await display.setMode(editing);
    assert.deepEqual(display.shown(), ["a", "b"]);

    display.manager.createBaseWidget(label("c", 50, 50), false);
    display.manager.removeBaseWidget("Label_b", false);
    await display.setMode(operating);
    assert.deepEqual(display.shown(), ["a", "c", "c"]);
});

test("a saved display has the present template widgets, also a selected one", () => {
    const display = open([repeater([]), label("a", 10, 10), repeater(["Label_a"], "s", 200)]);
    assert.deepEqual([display.templates(), display.templates("s")], [["Label_a"], []]);
    display.get("Label_a").getStyle().left = 210;
    display.get("Label_a").simpleSelect(false);
    assert.deepEqual([display.templates(), display.templates("s")], [[], ["Label_a"]]);
    // it was moved out by hand, the mouse still selects the widgets as before
    assert.deepEqual(display.get("Label_a").getGroupNames(), []);
});

test("a display that opens in operating mode uses the list in its file, and saving does not change it", async () => {
    const display = open([repeater(["Label_b"]), label("a", 10, 10), label("b", 200, 10)], operating);
    assert.deepEqual(display.shown(), ["a", "b", "b"]);
    assert.deepEqual(display.templates(), ["Label_b"]);
});

test("moving a widget into a Repeater is one undo step for both", () => {
    const display = open([repeater([]), label("a", 200, 10)]);
    const { history, files } = display;
    history.getDisplayWindowClient().getDisplayWindowFile = () => files;
    display.get("Label_a").getStyle().left = 10;
    history.registerAction();
    const index = history.getCurrentTdlIndex();
    history.registerAction();
    assert.equal(history.getCurrentTdlIndex(), index, "nothing changed since then");
    assert.deepEqual(history.popTdl().Repeater_r.widgetKeys, []);
    assert.deepEqual(history.unpopTdl().Repeater_r.widgetKeys, ["Label_a"]);
});

test("Repeaters on the tabs of a Group do not take each other's widgets", async () => {
    const box = (type, key, height, fields) => widgetTdl(type, `${type}_${key}`, { style: { left: 0, top: 0, width: 100, height }, ...fields });
    const macros = [[["ID", "1"]], [["ID", "2"]], [["ID", "3"]]];
    const tabs = ["a", "b", "c", "d"];
    const widgets = widgetKeys => [
        box("Group", "g", 200, { items: tabs.map(name => ({ name, backgroundColor: "rgba(255,255,255,1)", widgetKeys: [`Repeater_${name}`, `Label_${name}`] })) }),
        // each one covers all widgets on the other tabs
        ...tabs.flatMap(name => [box("Repeater", name, 100, { widgetKeys: widgetKeys(name), widgetsMacros: macros }), label(name, 10, 10)]),
    ];
    // older versions saved all widgets as templates, also the other Repeaters
    const all = name => tabs.flatMap(tab => tab === name ? [`Label_${tab}`] : [`Repeater_${tab}`, `Label_${tab}`]);
    for (const [widgetKeys, mode] of [[name => [`Label_${name}`], editing], [all, editing], [all, operating]]) {
        const display = open(widgets(widgetKeys), mode);
        await display.setMode(operating);
        assert.deepEqual(display.shown().sort(), tabs.flatMap(name => [name, name, name]));
        await display.setMode(editing);
        for (const name of tabs) assert.deepEqual(display.templates(name), [`Label_${name}`]);
    }

    // a new widget belongs to the open tab
    const display = open(widgets(name => [`Label_${name}`]));
    display.manager.createBaseWidget(label("new", 50, 50), false);
    assert.deepEqual(tabs.map(name => display.templates(name)), [["Label_a", "Label_new"], ["Label_b"], ["Label_c"], ["Label_d"]]);
});

test("a Group in a Repeater is repeated with its closed tabs, a Group around a Repeater is not", async () => {
    const group = (height, items) => widgetTdl("Group", "Group_g", { style: { left: 0, top: 0, width: 100, height },
        items: items.map((widgetKeys, i) => ({ name: `${i}`, backgroundColor: "rgba(255,255,255,1)", widgetKeys })) });
    const inside = open([repeater([]), group(50, [["Label_a"], ["Label_b"]]), label("a", 10, 10), label("b", 10, 10)]);
    assert.deepEqual(inside.templates(), ["Group_g", "Label_a", "Label_b"]);
    await inside.setMode(operating);
    assert.deepEqual(inside.shown().sort(), ["a", "a", "b", "b"]);

    const around = open([group(100, [["Repeater_r", "Label_a"], ["Label_b"]]), repeater(["Label_a"]), label("a", 10, 10), label("b", 10, 10)]);
    assert.deepEqual(around.templates(), ["Label_a"]);
});
