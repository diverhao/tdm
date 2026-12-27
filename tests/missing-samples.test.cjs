// Samples that are missing, or late: what TDM still sends, and who is told about it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { WebSocket } = require("ws");
const { openLiveDisplay, widgetTdl, definitions } = require("./support/live-display.cjs");
const { createIoc } = require("./support/ioc.cjs");
const { createDisplay } = require("./support/display.cjs");
const { built } = require("./support/main.cjs");
const { SampleQueue } = built("mainProcess/windows/DisplayWindow/SampleQueue");
const { DisplayWindowIpc } = built("mainProcess/windows/DisplayWindow/DisplayWindowIpc");
const { ScriptMonitors } = built("mainProcess/windows/DisplayWindow/ScriptMonitors");
const { Log } = built("common/Log");

const image = number => ({ value: { ushortValue: Array(60_000).fill(number) }, number });
const caNumber = value => ({ value, severity: 0, status: 0, secondsSinceEpoch: 1135000000, nanoSeconds: 0 });
const overrunType = { fields: { value: { typeIndex: "0x43" } } };

/** A queue whose receiver is ready or not, and what it has sent: [PV, numbers of the samples] and the gaps. */
function createQueue(t) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const present = {}, sent = [];
    const receiver = {
        ready: true, away: false,
        isReady: () => receiver.ready, isAway: () => receiver.away, getPresentSample: key => present[key],
        send: (batch, gaps) => sent.push([Object.fromEntries(Object.entries(batch).map(([key, samples]) => [key, samples.map(sample => sample.number ?? sample.value)])), gaps]),
    };
    const queue = new SampleQueue(receiver);
    return {
        queue, receiver, sent: () => sent.splice(0), next: () => t.mock.timers.tick(100),
        add: (key, sample, isAfterGap) => { present[key] = sample; queue.add(key, sample, isAfterGap); },
    };
}

test("numbers wait for a receiver that is not ready, of images it gets only the present one", t => {
    const { receiver, add, next, sent } = createQueue(t);
    receiver.ready = false;
    for (let i = 1; i <= 5; i++) {
        add("ca://A", { value: i });
        add("pva://CAM", image(i));
        next();
    }
    assert.deepEqual(sent(), []);
    receiver.ready = true;
    next();
    assert.deepEqual(sent(), [[{ "ca://A": [1, 2, 3, 4, 5], "pva://CAM": [5] }, { "pva://CAM": [0] }]]);
    // from then on nothing is missing
    add("pva://CAM", image(6));
    next();
    assert.deepEqual(sent(), [[{ "pva://CAM": [6] }, {}]]);
    // a single image that waited is the present one
    receiver.ready = false;
    add("pva://CAM", image(7));
    next();
    receiver.ready = true;
    next();
    assert.deepEqual(sent(), [[{ "pva://CAM": [7] }, {}]]);
});

test("the waiting samples have a limit, then the present ones are sent and the others are reported", t => {
    const { receiver, add, next, sent } = createQueue(t);
    receiver.ready = false;
    for (const [first, second] of [["ca://SLOW", "ca://FAST"], ["ca://FAST", "ca://SLOW"]]) {
        receiver.ready = false;
        for (const key of [first, second]) {
            for (let i = 1; i <= (key === "ca://FAST" ? 6000 : 2); i++) add(key, caNumber(i));
        }
        next();
        receiver.ready = true;
        next();
        const [[batch, gaps]] = sent();
        assert.deepEqual([batch, gaps], [{ "ca://SLOW": [1, 2], "ca://FAST": [6000] }, { "ca://FAST": [0] }]);
    }
    // many of one PV are not a large waveform
    receiver.ready = false;
    const numbers = Array.from({ length: 4000 }, (_, i) => i);
    for (const value of numbers) add("ca://FAST", caNumber(value));
    next();
    receiver.ready = true;
    next();
    assert.deepEqual(sent(), [[{ "ca://FAST": numbers }, {}]]);
});

test("many short waveforms, texts or structures do not become one very large message", t => {
    const { receiver, add, next, sent } = createQueue(t);
    for (const value of [Array(640).fill(1), Array(80).fill("x".repeat(80)), { table: [{ a: Array(320).fill(1), b: Array(320).fill(1) }] }, "x".repeat(6400), Object.fromEntries(Array.from({ length: 320 }, (_, i) => [`field${i}`, i]))]) {
        receiver.ready = false;
        for (let round = 0; round < 50; round++) {
            for (let i = 0; i < 8; i++) add(`pva://WF${i}`, { value });
            next();
        }
        receiver.ready = true;
        next();
        const [[batch]] = sent();
        const numSamples = Object.values(batch).flat().length;
        assert.equal(Object.keys(batch).length, 8);
        assert.ok(numSamples >= 40 && numSamples <= 85, `${numSamples} of 400 samples`);
    }
});

test("a receiver that hangs costs little, also when thousands of its PVs are lost", t => {
    const { queue, receiver, next, sent } = createQueue(t);
    let numLooks = 0;
    const sample = number => ({ number, get value() { numLooks++; return number; } });
    receiver.ready = false;
    for (let i = 0; i < 2000; i++) queue.add(`ca://A${i}`, sample(i));
    for (let i = 0; i < 50; i++) next();
    assert.equal(numLooks, 2000, "each sample is looked at once");
    for (let i = 0; i < 2000; i++) queue.finish(`ca://A${i}`);
    assert.equal(numLooks, 2000);
    const messages = sent();
    assert.deepEqual([messages.length, messages[7]], [2000, [{ "ca://A7": [7] }, {}]]);
});

test("a receiver that is ready again does not wait for the next period", t => {
    const { receiver, add, next, sent } = createQueue(t);
    receiver.ready = false;
    add("ca://A", { value: 1 });
    next();
    receiver.ready = true;
    t.mock.timers.tick(20);
    assert.deepEqual(sent(), [[{ "ca://A": [1] }, {}]]);
});

test("a receiver that is away gets the present samples when it is back", t => {
    const { queue, receiver, add, next, sent } = createQueue(t);
    receiver.ready = false;
    receiver.away = true;
    for (let i = 1; i <= 3; i++) add("ca://A", { value: i });
    next();
    receiver.ready = true;
    receiver.away = false;
    next();
    assert.deepEqual(sent(), [], "it asks for them");
    queue.repeat("ca://A");
    next();
    assert.deepEqual(sent(), [[{ "ca://A": [3] }, { "ca://A": [0] }]]);
});

test("the last samples of a lost PV are sent before the message about it, also to a receiver that is not ready", t => {
    const { queue, receiver, add, next, sent } = createQueue(t);
    receiver.ready = false;
    add("ca://A", { value: 1 });
    add("ca://A", { value: 3 }, true);
    add("ca://B", { value: 2 });
    next();
    queue.finish("ca://A");
    assert.deepEqual(sent(), [[{ "ca://A": [1, 3] }, { "ca://A": [1] }]]);
    receiver.ready = true;
    next();
    assert.deepEqual(sent(), [[{ "ca://B": [2] }, {}]]);
});

test("the missing samples of a PV are reported also if it is lost right after them", t => {
    const { queue, receiver, add, next, sent } = createQueue(t);
    receiver.ready = false;
    for (let i = 1; i <= 3; i++) {
        add("pva://CAM", image(i));
        next();
    }
    receiver.ready = true;
    add("pva://CAM", image(4));
    receiver.getPresentSample = () => undefined;
    queue.finish("pva://CAM");
    assert.deepEqual(sent(), [[{ "pva://CAM": [4] }, { "pva://CAM": [0] }]]);
});

test("the samples that a lost PV could not send are reported before its next one", t => {
    const { queue, receiver, add, next, sent } = createQueue(t);
    // a web page without connection
    receiver.ready = false;
    receiver.away = true;
    add("ca://A", { value: 1 });
    queue.finish("ca://A");
    add("ca://A", { value: 10 });
    next();
    receiver.ready = true;
    receiver.away = false;
    queue.repeat("ca://A");
    next();
    add("ca://A", { value: 11 });
    next();
    assert.deepEqual(sent(), [[{ "ca://A": [10] }, { "ca://A": [0] }], [{ "ca://A": [11] }, {}]]);
    // nothing is missing if they were sent, or if the display was closed meanwhile
    add("ca://A", { value: 12 });
    queue.finish("ca://A");
    add("ca://A", { value: 20 });
    next();
    receiver.ready = false;
    receiver.away = true;
    add("ca://A", { value: 21 });
    queue.finish("ca://A");
    queue.remove("ca://A");
    receiver.ready = true;
    add("ca://A", { value: 30 });
    next();
    assert.deepEqual(sent(), [[{ "ca://A": [12] }, {}], [{ "ca://A": [20] }, {}], [{ "ca://A": [30] }, {}]]);
});

test("a partial update does not follow updates that were dropped", t => {
    const { queue, receiver, next, sent } = createQueue(t);
    const present = { value: 0 };
    receiver.getPresentSample = () => present.isLost ? undefined : { ...present };
    receiver.ready = false;
    for (present.value = 1; present.value <= 60_000; present.value++) queue.add("pva://A", { value: present.value });
    next();
    receiver.ready = true;
    // only the time has changed, then the PV is lost
    present.time = 5;
    queue.add("pva://A", { time: 5 });
    present.isLost = true;
    queue.finish("pva://A");
    assert.deepEqual(sent(), [[{ "pva://A": [present.value] }, { "pva://A": [0] }]]);
});

test("the place of a gap that the server reports is kept", t => {
    const { receiver, add, next, sent } = createQueue(t);
    add("pva://A", { value: 1 });
    add("pva://A", { value: 2 });
    add("pva://A", { value: 9 }, true);
    add("pva://A", { value: 10 });
    next();
    add("pva://A", { value: 20 }, true);
    next();
    assert.deepEqual(sent(), [[{ "pva://A": [1, 2, 9, 10] }, { "pva://A": [2] }], [{ "pva://A": [20] }, { "pva://A": [0] }]]);
    // also if the sample is the only one and does not wait
    receiver.ready = false;
    add("pva://CAM", image(1), true);
    next();
    receiver.ready = true;
    next();
    assert.deepEqual(sent(), [[{ "pva://CAM": [1] }, { "pva://CAM": [0] }]]);
});

test("much less may wait on the line to a browser than on the one to a window of this computer", () => {
    const client = { readyState: WebSocket.OPEN, bufferedAmount: 0 };
    for (const [mode, limit] of [["web", 256 * 1024], ["desktop", 16 * 1024 * 1024]]) {
        const main = { getMainProcessMode: () => mode, getIpcManager: () => ({ getClients: () => ({ "1-1": client }) }) };
        const ipc = new DisplayWindowIpc({ getId: () => "1-1", getWindowAgentsManager: () => ({ getMainProcess: () => main }) });
        for (const [bufferedAmount, isReady] of [[0, true], [limit - 1, true], [limit, false]]) {
            client.bufferedAmount = bufferedAmount;
            assert.equal(ipc.isReadyForSamples(), isReady, `${mode} ${bufferedAmount}`);
            assert.equal(ipc.isReadyForChannelData(), bufferedAmount < 16 * 1024 * 1024, "the logs and tools have their limit as before");
        }
    }
});

test("a browser gets the numbers in a message of their own before the images", async t => {
    const ioc = createIoc({ "ca://A": { value: 1 }, "pva://CAM": { type: "INT64_ARRAY", value: Array(2000).fill(1) } });
    for (const isInBrowser of [true, false]) {
        const w = createDisplay(t, ioc, isInBrowser ? "1-1" : "1-2", { a: ["ca://A", "pva://CAM"] });
        w.agent.isInBrowser = isInBrowser;
        for (const name of ["pva://CAM", "ca://A"]) w.renderer.connectChannel(name, "a");
        await w.flush();
        await w.flush();
        const messages = () => w.replies.splice(0).filter(({ event }) => event === "new-channel-data").map(({ newDbrData }) => Object.keys(newDbrData));
        messages();
        ioc.set("pva://CAM", { value: Array(2000).fill(2) });
        ioc.set("ca://A", { value: 2 });
        await w.flush();
        assert.deepEqual(messages(), isInBrowser ? [["ca://A"], ["pva://CAM"]] : [["pva://CAM", "ca://A"]]);
        assert.equal(w.renderer.getWidgetValue("ca://A"), 2);
        // only one kind stays together
        ioc.set("ca://A", { value: 3 });
        await w.flush();
        assert.deepEqual(messages(), [["ca://A"]]);
    }
});

/** What tcamonitor prints, without the time stamps. */
function watchTerminal(display) {
    const terminal = display.get("Terminal");
    const texts = [];
    terminal.getTerminal().write = text => texts.push(text);
    return { terminal, lines: () => texts.splice(0).filter(text => text.startsWith("ca://A") || text.startsWith("pva://A")).map(text => text.trim().replace(/\d{4}-\d\d-\d\d \S+ +/, "")) };
}

test("tcamonitor prints every value, also those that arrive together", async t => {
    for (const name of ["ca://A", "pva://A"]) {
        const display = await openLiveDisplay(t, { [name]: { value: 0 }, "ca://OTHER": { value: 0 } }, [
            widgetTdl("Terminal", "Terminal"), widgetTdl("TextUpdate", "Text", { channelNames: ["ca://OTHER"], style: { left: 600, top: 5 } }),
        ]);
        const { terminal, lines } = watchTerminal(display);
        terminal._commands.executeLine(`tcamonitor ${name}`);
        await display.settle();
        await display.settle();
        assert.match(lines().join(), /\b0(\.\d+)? /, "the present value");
        for (const value of [1, 2, 3]) {
            display.ioc.set(name, { value });
            display.ioc.set("ca://OTHER", { value });
        }
        await display.settle();
        assert.deepEqual(lines().map(line => Number(line.split(/\s+/)[1])), [1, 2, 3], name);
        // the server or the line was too slow for some
        display.manager.getRoot().getDisplayWindowClient().getIpcManager().handleMessage({ eventName: "new-channel-data", data: {
            newDbrData: { [name]: [{ value: 9 }].map(sample => ({ ...sample, severity: 0, status: 0, secondsSinceEpoch: 5000, nanoSeconds: 0 })) }, incomplete: { [name]: [0] },
        } });
        assert.match(lines()[0], /some values are missing here/);
        terminal._commands.cancel();
    }
});

test("PV Monitor says where values are missing, and of which PV", async t => {
    const display = await openLiveDisplay(t, { "pva://A": { value: 1 }, "pva://B": { value: 20 } }, [
        widgetTdl("PvMonitor", "One", { channelNames: ["pva://A"], style: { left: 5, top: 5 } }),
        widgetTdl("PvMonitor", "Two", { channelNames: ["=[pva://A] + [pva://B]"], style: { left: 5, top: 400 } }),
        widgetTdl("TextUpdate", "Text", { channelNames: ["pva://B"], style: { left: 600, top: 5 } }),
    ]);
    const notes = key => display.get(key).getLog().getLines().map(({ time, contents }) => time === "" ? contents : Number(contents));
    display.ioc.set("pva://A", { value: 2 });
    display.ioc.set("pva://A", { value: 7, overrunType });
    display.ioc.set("pva://A", { value: 8, overrunType: undefined });
    display.ioc.set("pva://B", { value: 21, overrunType });
    await display.settle();
    assert.deepEqual(notes("One"), [1, 2, "Some values are missing here.", 7, 8]);
    assert.deepEqual(notes("Two").filter(line => typeof line === "string"), ["Some values of pva://A are missing here.", "Some values of pva://B are missing here."]);
});

test("Data Viewer has a gap where the server has left out values", async t => {
    const display = await openLiveDisplay(t, { "pva://A": { value: 1 } }, [
        widgetTdl("DataViewer", "Viewer", { channelNames: ["pva://A"], yAxes: [{ ...structuredClone(definitions.defaultDataViewerYAxis), label: "pva://A" }] }),
    ]);
    const hasGap = () => display.get("Viewer").getPlot().yAxes[0].yData.some(Number.isNaN);
    display.ioc.set("pva://A", { value: 2 });
    await display.settle();
    assert.equal(hasGap(), false);
    display.ioc.set("pva://A", { value: 7, overrunType });
    await display.settle();
    assert.equal(hasGap(), true);
});

test("a widget that cannot take the new data does not stop the others", async t => {
    t.mock.method(Log, "error", () => {});
    const display = await openLiveDisplay(t, { "ca://A": { value: 1 }, "ca://B": { value: 1 } }, [
        widgetTdl("Terminal", "Terminal"), widgetTdl("TextUpdate", "Text", { channelNames: ["ca://B"], style: { left: 600, top: 5 } }),
    ]);
    const terminal = display.get("Terminal");
    terminal._commands.executeLine("tcamonitor ca://A");
    await display.settle();
    // xterm refuses more text when 50 MB wait
    terminal.getTerminal().write = () => { throw new Error("write data discarded"); };
    for (const value of [2, 3]) {
        display.ioc.set("ca://A", { value });
        display.ioc.set("ca://B", { value });
    }
    await display.settle();
    assert.equal(display.root.getChannelsManager().getWidgetValue("ca://B"), 3);
    assert.match(display.page.text(display.element("Text")), /3/);
    terminal.getTerminal().write = () => {};
    terminal._commands.cancel();
});

test("older samples do not follow a value that was read, or new state names", async t => {
    const ioc = createIoc({ "ca://A": { value: 0 }, "ca://E": { type: "ENUM", value: 0, labels: ["Off", "On"] } });
    const w = createDisplay(t, ioc, "1-1", { a: ["ca://A", "ca://E"] });
    for (const name of ["ca://A", "ca://E"]) w.renderer.connectChannel(name, "a");
    await w.flush();
    await w.flush();
    // each sample as the page shows it
    const shown = [], receive = w.handlers.get("new-channel-data");
    w.handlers.set("new-channel-data", ({ newDbrData }) => {
        for (const [name, samples] of Object.entries(newDbrData)) {
            for (const sample of samples) {
                receive({ newDbrData: { [name]: [sample] } });
                shown.push(w.renderer.getChannel(name).getValueForDisplay());
            }
        }
    });
    w.agent.client = {};
    w.agent.isBusy = true;
    for (const value of [1, 2, 3]) ioc.set("ca://A", { value });
    await w.flush();
    assert.deepEqual(shown, []);
    await w.renderer.readChannel("ca://A", "x");
    assert.deepEqual(shown.splice(0).map(Number), [1, 2, 3], "before the answer");
    assert.equal(w.renderer.getWidgetValue("ca://A"), 3);

    ioc.set("ca://E", { value: 1 });
    await w.flush();
    assert.deepEqual(shown, []);
    const { event, channelName, ioId, ...meta } = w.replies.findLast(reply => reply.event === "ca-get-meta-result" && reply.channelName === "ca://E");
    const strings = [...["Closed", "Moving", "Open"], ...Array(13).fill("")];
    w.server.bindings.get("ca://E").listener.onMetadata({ ...meta, newDbrGrData: { ...meta.newDbrGrData, strings, number_of_string_used: 3, value: 1 } });
    ioc.set("ca://E", { value: 2 });
    w.agent.isBusy = false;
    await w.flush();
    assert.deepEqual(shown, ["On", "Open"]);
});

test("a change of the time stamp alone is no missing value", async t => {
    const ioc = createIoc({ "pva://A": { value: 1 } });
    const w = createDisplay(t, ioc, "1-1", { a: ["pva://A"] });
    w.renderer.connectChannel("pva://A", "a");
    await w.flush();
    await w.flush();
    ioc.set("pva://A", { value: 2, overrunType: { fields: { timeStamp: { fields: {} } } } });
    await w.flush();
    assert.deepEqual(w.missing, []);
    ioc.set("pva://A", { value: 3, overrunType });
    await w.flush();
    assert.deepEqual(w.missing.map(({ name, value }) => [name, value]), [["pva://A", 2]]);
});

test("a script is told that values are missing, and the log once for each PV", async t => {
    const warn = t.mock.method(Log, "warn", () => {});
    const ioc = createIoc({ "ca://A": { value: 0 }, "pva://WF": { type: "DOUBLE_ARRAY", value: Array(60_000).fill(0) } });
    const monitors = new ScriptMonitors({ getId: () => "1-1", getWindowAgentsManager: () => ({ getMainProcess: () => ioc.main }) });
    t.after(() => monitors.removeAll());
    const messages = [];
    const client = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: text => messages.push(JSON.parse(text).dbrDataObj) };
    await monitors.monitor(client, "ca://A", "A");
    await monitors.monitor(client, "pva://WF", "pva://WF");
    const { queue } = monitors.connections.get(client);
    const received = () => {
        queue.flush();
        return messages.splice(0).map(data => { const [[name, { value, incomplete }]] = Object.entries(data); return [name, [value].flat()[0], incomplete]; });
    };
    received();
    for (let round = 1; round <= 2; round++) {
        client.bufferedAmount = 32 * 1024 * 1024;
        for (let value = 1; value <= 3; value++) {
            ioc.set("ca://A", { value });
            ioc.set("pva://WF", { value: Array(60_000).fill(value) });
            assert.deepEqual(received(), []);
        }
        client.bufferedAmount = 0;
        assert.deepEqual(received(), [["A", 1, undefined], ["A", 2, undefined], ["A", 3, undefined], ["pva://WF", 3, true]]);
        assert.deepEqual(received(), []);
    }
    const lines = warn.mock.calls.map(({ arguments: words }) => words.join(" ")).filter(line => /missing in a script/.test(line));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /pva:\/\/WF/);
});

test("a script is told at which value some are missing, and gets the numbers before a very large image", async t => {
    t.mock.method(Log, "warn", () => {});
    const ioc = createIoc({ "pva://CAM": { type: "DOUBLE_ARRAY", value: Array(2000).fill(0) }, "pva://A": { value: 0 } });
    const monitors = new ScriptMonitors({ getId: () => "1-1", getWindowAgentsManager: () => ({ getMainProcess: () => ioc.main }) });
    t.after(() => monitors.removeAll());
    const messages = [];
    // the image fills the connection
    const client = { readyState: WebSocket.OPEN, bufferedAmount: 0, send(text) {
        const [[name, { value, incomplete }]] = Object.entries(JSON.parse(text).dbrDataObj);
        messages.push([name, [value].flat()[0], incomplete]);
        if (name === "pva://CAM") this.bufferedAmount = 32 * 1024 * 1024;
    } };
    for (const name of ["pva://CAM", "pva://A"]) await monitors.monitor(client, name, name);
    const { queue } = monitors.connections.get(client);
    const received = () => {
        client.bufferedAmount = 0;
        queue.flush();
        return messages.splice(0);
    };
    received();
    for (let value = 1; value <= 3; value++) {
        ioc.set("pva://CAM", { value: Array(2000).fill(value) });
        ioc.set("pva://A", { value });
        assert.deepEqual(received(), [["pva://A", value, undefined], ["pva://CAM", value, undefined]]);
    }
    for (const [value, type] of [[4], [8, overrunType], [9]]) ioc.set("pva://A", { value, overrunType: type });
    assert.deepEqual(received(), [["pva://A", 4, undefined], ["pva://A", 8, true], ["pva://A", 9, undefined]]);
});

test("a script that was busy while the IOC restarted is told about the missing values", async t => {
    t.mock.method(Log, "warn", () => {});
    const ioc = createIoc({ "ca://A": { value: 1 } });
    const monitors = new ScriptMonitors({ getId: () => "1-1", getWindowAgentsManager: () => ({ getMainProcess: () => ioc.main }) });
    t.after(() => monitors.removeAll());
    const messages = [];
    const client = { readyState: WebSocket.OPEN, bufferedAmount: 0, send(text) {
        const { A } = JSON.parse(text).dbrDataObj;
        messages.push([A.value, A.incomplete]);
    } };
    await monitors.monitor(client, "ca://A", "A");
    const { queue, monitors: bound } = monitors.connections.get(client);
    queue.flush();
    assert.deepEqual(messages.splice(0), [[1, undefined]]);
    client.bufferedAmount = 32 * 1024 * 1024;
    ioc.set("ca://A", { value: 2 });
    queue.flush();
    bound.get("ca://A").listener.onDisconnect();
    ioc.set("ca://A", { value: 10 });
    client.bufferedAmount = 0;
    queue.flush();
    assert.deepEqual(messages, [[10, true]]);
});
