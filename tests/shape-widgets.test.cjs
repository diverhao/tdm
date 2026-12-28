const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, operating } = require("./support/renderer.cjs");
const { openPage } = require("./support/browser-page.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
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

test("the arrows of an arc that is as thin as its line have a direction", () => {
    const rotations = (width, height, angleStart, angleRange) => {
        const { children } = open("Arc", { style: { width, height }, text: { angleStart, angleRange, lineWidth: 2, showArrowHead: true, showArrowTail: true } })._ElementArc().props;
        return children.slice(1).map(({ props }) => Math.round(Number(/rotate\((.*)\)/.exec(props.transform)[1])));
    };
    assert.deepEqual(rotations(100, 100, 0, 90), [-90, -180]);
    assert.deepEqual(rotations(200, 100, 45, 180), [-154, 26]);
    assert.deepEqual(rotations(100, 2, 45, 90).map(Math.abs), [180, 180], "a flat one is a line to the left");
    for (const [width, height] of [[100, 2], [2, 100], [100, 1], [1, 100], [2, 2]]) {
        for (const range of [135, -90, 360]) assert.ok(rotations(width, height, 0, range).every(Number.isFinite), `${width} x ${height}, ${range}`);
    }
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

test("a line in a file is as large as its points, unless the user gave it another size", () => {
    const load = tdl => open("Polyline", tdl, editing);
    const place = line => [["left", "top", "width", "height"].map(name => line.getStyle()[name]), line.calcPolylinePoints()];
    const file = (width, height, pointsX, pointsY) => ({ style: { left: 10, top: 20, width, height, transform: "rotate(90deg)" }, pointsX, pointsY });
    // files without the mark: the size in the style does not count, and a line that is only on the left has no width
    for (const [tdl, size, points] of [
        [file(100, 45, [0, 100], [0, 0]), [100, 5], [[0, 0], [100, 0]]],
        [file(300, 1, [0, 100], [20, 50]), [100, 50], [[0, 20], [100, 50]]],
        [file(5, 5, [-10, -20], [0, 5]), [5, 5], [[0, 0], [0, 5]]],
    ]) {
        const line = load(tdl);
        assert.deepEqual(place(line), [[10, 20, ...size], points]);
        assert.equal("keepSize" in line.getTdlCopy(false), false);
    }
    // the rotated line stays where it is when its new size is saved and opened
    for (const [width, height] of [[100, 45], [100, 2], [250, 5]]) {
        const line = load(file(100, 5, [0, 100], [0, 0]));
        Object.assign(line.getStyle(), { width, height });
        line.updateAllStyleAndText();
        const { keepSize, style, pointsX, pointsY } = JSON.parse(JSON.stringify(line.getTdlCopy(false)));
        assert.equal(keepSize, width === 250 ? undefined : true);
        assert.deepEqual(place(load({ keepSize, style, pointsX, pointsY })), place(line));
    }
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

test("the columns of a table belong to their labels, in whatever order they arrive", async t => {
    const types = { inlet: "DOUBLE_ARRAY", outlet: "DOUBLE_ARRAY" }, labels = ["Inlet", "Outlet"];
    const partial = { labels, value: { outlet: [30, 31] } };
    const { ioc, get, settle } = await openLiveDisplay(t, { "pva://t": { type: "TABLE", labels, columnTypes: types, structure: partial } },
        [widgetTdl("Table", "Table_1", { channelNames: ["pva://t"] })]);
    const rowsAfter = async (change = () => {}) => {
        change();
        await settle();
        return get("Table_1").processData();
    };
    const send = structure => () => ioc.set("pva://t", { structure });
    assert.deepEqual(await rowsAfter(), [labels, [undefined, 30], [undefined, 31]]);
    assert.deepEqual(await rowsAfter(send({ labels, value: { inlet: [10, 11], outlet: [30, 31] } })), [labels, [10, 30], [11, 31]]);
    assert.deepEqual(await rowsAfter(send({ value: { inlet: [61, 62] } })), [labels, [61, 30], [62, 31]]);
    // the old rows can still be seen while the server is away, and it comes back with another order
    assert.deepEqual(await rowsAfter(() => ioc.disconnect("pva://t")), [labels, [61, 30], [62, 31]]);
    const newTypes = { outlet: "DOUBLE_ARRAY", inlet: "DOUBLE_ARRAY" }, newLabels = ["Outlet", "Inlet"];
    assert.deepEqual(await rowsAfter(() => ioc.reconnect("pva://t", { columnTypes: newTypes, structure: { labels: newLabels, value: { inlet: [10] } } })), [newLabels, [undefined, 10]]);
});

test("a large PVA table draws only the rows around the view, at the place where the user is", t => {
    const { root, get, setMode } = openDisplay([widgetTdl("Table", "Table_1", { channelNames: ["pva://t"] })]);
    let rowCount = 3;
    const row = index => index < 3000 ? [index, `n${index}`] : [index, undefined];
    root.getChannelsManager().getPvaFieldData = () => {
        const rows = Array.from({ length: rowCount }, (_, index) => row(index));
        return { labels: ["number", "name"], value: { a: rows.map(([number]) => number), b: rows.map(([, name]) => name).filter(name => name) } };
    };
    const page = openPage(t, root.getElement());
    const redraw = () => page.act(() => root.flushWidgets(["Table_1"]));
    const has = text => page.all("div").some(node => node.childNodes.length === 1 && node.textContent === text);
    assert.ok(has("n0") && has("n2") && page.has("name"));
    const area = page.all("div").find(({ style }) => style.display === "grid");

    // the rows below the view do not move it
    area.scrollHeight = 3101 * 21;
    rowCount = 3100;
    redraw();
    assert.equal(area.scrollTop, 0);
    assert.ok(has("n0") && !has("n500"));
    assert.ok(page.all("div").length < 600);
    area.scrollTop = 2990 * 21;
    page.act(() => page.send(area, "scroll"));
    assert.ok(!has("n0") && has("n2990") && has("3005"));

    const table = get("Table_1"), copy = table.mouseRightButtonDownContextMenuActions["Copy selected data"];
    page.send(page.find("n2999"), "mousedown", { button: 0 });
    page.send(page.find("3001"), "mousedown", { button: 0, shiftKey: true });
    copy();
    assert.deepEqual(JSON.parse(page.copied.at(-1)), ["2999 n2999", "3000 ", "3001 "]);

    // after editing the table can show another PV
    page.act(() => { setMode(editing); setMode(operating); });
    copy();
    assert.deepEqual(JSON.parse(page.copied.at(-1)), []);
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
