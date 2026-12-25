const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
const definitions = require("../dist/common/types/type_widget_tdl");

test("every widget default satisfies its schema and constructing a display does not share mutable defaults", () => {
    for (const type of Object.keys(definitions.type_widget_tdl_schema_registry)) {
        const original = definitions["default" + type + "Tdl"];
        definitions.verifyWidgetTdl(original);
        if (type === "Canvas") continue;
        const normalized = normalizeWidgetTdl(original);
        assert.deepEqual(normalized, original, type);
        assert.notEqual(normalized.style, original.style);
        assert.notEqual(normalized.channelNames, original.channelNames);
    }
});

test("the widget factory accepts the shipped TDL files and preserves legacy page and choice data", () => {
    const dir = join(__dirname, "../src/test/tdmDemo");
    for (const file of readdirSync(dir).filter(name => name.endsWith(".tdl"))) {
        const display = JSON.parse(readFileSync(join(dir, file), "utf8"));
        const original = structuredClone(display);
        for (const item of Object.values(display)) {
            if (item.type === "Canvas") continue;
            const widget = normalizeWidgetTdl(item);
            definitions.verifyWidgetTdl(widget);
            assert.equal(widget.widgetKey, item.widgetKey);
            assert.deepEqual(widget.channelNames, item.channelNames);
            if (item.itemLabels) assert.deepEqual(widget.itemNames, item.itemLabels);
            if (item.type === "Group" && item.widgetKeys) {
                assert.deepEqual(widget.items.map(page => page.widgetKeys), item.widgetKeys);
                assert.deepEqual(widget.items.map(page => page.name), item.itemNames);
            }
            if (item.type === "EmbeddedDisplay" && item.tdlFileNames) {
                assert.deepEqual(widget.displays.map(page => page.tdlFileName), item.tdlFileNames);
                assert.deepEqual(widget.displays.map(page => page.macros), item.itemMacros);
            }
        }
        assert.deepEqual(display, original, file);
    }
});

test("explicit malformed fields still fail validation", () => {
    const widget = structuredClone(definitions.defaultTextEntryTdl);
    widget.channelNames = [12];
    assert.throws(() => definitions.verifyWidgetTdl(normalizeWidgetTdl(widget)), /channelNames/);
});

test("undo and redo preserve layer order across deletion, reordering and a new edit", () => {
    const { ActionHistory } = require("../dist/rendererProcess/history/ActionHistory");
    let tdl;
    const history = new ActionHistory({
        getDisplayWindowFile: () => ({ generateTdl: () => structuredClone(tdl) }),
        updateWindowTitle() {},
    });
    const add = (keys, init = false) => {
        tdl = Object.fromEntries(["Canvas", ...keys].map(widgetKey => [widgetKey, { widgetKey }]));
        history.registerAction(init);
    };
    add(["A", "B", "C"], true);
    add(["A", "C"]);
    assert.deepEqual(Object.keys(history.popTdl()), ["Canvas", "A", "B", "C"]);
    assert.deepEqual(Object.keys(history.unpopTdl()), ["Canvas", "A", "C"]);
    add(["C", "A"]);
    assert.deepEqual(Object.keys(history.popTdl()), ["Canvas", "A", "C"]);
    assert.deepEqual(Object.keys(history.unpopTdl()), ["Canvas", "C", "A"]);
    history.popTdl();
    add(["D", "A", "C"]);
    assert.equal(history.unpopTdl(), undefined);
    assert.deepEqual(Object.keys(history.popTdl()), ["Canvas", "A", "C"]);
    assert.deepEqual(Object.keys(history.unpopTdl()), ["Canvas", "D", "A", "C"]);
});
