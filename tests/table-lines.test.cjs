const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, fire, listenerCount } = require("./support/renderer.cjs");
const globals = require("../dist/rendererProcess/global/GlobalVariables");
const { Table } = require("../dist/rendererProcess/helperWidgets/Table/Table");
const { mount } = require("./support/mount.cjs");
const React = require("react");

function openTable() {
    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1")]);
    const table = new Table([30, 100], display.get("TextUpdate_1"));
    const drawLine = lineIndex => table._ElementTableLine({ lineIndex }).props;
    const press = (lineIndex, button = 0, keys = {}) =>
        drawLine(lineIndex).onMouseDown({ button, ctrlKey: false, shiftKey: false, preventDefault() {}, ...keys });
    return { table, drawLine, press };
}

test("a right-click on selected lines keeps the selection for the context menu", () => {
    const { table, press } = openTable();
    press(2);
    press(6, 0, { shiftKey: true });
    press(4, 2);
    assert.deepEqual(table.selectedLines, [2, 3, 4, 5, 6]);
    press(9, 2);
    assert.deepEqual(table.selectedLines, [9]);
    press(2);
    press(3, 0, { shiftKey: true });
    press(3);
    assert.deepEqual(table.selectedLines, [3]);
});

test("ctrl and shift change the selection, and the table is drawn again", t => {
    const { table, press } = openTable();
    const redrawn = t.mock.method(globals.g_widgets1, "addToForceUpdateWidgets");
    press(4);
    press(9, 0, { ctrlKey: true });
    press(4, 0, { ctrlKey: true });
    assert.deepEqual(table.selectedLines, [9]);
    assert.deepEqual(redrawn.mock.calls.map(call => call.arguments[0]), ["TextUpdate_1", "TextUpdate_1", "TextUpdate_1"]);
    press(7, 0, { shiftKey: true });
    assert.deepEqual(table.selectedLines, [7, 8, 9]);
    press(11, 0, { shiftKey: true });
    assert.deepEqual(table.selectedLines, [7, 8, 9, 10, 11]);
    press(-1);
    press(5, 1);
    assert.equal(table.selectedLines.length, 5);
});

test("a click selects the clicked data although older lines were dropped since the line was drawn", () => {
    const { table, drawLine } = openTable();
    const line = drawLine(5), firstLine = drawLine(0);
    table.dataOffset += 2;
    const event = { button: 0, preventDefault() {} };
    line.onMouseDown(event);
    assert.deepEqual(table.selectedLines, [3]);
    firstLine.onMouseDown(event);
    assert.deepEqual(table.selectedLines, [3]);
    table.dropOldestLines(1);
    assert.deepEqual(table.selectedLines, [2]);
    table.dropOldestLines(3);
    assert.deepEqual(table.selectedLines, []);
});

test("a column follows the pointer and keeps a width that can be dragged again", t => {
    const { table } = openTable();
    let redraws = 0;
    table.updateForceUpdateTableFunc(() => redraws++);
    mount(t, table._ElementTableHeaderResizer, { columnIndex: 1 }).render()[0].props.onMouseDown({ button: 0, clientX: 400, preventDefault() {} });
    fire("mousemove", { clientX: 430 });
    assert.equal(table.columnWidths[1], 130);
    fire("mousemove", { clientX: 100 });
    assert.equal(table.columnWidths[1], 14);
    fire("mousemove", { clientX: 350 });
    assert.equal(table.columnWidths[1], 50);
    fire("mouseup");
    fire("mousemove", { clientX: 390 });
    assert.equal(table.columnWidths[1], 50);
    assert.equal(redraws, 3);
    // a column that was added later has a width, too
    const width = () => table._ElementTableCell({ columnIndex: 205 }).props.style.minWidth;
    assert.equal(width(), 70);
    mount(t, table._ElementTableHeaderResizer, { columnIndex: 205 }).render()[0].props.onMouseDown({ button: 0, clientX: 400, preventDefault() {} });
    fire("mousemove", { clientX: 410 });
    assert.equal(width(), 80);
    fire("mouseup");
});

test("a drag of a column ends when the table is removed or the window loses the focus", t => {
    for (const end of [widget => widget.dispose(), () => fire("blur")]) {
        const { table } = openTable();
        const listeners = () => ["mousemove", "mouseup", "blur"].map(listenerCount);
        const before = listeners();
        mount(t, table._ElementTableHeaderResizer, { columnIndex: 1 }).render()[0].props.onMouseDown({ button: 0, clientX: 400, preventDefault() {} });
        assert.notDeepEqual(listeners(), before);
        end(table.getMainWidget());
        assert.deepEqual(listeners(), before);
        fire("mousemove", { clientX: 430 });
        assert.equal(table.columnWidths[1], 100);
    }
});

test("a long table draws only the lines around the view and keeps its end in view", t => {
    const { table } = openTable();
    const layoutEffects = [];
    const listeners = {};
    const element = {
        lines: 0, clientHeight: 420, scrollTop: 0,
        get scrollHeight() { return Math.max(this.clientHeight, this.lines * 21); },
        addEventListener: (name, listener) => listeners[name] = listener, removeEventListener() {},
    };
    let redraws = 0;
    const props = { scrollRef: { current: element }, lineCount: 0, drawLine: line => React.createElement("p", { key: line, line }) };
    const view = mount(t, table._ElementLinesInView, props);
    const useState = React.useState;
    t.mock.method(React, "useState", initial => { const [state] = useState(initial); return [state, () => redraws++]; });
    t.mock.method(React, "useLayoutEffect", run => layoutEffects.push(run));
    const draw = lineCount => {
        props.lineCount = lineCount;
        const elements = view.render();
        element.lines = lineCount;
        layoutEffects.splice(0).forEach(run => run());
        const [above, below] = elements.filter(({ type }) => type === "div").map(({ props }) => props.style.height / 21);
        const lines = elements.filter(({ type }) => type === "p").map(({ props }) => props.line);
        assert.equal(above + lines.length + below, lineCount);
        return [above, lines.at(-1)];
    };
    assert.deepEqual(draw(5), [0, 4]);
    // the end was in view
    assert.deepEqual(draw(10000), [10000 - 29 - 50, 9999]);
    assert.equal(element.scrollTop, 10000 * 21);
    assert.equal(redraws, 0);

    element.scrollTop = 1000 * 21;
    listeners.scroll();
    assert.equal(redraws, 1);
    assert.deepEqual(draw(10000), [950, 1078]);
    element.scrollTop = 1020 * 21;
    listeners.scroll();
    assert.equal(redraws, 1);
    element.scrollTop = 1040 * 21;
    listeners.scroll();
    assert.equal(redraws, 2);
    // the view does not move when lines are added below it
    assert.deepEqual(draw(10010), [990, 1118]);
    assert.equal(element.scrollTop, 1040 * 21);

    // On a closed tab it has no size. It must not be drawn again and again there, and its end is shown when the tab opens.
    redraws = 0;
    element.scrollTop = 0;
    Object.defineProperty(element, "scrollHeight", { value: 0, configurable: true, writable: true });
    element.clientHeight = 0;
    assert.deepEqual(draw(10020), [10020 - 29 - 50, 10019]);
    element.clientHeight = 420;
    element.scrollHeight = 10020 * 21;
    layoutEffects.splice(0);
    view.render();
    assert.equal(redraws, 0);
});

test("a cell with the text of a large waveform gets only as much of it as can be seen", () => {
    const { table } = openTable();
    const shown = children => table._ElementTableCell({ children, columnIndex: 0 }).props.children;
    assert.equal(shown("7,".repeat(50000)).length, 5000);
    assert.equal(shown("7,8"), "7,8");
    assert.equal(shown(12), 12);
});
