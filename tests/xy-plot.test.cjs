const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
const React = require("react");
const three = require("three");
const { editing, operating, definitions, widgetTdl, openDisplay } = require("./support/renderer.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { PvaChannel } = require("../dist/rendererProcess/channel/PvaChannel");
const { SidebarXYPlotNumberInput } = require("../dist/rendererProcess/helperWidgets/SidebarComponents/SidebarXYPlotNumberInput");

const trace = (label, fields = {}) => ({ ...structuredClone(definitions.defaultXYPlotYAxis), label, ...fields });

/** Open a plot. Each trace is [x channel, y channel, y axis fields]. */
function openPlot(traces, { xAxis } = {}) {
    const display = openDisplay([widgetTdl("XYPlot", "XYPlot_1", {
        style: { width: 560, height: 260 },
        channelNames: traces.flatMap(([x, y]) => [x, y]),
        yAxes: traces.map(([, y, fields]) => trace(y, fields)),
        xAxis: { ...definitions.defaultXYPlotTdl.xAxis, ...xAxis },
    })]);
    const widget = display.get("XYPlot_1");
    const plot = widget.getPlot();
    /** New values arrive in one batch. */
    const update = values => {
        Object.assign(display.values, values);
        widget.mapDbrDataWitNewData(Object.keys(values));
    };
    // the names in the tests are complete already
    display.root.getChannelsManager().keyFor = name => name || undefined;
    return { ...display, widget, plot, update, points: index => [...plot.mapXYsToPointsWebGl(index)] };
}

/** Run function components without a page. Hooks keep their state between two calls of render(). */
function mount(t, component, props) {
    const hooks = [];
    let index, effects;
    const hook = create => hooks[index++] ??= create();
    t.mock.method(React, "useState", initial => {
        const state = hook(() => ({ value: initial }));
        return [state.value, value => state.value = value];
    });
    t.mock.method(React, "useRef", initial => hook(() => ({ current: initial })));
    t.mock.method(React, "useEffect", (run, dependencies) => {
        const effect = hook(() => ({}));
        if (effect.mounted && dependencies) return;
        effect.mounted = true;
        effects.push(() => effect.cleanup = run());
    });
    return {
        render(prepare = () => {}) {
            index = 0;
            effects = [];
            const element = component(props);
            prepare(element, hooks);
            effects.forEach(run => run());
            return element;
        },
        unmount: () => hooks.forEach(({ cleanup }) => cleanup?.()),
    };
}

test("the traces of a plot keep their channels when a name is used twice, is empty or has brackets", () => {
    const names = traces => openPlot(traces).widget.getChannelNames();
    assert.deepEqual(names([["x", "y1"], ["x", "y2"]]), ["x", "y1", "x", "y2"]);
    assert.deepEqual(names([["", "y1"], ["", "y2"]]), ["", "y1", "", "y2"]);
    assert.deepEqual(names([["wf.VAL[0:99]", "y1"], ["x", "y2"]]), ["wf.VAL[0:99]", "y1", "x", "y2"]);
    // an embedded display processes the names once more
    const { widget } = openPlot([["x", "y1"], ["x", "y2"]]);
    widget.processChannelNames();
    assert.deepEqual(widget.getChannelNames(), ["x", "y1", "x", "y2"]);
});

test("data that arrives before the plot is drawn for the first time gets grid lines", () => {
    const { widget, plot, update } = openPlot([["", "y"]]);
    // these are set when the widget is drawn
    widget.setAllStyle({});
    widget.setAllText({});
    update({ y: [0, 50, 100] });
    const { xTickPositions, yTickPositions } = plot.yAxes[0].ticksInfo;
    assert.ok(xTickPositions.length > 1 && xTickPositions.every(Number.isFinite));
    assert.ok(yTickPositions.length > 1 && yTickPositions.every(Number.isFinite));
});

test("a plot follows a waveform that becomes empty, has one element or has bad elements", () => {
    const { plot, update, points } = openPlot([["x", "y"]]);
    update({ x: [0, 50, 100], y: [0, 100, 50] });
    assert.deepEqual(points(0), [-1, -1, 0, 0, 1, 0, 1, 0, 0]);
    assert.deepEqual([...plot.mapXYsToSegmentsWebGl(0)], [-1, -1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0]);

    update({ x: [], y: [] });
    assert.deepEqual(points(0), []);
    // one element arrives as a plain number
    update({ x: 25, y: 75 });
    assert.deepEqual(points(0), [-0.5, 0.5, 0]);
    // no value: the last curve stays
    update({ y: undefined });
    assert.deepEqual(points(0), [-0.5, 0.5, 0]);
    // the PV has no numbers any more, the old ones do not belong to the new x
    for (const text of ["text", ["a", "b"]]) {
        update({ x: 25, y: 75 });
        update({ y: text });
        update({ x: [0, 50, 100] });
        assert.deepEqual(points(0), []);
    }

    update({ x: [0, 25, 50, 75, 100], y: [0, 0, NaN, 100, 100] });
    assert.deepEqual(points(0), [-1, -1, 0, -0.5, -1, 0, 0.5, 1, 0, 1, 1, 0]);
    assert.deepEqual([...plot.mapXYsToSegmentsWebGl(0)], [-1, -1, 0, -0.5, -1, 0, 0.5, 1, 0, 1, 1, 0]);
    update({ y: [Infinity, 1, -Infinity, 1, 1e300] });
    assert.equal(points(0).length, 6);
    assert.equal(plot.mapXYsToSegmentsWebGl(0).length, 0);
});

test("a trace without x data is drawn against the index of its elements", () => {
    const { update, points } = openPlot([["", "y"], ["x", "y2"]]);
    const againstIndex = [-1, -1, 0, Math.fround(-0.98), 0, 0, Math.fround(-0.96), 1, 0];
    update({ y: [0, 50, 100] });
    assert.deepEqual(points(0), againstIndex);
    // the index values of a longer waveform do not change a shorter one
    update({ y: Array(500).fill(1) });
    update({ y: [0, 50, 100] });
    assert.deepEqual(points(0), againstIndex);
    // the x channel is not connected yet, then it has one value for the whole waveform
    update({ y2: [0, 50, 100] });
    assert.deepEqual(points(1), againstIndex);
    update({ x: 7 });
    assert.deepEqual(points(1), againstIndex);
    update({ x: [100, 50, 0] });
    assert.deepEqual(points(1), [1, -1, 0, 0, 0, 0, -1, 1, 0]);
    // a measured waveform, and not one value for all points
    update({ x: [50] });
    assert.deepEqual(points(1), [0, -1, 0]);
    update({ x: "text" });
    assert.deepEqual(points(1), []);
});

test("a plot of an embedded display starts with the present waveforms of channels that are in use already", async t => {
    const xyPlot = key => widgetTdl("XYPlot", key, { style: { width: 560, height: 260 }, channelNames: ["pva://X", "pva://Y"], yAxes: [trace("Y", { lineStyle: "none", pointType: "none" })] });
    const image = key => widgetTdl("Image", key, { style: { left: 600, width: 300, height: 300 }, text: { autoZ: true }, channelNames: ["pva://IMG"] });
    const waveform = value => ({ structure: { value } });
    const picture = { dimension: [{ size: 2, binning: 1 }, { size: 1, binning: 1 }], attribute: [], value: { index: 6, value: [6, 13] } };
    const display = await openLiveDisplay(t, { "pva://X": waveform([20, 80]), "pva://Y": waveform([40, 60]), "pva://IMG": { structure: picture } }, [
        xyPlot("XYPlot_1"), image("Image_1"),
        widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_e", { style: { top: 300, width: 900, height: 300 }, displays: [{ name: "a", tdlFileName: "a.tdl", macros: [], isWebpage: false }] }),
    ]);
    const { root, ioc, settle, requests } = display;
    const manager = root.getWidgetsManager();
    const { currentTdlFolder, ...request } = requests.find(({ event }) => event === "read-embedded-display-tdl").data;
    manager.getWidget("EmbeddedDisplay_e").loadDisplayFromTdl({
        ...request, fullTdlFileName: "/displays/a.tdl", tdl: { Canvas: structuredClone(definitions.defaultCanvasTdl), XYPlot_1: xyPlot("XYPlot_1"), Image_1: image("Image_1") },
    });
    const all = type => [...manager.getBaseWidgets().values()].filter(widget => widget?.getType() === type).map(widget => widget.getPlot());
    const curves = () => all("XYPlot").map(plot => [...plot.mapXYsToPointsWebGl(0)].map(value => Math.round(value * 100) / 100));
    assert.deepEqual(curves(), Array(2).fill([-0.6, -0.2, 0, 0.6, 0.2, 0]));
    assert.deepEqual(all("Image").map(plot => [plot.hasImage(), plot.readPixel(1, 0)]), Array(2).fill([true, 13]));
    ioc.set("pva://Y", { structure: { value: [50, 70] } });
    await settle();
    assert.deepEqual(curves(), Array(2).fill([-0.6, 0, 0, 0.6, 0.4, 0]));
});

test("a 64-bit integer that does not fit into a number does not hide its waveform", () => {
    const { root, update, points } = openPlot([["", "y"]]);
    let typeIndex = "0x2b";
    root.getChannelsManager().findChannel = () => Object.assign(Object.create(PvaChannel.prototype), { getValuePvRequest: () => "value", getPvaFieldType: () => ({ typeIndex }) });
    update({ y: ["50", "9007199254740993", "100"] });
    const drawn = points(0);
    assert.deepEqual([drawn[1], drawn.at(-2), drawn.at(-3)], [0, 1, Math.fround(-0.96)]);
    typeIndex = "0x68";
    update({ y: ["50", "7", "100"] });
    assert.deepEqual(points(0), [], "a text PV");
});

test("the automatic range is that of the drawn points", () => {
    const { plot, update } = openPlot([["x", "y", { autoScale: true }]]);
    const range = () => [plot.yAxes[0].ticksInfo.yValMin, plot.yAxes[0].ticksInfo.yValMax];
    update({ x: [2, 4], y: [1, 2, 1e8] });
    assert.deepEqual(range(), [1, 2]);
    update({ x: [2, 4, NaN] });
    assert.deepEqual(range(), [1, 2]);
    update({ x: [2, 4, 6] });
    assert.deepEqual(range(), [1, 1e8]);
});

test("a solid line without x data has only the segments that can be seen", () => {
    /** Index of the first and the last point of the line, and the number of its segments */
    const drawn = (fields, xAxis, { x, length = 512 } = {}) => {
        const { plot, update } = openPlot([[x ? "x" : "", "y", { valMin: 0, valMax: 1000, ...fields }]], { xAxis });
        update({ y: Array.from({ length }, (_, index) => index), ...x && { x } });
        const { valMin, valMax } = plot.xAxis;
        const segments = plot.mapXYsToSegmentsWebGl(0);
        const indices = [segments[0], segments.at(-3)].map(position => Math.round(valMin + (position + 1) / 2 * (valMax - valMin)));
        return segments.length === 0 ? [] : [...indices, segments.length / 6];
    };
    // the plot has 500 pixels, so a line width of 10 needs 2 more points on both sides
    assert.deepEqual(drawn({ lineWidth: 10 }, { valMin: 0, valMax: 100 }), [0, 102, 102]);
    assert.deepEqual(drawn({ lineWidth: 10 }, { valMin: 200, valMax: 300 }), [198, 302, 104]);
    assert.deepEqual(drawn({ lineWidth: 10 }, { valMin: 300, valMax: 200 }), [302 - 104, 302, 104]);
    assert.deepEqual(drawn({ lineWidth: 10, displayScale: "Log10", valMin: 1 }, { valMin: 200, valMax: 300 }), [198, 302, 104]);
    // between two points, and beside the waveform
    assert.deepEqual(drawn({ lineWidth: 1 }, { valMin: 20.4, valMax: 20.6 }), [20, 21, 1]);
    assert.deepEqual(drawn({}, { valMin: 1000, valMax: 1100 }), []);
    assert.deepEqual(drawn({}, { valMin: 0, valMax: 511 }), [0, 511, 511]);
    // the dashes would move, and x values can come back into the plot
    assert.deepEqual(drawn({ lineStyle: "dashed" }, { valMin: 0, valMax: 100 }), [0, 511, 511]);
    assert.deepEqual(drawn({}, { valMin: 0, valMax: 100 }, { x: [50, 500, 60], length: 3 }), [50, 60, 2]);
});

test("the automatic range handles constant, long and invalid waveforms", () => {
    const { plot, update, points } = openPlot([["", "y", { autoScale: true, valMin: -7, valMax: 7 }]], { xAxis: { valMin: 0, valMax: 200000 } });
    const range = () => [plot.yAxes[0].ticksInfo.yValMin, plot.yAxes[0].ticksInfo.yValMax];
    update({ y: [20, 20, 20] });
    assert.deepEqual(range(), [19, 21]);
    assert.deepEqual(points(0).filter((_, index) => index % 3 === 1), [0, 0, 0]);
    update({ y: [0, 0] });
    assert.deepEqual(range(), [-1, 1]);
    assert.ok(plot.yAxes[0].ticksInfo.yTickPositions.every(Number.isFinite));
    update({ y: [NaN, 3, Infinity, -2] });
    assert.deepEqual(range(), [-2, 3]);
    update({ y: [NaN, NaN] });
    assert.deepEqual(range(), [-7, 7]);

    const long = Array.from({ length: 200000 }, (_, index) => index % 1000);
    update({ y: long });
    assert.deepEqual(range(), [0, 999]);
    assert.equal(plot.mapXYsToSegmentsWebGl(0).length, (long.length - 1) * 6);

    const fixed = openPlot([["", "y", { valMin: 5, valMax: 5 }]], { xAxis: { valMin: 0, valMax: 0 } });
    fixed.update({ y: [5, 5] });
    assert.deepEqual(fixed.points(0), [0, 0, 0, 1, 0, 0]);
    // the settings stay as they are
    assert.deepEqual([fixed.plot.yAxes[0].valMin, fixed.plot.yAxes[0].valMax, fixed.plot.xAxis.valMax], [5, 5, 0]);
});

test("the Y scale Log10 is used for the curve, the grid and the cursor", () => {
    const { widget, plot, update, points } = openPlot([["", "y", { displayScale: "Log10", valMin: 1, valMax: 1e4 }]], { xAxis: { valMin: 0, valMax: 4 } });
    const [yAxis] = plot.yAxes;
    const height = () => [...points(0)].filter((_, index) => index % 3 === 1).map(value => Math.round(value * 1000) / 1000);
    update({ y: [1, 100, 0, -5, 1e4] });
    assert.deepEqual([...plot.mapXYsToSegmentsWebGl(0)], [-1, -1, 0, -0.5, 0, 0], "no line to a value that has no logarithm");
    assert.deepEqual(height(), [-1, 0, 1]);
    const { yTickValues, yTickPositions, xTickValues, yLength } = yAxis.ticksInfo;
    assert.deepEqual(yTickValues, [1, 10, 100, 1000, 10000]);
    assert.deepEqual(yTickPositions.map(position => Math.round(position / yLength * 100)), [100, 75, 50, 25, 0]);
    assert.deepEqual(xTickValues, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], "the x axis stays linear");

    const { left, top } = widget.getAllStyle();
    plot.updateCursorValue({ clientX: left + 60 + plot.getPlotWidth() / 2, clientY: top + yLength / 4 });
    assert.equal(plot.calcCursorValue(), "(2.000, 1000)");

    // the automatic range is that of the values above 0
    yAxis.autoScale = true;
    update({ y: [-7, 0, 1e-9, 1e-6] });
    assert.deepEqual([yAxis.ticksInfo.yValMin, yAxis.ticksInfo.yValMax], [1e-9, 1e-6]);
    update({ y: [5, 5] });
    assert.ok(height().every(Number.isFinite) && yAxis.ticksInfo.yTickValues.includes(5));
    update({ y: [-7, 0] });
    assert.deepEqual([yAxis.ticksInfo.yValMin, yAxis.ticksInfo.yValMax], [1, 1e4]);
    assert.deepEqual(height(), []);
});

test("the outline shows that a channel of the plot is not connected", () => {
    const { widget, root, setMode } = openPlot([["", "y1"], ["x2", "y2"]]);
    const severities = { y1: 0, x2: 0, y2: 0 };
    const channels = root.getChannelsManager(), getWidgetSeverity = channels.getWidgetSeverity.bind(channels);
    channels.getWidgetSeverity = name => root.getWindowState().isEditing() ? getWidgetSeverity(name) : severities[name] ?? 4;
    const outline = () => widget._getDisconnectOutlineStyle(widget.getChannelNames());
    assert.equal(outline(), "none", "a trace without an x channel");
    severities.y1 = 2;
    assert.equal(outline(), "none", "alarms are not shown");
    severities.x2 = 4;
    assert.equal(outline(), "dotted 1.5px rgba(200,0,200,1)");
    setMode(editing);
    assert.equal(outline(), "none");
});

test("the outline stays after a reconnection until the first new waveform arrives", async t => {
    const { ioc, server, channels, settle, get } = await openLiveDisplay(t, { "ca://X": { value: [2, 4, 6], count: 3 }, "ca://Y": { value: [25, 50, 75], count: 3 } },
        // the page of the test has no graphics card
        [widgetTdl("XYPlot", "XYPlot_1", { channelNames: ["ca://X", "ca://Y"], yAxes: [trace("y", { lineStyle: "none", pointType: "none" })] })]);
    const widget = get("XYPlot_1");
    /** Whether the plot has the outline, and its curve */
    const shown = () => [widget._getDisconnectOutlineStyle(widget.getChannelNames()) !== "none", widget.getPlot().yAxes[0].yData];
    assert.deepEqual(shown(), [false, [25, 50, 75]]);
    // the IOC of Y restarts while the page has no connection to the main process
    ioc.disconnect("ca://Y");
    channels.handleIpcReconnected();
    server.resendAfterReconnect();
    await settle();
    // the main process sends the metadata at once, but the first value together with others, up to 100 ms later
    ioc.reconnect("ca://Y", { value: [75, 10, 25] });
    for (let i = 0; i < 20 && !channels.getChannel("ca://Y").isConnected(); i++) await nextTurn();
    assert.equal(channels.getWidgetSeverity("ca://Y"), 0);
    assert.deepEqual(shown(), [true, [25, 50, 75]]);
    await settle();
    assert.deepEqual(shown(), [false, [75, 10, 25]]);
});

test("the vertical grid lines are at the ticks of the x axis", () => {
    const { plot, update } = openPlot([["", "y"]], { xAxis: { valMin: 0, valMax: 1000, numGrids: 3 } });
    update({ y: [1, 2] });
    const { xTickValues, xTickPositions, xLength } = plot.yAxes[0].ticksInfo;
    assert.equal(xLength, 500);
    assert.ok(xTickValues.length > 1);
    xTickPositions.forEach((position, index) => assert.ok(Math.abs(position - xTickValues[index] / 2) < 1e-9));
});

test("the axes show the configured ranges before the first data arrives", () => {
    const { plot, setMode } = openPlot([["", "y1", { valMin: 5, valMax: 10 }], ["", "y2", { autoScale: true, displayScale: "Log10", valMin: 1, valMax: 1000 }]], { xAxis: { valMin: -50, valMax: 50 } });
    const ranges = () => plot.yAxes.map(({ ticksInfo: { xValMin, xValMax, yValMin, yValMax } }) => [xValMin, xValMax, yValMin, yValMax]);
    assert.deepEqual(ranges(), [[-50, 50, 5, 10], [-50, 50, 1, 1000]]);
    setMode(editing);
    plot.xAxis.valMax = 0;
    setMode(operating);
    assert.deepEqual(ranges(), [[-50, 0, 5, 10], [-50, 0, 1, 1000]]);
});

test("the grid lines fit a plot whose size changes while it operates", t => {
    const { widget, plot, update } = openPlot([["", "y1"], ["", "y2"]], { xAxis: { valMin: 0, valMax: 100 } });
    update({ y1: [1, 2], y2: [1, 2] });
    const sizes = () => plot.yAxes.map(({ ticksInfo: { xLength, yLength, xTickPositions } }) => [xLength, yLength, xTickPositions.at(-1)]);
    assert.deepEqual(sizes(), [[500, 200, 500], [500, 200, 500]]);
    Object.assign(widget.getStyle(), { width: 860, height: 360 });
    // new data of one trace does not hide that the other one has the old size
    update({ y2: [3, 4] });
    mount(t, plot._Element).render();
    assert.deepEqual(sizes(), [[800, 300, 800], [800, 300, 800]]);
    const calculated = t.mock.method(plot, "updateTicksInfo");
    mount(t, plot._Element).render();
    assert.equal(calculated.mock.callCount(), 0);
});

test("the ranges of a trace are calculated once when its x and y data arrive together", t => {
    const { plot, update } = openPlot([["x", "y1"], ["x", "y2"]]);
    const calculated = t.mock.method(plot, "updateTicksInfo");
    update({ x: [1, 2], y1: [1, 2], y2: [3, 4] });
    assert.deepEqual(calculated.mock.calls.map(call => call.arguments), [[0], [1]]);
    assert.deepEqual(plot.yAxes.map(yAxis => yAxis.yData), [[1, 2], [3, 4]]);
    // channels without an axis
    plot.yAxes.pop();
    update({ x: [5, 6], y2: [7, 8] });
    assert.deepEqual(plot.yAxes.map(yAxis => yAxis.xData), [[5, 6]]);
});

test("each trace can be removed with its own channels and settings", () => {
    const labels = ["a", "b", "c"];
    for (const removed of [0, 1, 2]) {
        const { widget, plot, history, setMode } = openPlot(labels.map(label => ["x-" + label, label]));
        plot.selectedTraceIndex = 2;
        setMode(editing);
        const sidebarAxes = widget.getSidebar().getYAxes();
        sidebarAxes[removed].removeTrace();
        const left = labels.filter((_, index) => index !== removed);
        assert.deepEqual(plot.yAxes.map(yAxis => yAxis.label), left);
        assert.deepEqual(widget.getChannelNamesLevel0(), left.flatMap(label => ["x-" + label, label]));
        assert.deepEqual(sidebarAxes.map(yAxis => [yAxis.yIndex, yAxis.getPlotYAxis().label]), [[0, left[0]], [1, left[1]]]);
        assert.equal(plot.getSelectedYAxis().label, left[1]);
        assert.ok(history.getModified());
        sidebarAxes[0].removeTrace();
        sidebarAxes[0].removeTrace();
        assert.equal(plot.selectedTraceIndex, 0);
        widget.getSidebar().getSidebarXYPlotXAxis().addTrace();
        assert.equal(plot.getSelectedYAxis(), plot.yAxes[0]);
        assert.deepEqual(widget.getChannelNamesLevel0(), ["", ""]);
    }
});

test("the channels of each trace stay with it in a file that has more or less than two for each trace", () => {
    const open = channelNames => {
        const display = openDisplay([widgetTdl("XYPlot", "XYPlot_1", { channelNames, yAxes: [trace("a")] })], { mode: editing });
        const widget = display.get("XYPlot_1");
        return { ...display, widget, sidebar: widget.getSidebar(), names: () => widget.getTdlCopy(false).channelNames };
    };
    const empty = open([]);
    empty.sidebar.getYAxes()[0].updateChannelName("y", "NewY");
    assert.deepEqual(empty.names(), ["", "NewY"]);
    empty.setMode(operating);
    const missing = open([]);
    missing.sidebar.getSidebarXYPlotXAxis().addTrace();
    assert.deepEqual(missing.names(), ["", "", "", ""]);
    const more = open(["X", "Y", "SpareX", "SpareY"]);
    more.sidebar.getSidebarXYPlotXAxis().addTrace();
    assert.deepEqual(more.names(), ["X", "Y", "", "", "SpareX", "SpareY"]);
    // written by an older version
    assert.deepEqual(open([null, "NewY"]).names(), ["", "NewY"]);
});

test("the editing mode keeps no waveforms", () => {
    const { plot, update, setMode } = openPlot([["", "y"]]);
    update({ y: Array(500).fill(1) });
    setMode(editing);
    assert.deepEqual([plot.yAxes[0].yData.length, plot._indices.length], [0, 0]);
});

test("the settings page of a running plot changes the plot and not the edit history", () => {
    const { widget, plot, history, setMode } = openPlot([["", "y"]]);
    plot.getSettings().createComponents();
    const [valMin] = plot.getSettings().getXAxisComponents();
    const [, valMax, showGrid] = plot.getSettings().getYAxesComponents()[0];
    valMin.updateWidget(undefined, -5);
    valMax.updateWidget(undefined, 50);
    showGrid.updateWidget(undefined, false);
    assert.deepEqual([plot.xAxis.valMin, plot.yAxes[0].valMax, plot.yAxes[0].showGrid], [-5, 50, false]);
    assert.equal(history.getModified(), false);

    // a page that is still open after a trace was removed in editing mode
    widget.showSettings = true;
    setMode(editing);
    widget.getSidebar().getYAxes()[0].updateYAxis("lineWidth", 4);
    assert.equal(history.getModified(), true);
    widget.getSidebar().getYAxes()[0].removeTrace();
    setMode(operating);
    assert.equal(plot.getSettings().getYAxesComponents().length, 0);
});

test("changes of a running plot are not saved and end with the operating mode", () => {
    const { widget, plot, history, setMode } = openPlot([["", "y"]]);
    const saved = widget.getTdlCopy(false);
    const change = () => {
        widget.getText().showLegend = true;
        plot.getSettings().createComponents();
        const [valMin, , showGrid] = plot.getSettings().getXAxisComponents();
        const [, valMax, , numGrids, autoScale] = plot.getSettings().getYAxesComponents()[0];
        valMin.updateWidget(undefined, -5);
        showGrid.updateWidget(undefined, false);
        valMax.updateWidget(undefined, 50);
        numGrids.updateWidget(undefined, 3);
        autoScale.updateWidget(undefined, !saved.yAxes[0].autoScale);
    };
    change();
    assert.deepEqual(widget.getTdlCopy(false), saved);
    // another edit of the display must not take the changes with it
    history.registerAction();
    assert.equal(history.getModified(), false);

    setMode(editing);
    history.registerAction();
    assert.equal(history.getModified(), false);
    assert.deepEqual([plot.xAxis.valMin, plot.yAxes[0].valMax, widget.getText().showLegend], [saved.xAxis.valMin, saved.yAxes[0].valMax, saved.text.showLegend]);

    // what is edited in editing mode is saved, also after the display has run
    widget.getSidebar().getYAxes()[0].updateYAxis("valMax", 77);
    widget.getText().showLegend = true;
    setMode(operating);
    plot.yAxes[0].valMax = 5;
    widget.getText().showLegend = false;
    assert.deepEqual([widget.getTdlCopy().yAxes[0].valMax, widget.getTdlCopy().text.showLegend], [77, true]);
    setMode(editing);
    assert.deepEqual([plot.yAxes[0].valMax, widget.getText().showLegend], [77, true]);
});

test("a number field of the plot takes only what can be saved", t => {
    const settings = { lineWidth: 2, numGrids: 5 };
    for (const [name, text, stored, shown] of [
        ["lineWidth", "3.5", 3.5, "3.5"], ["lineWidth", "", undefined, "2"], ["lineWidth", "abc", undefined, "2"],
        ["lineWidth", "1e999", undefined, "2"], ["numGrids", "7.9", 7, "7.9"], ["numGrids", "0", 0, "0"], ["numGrids", "-1", undefined, "5"],
    ]) {
        const updates = [];
        const input = mount(t, SidebarXYPlotNumberInput, { name, getValue: () => settings[name], updateValue: value => updates.push(value) });
        const [, field] = input.render().props.children;
        field.props.onChange({ target: { value: text } });
        let prevented = false;
        input.render().props.onSubmit({ preventDefault: () => prevented = true });
        assert.ok(prevented);
        assert.deepEqual(updates, stored === undefined ? [] : [stored], `${name} ${text}`);
        assert.equal(input.render().props.children[1].props.value, shown);
        t.mock.restoreAll();
    }
});

test("a redraw releases the curves of the previous one and unmounting releases the canvas", t => {
    const live = new Set();
    const log = [];
    class Resource {
        constructor(options) { live.add(this); Object.assign(this, options); }
        dispose() { live.delete(this); log.push("dispose"); }
        setAttribute() {}
        setPositions(positions) { this.positions = positions; }
    }
    class Curve { scale = { set() {} }; constructor(geometry, material) { Object.assign(this, { geometry, material }); } computeLineDistances() { log.push("distances"); } }
    class Renderer {
        ratio = 1;
        domElement = { remove: () => log.push("remove"), addEventListener: (name, listener) => this.restored = listener };
        constructor() { log.push("context"); Renderer.last = this; }
        getPixelRatio = () => this.ratio;
        setPixelRatio(ratio) { this.ratio = ratio; log.push("ratio " + ratio); }
        setSize(width, height) { log.push(`size ${width}x${height}`); }
        render(scene) { log.push("render " + scene.curves.length); }
        dispose() { log.push("dispose renderer"); }
        forceContextLoss() { log.push("release context"); }
    }
    const path = require.resolve("../dist/rendererProcess/lazy/three");
    const original = require.cache[path];
    t.after(() => { if (original) require.cache[path] = original; else delete require.cache[path]; });
    require.cache[path] = { id: path, filename: path, loaded: true, exports: {
        WebGLRenderer: Renderer, Scene: class { curves = []; add(curve) { this.curves.push(curve); } },
        OrthographicCamera: class { position = {}; }, Color: three.Color, SRGBColorSpace: three.SRGBColorSpace, Vector2: class {}, BufferAttribute: class {},
        BufferGeometry: Resource, ShaderMaterial: Resource, LineSegmentsGeometry: Resource, LineMaterial: Resource,
        Points: Curve, LineSegments2: Curve,
    } };
    t.after(() => delete window.devicePixelRatio);
    window.devicePixelRatio = 2;

    const { plot, update } = openPlot([["", "y1"], ["", "y2", { pointType: "circle", lineStyle: "dashed" }]]);
    plot.updatePlotWidthHeight();
    const canvas = mount(t, plot._webgl._ElementLinesWebGl);
    const render = () => { log.length = 0; canvas.render((element, [mountRef]) => mountRef.current = { appendChild() {} }); return [...log]; };

    // no context before there is something to draw
    assert.deepEqual(render(), []);
    update({ y1: [1, 2, 3], y2: [3, 2, 1] });
    assert.deepEqual(render(), ["distances", "context", "ratio 2", "size 500x200", "render 3"]);
    for (let ii = 0; ii < 50; ii++) {
        update({ y1: [ii, 2, 3] });
        // dispose after render, otherwise the shaders are compiled for each redraw
        assert.deepEqual(render(), ["distances", "render 3", ...Array(6).fill("dispose")]);
        assert.equal(live.size, 6);
    }

    window.devicePixelRatio = 1;
    assert.equal(render()[1], "ratio 1");
    const redraw = t.mock.method(plot, "forceUpdate");
    Renderer.last.restored();
    assert.equal(redraw.mock.callCount(), 1);
    // the curves of the lost context are gone already
    live.clear();
    assert.deepEqual(render(), ["distances", "render 3"]);

    update({ y1: [], y2: [] });
    assert.deepEqual(render(), ["render 0", ...Array(6).fill("dispose")]);
    update({ y1: [1, 2] });
    render();
    // without space for the plot, another one can use the context
    plot.setPlotWidth(0);
    const released = ["dispose", "dispose", "dispose renderer", "release context", "remove"];
    assert.deepEqual([render(), render()], [released, []]);
    plot.setPlotWidth(500);
    assert.equal(render()[0], "context");
    log.length = 0;
    canvas.unmount();
    assert.equal(live.size, 0);
    assert.deepEqual(log, released);

    // the points have the color of the line, however it is written
    const pointColor = lineColor => {
        plot.yAxes = [trace("y1", { lineColor, pointType: "circle", lineStyle: "none" })];
        plot.yAxes[0].yData = [1, 2];
        plot.updateTicksInfo(0);
        const [{ material }] = plot._webgl.createCurves();
        return /gl_FragColor = vec4\((.*)\);/.exec(material.fragmentShader)[1].split(", ").map(value => Math.round(value * 255));
    };
    assert.deepEqual(["rgba(200, 30, 60, 1)", "rgba(200,30,60,0.2)", "#c81e3c", "red", "rgba(199.6,30.4, 6e1,1)"].map(pointColor),
        [[200, 30, 60, 255], [200, 30, 60, 51], [200, 30, 60, 255], [255, 0, 0, 255], [200, 30, 60, 255]]);
});

test("a plot that gets no WebGL is drawn again each second, until it gets one or for half a minute", t => {
    const { WebGlStarter } = require("../dist/rendererProcess/global/WebGlStarter");
    let hasWebGl = false;
    class Renderer { constructor() { if (!hasWebGl) throw new Error("no WebGL"); } }
    const path = require.resolve("../dist/rendererProcess/lazy/three");
    const original = require.cache[path];
    t.after(() => { if (original) require.cache[path] = original; else delete require.cache[path]; });
    require.cache[path] = { id: path, filename: path, loaded: true, exports: { WebGLRenderer: Renderer } };
    t.mock.timers.enable({ apis: ["setTimeout"] });

    let numRedraws = 0;
    const starter = new WebGlStarter(() => numRedraws++);
    assert.equal(starter.create(), undefined);
    // other redraws in the meantime, for example for new samples, are no attempts
    hasWebGl = true;
    assert.equal(starter.create(), undefined);
    t.mock.timers.tick(999);
    assert.equal(numRedraws, 0);
    t.mock.timers.tick(1);
    assert.equal(numRedraws, 1);
    assert.ok(starter.create() instanceof Renderer);

    hasWebGl = false;
    const failing = new WebGlStarter(() => numRedraws++);
    for (let ii = 0; ii < 30; ii++) {
        assert.equal(failing.create(), undefined);
        t.mock.timers.tick(1000);
    }
    assert.equal(numRedraws, 31);
    // then the user must know
    assert.throws(() => failing.create(), /no WebGL/);

    // nothing is drawn when the plot is gone
    const removed = new WebGlStarter(() => numRedraws++);
    removed.create();
    removed.stop();
    t.mock.timers.tick(5000);
    assert.equal(numRedraws, 31);
});
