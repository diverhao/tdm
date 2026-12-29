// Rules of an Embedded Display that move it, resize it and select its tab while the display runs.
const assert = require("node:assert/strict");
const { mock, test } = require("node:test");
const React = require("react");
const { isWidgetAt } = require("../dist/rendererProcess/widgets/isWidgetAt");
const { openDisplay, widgetTdl, definitions, editing, operating } = require("./support/renderer.cjs");

globalThis.resizeTo ??= () => {};

const file = (widgets, canvasStyle = {}) => {
    const tdl = { Canvas: structuredClone(definitions.defaultCanvasTdl) };
    Object.assign(tdl.Canvas.style, { width: 400, height: 200 }, canvasStyle);
    for (const widget of structuredClone(widgets)) tdl[widget.widgetKey] = widget;
    return tdl;
};
const label = (key, left, top, width = 40, height = 20) => widgetTdl("Label", `Label_${key}`, { style: { left, top, width, height, fontSize: 14 } });
const rule = (propertyName, pv, condition = `[${pv}] >= 0`) => ({ id: propertyName, boolExpression: condition, propertyName, propertyValue: `[${pv}]` });
const embedded = (rules, { text, ...fields } = {}) => widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_e", {
    style: { left: 100, top: 50, width: 200, height: 100 }, text, rules,
    displays: [{ name: "a", tdlFileName: "a.tdl", macros: [], isWebpage: false }, { name: "b", tdlFileName: "b.tdl", macros: [], isWebpage: false }], ...fields,
});

/** Draw a widget: its layout effects run at once, as in the page. */
function draw(widget) {
    const effects = [];
    const mocks = [mock.method(React, "useEffect", () => {}), mock.method(React, "useLayoutEffect", effect => effects.push(effect))];
    try {
        widget._ElementRaw();
    } finally {
        mocks.forEach(({ mock }) => mock.restore());
    }
    effects.forEach(effect => effect());
}

/** A display in operating mode with one Embedded Display that shows the content. */
async function open(widget, content, values = {}) {
    const display = openDisplay([widget], { mode: editing, values });
    display.root.getDisplayWindowClient().getTdlFolder = () => "/a";
    const manager = display.root.getWidgetsManager();
    await display.root.getWindowModeController().setMode(operating, false, true);
    const takeRequests = () => display.requests.splice(0).filter(({ event }) => event === "read-embedded-display-tdl").map(({ data }) => data);
    const answer = tdls => takeRequests().forEach(({ currentTdlFolder, ...request }) =>
        manager.getWidget(request.widgetKey).loadDisplayFromTdl({ ...request, fullTdlFileName: `/a/${request.tdlFileName}`, tdl: tdls[request.tdlFileName] }));
    answer({ "a.tdl": content });
    const all = type => [...manager.getBaseWidgets().values()].filter(widget => widget?.getType() === type);
    /** Draw all Embedded Displays, the outer one first. */
    const drawAll = () => all("EmbeddedDisplay").forEach(draw);
    const place = ({ left, top, width, height }) => [left, top, width, height].map(value => Math.round(value * 1e6) / 1e6);
    return {
        ...display, manager, all, drawAll, answer, takeRequests, frame: display.get("EmbeddedDisplay_e"),
        places: (type = "Label") => all(type).map(widget => place(widget.getStyle())),
        redrawn: () => manager.getWidgetsToRedraw(),
    };
}

test("the content follows an Embedded Display that a rule moves, and goes back", async () => {
    const values = {};
    const { drawAll, places, redrawn, all, frame } = await open(embedded([rule("X", "x"), rule("Y", "y")]), file([label("1", 10, 20), label("2", 0, 0)]), values);
    const home = [[110, 70, 40, 20], [100, 50, 40, 20]];
    drawAll();
    assert.deepEqual(places(), home);

    Object.assign(values, { x: 500, y: 300 });
    drawAll();
    assert.deepEqual(places(), [[510, 320, 40, 20], [500, 300, 40, 20]]);
    assert.ok(all("Label").every(widget => redrawn().has(widget.getWidgetKey())));

    redrawn().clear();
    drawAll();
    assert.deepEqual([...redrawn()], [], "nothing is drawn as long as the place is the same");

    values.x = -1;
    values.y = -1;
    drawAll();
    assert.deepEqual(places(), home);
    assert.deepEqual([frame.getTdlCopy(false).style.left, frame.getTdlCopy(false).style.top], [100, 50], "the display is saved with the configured place");
});

test("an angle in the file or in a rule does not turn the frame, because the content stays where it is", async () => {
    const turned = { id: "Angle", boolExpression: "[x] >= 0", propertyName: "Angle", propertyValue: "rotate(45deg)" };
    const tdl = embedded([turned, rule("Width", "x")]);
    tdl.style.transform = "rotate(90deg)";
    const values = {};
    const display = await open(tdl, file([label("1", 10, 20)]), values);
    for (const x of [-1, 400]) {
        values.x = x;
        display.drawAll();
        const width = x > 0 ? x : 200;
        assert.deepEqual([display.frame.getElementBodyRawStyle().transform, display.frame.getAllStyle().width], ["rotate(0deg)", width]);
        assert.deepEqual(display.places(), [[110, 70, 40, 20]]);
        // the mouse finds it where it is drawn
        assert.deepEqual([isWidgetAt(display.frame, 101 + width - 2, 51), isWidgetAt(display.frame, 100 + width / 2, 10)], [true, false]);
    }
    const saved = display.frame.getTdlCopy(false);
    assert.deepEqual([saved.style.transform, saved.rules], ["rotate(90deg)", tdl.rules], "the file keeps them");
});

test("fitted content follows the size, other content only the place", async () => {
    const line = widgetTdl("Polyline", "Polyline_p", { style: { width: 100, height: 50 }, pointsX: [0, 100], pointsY: [0, 50] });
    for (const [resize, factor] of [["fit", 2], ["none", 1]]) {
        const values = {};
        const display = await open(embedded([rule("Width", "w"), rule("Height", "h")], { text: { resize } }), file([label("1", 100, 100), line]), values);
        const start = resize === "fit" ? 0.5 : 1;
        const expected = scale => [[100 + 100 * scale, 50 + 100 * scale, 40 * scale, 20 * scale]];
        assert.deepEqual(display.places(), expected(start));
        Object.assign(values, { w: 800, h: 400 });
        display.drawAll();
        assert.deepEqual(display.places(), expected(factor));
        assert.equal(display.all("Label")[0].getStyle().fontSize, 14 * factor);
        assert.deepEqual([display.all("Polyline")[0].getStyle().width, display.all("Polyline")[0].getStyle().height], [100 * factor, 50 * factor]);

        // a width of 0 does not lose the sizes in the file
        values.w = 0;
        display.drawAll();
        if (resize === "fit") assert.ok(display.all("Label")[0].getStyle().width < 0.01);
        values.w = -1;
        values.h = -1;
        display.drawAll();
        assert.deepEqual(display.places(), expected(start));
    }
});

test("rules in the file for a position or a size use the coordinates of the file", async () => {
    for (const [resize, scale] of [["fit", 0.5], ["none", 1]]) {
        const values = { left: 30, height: 40 };
        const inside = widgetTdl("Label", "Label_1", {
            style: { left: 10, top: 20, width: 40, height: 20, fontSize: 14 }, rules: [rule("X", "left"), rule("Height", "height")],
        });
        const display = await open(embedded([rule("X", "x")], { text: { resize } }), file([inside]), values);
        const shown = () => {
            const [widget] = display.all("Label");
            widget.updateAllStyleAndText();
            const { left, top, width, height } = widget.getAllStyle();
            return [left, top, width, height];
        };
        assert.deepEqual(shown(), [100 + 30 * scale, 50 + 20 * scale, 40 * scale, 40 * scale]);
        values.x = 1000;
        display.drawAll();
        assert.deepEqual(shown(), [1000 + 30 * scale, 50 + 20 * scale, 40 * scale, 40 * scale], "they follow the moved display");
        values.left = -1;
        assert.equal(shown()[0], 1000 + 10 * scale);
    }
});

test("rows of a Repeater, nested displays and tabs loaded later are at the place of the moved widget", async () => {
    const values = {};
    const repeater = widgetTdl("Repeater", "Repeater_r", {
        style: { left: 0, top: 0, width: 100, height: 100 }, widgetKeys: ["Label_t"], widgetsMacros: [[["ID", "1"]], [["ID", "2"]]],
    });
    const inner = widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_i", {
        style: { left: 20, top: 30, width: 200, height: 100 }, displays: [{ name: "", tdlFileName: "inner.tdl", macros: [], isWebpage: false }],
    });
    const display = await open(embedded([rule("X", "x")]), file([repeater, label("t", 5, 5), inner]), values);
    display.answer({ "inner.tdl": file([label("deep", 1, 2)]) });
    const before = display.places();
    assert.equal(before.length, 3);
    values.x = 1100;
    display.drawAll();
    assert.deepEqual(display.places(), before.map(([left, ...rest]) => [left + 1000, ...rest]));

    // the file of the next tab arrives while the widget is somewhere else
    display.frame.selectTab(1);
    display.answer({ "b.tdl": file([label("b", 10, 10)]) });
    assert.deepEqual(display.places(), [[1110, 60, 40, 20]]);
    display.drawAll();
    assert.deepEqual(display.places(), [[1110, 60, 40, 20]]);

    // nothing is left to be moved in editing mode
    await display.root.getWindowModeController().setMode(editing, false, true);
    display.drawAll();
    assert.deepEqual(display.places(), []);
    assert.equal(display.frame.getStyle().left, 100);
});

test("tabs at the right and at the bottom stay at the edge of a resized widget", async () => {
    const values = {};
    const display = await open(embedded([rule("Width", "w"), rule("Height", "h")], { text: { tabPosition: "right" } }), file([]), values);
    assert.equal(display.frame.calcTabsLeft(), 208);
    Object.assign(values, { w: 300, h: 150 });
    display.drawAll();
    assert.equal(display.frame.calcTabsLeft(), 308);
    display.frame.getText().tabPosition = "bottom";
    assert.equal(display.frame.calcTabsTop(), 158);
});

test("fitting a file scales the nested display's tab sizes and offsets on all four sides", async () => {
    const inner = embedded([], { widgetKey: "EmbeddedDisplay_i", key: "EmbeddedDisplay_i", text: { tabWidth: 88, tabHeight: 40 } });
    const values = { w: 200 };
    const display = await open(embedded([rule("Width", "w")], { text: { resize: "fit" } }), file([inner]), values);
    const [, child] = display.all("EmbeddedDisplay");
    for (const w of [200, 100, 200]) {
        values.w = w;
        display.drawAll();
        const scale = w / 400;
        for (const [side, x, y] of [["top", 0, -48], ["left", -96, 0], ["right", 208, 0], ["bottom", 0, 108]]) {
            child.getText().tabPosition = side;
            const bar = child._ElementTabs().props;
            const tab = bar.children[0].props.style;
            assert.deepEqual([bar.style.left, bar.style.top, tab.height, tab.padding, tab.margin],
                [x, y, 40, 4, 3].map(value => value * scale), side);
            assert.equal(side === "top" || side === "bottom" ? tab.width : bar.style.width, 88 * scale);
        }
    }
});

test("a tab index that is a quoted text loads the file once", async () => {
    for (const [propertyValue, tab] of [['"1"', 1], ["1", 1], ['"0"', 0], ['"x"', 0], ["7", 0]]) {
        const tabRule = { id: "1", boolExpression: "true", propertyName: "Select Tab Index", propertyValue };
        const display = await open(embedded([tabRule]), file([label("a", 0, 0)]));
        for (let i = 0; i < 3; i++) display.drawAll();
        assert.equal(display.frame.getSelectedTab(), tab, propertyValue);
        assert.equal(display.takeRequests().length, tab, `${propertyValue}: the first tab is loaded already`);
    }
});

test("the last rule that applies selects the tab, once", async () => {
    const select = (condition, propertyValue) => ({ id: condition, boolExpression: condition, propertyName: "Select Tab Index", propertyValue });
    const contents = { "a.tdl": file([label("a", 0, 0)]), "b.tdl": file([label("b", 0, 0)]) };
    const values = { second: 1 };
    const display = await open(embedded([select("true", "0"), select("[second] == 1", "1"), select("true", "7")]), contents["a.tdl"], values);
    const asked = [];
    const draw = () => {
        for (let i = 0; i < 4; i++) {
            display.drawAll();
            asked.push(...display.requests.filter(({ event }) => event === "read-embedded-display-tdl").map(({ data }) => data.tdlFileName));
            display.answer(contents);
        }
    };
    draw();
    assert.deepEqual([asked, display.frame.getSelectedTab()], [["b.tdl"], 1]);
    const [child] = display.all("Label");
    draw();
    assert.equal(display.all("Label")[0], child, "the widgets stay");
    values.second = 0;
    draw();
    assert.deepEqual([asked, display.frame.getSelectedTab()], [["b.tdl", "a.tdl"], 0]);
});

test("the keyboard cannot reach the content of a display that a rule has moved out of sight", async () => {
    const values = { x: 100 };
    const inner = { ...embedded([]), widgetKey: "EmbeddedDisplay_i", key: "EmbeddedDisplay_i" };
    inner.displays = [{ name: "b", tdlFileName: "b.tdl", macros: [], isWebpage: false }];
    const { all, drawAll, answer } = await open(embedded([rule("X", "x", "true")]), file([label("a", 10, 10), inner]), values);
    answer({ "b.tdl": file([label("b", 5, 5)]) });
    const drawAt = x => {
        values.x = x;
        drawAll();
        return all("Label").map(widget => widget.isHidden());
    };
    assert.deepEqual(drawAt(100), [false, false]);
    assert.deepEqual(drawAt(-300), [false, false], "a part of it may still be in the window");
    // this is how the converter of .bob files hides an embedded display
    assert.deepEqual(drawAt(-100000), [true, true]);
    assert.deepEqual(drawAt(-100000), [true, true]);
    assert.deepEqual(drawAt(100), [false, false]);
});

test("a display that is out of sight stays hidden when its Group shows it", async () => {
    const values = { x: -100000 };
    const { all, drawAll, frame } = await open(embedded([rule("X", "x", "true")]), file([label("a", 10, 10)]), values);
    const [content] = all("Label");
    drawAll();
    assert.equal(content.isHidden(), true);
    frame.hide(false);
    frame.unhide(false);
    drawAll();
    assert.deepEqual([frame.isHidden(), content.isHidden()], [false, true]);
    frame.hide(false);
    values.x = 100;
    drawAll();
    assert.equal(content.isHidden(), true);
    frame.unhide(false);
    drawAll();
    assert.equal(content.isHidden(), false);
});
