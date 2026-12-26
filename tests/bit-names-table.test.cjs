const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const globals = require("../dist/rendererProcess/global/GlobalVariables");
const { ElementButton, ElementMacrosTableSingleColumnData } = require("../dist/rendererProcess/helperWidgets/SharedElements/MacrosTable");

test("the Byte Monitor is drawn again when a bit name is added or deleted", t => {
    const { get, history } = openDisplay([widgetTdl("ByteMonitor", "ByteMonitor_1", { bitNames: ["A", "B", "C"] })], { mode: editing });
    const bitNames = get("ByteMonitor_1").getBitNames();
    const table = mount(t, ElementMacrosTableSingleColumnData, { macrosData: bitNames, widgetKey: "ByteMonitor_1", indexOffset: 0 });
    const redrawn = t.mock.method(globals.g_widgets1, "addToForceUpdateWidgets");
    const start = history.getCurrentTdlIndex();
    // the first button adds a name, the others delete the name in their row
    const press = index => table.render().filter(({ type }) => type === ElementButton)[index].props.onClick();

    for (const [button, names] of [[2, ["A", "C"]], [0, ["A", "C", ""]]]) {
        redrawn.mock.resetCalls();
        press(button);
        assert.deepEqual(bitNames, names);
        assert.ok(redrawn.mock.calls.some(call => call.arguments[0] === "ByteMonitor_1"));
    }
    assert.equal(history.getCurrentTdlIndex() - start, 2);
});
