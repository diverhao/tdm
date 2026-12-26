const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openDisplay, widgetTdl, definitions, editing, operating, fire } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { mergeArchiveData, findVisiblePoints } = require("../dist/rendererProcess/widgets/DataViewer/traceData");
const { registerChannelUpdates } = require("../dist/rendererProcess/channel/ChannelUpdates");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");

globalThis.MouseEvent ??= class {};
const EPICS_EPOCH = 631152000;
const minute = 60 * 1000;
const axis = (label, fields = {}) => ({ ...structuredClone(definitions.defaultDataViewerYAxis), label, ...fields });

/** Open a display with one Data Viewer. The clock and the timers stand still until the test moves them. */
function open(t, channelNames, yAxes, { now = Date.UTC(2025, 5, 1), text, ...options } = {}) {
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now });
    const display = openDisplay([widgetTdl("DataViewer", "DataViewer_1", { channelNames, yAxes, text })], options);
    const viewer = display.get("DataViewer_1"), plot = viewer.getPlot();
    const channels = display.root.getChannelsManager();
    if (options.mode !== editing) channels.connectAllChannels();
    t.after(() => display.root.dispose());
    const events = new Map();
    registerChannelUpdates((name, handler) => events.set(name, handler), () => channels, () => {}, (key, batch) => display.get(key).mapDbrDataWitNewData(batch), () => {});
    return {
        ...display, viewer, plot, channels, now,
        monitored: () => [...channels.getChannels().keys()].sort(),
        asked: name => display.requests.filter(({ event }) => event === name).map(({ data }) => data),
        /** a CA monitor event */
        receive: (key, value, time, fields) => events.get("new-channel-data")({ newDbrData: {
            [key]: [{ value, severity: 0, secondsSinceEpoch: Math.floor(time / 1000) - EPICS_EPOCH, nanoSeconds: time % 1000 * 1e6, ...fields }],
        } }),
        disconnect: key => events.get("channel-disconnected")({ channelName: key }),
        points: (index = 0) => plot.yAxes[index].xData.map((time, ii) => [time - now, plot.yAxes[index].yData[ii]]),
    };
}

test("archived samples replace only the points in their time range", () => {
    const cases = {
        "before the live samples": [[100, 130], [7, 7], [10, 20], [1, 2], [10, 20, 20, 100, 100, 130], [1, 1, 2, 2, 7, 7]],
        "several live samples": [[100, 110, 110, 130], [7, 7, 8, 8], [10], [1], [10, 100, 100, 110, 110, 130], [1, 1, 7, 7, 8, 8]],
        "no live sample": [[], [], [10, 20], [1, 2], [10, 20, 20, 20], [1, 1, 2, 2]],
        "between two samples": [[1, 9, 9, 10], [1, 1, 4, 4], [3, 5], [2, 3], [1, 3, 3, 5, 5, 9, 9, 10], [1, 1, 2, 2, 3, 3, 4, 4]],
        "over some samples": [[1, 2, 2, 3, 3, 9], [1, 1, 2, 2, 3, 3], [1.5, 2.5], [8, 9], [1, 1.5, 1.5, 2.5, 2.5, 3, 3, 9], [1, 1, 8, 8, 9, 9, 3, 3]],
        "after all samples": [[1, 2], [5, 5], [7], [6], [1, 2, 7, 7, 7], [5, 5, 5, 6, 6]],
        "nothing archived": [[1, 2], [5, 5], [], [], [1, 2], [5, 5]],
    };
    for (const [name, [x, y, archiveX, archiveY, mergedX, mergedY]] of Object.entries(cases)) {
        assert.deepEqual(mergeArchiveData(x, y, archiveX, archiveY), [mergedX, mergedY], name);
    }
    // more samples than a function call can have arguments
    const many = Array.from({ length: 300000 }, (_, ii) => ii);
    const [x, y] = mergeArchiveData([400000, 400001], [7, 7], many, many);
    assert.deepEqual([x.length, x.at(-1), y.at(-1)], [600002, 400001, 7]);
});

test("the points that are drawn reach the edges of the plot", () => {
    const x = [0, 10, 10, 20, 20, 30];
    assert.deepEqual(findVisiblePoints(x, -5, 50), [0, 6]);
    assert.deepEqual(findVisiblePoints(x, 5, 15), [0, 4]);
    assert.deepEqual(findVisiblePoints(x, 12, 15), [2, 4]);
    assert.deepEqual(findVisiblePoints(x, 25, 50), [4, 6]);
    assert.deepEqual(findVisiblePoints([], 0, 1), [0, 0]);
});

test("a Data Viewer that is opened for PVs has a trace for each of them", t => {
    const { viewer, plot, receive, now } = open(t, ["loc://count=0", "A"], []);
    assert.deepEqual(plot.yAxes.map(yAxis => yAxis.label), ["loc://count", "A"]);
    assert.notEqual(plot.yAxes[0].lineColor, plot.yAxes[1].lineColor);
    assert.deepEqual(viewer.getChannelNamesLevel0(), ["loc://count=0", "A"]);
    receive("ca://A", 3, now - 1000);
    assert.ok(viewer.hasData());
});

test("the label of a trace is only a text, unless the file has no PV name", t => {
    const { viewer, monitored } = open(t, ["SR:Current"], [axis("Beam current"), axis("SR:Life")]);
    assert.deepEqual(viewer.getChannelNames(), ["SR:Current", "SR:Life"]);
    assert.deepEqual(monitored(), ["ca://SR:Current", "ca://SR:Life"]);
    const tdl = viewer.getTdlCopy(false);
    assert.deepEqual(tdl.channelNames, ["SR:Current", "SR:Life"]);
    assert.deepEqual(tdl.yAxes.map(yAxis => yAxis.label), ["Beam current", "SR:Life"]);
});

test("showing the plot changes neither the display nor its undo history", t => {
    for (const mode of [operating, editing]) {
        const { viewer, history, monitored } = open(t, ["A", "B"], [axis("A"), axis("B")], { mode });
        const before = monitored();
        mount(t, viewer._ElementAreaRaw).render();
        assert.equal(history.getModified(), false);
        assert.deepEqual(monitored(), before);
        assert.deepEqual(before, mode === editing ? [] : ["ca://A", "ca://B"]);
        t.mock.timers.reset();
    }
});

test("a PV that is plotted twice keeps both traces after editing", t => {
    const { viewer, plot, setMode, receive, now, points } = open(t, ["A", "A", "B"], [axis("A"), axis("A"), axis("B")]);
    setMode(editing);
    setMode(operating);
    assert.deepEqual(viewer.getChannelNames(), ["A", "A", "B"]);
    receive("ca://A", 3, now - 1000);
    assert.deepEqual([0, 1, 2].map(index => plot.yAxes[index].xData.length), [2, 2, 0]);
    assert.deepEqual(points(1), [[-1000, 3], [0, 3]]);
});

test("each sample adds a step, and the buffer keeps the newest ones", t => {
    const { receive, now, points, plot } = open(t, ["A"], [axis("A", { bufferSize: 2 })]);
    receive("ca://A", 1, now - 3000);
    receive("ca://A", 2, now - 2000);
    assert.deepEqual(points(), [[-3000, 1], [-2000, 1], [-2000, 2], [0, 2]]);
    receive("ca://A", 3, now - 1000);
    assert.deepEqual(points(), [[-2000, 2], [-1000, 2], [-1000, 3], [0, 3]]);
    // never processed
    receive("ca://A", 4, 0, { secondsSinceEpoch: 0 });
    assert.deepEqual(points().slice(-2), [[0, 4], [0, 4]]);
    t.mock.timers.setTime(now + 500);
    plot.updatePlot();
    assert.deepEqual(points().at(-1), [500, 4]);
});

test("the line has a gap while its PV is not connected", t => {
    const { receive, disconnect, now, points, plot, viewer } = open(t, ["A", "A.SEVR", "B"], []);
    const at = time => { t.mock.timers.setTime(now + time); plot.moveXAxisToNow(); plot.updatePlot(); };
    const legend = () => plot.getPlotDataHelper().findLastSample(plot.yAxes[0]).map((value, ii) => ii === 0 ? value - now : value);
    receive("ca://A", 1, now - 3000);
    receive("ca://B", 7, now - 3000);
    // between two updates of the plot
    t.mock.timers.setTime(now + 400);
    disconnect("ca://A");
    disconnect("ca://A");
    at(2000);
    assert.deepEqual(points(), [[-3000, 1], [400, 1], [400, NaN], [2000, NaN]]);
    assert.deepEqual(points(1), [[-3000, 0], [400, 0], [400, NaN], [2000, NaN]]);
    assert.deepEqual(points(2), [[-3000, 7], [2000, 7]], "the other PV is still connected");
    assert.deepEqual(legend(), [-3000, 1], "the legend keeps the last sample");
    assert.equal(plot.mapXYsToSegmentsWebGl(0).length, 6);
    assert.deepEqual(plot.findVisibleYValueRange(0), [1, 1]);
    assert.deepEqual(plot.prepareExportData().A.Data, [1, null]);

    // the server sends the present value again, with the time when the PV got it
    t.mock.timers.setTime(now + 5000);
    receive("ca://A", 1, now - 3000);
    at(6000);
    assert.deepEqual(points().slice(2), [[400, NaN], [5000, NaN], [5000, 1], [6000, 1]]);
    assert.equal(plot.mapXYsToSegmentsWebGl(0).length, 12);
    assert.deepEqual(plot.prepareExportData().A.Data, [1, null, 1]);

    // a value that the PV got while it was not connected here is known since then
    disconnect("ca://A");
    t.mock.timers.setTime(now + 9000);
    receive("ca://A", 2, now + 8000);
    assert.deepEqual(points().slice(-5), [[6000, 1], [6000, NaN], [8000, NaN], [8000, 2], [9000, 2]]);
    receive("ca://A", 3, now + 8500);
    assert.deepEqual(points().slice(-4), [[8000, 2], [8500, 2], [8500, 3], [9000, 3]]);
    assert.deepEqual(viewer.getTdlCopy(false).yAxes[0].xData, []);

    // a trace that starts again has no gap
    disconnect("ca://A");
    plot.renameTrace(0, "B");
    receive("ca://B", 8, now - 1000);
    assert.deepEqual(points(), [[-1000, 8], [9000, 8]]);
});

test("the line does not go back over the gap when the clock of the server is behind", t => {
    const { receive, disconnect, now, points, plot } = open(t, ["A"], []);
    const receiveAt = (time, value) => { t.mock.timers.setTime(now + time); receive("ca://A", value, now + time - 20000); };
    receiveAt(1000, 1);
    t.mock.timers.setTime(now + 5000);
    disconnect("ca://A");
    receiveAt(10000, 2);
    assert.deepEqual(points(), [[-19000, 1], [5000, 1], [5000, NaN], [10000, NaN], [10000, 2], [10000, 2]]);
    receiveAt(11000, 3);
    receiveAt(12000, 4);
    assert.deepEqual(points().slice(2), [[5000, NaN], [-9000, NaN], [-9000, 2], [-9000, 2], [-9000, 3], [-8000, 3], [-8000, 4], [12000, 4]]);
    assert.deepEqual(plot.prepareExportData().A.Data, [1, null, 2, 3, 4]);
});

test("the line has a gap from an unusable archived sample to the next number", t => {
    const { viewer, plot, channels, receive, now, points } = open(t, ["A"], []);
    channels.getChannel("ca://A").handleGetMetaResult({ value: 1 }, "server", 6, 1, Channel_ACCESS_RIGHTS.READ_WRITE);
    const archive = (times, values) => {
        viewer.mapDbrDataWitNewArchiveData({ channelName: "A", startTime: now - 9000, endTime: now, archiveData: [times.map(time => now + time), values] });
        plot.updatePlot();
    };
    archive([-8000, -6000, -2000], [11, NaN, 15]);
    assert.deepEqual(points(), [[-8000, 11], [-6000, 11], [-6000, NaN], [-2000, NaN], [-2000, 15], [0, 15]]);
    // two lines, each with a step at its end or its beginning, and no line in the gap
    assert.equal(plot.mapXYsToSegmentsWebGl(0).length, 12);
    assert.deepEqual(plot.findVisibleYValueRange(0), [11, 15]);
    assert.deepEqual(plot.prepareExportData().A.Data, [11, null, 15]);

    // it lasts until the first live sample
    archive([-8000, -6000], [11, NaN]);
    assert.deepEqual(plot.prepareExportData().A.Data, [11, null, 15]);
    archive([-8000, -6000, -1000], [11, 12, NaN]);
    receive("ca://A", 16, now - 500);
    assert.deepEqual(points().slice(2), [[-6000, 12], [-1000, 12], [-1000, NaN], [-500, NaN], [-500, 16], [0, 16]]);
    assert.deepEqual(plot.prepareExportData().A.Data, [11, 12, null, 16]);
});

test("the first live sample replaces the archived ones from its time on, whichever arrives first", t => {
    const minuteAgo = -minute;
    const cases = {
        "the same sample with a finer time": [[-65000, minuteAgo + 0.22], [42, 90], [[-65000, 42], [minuteAgo, 42], [minuteAgo, 90], [0, 90]]],
        "a time bin": [[-65000, minuteAgo, minuteAgo, minuteAgo], [42, 80, 99, 91], [[-65000, 42], [minuteAgo, 42], [minuteAgo, 90], [0, 90]]],
        "a later time bin": [[-65000, -50000, -50000, -50000], [42, 80, 99, 91], [[-65000, 42], [minuteAgo, 42], [minuteAgo, 90], [0, 90]]],
        "only later samples": [[-50000, -40000], [80, 99], [[minuteAgo, 90], [0, 90]]],
        "only earlier samples": [[-65000, -61000], [42, 43], [[-65000, 42], [-61000, 42], [-61000, 43], [minuteAgo, 43], [minuteAgo, 90], [0, 90]]],
    };
    for (const [name, [times, values, expected]] of Object.entries(cases)) {
        for (const archiveFirst of [true, false]) {
            const { viewer, plot, channels, receive, now, points } = open(t, ["A"], []);
            // it has no value yet
            channels.getChannel("ca://A").handleGetMetaResult({ value: 1 }, "server", 6, 1, Channel_ACCESS_RIGHTS.READ_WRITE);
            const arrivals = [
                () => viewer.mapDbrDataWitNewArchiveData({ channelName: "A", startTime: now - 10 * minute, endTime: now, archiveData: [times.map(time => now + time), values] }),
                () => receive("ca://A", 90, now + minuteAgo),
            ];
            (archiveFirst ? arrivals : arrivals.reverse()).forEach(arrive => arrive());
            assert.deepEqual(points(), expected, `${name}, archive first: ${archiveFirst}`);
            // the next live sample does not remove anything
            receive("ca://A", 91, now - 1000);
            assert.deepEqual(points(), [...expected.slice(0, -1), [-1000, 90], [-1000, 91], [0, 91]], name);
            assert.deepEqual(plot.prepareExportData().A.Data.slice(-2), [90, 91], name);
            t.mock.timers.reset();
        }
    }
});

test("all live samples are exported, also those with the same time", t => {
    const { viewer, plot, receive, disconnect, now, points } = open(t, ["A"], [axis("A", { bufferSize: 4 })]);
    const exported = () => plot.prepareExportData().A.Data;
    // the time of a CA sample is in whole milliseconds here
    receive("ca://A", 1, now - 9000);
    for (const [value, nanoSeconds] of [[3, 125000], [8, 625000]]) receive("ca://A", value, now - 5000, { nanoSeconds });
    assert.deepEqual(points().slice(2, 5), [[-5000, 3], [-5000, 3], [-5000, 8]]);
    assert.deepEqual(exported(), [1, 3, 8]);
    assert.equal(plot.prepareExportData().A.Time.length, 3);

    // with an archived part, of which a time bin is one sample
    viewer.mapDbrDataWitNewArchiveData({ channelName: "A", startTime: now - 20000, endTime: now - 9000, archiveData: [[now - 15000, now - 12000, now - 12000, now - 12000], [20, 21, 25, 23]] });
    assert.deepEqual(exported(), [20, 23, 1, 3, 8]);
    // when the buffer is full, and with gaps
    for (const value of [4, 4, 5]) receive("ca://A", value, now - 3000);
    assert.deepEqual(exported(), [20, 23, null, 8, 4, 4, 5]);
    disconnect("ca://A");
    assert.deepEqual(exported(), [20, 23, null, 8, 4, 4, 5, null]);
    for (const value of [6, 7]) receive("ca://A", value, now);
    assert.deepEqual(exported().slice(-3), [null, 6, 7]);
});

test("a gap stays when archived data arrives between the reconnect and the first sample", t => {
    const { viewer, plot, channels, receive, disconnect, now, points } = open(t, ["A"], []);
    receive("ca://A", 1, now);
    t.mock.timers.setTime(now + 1000);
    disconnect("ca://A");
    t.mock.timers.setTime(now + 5000);
    channels.getChannel("ca://A").handleGetMetaResult({ value: 1 }, "server", 6, 1, Channel_ACCESS_RIGHTS.READ_WRITE);
    assert.equal(channels.findChannel("ca://A").isConnected(), true);
    viewer.mapDbrDataWitNewArchiveData({ channelName: "A", endTime: now, archiveData: [[now - 3000], [7]] });
    plot.updatePlot();
    assert.deepEqual(points(), [[-3000, 7], [0, 7], [0, 1], [1000, 1], [1000, NaN], [5000, NaN]]);
    receive("ca://A", 2, now + 6000);
    assert.deepEqual(points().slice(3, 7), [[1000, 1], [1000, NaN], [6000, NaN], [6000, 2]]);
});

test("archived data of a PV that is not connected is not extended to the present", t => {
    const { viewer, plot, receive, now, points } = open(t, ["A"], []);
    const archive = (times, values, endTime) => {
        viewer.mapDbrDataWitNewArchiveData({ channelName: "A", endTime: now + endTime, archiveData: [times.map(time => now + time), values] });
        plot.updatePlot();
    };
    archive([-5000, -4000], [1, 2], 0);
    t.mock.timers.setTime(now + 3000);
    const expected = [[-5000, 1], [-4000, 1], [-4000, 2], [0, 2], [0, NaN], [3000, NaN]];
    plot.updatePlot();
    assert.deepEqual(points(), expected);
    assert.deepEqual(plot.prepareExportData().A.Data, [1, 2, null]);
    // another archive has the same data, and then there is more of it
    archive([-5000, -4000], [1, 2], 0);
    assert.deepEqual(points(), expected);
    archive([-4500, 2000], [3, 4], 2500);
    assert.deepEqual(points(), [[-5000, 1], [-4500, 1], [-4500, 3], [2000, 3], [2000, 4], [2500, 4], [2500, NaN], [3000, NaN]]);

    receive("ca://A", 4, now - 9000);
    assert.deepEqual(points().slice(-3), [[3000, NaN], [3000, 4], [3000, 4]]);
    // the first sample is exported before it lasts any time
    assert.deepEqual(plot.prepareExportData().A.Data, [1, 3, 4, null, 4]);
});

test("archived data stays when the buffer is full of live samples", t => {
    const { viewer, plot, receive, asked, now, points } = open(t, ["A"], [axis("A", { bufferSize: 3 })]);
    let time = now;
    const receiveNext = (...values) => values.forEach(value => { time += 1000; t.mock.timers.setTime(time); receive("ca://A", value, time); });
    /** the archive has these samples for the shown time range */
    const fetch = (from, to, times, values) => {
        Object.assign(plot.xAxis, { valMin: now + from, valMax: now + to });
        plot.fetchArchiveData();
        const request = asked("request-archive-data").at(-1);
        viewer.mapDbrDataWitNewArchiveData({ ...request, archiveData: [times.map(time => now + time), values] });
        return request.endTime - now;
    };
    receiveNext(1, 2, 3, 4);
    assert.deepEqual(points(), [[2000, 2], [3000, 2], [3000, 3], [4000, 3], [4000, 4], [4000, 4]]);
    assert.equal(fetch(-9000, 9000, [-9000, 1000], [50, 51]), 2000);
    const archived = [[-9000, 50], [1000, 50], [1000, 51], [2000, 51]];
    assert.deepEqual(points().slice(0, 5), [...archived, [2000, 2]]);

    // the time of the samples that are removed becomes a gap
    receiveNext(5);
    assert.deepEqual(points(), [...archived, [2000, NaN], [3000, NaN], [3000, 3], [4000, 3], [4000, 4], [5000, 4], [5000, 5], [5000, 5]]);
    receiveNext(6, 7, 8);
    const live = [[6000, 6], [7000, 6], [7000, 7], [8000, 7], [8000, 8], [8000, 8]];
    assert.deepEqual(points(), [...archived, [2000, NaN], [6000, NaN], ...live]);
    assert.deepEqual(plot.prepareExportData().A.Data, [50, 51, null, 6, 7, 8]);
    // the archive fills it
    assert.equal(fetch(-9000, 9000, [-9000, 1000, 2000, 5000], [50, 51, 2, 5]), 6000);
    assert.deepEqual(points(), [...archived, [2000, 2], [5000, 2], [5000, 5], [6000, 5], ...live]);

    // the archived data has a limit, too: that of the newest request stays, from all archives
    const old = [[-50000, 20], [-40000, 20], [-40000, 21], [-30000, 21], [-30000, 22], [6000, 22]];
    assert.equal(fetch(-60000, 1500, [-50000, -40000, -30000], [20, 21, 22]), 1500);
    assert.deepEqual(points(), [...old, ...live]);
    assert.equal(fetch(-60000, 1500, [-45000], [30]), 1500);
    assert.deepEqual(points(), [old[0], [-45000, 20], [-45000, 30], [-40000, 30], ...old.slice(2), ...live]);
    receiveNext(9);
    assert.deepEqual(points().slice(7, 13), [[6000, 22], [6000, NaN], [7000, NaN], [7000, 7], [8000, 7], [8000, 8]]);
});

test("the time while the computer was asleep is a gap", async t => {
    const { viewer, plot, channels, receive, disconnect, setMode, now, points } = open(t, ["A", "B", "C"], []);
    const hour = 60 * minute, replies = async () => { for (let ii = 0; ii < 5; ii++) await Promise.resolve(); };
    const read = { "ca://A": 1, "ca://B": 7 };
    for (const [key, value] of Object.entries(read)) {
        const sample = { value, severity: 0, secondsSinceEpoch: now / 1000 - EPICS_EPOCH, nanoSeconds: 0 };
        channels.getChannel(key).handleGetResult(sample);
        channels.getChannel(key).get = async () => sample;
        receive(key, value, now);
    }
    receive("ca://C", 3, now);
    t.mock.timers.tick(10000);

    // no timer has run meanwhile
    t.mock.timers.setTime(now + 8 * hour);
    // this one was sent before the computer fell asleep
    receive("ca://B", 8, now + 10100);
    t.mock.timers.tick(1000);
    const line = (value, end) => [[0, value], [10000, value], [10000, NaN], [end, NaN]];
    assert.deepEqual([points(0), points(1), points(2)], [1, 7, 3].map(value => line(value, 8 * hour + 1000)));
    // its connection was lost
    disconnect("ca://C");
    // a PV that has not changed sends nothing
    t.mock.timers.tick(2000);
    await replies();
    const end = 8 * hour + 3000;
    assert.deepEqual(points(0), [...line(1, end), [end, 1], [end, 1]]);
    receive("ca://B", 9, now + end + 500);
    assert.deepEqual(points(1), [...line(7, end), [end, 7], [end + 500, 7], [end + 500, 9], [end, 9]]);
    receive("ca://C", 4, now + end);
    assert.deepEqual(points(2), [...line(3, end), [end, 4], [end, 4]]);

    // a clock that is set back or a slow update leave no gap
    t.mock.timers.setTime(now + 7 * hour);
    viewer.updatePlot();
    viewer.getText().updatePeriod = 60;
    viewer.updatePlot();
    t.mock.timers.setTime(now + 7 * hour + 4 * minute);
    viewer.updatePlot();
    assert.deepEqual(points(0).at(-1), [7 * hour + 4 * minute, 1]);

    // after a long time in editing mode the plot starts again and takes the first sample
    setMode(editing);
    t.mock.timers.setTime(now + 9 * hour);
    setMode(operating);
    plot.updatePlot();
    receive("ca://A", 2, now + 9 * hour);
    assert.deepEqual(points(0), [[9 * hour, 2], [9 * hour, 2]]);
});

test("a Log10 axis shows, zooms and moves the logarithm of the values", t => {
    const { plot, receive, now } = open(t, ["A"], [axis("A", { displayScale: "Log10", valMin: 1e-9, valMax: 1e-5 })], { text: { axisZoomFactor: 2 } });
    const [yAxis] = plot.yAxes, mouse = plot.getPlotMouseHelper();
    const limits = () => [yAxis.valMin, yAxis.valMax].map(value => Math.round(Math.log10(value) * 1000) / 1000);
    const height = plot.getPlotHeight();
    for (const [value, ago] of [[1e-9, 5], [1e-7, 4], [0, 3], [-1, 2], [1e-5, 1]]) receive("ca://A", value, now - ago * minute);
    plot.updatePlot();
    assert.deepEqual(yAxis.ticksInfo.yTickValues, [1e-9, 1e-8, 1e-7, 1e-6, 1e-5]);
    assert.deepEqual(yAxis.ticksInfo.yTickPositions.map(position => Math.round(position / height * 100)), [100, 75, 50, 25, 0]);
    // the time axis is linear
    assert.deepEqual(yAxis.ticksInfo.xTickValues, [-10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0]);
    // the y values of the points: no line for 0 and -1
    const points = [...plot.mapXYsToSegmentsWebGl(0)].filter((_, ii) => ii % 3 === 1).map(value => Math.round(value * 100) / 100);
    assert.deepEqual(points, [-1, -1, -1, 0, 0, 0, 1, 1]);

    const cursor = [];
    plot.setCursorValue = text => cursor.push(text);
    // a tool window shows the plot at another place than its settings say
    plot.plotRegionRef.current = { getBoundingClientRect: () => ({ left: 300, top: 700, width: plot.getPlotWidth(), height }) };
    plot.updateCursorElement({ clientX: 300, clientY: 700 + height / 2 });
    assert.match(cursor.at(-1), /, 1\.000e-7\)$/);

    // a quarter from the top is 1e-6
    const wheel = deltaY => ({ deltaY, clientX: 0, clientY: height / 4, currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, width: plot.getPlotWidth(), height: plot.getPlotHeight() }) } });
    mouse.handleWheelOnPlotY(wheel(-1));
    assert.deepEqual(limits(), [-7.5, -5.5]);
    mouse.handleWheelOnPlotY(wheel(1));
    assert.deepEqual(limits(), [-9, -5]);
    mouse.handleMouseDownOnPlot({ button: 2, clientX: 100, clientY: 100 });
    fire("mousemove", { clientX: 100, clientY: 100 + height / 4 });
    fire("mouseup");
    assert.deepEqual(limits(), [-8, -4]);

    // 10 % of 4 decades on each side, only values above 0 count
    plot.autoScaleYAxis(0);
    assert.deepEqual(limits(), [-9.4, -4.6]);
    // far beyond all numbers
    for (let ii = 0; ii < 50; ii++) mouse.handleWheelOnPlotY(wheel(1));
    assert.ok(yAxis.valMin > 0 && yAxis.valMax < Infinity);

    // the limits in the settings need not fit to the scale, they stay as they are
    Object.assign(yAxis, { valMin: 0, valMax: 1000 });
    plot.updatePlot();
    assert.deepEqual([yAxis.ticksInfo.yValMin, yAxis.ticksInfo.yValMax, yAxis.valMin], [1, 1000, 0]);
});

test("the buttons zoom and pan a linear and a Log10 axis", t => {
    const { plot } = open(t, ["A", "B"], [axis("A", { valMin: 0, valMax: 10 }), axis("B", { valMin: 1, valMax: 1e4, displayScale: "Log10" })], { text: { axisZoomFactor: 2 } });
    const controls = mount(t, plot._controls._ElementControls);
    const press = hint => controls.render().find(({ props }) => props.hintText?.startsWith(hint)).props.onMouseDown({ button: 0 });
    const limits = () => plot.yAxes.map(({ valMin, valMax, displayScale }) => [valMin, valMax].map(value => Math.round((displayScale === "Log10" ? Math.log10(value) : value) * 1000) / 1000));
    press("Zoom in vertically");
    assert.deepEqual(limits(), [[2.5, 7.5], [1, 3]]);
    press("Zoom out vertically");
    assert.deepEqual(limits(), [[0, 10], [0, 4]]);
    press("Pan trace down");
    assert.deepEqual(limits(), [[2, 12], [0.8, 4.8]]);
    press("Pan trace up");
    assert.deepEqual(limits(), [[0, 10], [0, 4]]);
});

test("severity, boolean, enum, 64-bit and NaN samples are plotted as numbers", t => {
    const { viewer, plot, channels, receive, now } = open(t, ["A.SEVR", "pva://B", "pva://L", "pva://S", "N"], []);
    const values = index => plot.yAxes[index].yData.at(-1);
    receive("ca://A", 7.5, now, { severity: 2 });
    assert.equal(values(0), 2);

    const timeStamp = { secondsPastEpoch: now / 1000, nanoseconds: 0 };
    const receivePva = (key, value) => viewer.mapDbrDataWitNewData({ [key]: [{ value, timeStamp }] });
    receivePva("pva://B", true);
    assert.equal(values(1), 1);
    receivePva("pva://B", { index: 3 });
    assert.equal(values(1), 3);
    channels.getChannel("pva://L").handlePvaGetMetaResult({ fields: { value: { typeIndex: "0x23" } } }, Channel_ACCESS_RIGHTS.READ_WRITE, "");
    receivePva("pva://L", "9007199254740993");
    assert.equal(values(2), 9007199254740992);
    channels.getChannel("pva://S").handlePvaGetMetaResult({ fields: { value: { typeIndex: "0x60" } } }, Channel_ACCESS_RIGHTS.READ_WRITE, "");
    receivePva("pva://S", "12");
    assert.equal(values(3), undefined);

    receive("ca://N", 1, now - 2 * minute);
    receive("ca://N", NaN, now - minute);
    plot.updatePlot();
    // two points per segment: the line ends where the value becomes NaN
    assert.equal(plot.mapXYsToSegmentsWebGl(4).length, 6);
    assert.deepEqual(plot.findVisibleYValueRange(4), [1, 1]);
});

test("a PVA update without the unchanged parts of its time stamp is plotted", t => {
    const { viewer, now, points } = open(t, ["pva://A", "pva://B"], []);
    const at = now / 1000, receive = (key, ...samples) => viewer.mapDbrDataWitNewData({ [key]: samples });
    receive("pva://A", { value: 1, timeStamp: { secondsPastEpoch: at - 10, nanoseconds: 0 } });
    receive("pva://A", { value: 2, timeStamp: { nanoseconds: 5e8 } }, { alarm: { severity: 1 }, timeStamp: { secondsPastEpoch: at - 8 } }, { value: 3, timeStamp: { nanoseconds: 6e8 } });
    assert.deepEqual(points(), [[-10000, 1], [-9500, 1], [-9500, 2], [-7400, 2], [-7400, 3], [0, 3]]);

    // this server never sets the time, its samples count from their arrival
    receive("pva://B", { value: 1, timeStamp: { secondsPastEpoch: 0, nanoseconds: 0 } });
    t.mock.timers.setTime(now + 1000);
    receive("pva://B", { value: 2 });
    assert.deepEqual(points(1), [[0, 1], [1000, 1], [1000, 2], [1000, 2]]);
});

test("archived data keeps the live samples of every trace with this PV", t => {
    const { viewer, plot, receive, asked, now, points } = open(t, ["A", "A", "OLD"], []);
    // the setpoint was processed long ago, that must not stop the requests for the other traces
    receive("ca://OLD", 5, now - 1000 * minute);
    receive("ca://A", 7, now - minute);
    plot.fetchArchiveData();
    assert.deepEqual(asked("request-archive-data").map(({ channelName, startTime, endTime }) => [channelName, startTime - now, endTime - now]),
        [["A", -10 * minute, -minute]]);

    // the archive also returns the first live sample, as an average
    viewer.mapDbrDataWitNewArchiveData({ channelName: "A", archiveData: [[now - 3 * minute, now - 2 * minute, now - minute], [30, 31, 32]] });
    const expected = [[-3 * minute, 30], [-2 * minute, 30], [-2 * minute, 31], [-minute, 31], [-minute, 7], [0, 7]];
    assert.deepEqual(points(0), expected);
    assert.deepEqual(points(1), expected);
    assert.deepEqual(plot.prepareExportData().A.Data, [30, 31, 7]);

    // the request still ends at the first live sample, not at the archived ones
    plot.fetchArchiveData();
    assert.equal(asked("request-archive-data").at(-1).endTime, now - minute);
    // a renamed trace starts again
    plot.renameTrace(2, "NEW");
    plot.fetchArchiveData();
    assert.deepEqual(asked("request-archive-data").at(-1), { ...asked("request-archive-data").at(-1), channelName: "NEW", endTime: now });
});

test("renaming and removing traces releases the PVs that are not used any more", t => {
    const { plot, viewer, monitored } = open(t, ["A", "B", "C"], []);
    plot.renameTrace(1, "D");
    assert.deepEqual(monitored(), ["ca://A", "ca://C", "ca://D"]);
    // the severity and the value of a PV share one channel
    plot.addTrace("A.SEVR");
    plot.removeTrace(0);
    assert.deepEqual(monitored(), ["ca://A", "ca://C", "ca://D"]);
    assert.deepEqual(viewer.getChannelNames(), ["D", "C", "A.SEVR"]);
    plot.addTrace("");
    assert.deepEqual(monitored(), ["ca://A", "ca://C", "ca://D"]);
});

test("after a trace was removed another one is selected", t => {
    const { plot } = open(t, ["A", "B", "C"], []);
    plot.setSelectedTraceIndex(2);
    plot.removeTrace(2);
    assert.equal(plot.getSelectedTraceIndex(), 1);
    plot.removeTrace(0);
    assert.equal(plot.getSelectedTraceIndex(), 0);
    plot.removeTrace(0);
    assert.equal(plot.getSelectedYAxis(), undefined);
});

test("an undo step holds names and traces that belong together", t => {
    const { plot, history } = open(t, ["A", "B", "C"], []);
    const saved = () => {
        const { channelNames, yAxes } = history._currentMaterialized.DataViewer_1;
        return [channelNames, yAxes.map(yAxis => yAxis.label)];
    };
    plot.renameTrace(1, "D");
    assert.deepEqual(saved(), [["A", "D", "C"], ["A", "D", "C"]]);
    plot.removeTrace(0);
    assert.deepEqual(saved(), [["D", "C"], ["D", "C"]]);
    plot.addTrace("E");
    assert.deepEqual(saved(), [["D", "C", "E"], ["D", "C", "E"]]);
});

test("a trace of a PV that is already in use starts with the present value", async t => {
    const { viewer, plot, channels, now, points, receive } = open(t, ["A", "B"], []);
    const sample = { value: 4, severity: 0, secondsSinceEpoch: now / 1000 - 60 - EPICS_EPOCH, nanoSeconds: 0 };
    let reads = 0;
    for (const key of ["ca://A", "ca://B"]) channels.getChannel(key).get = async () => { reads++; return sample; };
    const replies = async () => { for (let ii = 0; ii < 5; ii++) await Promise.resolve(); };

    // an Embedded Display can show the plot after the parent display has connected its PVs
    channels.getChannel("ca://A").handleGetResult(sample);
    const page = mount(t, viewer._ElementAreaRaw);
    page.render();
    await replies();
    assert.deepEqual([points(0), points(1)], [[[-minute, 4], [0, 4]], []]);
    assert.equal(reads, 1, "B is not connected, and its first sample comes by itself");

    plot.addTrace("A");
    await replies();
    assert.deepEqual(points(2), [[-minute, 4], [0, 4]]);

    // a sample that arrives before the reply is newer
    plot.renameTrace(1, "A");
    receive("ca://A", 5, now);
    await replies();
    assert.deepEqual(points(1), [[0, 5], [0, 5]]);
    // the reply for a PV that the trace does not show any more
    channels.getChannel("ca://A").handleGetResult(sample);
    plot.addTrace("A");
    plot.renameTrace(3, "C");
    await replies();
    assert.deepEqual(points(3), []);
});

test("auto scale fits negative and constant values and changes the axis in place", t => {
    const { plot, receive, now } = open(t, ["A", "B", "C"], []);
    const [a, b, c] = plot.yAxes;
    receive("ca://A", -20, now - 2000);
    receive("ca://A", -10, now - 1000);
    receive("ca://B", 5, now - 1000);
    receive("ca://C", NaN, now - 1000);
    [0, 1, 2, 3].forEach(index => plot.autoScaleYAxis(index));
    assert.deepEqual([a.valMin, a.valMax], [-21, -9]);
    assert.deepEqual([b.valMin, b.valMax], [4.5, 5.5]);
    assert.deepEqual([c.valMin, c.valMax], [0, 10]);
    assert.deepEqual([plot.yAxes[0] === a, plot.yAxes[1] === b], [true, true]);
});

test("the plot starts at the present time and moves with the update period", t => {
    const { viewer, plot, now, root } = open(t, ["A"], []);
    assert.deepEqual(plot.xAxis, { label: "Time from now", valMin: now - 10 * minute, valMax: now });
    let updates = 0;
    const updatePlot = plot.updatePlot;
    plot.updatePlot = (...args) => { updates++; updatePlot(...args); };
    const updatesIn = seconds => {
        updates = 0;
        for (let ii = 0; ii < seconds * 100; ii++) t.mock.timers.tick(10);
        return updates;
    };
    updatesIn(1);
    assert.equal(updatesIn(5), 5);
    assert.deepEqual([plot.xAxis.valMin, plot.xAxis.valMax], [Date.now() - 10 * minute, Date.now()]);

    // the next update notices that the setting was changed
    viewer.getText().updatePeriod = 5;
    viewer.updatePlot();
    assert.equal(updatesIn(20), 4);
    // an unusable value must not make it redraw without a pause
    for (const period of [0, -1, NaN, 1]) {
        viewer.getText().updatePeriod = period;
        viewer.updatePlot();
        assert.equal(updatesIn(5), 5, `period ${period}`);
    }
    viewer.getText().updatePeriod = 0.001;
    viewer.updatePlot();
    assert.equal(updatesIn(1), 20);

    root.dispose();
    assert.equal(updatesIn(5), 0);
});

test("a setting of the running plot belongs to the display, zooming does not", t => {
    const { viewer, plot, history } = open(t, ["A"], []);
    plot.updatePlot();
    plot.autoScaleYAxis(0);
    assert.equal(history.getModified(), false);
    viewer.getSidebar().getSidebarPeriod_setting_page().updateWidget(undefined, 5);
    assert.equal(history.getModified(), true);
    assert.equal(viewer.getTdlCopy(false).text.updatePeriod, 5);
});

test("only the stand-alone Data Viewer window fills the window", t => {
    for (const singleWidget of [true, false]) {
        const { viewer, root } = open(t, ["A"], [], { text: { singleWidget } });
        root.getDisplayWindowClient().getIsUtilityWindow = () => true;
        const { width, height } = viewer.getStyle();
        fire("resize");
        assert.deepEqual([viewer.getStyle().width, viewer.getStyle().height], singleWidget ? [800, 600] : [width, height]);
        root.dispose();
        t.mock.timers.reset();
    }
});

test("the space key stops the plot only when nobody types", t => {
    const { plot, setMode } = open(t, ["A"], []);
    const press = target => plot.handleKeyDown({ code: "Space", target });
    const elementLike = fields => Object.assign(new HTMLElement(), { isContentEditable: false, tagName: "DIV" }, fields);
    for (const field of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { isContentEditable: true }]) {
        press(elementLike(field));
        assert.equal(plot.traceIsMoving, true, JSON.stringify(field));
    }
    press(elementLike({}));
    assert.equal(plot.traceIsMoving, false);
    press(elementLike({}));
    assert.equal(plot.traceIsMoving, true);
    setMode(editing);
    press(elementLike({}));
    assert.equal(plot.traceIsMoving, true);
});

test("zooming a moving plot keeps its time window, zooming a stopped one keeps the time under the mouse", t => {
    const { plot, now } = open(t, ["A"], [], { text: { axisZoomFactor: 2 } });
    plot.updatePlot();
    const mouse = plot.getPlotMouseHelper();
    const [width, height] = [plot.getPlotWidth(), plot.getPlotHeight()];
    const wheel = deltaY => ({
        deltaY, clientX: 300 + width / 4, clientY: 50 + height / 2,
        currentTarget: { getBoundingClientRect: () => ({ left: 300, top: 50, width, height }) },
    });
    const range = () => plot.xAxis.valMax - plot.xAxis.valMin;
    for (let ii = 0; ii < 30; ii++) {
        t.mock.timers.setTime(now + ii * 20);
        mouse.handleWheelOnPlotY(wheel(-1));
    }
    assert.equal(range(), 10 * minute);
    // a sideways scroll does not zoom, it scrolls the page; the page does not scroll when the plot is zoomed
    let prevented = 0;
    const preventDefault = () => prevented++;
    mouse.handleWheelOnPlot({ ...wheel(0), deltaX: 9, preventDefault });
    assert.deepEqual([range(), prevented], [10 * minute, 0]);
    mouse.handleWheelOnPlot({ ...wheel(-1), preventDefault });
    assert.deepEqual([range(), prevented], [5 * minute, 1]);

    plot.traceIsMoving = false;
    const time = plot.xAxis.valMin + range() / 4;
    mouse.handleWheelOnPlotX(wheel(1));
    assert.equal(range(), 10 * minute);
    assert.ok(Math.abs(plot.xAxis.valMin + range() / 4 - time) < 1e-3);
});

test("a dragged trace follows the mouse", t => {
    const { plot } = open(t, ["A"], []);
    plot.updatePlot();
    const mouse = plot.getPlotMouseHelper();
    const { valMin } = plot.xAxis;
    mouse.handleMouseDownOnPlot({ button: 0, clientX: 100, clientY: 100 });
    // movementX is wrong in a zoomed window
    fire("mousemove", { clientX: 100 + plot.getPlotWidth() / 2, clientY: 100, movementX: 9999 });
    assert.equal(plot.xAxis.valMin, valMin - 5 * minute);
    fire("mouseup");
    fire("mousemove", { clientX: 0, clientY: 0 });
    assert.equal(plot.xAxis.valMin, valMin - 5 * minute);

    // the button was released where the window did not notice it
    mouse.handleMouseDownOnPlot({ button: 0, clientX: 100, clientY: 100 });
    fire("mousemove", { clientX: 0, clientY: 0, buttons: 0 });
    fire("mousemove", { clientX: 50, clientY: 50 });
    assert.equal(plot.xAxis.valMin, valMin - 5 * minute);

    // the left button moves the time, the right button the value, both together move both
    const { valMin: yValMin } = plot.yAxes[0], { yValMax: top, yValMin: bottom } = plot.yAxes[0].ticksInfo;
    mouse.handleMouseDownOnPlot({ button: 0, clientX: 100, clientY: 100 });
    mouse.handleMouseDownOnPlot({ button: 2, clientX: 100, clientY: 100 });
    fire("mousemove", { clientX: 100 - plot.getPlotWidth() / 2, clientY: 100 + plot.getPlotHeight() / 2 });
    assert.equal(plot.xAxis.valMin, valMin);
    assert.equal(plot.yAxes[0].valMin, yValMin + (top - bottom) / 2);
    fire("mouseup");
});

test("the title and the names of the traces show the values of the macros while operating", t => {
    const { renderToStaticMarkup } = require("react-dom/server");
    const { plot, setMode } = open(t, ["A$(N)"], [axis("Trace $(N)")], { text: { title: "Title $(N)" }, externalMacros: [["N", "7"]] });
    const draw = element => renderToStaticMarkup(require("react").createElement(plot[element]));
    assert.match(draw("_ElementTitle"), /value="Title 7"/);
    assert.match(draw("_ElementYLabel"), />Trace 7</);
    assert.match(draw("_ElementLegend"), /Trace 7/);
    setMode(editing);
    assert.match(draw("_ElementTitle"), /value="Title \$\(N\)"/);
});
