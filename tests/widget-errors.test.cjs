const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing } = require("./support/renderer.cjs");
const { ErrorBox } = require("../dist/rendererProcess/widgets/ErrorBox/ErrorBox");

const good = widgetTdl("Label", "Label_1");
const bad = fields => ({ ...widgetTdl("TextUpdate", "TextUpdate_1", { style: { left: 30, top: 40 } }), ...fields });

test("a broken widget becomes an error box and all other widgets are shown", () => {
    for (const broken of [bad({ style: null }), bad({ style: "red" }), bad({ rules: 5 }), bad({ type: "Unknown" }), null]) {
        const display = openDisplay([broken, good]);
        const [errorBox, label] = [...display.root.getWidgetsManager().getBaseWidgets().values()];
        assert.ok(errorBox instanceof ErrorBox);
        assert.equal(label.getWidgetKey(), "Label_1");
        assert.ok(errorBox.getMessage());
        if (broken !== null) assert.equal(errorBox.getWidgetKey(), "TextUpdate_1", "its owner knows it by this key");
    }
});

test("an error box keeps the definition of the widget, only a copy gets a new key", () => {
    const display = openDisplay([bad({ rules: 5 }), good], { mode: editing });
    const errorBox = display.get("TextUpdate_1");
    errorBox.move(5, 0, false);
    const saved = errorBox.getTdlCopy(false);
    assert.equal(saved.rules, 5);
    assert.deepEqual([saved.widgetKey, saved.type, saved.style.left, saved.style.top], ["TextUpdate_1", "TextUpdate", 35, 40]);
    const copy = errorBox.getTdlCopy(true);
    assert.match(copy.widgetKey, /^TextUpdate_.{36}$/);
    assert.equal(copy.key, copy.widgetKey);

    for (const style of [null, "red"]) {
        const { left, top, ...others } = openDisplay([bad({ style })], { mode: editing }).get("TextUpdate_1").getTdlCopy(false).style;
        assert.deepEqual([typeof left, typeof top, Object.keys(others)], ["number", "number", ["width", "height", "transform"]]);
    }

    display.root.getWidgetsManager().getWidgetCreator().removeBaseWidget("TextUpdate_1", false);
    assert.deepEqual([...display.root.getWidgetsManager().getBaseWidgets().keys()], ["Label_1"]);
});

test("an error box belongs to the groups in its definition, and can be grouped", () => {
    const display = openDisplay([bad({ rules: 5, groupNames: ["group-1"] }), { ...good, groupNames: ["group-1"] }], { mode: editing });
    const creator = display.root.getWidgetsManager().getWidgetCreator();
    const errorBox = display.get("TextUpdate_1");
    display.get("Label_1").simpleSelectGroup(false);
    assert.equal(errorBox.isSelected(), true);
    creator.groupSelectedWidgets();
    const names = display.get("Label_1").getTdlCopy(false).groupNames;
    assert.equal(names.length, 2);
    assert.deepEqual(errorBox.getTdlCopy(false).groupNames, names);
    creator.ungroupSelectedWidgets();
    assert.deepEqual(errorBox.getTdlCopy(false).groupNames, ["group-1"]);
});

test("group names that are not a list stay in the file, and the history goes on", () => {
    for (const groupNames of [1, "group-1", { a: 1 }, [2, "group-1"]]) {
        const display = openDisplay([bad({ groupNames }), good], { mode: editing });
        const start = display.history.getCurrentTdlIndex();
        display.get("TextUpdate_1").move(5, 0, false);
        display.history.registerAction();
        display.get("Label_1").move(5, 0, false);
        display.history.registerAction();
        assert.equal(display.history.getCurrentTdlIndex() - start, 2);
        assert.equal(display.history.getModified(), true);
        assert.equal(display.history.popTdl().TextUpdate_1.style.left, 35);
        assert.deepEqual(display.history.popTdl().TextUpdate_1.groupNames, groupNames);
    }
    // the same for a broken Group
    for (const items of [5, [null], [{ widgetKeys: 5 }], [{ widgetKeys: [null, "Label_1", "gone"] }]]) {
        const display = openDisplay([widgetTdl("Group", "Group_1", { items, rules: 5 }), good], { mode: editing });
        display.get("Label_1").move(5, 0, false);
        display.history.registerAction();
        assert.equal(display.history.getModified(), true);
    }
});

test("widgets without a key of their own do not replace each other or the Canvas", () => {
    const entry = (key, widgetKey, text) => [key, { ...widgetTdl("Label", widgetKey, { text: { text } }), key: widgetKey }];
    const load = entries => {
        const display = openDisplay([], { mode: editing });
        const manager = display.root.getWidgetsManager();
        manager.getWidgetCreator().loadWidgets(Object.fromEntries(entries));
        const canvas = manager.getCanvasWidget();
        const saved = Object.fromEntries([...manager.getWidgetsForSave()].map(([key, widget]) => [key, widget.getTdlCopy(false)]));
        assert.equal(saved.Canvas.type, "Canvas");
        assert.equal(manager.getCanvasWidget(), canvas);
        const { Canvas, ...widgets } = saved;
        for (const [key, tdl] of Object.entries(widgets)) assert.deepEqual([tdl.widgetKey, tdl.key], [key, key]);
        return widgets;
    };
    const textsOf = widgets => Object.fromEntries(Object.entries(widgets).map(([key, { text }]) => [key, text.text]));
    const missing = [entry("Label_1", undefined, "one"), entry("Label_2", "", "two")];
    assert.deepEqual(textsOf(load(missing)), { Label_1: "one", Label_2: "two" });
    assert.deepEqual(textsOf(load([entry("x", "Label_1", "one"), entry("y", "Label_1", "two")])), { Label_1: "one", y: "two" });
    assert.deepEqual(textsOf(load([entry("x", "Label_1", "one"), entry("Label_1", "Label_1", "two")])), { x: "one", Label_1: "two" });
    for (const key of ["Canvas", "GroupSelection2", "MouseSelectionRegion"]) {
        assert.deepEqual(textsOf(load([entry("Label_1", key, "one"), entry("Label_2", "Label_2", "two")])), { Label_1: "one", Label_2: "two" });
    }
    // two errors at once: the name of the first entry is the key of the second one
    assert.match(Object.keys(load([entry("Label_1", "", "one"), entry("x", "Label_1", "two")])).join(), /^Label_.{36},Label_1$/);

    // the key of a widget that TDM does not know is the same each time
    let saved = load([["Label_1", { type: "Unknown", style: {} }]]);
    for (let i = 0; i < 2; i++) {
        saved = load(Object.entries(saved));
        assert.deepEqual([Object.keys(saved), saved.Label_1.type, saved.Label_1.widgetKey], [["Label_1"], "Unknown", "Label_1"]);
    }
});
