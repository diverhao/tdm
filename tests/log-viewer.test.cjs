const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");

function openLogViewer() {
    const display = openDisplay([widgetTdl("LogViewer", "LogViewer_1", { text: { maxLineNum: 3 } })]);
    const viewer = display.get("LogViewer_1");
    const add = (...numbers) => viewer.addNewLogData(numbers.map(number => ({
        timeMsSinceEpoch: number, profileName: "test", type: "info", args: [number],
    })));
    return { display, viewer, add };
}

test("the Log Viewer asks for the log only while it is shown", t => {
    const { display, viewer } = openLogViewer();
    const view = mount(t, viewer._ElementLogViewer);
    const effects = [];
    t.mock.method(React, "useEffect", run => effects.push(run));
    view.render();
    const end = effects[0]();
    const data = { displayWindowId: "1-1", widgetKey: "LogViewer_1" };
    assert.deepEqual(display.requests.splice(0), [{ event: "register-log-viewer", data }]);
    end();
    assert.deepEqual(display.requests, [{ event: "unregister-log-viewer", data }]);
});

test("the table draws the lines in view, and a line keeps its element when older ones are dropped", t => {
    const { viewer, add } = openLogViewer();
    const table = mount(t, viewer._ElementTable);
    const linesInView = () => table.render().find(({ type }) => type === viewer._ElementLinesInView).props;
    add(1, 2, 3);
    const { lineCount, drawLine } = linesInView();
    assert.equal(lineCount, 3);
    const line = drawLine(2);
    assert.deepEqual(line.props.children.slice(1).map(({ props }) => props.children), ["test", "info", " 3"]);
    add(4, 5);
    assert.equal(linesInView().lineCount, 3);
    assert.equal(drawLine(0).key, line.key);
    assert.deepEqual(drawLine(0).props.children[3].props.children, " 3");
});

test("the selection of the Log Viewer follows its entries", () => {
    const { display, viewer, add } = openLogViewer();
    const selected = () => viewer.getSelectedLogData().map(({ args }) => args[0]);

    add(1, 2, 3);
    viewer.getTable().selectedLines.push(0, 1, 2);
    add(4);
    assert.deepEqual(selected(), [2, 3]);
    add(5);
    assert.deepEqual(selected(), [3]);
    assert.deepEqual(viewer.getLogData().map(({ args }) => args[0]), [3, 4, 5]);

    viewer.mouseRightButtonDownContextMenuActions["Clear data"]();
    add(6);
    assert.deepEqual(selected(), []);
    viewer.mouseRightButtonDownContextMenuActions["Save selected data"]();
    assert.ok(!display.requests.some(({ event }) => event === "save-data-to-file"));
});
