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
