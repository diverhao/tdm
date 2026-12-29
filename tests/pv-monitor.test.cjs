const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, operating } = require("./support/renderer.cjs");
const { openPage } = require("./support/browser-page.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
const { registerChannelUpdates } = require("../dist/rendererProcess/channel/ChannelUpdates");
const { EpicsDate } = require("../dist/common/EpicsDate");
const { PvMonitorLog, parseMaxLineNum } = require("../dist/rendererProcess/widgets/PvMonitor/PvMonitorLog");

function openMonitor(channelName, text = {}, values = {}) {
    const display = openDisplay([widgetTdl("PvMonitor", "PvMonitor_1", { channelNames: [channelName], text })], { values });
    const channels = display.root.getChannelsManager();
    const monitor = display.get("PvMonitor_1");
    let time = 0;
    /** A new sample arrives and the widget is rendered. */
    const receive = (value, severity = "NO_ALARM") => {
        time++;
        channels.findChannel = () => ({ isConnected: () => true, getTimeStamp: () => time, getSeverity: () => 0, getSeverityStr: () => severity });
        channels.isSeverityView = name => name.endsWith(".SEVR");
        channels.getWidgetValue = () => value;
        monitor.mapDbrDataWitNewData([channels.keyFor(monitor.getChannelNames()[0])]);
        // a render without a new sample adds nothing
        monitor.logPresentValue();
    };
    return { ...display, monitor, receive, contents: () => monitor.getLog().getLines().map(line => line.contents) };
}

/** A PV Monitor whose samples come from the main process. */
function openLiveMonitor(channelName, text) {
    const display = openMonitor(channelName, text);
    const channels = display.root.getChannelsManager();
    delete channels.getWidgetValue;
    channels.connectAllChannels();
    const { monitor, root } = display;
    const handlers = new Map(), frames = [];
    let redraws = 0;
    root.flushWidgets = () => { redraws++; monitor.logPresentValue(); };
    const ifMonitor = action => (key, data) => { if (key === "PvMonitor_1") action(data); };
    registerChannelUpdates((name, handler) => handlers.set(name, handler), () => channels,
        ifMonitor(name => monitor.logSample(name)), ifMonitor(name => monitor.mapMissingSamples(name)), ifMonitor(batch => monitor.mapDbrDataWitNewData(Object.keys(batch))),
        callback => frames.push(callback));
    return {
        ...display, channels, redraws: () => redraws, lines: () => monitor.getLog().getLines(),
        send: (event, data) => { handlers.get(event)(data); for (const frame of frames.splice(0)) frame(); },
    };
}

const caSample = (value, secondsSinceEpoch) => ({ value, status: 0, severity: 0, secondsSinceEpoch, nanoSeconds: 0 });
const caMeta = (channelName, dbr) => ({ channelName, newDbrGrData: dbr, serverAddr: "", dataType: 6, dataCount: 1, accessRight: 3 });

test("every sample of a batch is logged with its own time, within the limit and with one redraw", () => {
    const { send, contents, lines, redraws, monitor } = openLiveMonitor("a", { maxLineNum: 4 });
    send("ca-get-meta-result", caMeta("ca://a", { value: 1, status: 0, severity: 0 }));
    const before = redraws();
    send("new-channel-data", { newDbrData: { "ca://a": [1, 2, 3].map(value => caSample(value, 1e9 + value)) } });
    assert.deepEqual(contents(), ["1", "2", "3"]);
    assert.equal(new Set(lines().map(line => line.time)).size, 3);
    assert.equal(redraws(), before + 1);
    // the samples of other PVs do not count, two equal samples do
    send("new-channel-data", { newDbrData: { "ca://b": [caSample(9, 1e9)] } });
    send("new-channel-data", { newDbrData: { "ca://a": [caSample(4, 1e9 + 4), caSample(4, 1e9 + 4), caSample(5, 1e9 + 5)] } });
    assert.deepEqual(contents(), ["3", "4", "4", "5"]);
    assert.equal(monitor.getTable().dataOffset, 2);
});

test("the samples of a PVA batch are complete, although each of them has only the changed fields", () => {
    const { send, lines } = openLiveMonitor("pva://a");
    const fields = { value: { typeIndex: "0x43" }, timeStamp: { fields: { secondsPastEpoch: { typeIndex: "0x23" }, nanoseconds: { typeIndex: "0x22" } } } };
    send("pva-get-meta-result", { channelName: "pva://a", pvaType: { fields }, serverAddr: "" });
    assert.deepEqual(lines(), []);
    const time = secondsPastEpoch => ({ secondsPastEpoch, nanoseconds: 0 });
    send("new-channel-data", { newDbrData: { "pva://a": [
        { value: 1, timeStamp: time(1.7e9) }, { timeStamp: time(1.7e9 + 1) }, { value: 2, timeStamp: { secondsPastEpoch: 1.7e9 + 2 } },
    ] } });
    assert.deepEqual(lines(), [[1, 0], [1, 1], [2, 2]].map(([value, seconds]) => (
        { contents: `${value}`, time: `${EpicsDate.fromUnixTimeMs((1.7e9 + seconds) * 1000)}` }
    )));
});

test("the value of the metadata reply has no time and is not logged, the present value of a monitored PV is", () => {
    const { send, contents, lines, monitor } = openLiveMonitor("a");
    send("ca-get-meta-result", caMeta("ca://a", { value: 7, status: 0, severity: 0 }));
    assert.deepEqual(lines(), []);
    send("new-channel-data", { newDbrData: { "ca://a": [caSample(7, 1e9)] } });
    assert.deepEqual(contents(), ["7"]);
    // as for a PV that another widget monitors already
    monitor.clearLog();
    monitor.logPresentValue();
    monitor.logPresentValue();
    assert.deepEqual(contents(), ["7"]);
    // the sample with this value may still be on its way
    send("new-channel-data", { newDbrData: { "ca://a": [caSample(7, 1e9), caSample(8, 1e9 + 1)] } });
    assert.deepEqual(contents(), ["7", "8"]);
});

test("a new sample can have exactly the same visible time and value as the cached one", () => {
    const { send, contents, monitor } = openLiveMonitor("a");
    const sample = nanoSeconds => ({ ...caSample(5, 1e9), nanoSeconds });
    send("ca-get-meta-result", caMeta("ca://a", sample(0)));
    send("new-channel-data", { newDbrData: { "ca://a": [sample(125000)] } });
    monitor.clearLog();
    monitor.logPresentValue();
    send("new-channel-data", { newDbrData: { "ca://a": [sample(125001)] } });
    assert.deepEqual(contents(), ["5", "5"]);
});

test("a formula orders CA and PVA samples one nanosecond apart, including partial updates", () => {
    const { send, contents, monitor } = openLiveMonitor("[a]+[pva://b]");
    const secondsPastEpoch = 1700000000;
    const seconds = EpicsDate.fromUnixTimeMs(secondsPastEpoch * 1000).getEpicsTimeMs() / 1000;
    const ca = (value, nanoSeconds) => ({ ...caSample(value, seconds), nanoSeconds });
    const fields = { value: { typeIndex: "0x43" }, timeStamp: { fields: { secondsPastEpoch: { typeIndex: "0x23" }, nanoseconds: { typeIndex: "0x22" } } } };
    send("ca-get-meta-result", caMeta("ca://a", ca(1, 0)));
    send("pva-get-meta-result", { channelName: "pva://b", pvaType: { fields }, serverAddr: "" });
    send("new-channel-data", { newDbrData: { "ca://a": [ca(1, 0)], "pva://b": [{ value: 10, timeStamp: { secondsPastEpoch, nanoseconds: 0 } }] } });
    monitor.clearLog();
    send("new-channel-data", { newDbrData: {
        "ca://a": [ca(2, 123456781), ca(3, 123456783)], "pva://b": [{ value: 20, timeStamp: { nanoseconds: 123456782 } }],
    } });
    assert.deepEqual(contents(), ["12", "22", "23"]);
});

test("the log of a formula has its results, a new one for each sample of any of its PVs", () => {
    const { send, contents, lines, monitor, channels } = openLiveMonitor("[a]+[b]");
    for (const [name, value] of [["ca://a", 10], ["ca://b", 5]]) {
        send("ca-get-meta-result", caMeta(name, { value, status: 0, severity: 0 }));
    }
    send("new-channel-data", { newDbrData: { "ca://a": [caSample(10, 1e9)] } });
    assert.deepEqual(contents(), ["15"], "b still has the value of its metadata");
    send("new-channel-data", { newDbrData: { "ca://b": [6, 7].map(value => caSample(value, 1e9 + value)) } });
    assert.deepEqual(contents(), ["15", "16", "17"]);
    assert.equal(new Set(lines().map(line => line.time)).size, 3);

    monitor.setChannel("[a]*2+[c]");
    assert.deepEqual([...channels.getChannels().keys()].sort(), ["ca://a", "ca://c"]);
    send("new-channel-data", { newDbrData: { "ca://a": [caSample(1, 1e9 + 9)] } });
    assert.deepEqual(contents(), [], "there is no result without c");
});

const startTime = 1.7e12;

/** A PV Monitor for a formula. All PVs have their value from the start time, and another widget uses them, too. */
async function openFormula(t, values, channelName) {
    const pvs = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value, time: startTime }]));
    const display = await openLiveDisplay(t, pvs, [
        widgetTdl("PvMonitor", "PvMonitor_1", { channelNames: [channelName] }), widgetTdl("PvTable", "PvTable_1", { channelNames: Object.keys(values), style: { left: 600, top: 5 } }),
    ]);
    const log = display.get("PvMonitor_1").getLog();
    log.clear();
    return {
        ...display, log,
        change: (name, value, ms) => display.ioc.set(name, { value, time: startTime + ms }),
        results: () => log.getLines().map(({ contents }) => contents),
    };
}

test("the log of a formula has the results for the values at the time of each sample, also if several PVs change at once", async t => {
    for (const [a, b] of [["ca://A", "ca://B"], ["pva://A", "pva://B"]]) {
        for (const [changes, results] of [
            [[[a, 2, 10], [b, 20, 20]], [12, 22]],
            [[[b, 20, 10], [a, 2, 20]], [21, 22]],
            [[[a, 2, 10], [b, 20, 20], [b, 30, 30], [a, 3, 40]], [12, 22, 32, 33]],
            [[[a, 2, 10], [a, 3, 20]], [12, 13]],
            // the clock of an IOC was set back between its samples
            [[[a, 2, 30], [a, 3, 10], [b, 20, 20]], [21, 22, 23]],
        ]) {
            const { change, settle, log, results: logged } = await openFormula(t, { [a]: 1, [b]: 10 }, `[${a}]+[${b}]`);
            for (const args of changes) change(...args);
            await settle();
            assert.deepEqual(logged(), results.map(String), JSON.stringify(changes));
            const times = changes.map(([, , ms]) => `${EpicsDate.fromUnixTimeMs(startTime + ms)}`);
            assert.deepEqual(log.getLines().map(({ time }) => time).sort(), times.sort());
        }
    }
});

test("the log of a formula does not use what a PV had before it was lost, or before the display was edited", async t => {
    const { ioc, change, settle, setMode, log, results } = await openFormula(t, { "ca://A": 1, "ca://B": 10 }, "[A]+[B]");
    change("ca://A", 2, 10);
    await settle();
    for (const name of ["ca://A", "ca://B"]) ioc.disconnect(name);
    await settle();
    log.clear();
    ioc.reconnect("ca://A", { value: 5, time: startTime + 1000 });
    ioc.reconnect("ca://B", { value: 50, time: startTime + 1010 });
    await settle();
    assert.deepEqual(results(), ["55"]);
    await setMode(editing);
    change("ca://A", 6, 2000);
    change("ca://B", 60, 2010);
    await setMode(operating);
    assert.deepEqual(results(), ["66"]);
});

test("a PV can have several names in a formula", async t => {
    const { ioc, settle, results } = await openFormula(t, { "ca://A": 1 }, "[A]*100 + [ca://A]*10 + [A.SEVR]");
    ioc.set("ca://A", { value: 2, severity: 1 });
    ioc.set("ca://A", { value: 3, severity: 2 });
    await settle();
    assert.deepEqual(results(), ["221", "332"]);
});

test("a formula that is entered for PVs of the display starts with their present values", async t => {
    const { change, settle, get, page, log, results } = await openFormula(t, { "ca://A": 1, "ca://B": 10 }, "[A]+[B]");
    page.act(() => get("PvMonitor_1").setChannel("[A]*2+[B]"));
    await settle();
    log.clear();
    change("ca://A", 2, 10);
    change("ca://B", 20, 20);
    await settle();
    assert.deepEqual(results(), ["14", "24"]);
    for (const formula of ["[B]+[A]", "[A]+[B]"]) {
        page.act(() => get("PvMonitor_1").setChannel(formula));
        await settle();
        assert.deepEqual(log.getLines(), [{ time: `${EpicsDate.fromUnixTimeMs(startTime + 20)}`, contents: "22" }], formula);
    }
});

test("a PVA structure is not logged before its first sample", () => {
    const { send, contents, lines } = openLiveMonitor("pva://group");
    const pvaType = { fields: { x: { fields: { value: { typeIndex: "0x43" } } } } };
    send("pva-get-meta-result", { channelName: "pva://group", pvaType, serverAddr: "" });
    assert.deepEqual(lines(), []);
    send("new-channel-data", { newDbrData: { "pva://group": [{ x: { value: 1 } }] } });
    assert.deepEqual(contents(), ['{"x":{"value":1}}']);
});

test("the same data stays selected when a full buffer drops its oldest lines", () => {
    const { monitor, receive, contents } = openMonitor("a", { maxLineNum: 4 });
    [10, 11, 12, 13].forEach(value => receive(value));
    monitor.getTable().selectedLines.push(0, 1, 2);
    receive(14);
    assert.deepEqual(contents(), ["11", "12", "13", "14"]);
    assert.deepEqual(monitor.getSelectedLines().map(line => line.contents), ["11", "12"]);
    assert.equal(monitor.getTable().dataOffset, 1);
    monitor.getText().maxLineNum = 2;
    receive(15);
    assert.deepEqual(contents(), ["14", "15"]);
    assert.deepEqual(monitor.getSelectedLines(), []);
});

test("another PV starts with an empty log, also when the text is a formula without a PV", () => {
    const { root, monitor, receive } = openMonitor("a");
    const connected = () => [...root.getChannelsManager().getChannels().keys()];
    for (const [text, names] of [["b", ["ca://b"]], ["[5] + 1", []], ["", []]]) {
        receive(1);
        monitor.setChannel(text);
        assert.deepEqual(monitor.getLog().getLines(), []);
        assert.deepEqual(connected(), names, text);
        assert.deepEqual(monitor.getTdlCopy().channelNames, [text]);
    }
});

test("clearing the data also clears the selection", () => {
    const { monitor, receive } = openMonitor("a");
    [1, 2, 3].forEach(value => receive(value));
    monitor.getTable().selectedLines.push(1, 2);
    monitor.mouseRightButtonDownContextMenuActions["Clear data"]();
    assert.deepEqual(monitor.getTable().selectedLines, []);
    receive(4);
    assert.deepEqual(monitor.getSelectedLines(), []);
});

test("a cleared log stays empty until the next sample, a new PV starts with its present value", () => {
    const { send, contents, monitor, root } = openLiveMonitor("a");
    send("ca-get-meta-result", caMeta("ca://a", { value: 1, status: 0, severity: 0 }));
    send("new-channel-data", { newDbrData: { "ca://a": [caSample(111, 1e9), caSample(222, 1e9 + 1)] } });
    monitor.mouseRightButtonDownContextMenuActions["Clear data"]();
    root.flushWidgets();
    assert.deepEqual(contents(), []);
    send("new-channel-data", { newDbrData: { "ca://a": [caSample(333, 1e9 + 2)] } });
    assert.deepEqual(contents(), ["333"]);
    monitor.mouseRightButtonDownContextMenuActions["Clear data"]();
    monitor.setChannel("a");
    send("ca-get-meta-result", caMeta("ca://a", { value: 1, status: 0, severity: 0 }));
    send("new-channel-data", { newDbrData: { "ca://a": [caSample(444, 1e9 + 3)] } });
    monitor.getLog().clear();
    root.flushWidgets();
    assert.deepEqual(contents(), ["444"]);
});

test("the severity of a .SEVR name is logged, not the value of the PV", () => {
    const { receive, contents } = openMonitor("a.SEVR");
    receive(12.5, "MAJOR");
    assert.deepEqual(contents(), ["MAJOR"]);
});

test("only a whole number above 0 is a buffer limit", () => {
    assert.equal(parseMaxLineNum("5000"), 5000);
    for (const text of ["", " ", "0", "-3", "2.5", "many"]) assert.equal(parseMaxLineNum(text), undefined, text);
    const tdl = structuredClone(definitions.defaultPvMonitorTdl);
    tdl.text.maxLineNum = null;
    assert.equal(normalizeWidgetTdl(tdl).text.maxLineNum, 5000);
});

test("lines that do not exist any more are not picked", () => {
    const log = new PvMonitorLog([{ time: "1", contents: "a" }]);
    assert.deepEqual(log.pick([0, 5]), [{ time: "1", contents: "a" }]);
    assert.equal(log.trim(5), 0);
});

test("a limit below 0 in the file does not stop the log from being trimmed", () => {
    const log = new PvMonitorLog([{ time: "1", contents: "a" }, { time: "2", contents: "b" }]);
    assert.equal(log.trim(-3), 2);
    assert.deepEqual(log.getLines(), []);
});

test("the lines of a large waveform do not fill the memory", () => {
    const log = new PvMonitorLog([]);
    const append = (time, length) => log.append({ time, contents: "1".repeat(length) });
    const times = () => log.getLines().map(({ time }) => time).join("");
    for (const time of "abcdefgh") append(time, 1e7);
    assert.equal(log.trim(5000), 3);
    assert.equal(times(), "defgh");
    append("i", 6e7);
    assert.equal(log.trim(5000), 5, "the newest line stays");
    assert.equal(times(), "i");
    append("j", 10);
    append("k", 10);
    assert.equal(log.trim(5000), 1);
    assert.equal(times(), "jk");
    log.clear();
    for (const time of "lmnop") append(time, 1e7);
    assert.equal(log.trim(5000), 0);
    assert.equal(log.trim(2), 3);
    assert.equal(times(), "op");
});

test("the sidebar is only created for editing", () => {
    const display = openMonitor("a");
    assert.equal(display.monitor.getSidebar(), undefined);
    display.setMode(editing);
    assert.notEqual(display.monitor.getSidebar(), undefined);
    display.setMode(operating);
});

/** A PV Monitor on a page that has logged these values */
function showMonitor(t, values = [], text = {}) {
    const monitor = openMonitor("a", text);
    const page = openPage(t, monitor.root.getElement());
    const receive = (...values) => page.act(() => {
        for (const value of values) monitor.receive(value);
        monitor.root.flushWidgets(["PvMonitor_1"]);
    });
    receive(...values);
    const saved = () => monitor.requests.filter(({ event }) => event === "save-data-to-file").map(({ data }) => data.data.map(line => line.contents));
    return {
        ...monitor, page, receive, saved,
        act: name => page.act(monitor.monitor.mouseRightButtonDownContextMenuActions[name]),
        nameBox: () => page.inputOf("PV Monitor for"),
    };
}

test("another PV is monitored after the Enter key, a name that was only typed is forgotten", t => {
    const { page, nameBox, monitor, contents, root } = showMonitor(t, [1, 2]);
    page.type(nameBox(), "b");
    page.leave();
    assert.deepEqual([nameBox().value, contents()], ["a", ["1", "2"]]);
    // the new PV has no value yet
    const channels = root.getChannelsManager();
    delete channels.findChannel;
    page.enter(nameBox(), "b");
    assert.deepEqual([nameBox().value, contents()], ["b", []]);
    assert.deepEqual(monitor.getTdlCopy().channelNames, ["b"]);
    assert.deepEqual([...channels.getChannels().keys()], ["ca://b"]);
});

test("lines are selected with the mouse, and the menu works on them", t => {
    const { page, act, saved } = showMonitor(t, [11, 12, 13, 14, 15]);
    act("Save selected data");
    page.click("12");
    page.click("14", { ctrlKey: true });
    act("Save selected data");
    page.click("15", { shiftKey: true });
    act("Save selected data");
    page.click("12", { ctrlKey: true });
    page.click("13", { button: 2 });
    act("Save selected data");
    page.click("11", { button: 2 });
    act("Save selected data");
    act("Unselect data");
    act("Save selected data");
    act("Save all data");
    page.click("Value");
    act("Save selected data");
    assert.deepEqual(saved(), [["12", "14"], ["12", "13", "14", "15"], ["13", "14", "15"], ["11"], ["11", "12", "13", "14", "15"]]);
    page.click("12");
    act("Copy selected data");
    act("Copy all data");
    assert.deepEqual(page.copied.map(text => JSON.parse(text).length), [1, 5]);
});

test("Copy and Save preserve the elements of a string waveform", t => {
    const values = [["A,B", "C"], ["A", "B,C"], ["", 'a"b']];
    const { act, page, saved } = showMonitor(t, values);
    act("Copy all data");
    act("Save all data");
    assert.deepEqual(JSON.parse(page.copied[0]).map(line => JSON.parse(line.contents)), values);
    assert.deepEqual(saved()[0].map(text => JSON.parse(text)), values);
});

test("on the screen a waveform of texts has no quotes, and an empty one shows nothing", () => {
    const { receive, contents } = openMonitor("a");
    for (const value of [["OPEN", "SHUT"], [], [1, 2], "text"]) receive(value);
    assert.deepEqual(contents(), ["OPEN,SHUT", "", "1,2", "text"]);
});

test("a new buffer limit drops the oldest lines, a wrong one changes nothing", t => {
    const { page, act, contents, monitor, receive } = showMonitor(t, [1, 2, 3, 4]);
    const limit = () => page.all("input").find(({ type, attributes }) => (attributes.type ?? type) === "number");
    act("Set buffer limit");
    for (const text of ["", "0", "2.5"]) {
        page.type(limit(), text);
        page.leave();
        assert.equal(limit().value, "5000", `"${text}"`);
    }
    page.type(limit(), "3");
    page.leave();
    assert.deepEqual(contents().length, 4, "not before OK or the Enter key");
    page.press("Enter", {}, limit());
    assert.deepEqual(contents(), ["2", "3", "4"]);
    page.type(limit(), "2");
    page.click("OK");
    assert.equal(limit(), undefined);
    assert.deepEqual(contents(), ["3", "4"]);
    receive(5);
    assert.deepEqual(contents(), ["4", "5"]);
    assert.equal(monitor.getText().maxLineNum, 2);
});

test("in web mode the lines are saved on the computer of the user", async t => {
    const { act, root, requests } = showMonitor(t, [1, 2]);
    const files = [];
    Object.assign(root.getDisplayWindowClient(), {
        getMainProcessMode: () => "web", getDisplayWindowFile: () => ({ downloadData: async (blob, name) => files.push([await blob.text(), name]) }),
    });
    act("Save all data");
    await new Promise(setImmediate);
    assert.deepEqual(JSON.parse(files[0][0]).map(line => line.contents), ["1", "2"]);
    assert.match(files[0][1], /^PvMonitor-data-.*\.json$/);
    assert.ok(!requests.some(({ event }) => event === "save-data-to-file"));
});
