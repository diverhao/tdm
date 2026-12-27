const { test } = require("node:test");
const assert = require("node:assert/strict");

// The widget modules read the page address and the fonts when they are loaded.
globalThis.window = { location: { href: "http://localhost/DisplayWindow.html", pathname: "/DisplayWindow.html", search: "", host: "localhost" }, addEventListener() {} };
globalThis.document = { fonts: { add() {} }, addEventListener() {}, createElement: () => ({ style: {} }) };
globalThis.FontFace = class { load() { return Promise.resolve(this); } };

const definitions = require("../dist/common/types/type_widget_tdl");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
require("../dist/rendererProcess/helperWidgets/Root/Root");

/** What a window makes of a widget definition that was written to a file. */
function reopen(tdl) {
    const result = normalizeWidgetTdl(JSON.parse(JSON.stringify(tdl)));
    definitions.verifyWidgetTdl(result);
    return result;
}

test("rule values that were saved as number or boolean are read as text", () => {
    const rule = propertyValue => ({ id: "1", boolExpression: "true", propertyName: "X", propertyValue });
    const { rules } = reopen({ ...definitions.defaultLabelTdl, rules: [rule(100), rule(false), rule("5"), rule(undefined)] });
    assert.deepEqual(rules.map(item => item.propertyValue), ["100", "false", "5", undefined]);
});

test("actions of older versions get their confirmation fields", () => {
    const writePv = { type: "WritePV", label: "Open", channelName: "A", channelValue: "1" };
    const command = { type: "ExecuteCommand", label: "ls", command: "ls", confirmOnWrite: true };
    const { actions } = reopen({ ...definitions.defaultActionButtonTdl, actions: [writePv, command] });
    assert.deepEqual(actions[0], { ...writePv, confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" });
    assert.deepEqual(actions[1], { ...command, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" });
    assert.throws(() => reopen({ ...definitions.defaultActionButtonTdl, actions: [{ type: "WritePV" }] }), /actions\[0\]/);
});

test("the first kind of an 'open display' action keeps its macros and gets its options", () => {
    const action = { type: "OpenDisplay", label: "Pump", fileName: "pump.tdl" };
    const { actions } = reopen({ ...definitions.defaultActionButtonTdl, actions: [{ ...action, macros: [["S", "ring"]] }, action] });
    const options = { useParentMacros: false, openInSameWindow: false };
    assert.deepEqual(actions, [{ ...action, ...options, externalMacros: [["S", "ring"]] }, { ...action, ...options, externalMacros: [] }]);
    const present = { ...action, externalMacros: [["A", "1"]], useParentMacros: true, openInSameWindow: true };
    assert.deepEqual(reopen({ ...definitions.defaultActionButtonTdl, actions: [present] }).actions, [present]);
});

test("plot axes are complete although the file has no runtime data", () => {
    for (const [type, yAxis] of [["XYPlot", definitions.defaultXYPlotYAxis], ["DataViewer", definitions.defaultDataViewerYAxis]]) {
        const { xData, yData, ticksInfo, ...saved } = { ...yAxis, label: "current", lineWidth: 7 };
        const { yAxes } = reopen({ ...definitions[`default${type}Tdl`], channelNames: ["A", "B"], yAxes: [saved, saved] });
        assert.deepEqual(yAxes, [{ ...saved, xData, yData, ticksInfo }, { ...saved, xData, yData, ticksInfo }]);
        assert.notEqual(yAxes[0].xData, yAxes[1].xData);
        assert.notEqual(yAxes[0].ticksInfo, yAxis.ticksInfo);
    }
});

test("an XY plot with traces can be saved and opened again", () => {
    const { XYPlot } = require("../dist/rendererProcess/widgets/XYPlot/XYPlot");
    const yAxes = [{ ...definitions.defaultXYPlotYAxis, label: "a" }, { ...definitions.defaultXYPlotYAxis, label: "b" }];
    const plot = new XYPlot(normalizeWidgetTdl({ ...definitions.defaultXYPlotTdl, channelNames: ["x", "a", "x", "b"], yAxes }));
    const reopened = new XYPlot(reopen(plot.getTdlCopy(false)));
    assert.deepEqual(reopened.getYAxes().map(axis => axis.label), ["a", "b"]);
});

test("PV table rows without a saved value stay without a value", () => {
    const table = { ...definitions.defaultPvTableTdl, channelNames: ["A", "B"], channelValues: [1, undefined], channelSelects: [false, undefined] };
    const { channelValues, channelSelects } = reopen(table);
    assert.deepEqual(channelValues, [1, undefined]);
    assert.deepEqual(channelSelects, [false, true]);
});

test("a saved value of a PV table without a check mark in the file is not written back", () => {
    const { PvTable } = require("../dist/rendererProcess/widgets/PvTable/PvTable");
    const table = { ...definitions.defaultPvTableTdl, channelNames: ["A", "B", "C"], channelValues: [9, 4, 7], channelSelects: [null, undefined, true] };
    assert.deepEqual(new PvTable(reopen(table)).getTdlCopy(false).channelSelects, [false, false, true]);
});

test("rules of a widget type that has none stay in the file", () => {
    const { openDisplay, widgetTdl, editing } = require("./support/renderer.cjs");
    const rules = [{ boolExpression: "[a] > 1", propertyName: "Text Color", propertyValue: "rgba(1,2,3,1)", id: "rule_1" }];
    for (const type of ["Table", "PvTable", "Probe", "PvMonitor", "Calculator", "ChannelGraph", "Group", "Label"]) {
        const { get } = openDisplay([widgetTdl(type, `${type}_1`, { rules: structuredClone(rules) })], { mode: editing });
        assert.deepEqual(reopen(get(`${type}_1`).getTdlCopy(false)).rules, rules, type);
    }
});

test("the rows of a Repeater are kept, also when it still has its old name Table", () => {
    const { Repeater } = require("../dist/rendererProcess/widgets/Repeater/Repeater");
    const { widgetsMacros, ...repeater } = { ...definitions.defaultRepeaterTdl, widgetKey: "Table_1", key: "Table_1", widgetKeys: ["Label_1"] };
    const macros = [[["S", "01"]], [["S", "02"], ["T", "x"]]];
    for (const old of [{ ...repeater, type: "Table", macros }, { ...repeater, macros }, { ...repeater, widgetsMacros: macros }]) {
        const saved = new Repeater(reopen(old)).getTdlCopy(false);
        assert.deepEqual([saved.type, saved.widgetKey, saved.widgetKeys, saved.widgetsMacros], ["Repeater", "Table_1", ["Label_1"], macros]);
        assert.equal(saved.macros, undefined);
    }
    assert.equal(reopen({ ...definitions.defaultTableTdl, channelNames: ["pva://T"] }).type, "Table");
});

test("a TextSymbol without colors keeps all its states", () => {
    const { TextSymbol } = require("../dist/rendererProcess/widgets/TextSymbol/TextSymbol");
    const { itemNames, itemColors, ...old } = { ...definitions.defaultTextSymbolTdl, itemLabels: ["A", "B", "C", "D"], itemValues: [0, 1, 2, 3] };
    const symbol = new TextSymbol(reopen(old));
    assert.deepEqual([symbol.getItemNames(), symbol.getItemValues()], [["A", "B", "C", "D"], [0, 1, 2, 3]]);
    assert.ok(symbol.getItemColors().every(color => color.endsWith(", 0)")), "the background stays transparent");
});

test("a number that was not valid when the file was saved gets its default", () => {
    const { style, text, ...label } = definitions.defaultLabelTdl;
    const old = reopen({ ...label, style: { ...style, borderWidth: NaN, left: 7 }, text: { ...text, text: "Vacuum" } });
    assert.deepEqual([old.style.borderWidth, old.style.left, old.text.text], [style.borderWidth, 7, "Vacuum"]);
    // the message to the window has turned null into undefined
    assert.equal(normalizeWidgetTdl({ ...label, style: { ...style, borderWidth: undefined } }).style.borderWidth, style.borderWidth);
    assert.throws(() => reopen({ ...label, style: { ...style, borderWidth: "wide" } }), /borderWidth/);
});

test("states that were removed from a Symbol stay removed", () => {
    const { Symbol } = require("../dist/rendererProcess/widgets/Symbol/Symbol");
    const tdl = reopen({ ...definitions.defaultSymbolTdl, itemNames: ["on.svg"], itemValues: [5] });
    const symbol = new Symbol(tdl);
    assert.deepEqual([symbol.getItemNames(), symbol.getItemValues()], [["on.svg"], [5]]);
    symbol.getItemNames().push("off.svg");
    assert.deepEqual(tdl.itemNames, ["on.svg"]);
});
