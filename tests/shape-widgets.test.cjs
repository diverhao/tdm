const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing } = require("./support/renderer.cjs");
const { strokeDasharray } = require("../dist/rendererProcess/widgets/strokeDasharray");
const { PolylineSmoother } = require("../dist/rendererProcess/widgets/Polyline/PolylineSmoother");
const { moveMapKeyBefore } = require("../dist/common/GlobalMethods");
const { renewWidgetKeys } = require("../dist/rendererProcess/widgets/renewWidgetKeys");

const open = (type, fields, mode) => {
    const widget = openDisplay([widgetTdl(type, `${type}_1`, fields)], { mode }).get(`${type}_1`);
    widget.updateAllStyleAndText();
    return widget;
};

test("an arc of a full turn or more is an almost closed circle in both directions", () => {
    const arc = angleRange => open("Arc", {
        style: { width: 100, height: 100 }, text: { angleStart: 30, angleRange, lineWidth: 2 },
    });
    for (const [range, limited] of [[-360, -359.5], [-400, -359.5], [-720, -359.5], [360, 359.5], [400, 359.5], [-90, -90], [359, 359]]) {
        assert.equal(arc(range).calcAngleRange(), limited);
        assert.deepEqual(arc(range).calcPoints(), arc(limited).calcPoints());
        const [flag] = /A \S+ \S+ 0 (\d)/.exec(arc(range)._ElementArc().props.children[0].props.d).slice(1);
        assert.equal(flag, Math.abs(limited) > 180 ? "1" : "0");
    }
    const [start, end] = arc(-360).calcPoints();
    assert.ok(Math.hypot(start[0] - end[0], start[1] - end[1]) > 0.1, "the browser draws nothing between equal points");
});

test("a rectangle that is 1 px high shows its border, and the dashes fit the border", () => {
    const rect = (width, height, lineWidth, lineStyle = "solid", fill = false) =>
        open("Rectangle", { style: { width, height }, text: { lineWidth, lineStyle, fill } })._ElementRectangle().props.children.props;
    for (const height of [1, 0.5]) {
        const line = rect(200, height, 1);
        assert.equal(line.strokeWidth, "1");
        assert.ok(Number(line.height) > 0 && Number(line.height) < 0.01);
    }
    assert.equal(rect(200, 1, 0).strokeWidth, "0");
    const filled = rect(200, 1, 3, "solid", true);
    assert.deepEqual([filled.strokeWidth, filled.y, filled.height], ["0", "0", "1"], "a filled one is a line in its fill color");
    const limited = rect(100, 3, 6, "dotted");
    assert.deepEqual([limited.strokeWidth, limited.strokeDasharray, limited.height], ["2", "2,2", "1"]);
    const normal = rect(100, 50, 3);
    assert.deepEqual([normal.x, normal.width, normal.height, normal.strokeWidth], ["1.5", "97", "47", "3"]);
});

test("the Fill setting of a rectangle that was saved as text is read as yes or no", () => {
    for (const [fill, expected] of [["false", false], [" False ", false], ["", false], ["true", true], ["yes", true], [true, true]]) {
        const widget = open("Rectangle", { text: { fill } }, editing);
        assert.equal(widget.getType(), "Rectangle");
        assert.equal(widget.getText().fill, expected);
    }
});

test("line styles have the same dashes in all shapes", () => {
    assert.deepEqual(["solid", "dotted", "dashed", "dash-dot", "dash-dot-dot", "unknown"].map(style => strokeDasharray(style, 2)),
        ["", "2,2", "8,4", "8,2,2,2", "8,2,2,2,2,2", ""]);
});

test("removing the last point of a polyline keeps the place of the widget", () => {
    const line = open("Polyline", { style: { left: 10, top: 20 }, pointsX: [0, 50], pointsY: [0, 30] }, editing);
    line.updateWidgetRemovePoint();
    line.updateWidgetRemovePoint();
    line.updateWidgetRemovePoint();
    const { left, top, width, height } = line.getStyle();
    assert.deepEqual([left, top, width, height], [10, 20, 5, 5]);
    line.updateWidgetAddPoint(10, 20);
    assert.deepEqual([line.getPointsRelativeX(), line.getPointsRelativeY()], [[0], [0]]);
});

test("a smooth line goes through all points, also in a widget without height", () => {
    const path = PolylineSmoother.smooth([0, 50, 100], [0, 0, 0]);
    assert.match(path, /^M 0,0 {2}C .* 50,0 C .* 100,0$/);
    assert.ok(!path.includes("NaN"));
});

test("a table shows empty cells for missing data and copies the lines that still exist", async () => {
    const display = openDisplay([widgetTdl("Table", "Table_1", { channelNames: ["pva://t"] })]);
    const table = display.get("Table_1");
    const setData = data => { display.root.getChannelsManager().getPvaFieldData = () => data; };
    setData({ labels: ["a", "b"], value: { x: [1, 2], y: ["p", "q", "r"], z: [true, false] } });
    assert.deepEqual(table.processData(), [["a", "b", undefined], [1, "p", true], [2, "q", false], [undefined, "r", undefined]]);

    const written = [];
    const clipboard = { writeText: async text => { written.push(JSON.parse(text)); throw new Error("refused"); } };
    Object.defineProperty(globalThis, "navigator", { value: { clipboard }, configurable: true });
    table.getTab().selectedLines.push(1, 3);
    table.mouseRightButtonDownContextMenuActions["Copy selected data"]();
    setData({ labels: ["a"], value: { x: [1] } });
    table.mouseRightButtonDownContextMenuActions["Copy selected data"]();
    await new Promise(setImmediate);
    assert.deepEqual(written, [["1 p true", " r "], ["1"]]);
});

test("copied widgets get new keys, and Groups and Repeaters point at the copies", () => {
    const tdls = [
        { type: "Group", widgetKey: "Group_g", items: [{ widgetKeys: ["Label_a", "Label_gone"] }, { widgetKeys: [] }, null] },
        { type: "Group", widgetKey: "Group_old", itemNames: ["1", "2"], widgetKeys: [["Label_a"], ["Label_gone"]] },
        { type: "Repeater", widgetKey: "Repeater_r", widgetKeys: ["Label_a", "Group_g"] },
        { type: "Label", widgetKey: "Label_a" },
    ];
    renewWidgetKeys(tdls);
    const [group, old, repeater, label] = tdls;
    for (const tdl of tdls) {
        assert.match(tdl.widgetKey, new RegExp(`^${tdl.type}_.{36}$`));
        assert.equal(tdl.key, tdl.widgetKey);
    }
    assert.deepEqual(group.items, [{ widgetKeys: [label.widgetKey] }, { widgetKeys: [] }, null]);
    assert.deepEqual(old.widgetKeys, [[label.widgetKey], []]);
    assert.deepEqual(repeater.widgetKeys, [label.widgetKey, group.widgetKey]);
});

test("a map entry moves in front of another one", () => {
    const map = new Map([["a", 1], ["b", 2], ["c", undefined]]);
    moveMapKeyBefore(map, "c", "a");
    assert.deepEqual([...map], [["c", undefined], ["a", 1], ["b", 2]]);
    moveMapKeyBefore(map, "a", "missing");
    moveMapKeyBefore(map, "a", "a");
    assert.deepEqual([...map.keys()], ["c", "a", "b"]);
});
