const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: nextTurn } = require("node:timers/promises");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { network } = require("./support/network.cjs");
const { createIoc } = require("./support/ioc.cjs");
const { createDisplay } = require("./support/display.cjs");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { Channel_ACCESS_RIGHTS, ChannelSeverity } = require("../dist/common/Epics");
const { Log } = require("../dist/common/Log");
const { ChannelConnector } = require("../dist/rendererProcess/channel/ChannelConnector");
const { ReadWriteIos } = require("../dist/rendererProcess/channel/ReadWriteIos");
const { registerChannelUpdates } = require("../dist/rendererProcess/channel/ChannelUpdates");
const { WaitingSamples } = require("../dist/rendererProcess/channel/WaitingSamples");

const count = (w, event) => w.requests.filter(request => request.event === event).length;

/** Let the promises of the renderer and of the main process run, without a real wait. */
const settle = async w => {
    for (let i = 0; i < 5; i++) await w.flush();
};

test("a CA channel reads its metadata once after the IOC is back, with a newer sample in place", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    const pv = c.connectChannel("PV", "a");
    c.connectChannel("STATE", "b");
    await w.flush();
    const { dbr, monitors, destroySoftCallback } = n.connections.get("ca://PV");
    const state = n.connections.get("ca://STATE");
    destroySoftCallback();
    state.destroySoftCallback();
    await w.flush();
    assert.equal(count(w, "ca-get-meta"), 2, "nothing is read while the IOC is away");
    assert.equal(pv.getSeverityStr(), "INVALID");

    // the IOC comes back with another database
    Object.assign(dbr, { units: "mV", precision: 4, upper_display_limit: 99, value: 6 });
    Object.assign(state.dbr, { strings: ["Shut", "Closed", ...Array(14).fill("")], value: 0 });
    // the monitor delivers samples without metadata
    const sample = ({ value, severity = 0 }) => ({ value, severity, status: 0, secondsSinceEpoch: 10, nanoSeconds: 0 });
    const send = (key, channel) => w.handlers.get("new-channel-data")({ newDbrData: { [key]: [sample(channel.dbr)] } });
    send("ca://STATE", state);
    send("ca://PV", { dbr });
    send("ca://PV", { dbr });
    assert.equal(count(w, "ca-get-meta"), 4, "one request for each channel");
    assert.equal(await c.put("STATE", "Closed"), false, "the old label may belong to another state");
    // a newer sample overtakes the reply
    w.handlers.get("new-channel-data")({ newDbrData: { "ca://PV": [sample({ value: 7 })] } });
    await settle(w);
    assert.equal(c.getUnit("PV"), "mV");
    assert.equal(c.getPrecision("PV"), 4);
    assert.equal(pv.getUpperDisplayLimit(), 99);
    assert.equal(c.getWidgetValue("PV"), 7);
    assert.equal(c.getWidgetValue("STATE"), "Shut");
    assert.equal(count(w, "ca-get-meta"), 4);
    assert.equal(count(w, "ca-monitor"), 2, "the monitors are still there");
    assert.equal(await c.put("STATE", "Closed"), true);
    assert.deepEqual(n.writes.map(write => write.value), [1]);
    assert.equal(monitors.size, 1);
});

test("a PVA channel reads its type again and drops the fields of the old structure", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    c.connectChannel("pva://PV", "a");
    await w.flush();
    assert.equal(c.getWidgetSeverity("pva://PV"), ChannelSeverity.MAJOR);
    const pva = n.connections.get("pva://PV");
    pva.destroySoftCallback();
    pva.fetchPvaType = async () => ({ fields: { value: { typeIndex: "0x22" } } });
    await w.flush();
    w.handlers.get("new-channel-data")({ newDbrData: { "pva://PV": [{ value: 3 }] } });
    await settle(w);
    assert.equal(count(w, "pva-get-meta"), 2);
    assert.deepEqual(c.getPvaData("pva://PV"), { value: 3 });
    assert.equal(c.getUnit("pva://PV"), "");
    assert.equal(c.getWidgetSeverity("pva://PV"), ChannelSeverity.NO_ALARM);
    assert.equal(await c.put("pva://PV", "4.7"), true);
    assert.deepEqual(n.writes.map(write => write.value), [4]);
});

test("while the server or the page comes back, nothing is written with the old type or the old states", async t => {
    const ioc = createIoc({
        "ca://PV": { type: "LONG", value: 5, units: "mm" }, "pva://PV": { type: "LONG", value: 5 }, "ca://STATE": { type: "ENUM", value: 0, labels: ["Closed", "Open"] },
    });
    const w = createDisplay(t, ioc);
    const c = w.renderer;
    const names = ["ca://PV", "pva://PV", "ca://STATE"];
    for (const name of names) c.connectChannel(name, "a");
    await settle(w);
    const pages = [
        () => { for (const name of names) ioc.disconnect(name); },
        () => { w.agent.isConnected = false; },
    ];
    const [types, labels] = [["DOUBLE", "LONG"], [["Open", "Closed"], ["Closed", "Open"]]];
    for (const [index, goAway] of pages.entries()) {
        goAway();
        // the new values arrive, the metadata is still on its way
        const held = [];
        const send = c.getIpc().sendFromRendererProcess;
        const ipc = c.getIpc;
        c.getIpc = () => ({ sendFromRendererProcess: (event, data) => event.endsWith("get-meta") ? held.push([event, data]) : send(event, data) });
        for (const name of names.slice(0, 2)) ioc.reconnect(name, { type: types[index], value: 2.5 });
        ioc.reconnect("ca://STATE", { labels: labels[index] });
        if (!w.agent.isConnected) {
            w.agent.isConnected = true;
            c.handleIpcReconnected();
            w.server.resendAfterReconnect();
        }
        await settle(w);
        assert.deepEqual(names.map(name => c.getWidgetSeverity(name)), Array(3).fill(ChannelSeverity.NOT_CONNECTED), "the new values wait for it");
        ioc.writes.length = 0;
        for (const [name, input] of [["ca://PV", "3.75"], ["pva://PV", "3.75"], ["ca://STATE", 1]]) {
            assert.equal(await c.put(name, input), false, name);
        }
        assert.deepEqual(ioc.writes, []);
        c.getIpc = ipc;
        assert.equal(held.length, 3);
        for (const [event, data] of held) send(event, data);
        await settle(w);
        for (const [name, input] of [["ca://PV", "3.75"], ["pva://PV", "3.75"], ["ca://STATE", "Open"]]) assert.equal(await c.put(name, input), true, name);
        assert.deepEqual(ioc.writes.map(write => write.at(-1)), index === 0 ? [3.75, 3.75, 0] : [3, 3, 1]);
    }
});

test("a state that was chosen before the page knows that the PV is lost, or has other states, is not written", async t => {
    t.mock.method(Log, "warn", () => {});
    for (const name of ["ca://STATE", "pva://STATE"]) {
        for (const [labels, isLost, expected] of [
            [["Open", "Closed"], true, []], [["Open", "Closed"], false, []],
            // only the name of another state is new, or there is one more
            [["Shut", "Open"], false, [1]], [["Closed", "Open", "Fault"], false, [1]],
        ]) {
            t.mock.timers.reset();
            t.mock.timers.enable({ apis: ["setTimeout"] });
            const ioc = createIoc({ [name]: { type: "ENUM", labels: ["Closed", "Open"] } });
            const w = createDisplay(t, ioc), c = w.renderer;
            c.connectChannel(name, "a");
            await settle(w);
            // the subscription for the names of the states of a CA PV begins one second later
            t.mock.timers.tick(1000);
            await settle(w);
            // the message with the write is on its way while the PV changes
            const { getIpc } = c, { sendFromRendererProcess: send } = getIpc();
            let deliver;
            c.getIpc = () => ({ sendFromRendererProcess: (event, data) => { deliver = () => send(event, data); } });
            const writing = c.put(name, "Open");
            c.getIpc = getIpc;
            if (isLost) ioc.disconnect(name);
            else ioc.set(name, { labels });
            deliver();
            // it is back within the second that a write may take
            if (isLost) ioc.reconnect(name, { labels });
            await settle(w);
            assert.equal(await writing, expected.length > 0, `${name}, ${labels}, lost: ${isLost}`);
            assert.deepEqual(ioc.writes.splice(0).map(write => write.at(-1)), expected, `${name}, ${labels}, lost: ${isLost}`);
            assert.equal(await c.put(name, "Open"), true, name);
            assert.deepEqual(ioc.writes.map(write => write.at(-1)), [labels.indexOf("Open")], name);
        }
    }
});

test("a state that was chosen before the page knows that the PV was away is not written when it is back with other states", async t => {
    t.mock.method(Log, "warn", () => {});
    for (const name of ["ca://STATE", "pva://STATE"]) {
        const ioc = createIoc({ [name]: { type: "ENUM", labels: ["Closed", "Open"] } });
        const w = createDisplay(t, ioc), c = w.renderer;
        c.connectChannel(name, "a");
        await settle(w);
        const { getIpc } = c, { sendFromRendererProcess: send } = getIpc();
        let deliver;
        c.getIpc = () => ({ sendFromRendererProcess: (event, data) => { deliver = () => send(event, data); } });
        const writing = c.put(name, "Open");
        c.getIpc = getIpc;
        ioc.disconnect(name);
        ioc.reconnect(name, { labels: ["Open", "Closed"] });
        deliver();
        await settle(w);
        assert.deepEqual([await writing, ioc.writes], [false, []], name);
    }
});

/** The page gets no metadata until the returned function is called, as on a slow network. If the PV is lost before that, the request fails. */
function holdMetadata({ ipc }) {
    const handle = ipc.handleMessage, held = [];
    ipc.handleMessage = message => message.eventName.endsWith("-get-meta-result") ? void held.push(message) : handle(message);
    return (isLost = false) => {
        ipc.handleMessage = handle;
        for (const { eventName, data } of held.splice(0)) {
            handle(isLost ? { eventName: "channel-io-result", data: { channelName: data.channelName, ioId: data.ioId, success: false } } : { eventName, data });
        }
    };
}

const at = (type, channelName, top, text) => widgetTdl(type, type, { style: { left: 20, top }, channelNames: channelName ? [channelName] : [], text });

test("the values of a restarted IOC wait for its state names and units, and do not look connected until then", async t => {
    const pvs = { "ca://VALVE": { type: "ENUM", value: 1, labels: ["OFF", "ON"] }, "pva://LOAD": { value: 5, units: "mA" } };
    const display = await openLiveDisplay(t, pvs, [at("TextUpdate", "ca://VALVE", 30), at("Meter", "pva://LOAD", 200)]);
    const { ioc, channels, settle } = display;
    const shown = () => Object.keys(pvs).map(name => [channels.getWidgetValue(name), channels.getUnit(name), channels.getWidgetSeverity(name)]);
    const { NO_ALARM, NOT_CONNECTED } = ChannelSeverity;
    assert.deepEqual(shown(), [["ON", "", NO_ALARM], [5, "mA", NO_ALARM]]);
    for (const name of Object.keys(pvs)) ioc.disconnect(name);
    await settle();
    const release = holdMetadata(display);
    ioc.reconnect("ca://VALVE", { value: 1, labels: ["ON", "OFF"] });
    ioc.reconnect("pva://LOAD", { value: 75, units: "A" });
    await settle();
    // the command tcaget gets the present numbers, but this does not connect the widgets
    assert.deepEqual(await Promise.all([...Object.keys(pvs).map(name => channels.readChannel(name, "terminal")), settle()]), [1, 75, undefined]);
    assert.deepEqual(shown().map(([value, , severity]) => [value, severity]), Array(2).fill([undefined, NOT_CONNECTED]));
    assert.match(display.text("TextUpdate"), /VALVE/);
    release();
    await settle();
    assert.deepEqual(shown(), [["OFF", "", NO_ALARM], [75, "A", NO_ALARM]]);
    assert.match(display.text("TextUpdate"), /OFF/);
});

test("a program does not take a state for the one that had its number before the IOC was restarted", async t => {
    const seqContent = `connect("ca://GATE");
        ss a {
            state wait { when (value_of("ca://GATE") === "SHUT") { caput("ca://REQUEST", 1); } state done }
            state done { }
        }`;
    const pvs = { "ca://GATE": { type: "ENUM", value: 0, labels: ["OPEN", "SHUT"] }, "ca://REQUEST": { value: 0 } };
    const { ioc, get, settle, writes } = await openLiveDisplay(t, pvs, [at("SeqGraph", undefined, 30, { seqContent }), at("TextUpdate", "ca://REQUEST", 200)]);
    void get("SeqGraph").startSeqProgram();
    await settle();
    ioc.disconnect("ca://GATE");
    await settle();
    ioc.reconnect("ca://GATE", { value: 1, labels: ["SHUT", "OPEN"] });
    assert.deepEqual(await writes(), [], "the gate is still open");
    ioc.set("ca://GATE", { value: 0 });
    assert.deepEqual(await writes(), [["ca://REQUEST", 1]]);
});

/** A widget that records the states of a valve, and what it has recorded since the last call. */
const recorders = {
    async PvMonitor(t, pvs) {
        const display = await openLiveDisplay(t, pvs, [at("PvMonitor", "ca://VALVE", 30)]);
        const lines = display.get("PvMonitor").getLog().getLines();
        let count = 0;
        return { ...display, recorded: () => lines.slice(count, count = lines.length).map(({ contents }) => contents) };
    },
    async Terminal(t, pvs) {
        const display = await openLiveDisplay(t, pvs, [at("Terminal", undefined, 30)]);
        const commands = display.get("Terminal")._commands, printed = [];
        commands.write = text => printed.push(text.trim());
        commands.executeLine("tcamonitor ca://VALVE");
        await display.settle();
        return { ...display, recorded: () => printed.splice(0).filter(text => /^ca:\/\/VALVE/.test(text) && !/NOT_CONNECTED/.test(text)).map(text => text.split(/ {2,}/).slice(1).findLast(part => part !== "NO_ALARM")) };
    },
};

for (const [type, openRecorder] of Object.entries(recorders)) {
    test(`${type}: each value of a restarted IOC is recorded once, with its new state name`, async t => {
        const display = await openRecorder(t, { "ca://VALVE": { type: "ENUM", value: 1, labels: ["CLOSED", "OPEN"] } });
        const { ioc, settle, recorded } = display;
        const set = async value => {
            ioc.set("ca://VALVE", { value });
            await settle();
        };
        assert.deepEqual(recorded(), ["OPEN"]);
        ioc.disconnect("ca://VALVE");
        await settle();
        let release = holdMetadata(display);
        ioc.reconnect("ca://VALVE", { value: 1, labels: ["OPEN", "CLOSED"] });
        await settle();
        await set(0);
        assert.deepEqual(recorded(), []);
        release();
        assert.deepEqual(recorded(), ["CLOSED", "OPEN"]);
        await set(1);
        assert.deepEqual(recorded(), ["CLOSED"]);

        // it is lost again before its names are read: nobody knows what the 1 has meant
        ioc.disconnect("ca://VALVE");
        await settle();
        release = holdMetadata(display);
        ioc.reconnect("ca://VALVE", { value: 1, labels: ["SHUT", "MOVING"] });
        await settle();
        ioc.disconnect("ca://VALVE");
        release(true);
        await settle();
        ioc.reconnect("ca://VALVE", { value: 0, labels: ["OPEN", "CLOSED"] });
        await settle();
        const [note, ...values] = recorded();
        assert.match(note, /some values are missing here/i);
        assert.deepEqual(values, ["OPEN"]);
        await set(1);
        assert.deepEqual(recorded(), ["CLOSED"]);
    });

    test(`${type}: it is told that a value is missing, also when the state names come before the next one`, async t => {
        t.mock.timers.enable({ apis: ["setTimeout"] });
        const display = await openRecorder(t, { "ca://VALVE": { type: "ENUM", value: 1, labels: ["CLOSED", "OPEN"] } });
        const { ioc, settle, recorded } = display;
        ioc.disconnect("ca://VALVE");
        await settle();
        const release = holdMetadata(display);
        ioc.reconnect("ca://VALVE", { value: 1, labels: ["SHUT", "MOVING"] });
        await settle();
        ioc.disconnect("ca://VALVE");
        release(true);
        await settle();
        recorded();
        // the names are asked for again while the IOC is still away, so their answer does not wait for the value
        t.mock.timers.tick(1000);
        await settle();
        ioc.reconnect("ca://VALVE", { value: 0, labels: ["OPEN", "CLOSED"] });
        await settle();
        const [note, ...values] = recorded();
        assert.match(note, /some values are missing here/i);
        assert.deepEqual(values, ["OPEN"]);
        ioc.set("ca://VALVE", { value: 1 });
        await settle();
        assert.deepEqual(recorded(), ["CLOSED"], "it is told once");
    });
}

test("the values of a server that does not send its metadata do not fill the memory, and it is told that some are missing", async t => {
    const display = await recorders.PvMonitor(t, { "ca://VALVE": { value: 0 } });
    display.recorded();
    display.ioc.disconnect("ca://VALVE");
    await display.settle();
    const release = holdMetadata(display);
    for (let value = 0; value <= 5000; value++) display.ioc.reconnect("ca://VALVE", { value });
    await display.settle();
    release();
    const [note, ...values] = display.recorded();
    assert.match(note, /values are missing here/);
    assert.ok(values.length < 1000, `${values.length} values`);
    assert.deepEqual(values.map(Number), values.map((_, index) => 5001 - values.length + index), "the last ones");

    // an update has only the changed fields, so nothing of the first one may be forgotten
    const w = createDisplay(t, network());
    w.renderer.connectChannel("pva://PV", "a");
    await settle(w);
    w.handlers.get("channel-disconnected")({ channelName: "pva://PV" });
    const updates = [{ value: [0], display: { units: "m" } }, ...[1, 2, 3].map(value => ({ value: Array(1e5).fill(value) }))];
    for (const update of updates) w.handlers.get("new-channel-data")({ newDbrData: { "pva://PV": [update] } });
    await settle(w);
    assert.deepEqual(w.renderer.getPvaData("pva://PV"), { value: updates.at(-1).value, display: { units: "m" } });
});

const scalar = typeIndex => ({ typeIndex });
const struct = fields => ({ typeIndex: "0x80", name: "S", fields });
const number = struct({ value: scalar("0x43") });
const union = struct({ value: { typeIndex: "0x81", name: "U", fields: { list: scalar("0x4a"), text: scalar("0x60") } } });
const any = struct({ value: scalar("0x82") });
const state = struct({ value: { typeIndex: "0x80", name: "enum_t", fields: { index: scalar("0x22"), choices: scalar("0x68") } } });

// The update of a structure has only the changed fields, a union and an "any" field are always sent as a whole. So the
// updates can only be put together with the type that the server has now.
for (const [name, oldType, newType, updates, expected] of [
    ["a union that is emptied", number, union, [{ value: { index: 0, value: [4, 6] } }, { value: { index: -1 } }], { value: { index: -1 } }],
    ["an any field that is emptied", number, any, [{ value: { type: scalar("0x22"), value: 42 } }, { value: {} }], { value: {} }],
    ["an enum whose number alone changes", union, state, [{ value: { index: 0, choices: ["Stop", "Go"] } }, { value: { index: 1 } }], { value: { index: 1, choices: ["Stop", "Go"] } }],
]) {
    test(`a PVA server that restarts with another structure is understood, also ${name} at once`, async t => {
        for (const batches of [[updates], updates.map(update => [update])]) {
            const w = createDisplay(t, network());
            w.renderer.connectChannel("pva://PV", "a");
            await settle(w);
            const channel = w.renderer.findChannel("pva://PV");
            channel.handlePvaGetMetaResult(oldType, "server");
            w.handlers.get("channel-disconnected")({ channelName: "pva://PV" });
            for (const batch of batches) w.handlers.get("new-channel-data")({ newDbrData: { "pva://PV": batch } });
            w.handlers.get("pva-get-meta-result")({ channelName: "pva://PV", pvaType: newType, serverAddr: "server" });
            assert.deepEqual(channel.getPvaData(), expected, `${batches.length} batches`);
        }
    });
}

test("a PV that was only read once is not written before its type is known", async t => {
    const ioc = createIoc({ "ca://PV": { type: "LONG", value: 5 }, "pva://PV": { type: "LONG", value: 5 } });
    const w = createDisplay(t, ioc);
    for (const name of ["ca://PV", "pva://PV"]) {
        const event = `${name.split(":")[0]}-get-meta-result`, handler = w.handlers.get(event);
        w.handlers.set(event, () => {});
        w.renderer.connectChannel(name, "a");
        await Promise.all([w.renderer.readChannel(name, "terminal"), settle(w)]);
        assert.equal(w.renderer.findChannel(name).isConnected(), true);
        assert.match(w.renderer.findInputProblem(name, "7"), /not known yet/);
        assert.equal(await w.renderer.put(name, "7"), false);
        w.handlers.set(event, handler);
    }
    assert.deepEqual(ioc.writes, []);
});

test("the value after a write is not told if the IOC was restarted before it was read", async t => {
    const ioc = createIoc({ "ca://PV": { value: 5 } });
    const w = createDisplay(t, ioc);
    w.renderer.connectChannel("PV", "a");
    await settle(w);
    const read = w.server.get;
    w.server.get = (...args) => {
        ioc.disconnect("ca://PV");
        ioc.reconnect("ca://PV", { value: 1 });
        return read.apply(w.server, args);
    };
    const [value] = await Promise.all([w.renderer.writeAndReadChannel("PV", "6", "terminal"), settle(w)]);
    assert.equal(value, undefined);
    await settle(w);
    assert.equal(w.renderer.getWidgetValue("PV"), 1);
});

test("a PVA server that restarts with another structure while the page is away leaves nothing of the old one", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    const name = "pva://PV";
    c.connectChannel(name, "a");
    await w.flush();
    const { pva, monitors, destroySoftCallback } = n.connections.get(name);
    w.agent.isConnected = false;
    // the page does not get this message
    const handler = w.handlers.get("channel-disconnected");
    w.handlers.set("channel-disconnected", () => {});
    destroySoftCallback();
    w.handlers.set("channel-disconnected", handler);
    for (const field of Object.keys(pva)) delete pva[field];
    pva.value = 10;
    const type = { fields: { value: { typeIndex: "0x43" } } };
    Object.assign(n.connections.get(name), { fetchPvaType: async () => type, getPvaType: () => type });
    monitors.get("")();
    w.agent.isConnected = true;
    c.handleIpcReconnected();
    w.server.resendAfterReconnect();
    await settle(w);
    assert.deepEqual(c.getPvaData(name), { value: 10 });
    assert.equal(c.getUnit(name), "");
    assert.equal(c.getWidgetSeverity(name), ChannelSeverity.NO_ALARM);
});

test("a PVA channel without its first sample does not look like a good value", async t => {
    const w = createDisplay(t, network());
    const c = w.renderer;
    c.connectChannel("pva://PV", "a");
    await w.flush();
    const channel = c.findChannel("pva://PV");
    channel.handleDisconnected();
    channel.handlePvaGetMetaResult({ fields: { value: { typeIndex: "0x22" } } }, "server");
    assert.equal(c.getWidgetSeverity("pva://PV"), ChannelSeverity.INVALID);
    w.handlers.get("new-channel-data")({ newDbrData: { "pva://PV": [{ value: 3 }] } });
    assert.equal(c.getWidgetSeverity("pva://PV"), ChannelSeverity.NO_ALARM);
});

test("failed metadata reads are repeated with longer pauses until the channel is released", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const connector = new ChannelConnector();
    let success = false, reads = 0, monitors = 0;
    const channel = { getMeta: async () => { reads++; return success; }, monitor: () => monitors++ };
    const after = async seconds => {
        t.mock.timers.tick(seconds * 1000);
        await nextTurn();
        return reads;
    };
    connector.start(channel);
    connector.start(channel);
    assert.equal(await after(0), 1);
    for (const [seconds, expected] of [[0.9, 1], [0.1, 2], [2, 3], [5, 4], [9.9, 4], [0.1, 5], [10, 6]]) {
        assert.equal(await after(seconds), expected);
    }
    success = true;
    assert.equal(await after(10), 7);
    assert.equal(monitors, 1);
    connector.start(channel);
    assert.equal(await after(60), 7, "nothing is left to do");

    // a refresh does not start a second monitor
    success = false;
    connector.refresh(channel, true);
    connector.refresh(channel, true);
    assert.equal(await after(0), 8);
    success = true;
    assert.equal(await after(1), 9);
    assert.equal(monitors, 1);

    // samples do not speed up the attempts, the return of the server does
    success = false;
    connector.refresh(channel, true);
    assert.equal(await after(0), 10);
    connector.refresh(channel, false);
    assert.equal(await after(0), 10);
    connector.refresh(channel, true);
    connector.refresh(channel, true);
    assert.equal(await after(0), 11);
    assert.equal(await after(0.9), 11);
    assert.equal(await after(0.1), 12);

    connector.stop(channel);
    assert.equal(await after(60), 12);
});

test("a reply to a read that was replaced does not start a monitor", async () => {
    const connector = new ChannelConnector();
    const replies = [];
    let monitors = 0;
    const channel = { getMeta: () => new Promise(resolve => replies.push(resolve)), monitor: () => monitors++ };
    connector.start(channel);
    connector.restart();
    assert.equal(replies.length, 2);
    replies[0](true);
    await nextTurn();
    assert.equal(monitors, 0);
    replies[1](true);
    await nextTurn();
    assert.equal(monitors, 1);
});

test("after the window lost its connection every pending request ends and every channel is asked for again", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    c.connectChannel("PV", "a");
    c.connectChannel("pva://PV", "a");
    c.connectChannel("loc://X = 3", "a");
    await settle(w);

    // the socket is down, all messages are lost
    const ipc = c.getIpc();
    c.getIpc = () => ({ sendFromRendererProcess() {} });
    c.connectChannel("LATE", "a");
    const read = c.readChannel("ONCE", "terminal", 60);
    const write = c.put("PV", 9);
    c.getIpc = () => ipc;
    c.handleIpcReconnected();
    assert.equal(await read, undefined);
    assert.equal(await write, false);
    await settle(w);
    assert.equal(c.getWidgetValue("LATE"), 5);
    assert.equal(count(w, "ca-monitor"), 3, "PV twice, LATE once, ONCE never");
    assert.equal(count(w, "pva-monitor"), 2);
    assert.equal(count(w, "local-channel-monitor"), 2);
    assert.equal(c.getWidgetValue("loc://X"), 3);
    assert.deepEqual(n.writes, []);
    assert.equal(c.getChannels().size, 4);
    assert.deepEqual(ReadWriteIos.getInstance().registry, {});
});

test("a PV that is away is waited for only once, however often the window loses its connection", async t => {
    const ioc = createIoc({ "ca://AWAY": { online: false, value: 7 }, "pva://AWAY": { online: false, value: 8 } });
    const w = createDisplay(t, ioc);
    const c = w.renderer;
    c.connectChannel("AWAY", "a");
    c.connectChannel("pva://AWAY", "a");
    for (let i = 0; i < 5; i++) {
        await settle(w);
        w.server.resendAfterReconnect();
        c.handleIpcReconnected();
    }
    await settle(w);
    w.replies.length = 0;
    ioc.reconnect("ca://AWAY");
    ioc.reconnect("pva://AWAY");
    await settle(w);
    assert.equal(c.getWidgetValue("AWAY"), 7);
    assert.equal(c.getWidgetValue("pva://AWAY"), 8);
    // each request that waited in the main process gets its answer
    assert.deepEqual(w.replies.map(({ event }) => event).filter(event => event.includes("meta")).sort(), ["ca-get-meta-result", "pva-get-meta-result"]);
});

test("a widget that waits for a PV itself, as Probe does, does not end the request of the display", async t => {
    const ioc = createIoc({ "ca://AWAY": { online: false, value: 7 } });
    const w = createDisplay(t, ioc);
    const pv = w.renderer.connectChannel("AWAY", "a");
    const answers = [];
    void pv.getMeta().then(answer => answers.push(answer));
    await settle(w);
    assert.deepEqual(answers, []);
    ioc.reconnect("ca://AWAY");
    await settle(w);
    assert.deepEqual(answers, [true]);
    assert.equal(w.renderer.getWidgetValue("AWAY"), 7);
    assert.equal(count(w, "ca-get-meta"), 2, "nobody had to ask again");
});

test("a changed access right reaches the channel and redraws its widgets", async t => {
    const n = network();
    const w = createDisplay(t, n, "1-1", { a: ["PV"] });
    const c = w.renderer;
    c.connectChannel("PV", "a");
    await settle(w);
    w.redraws.length = 0;
    w.handlers.get("channel-access-right")({ channelName: "ca://PV", accessRight: Channel_ACCESS_RIGHTS.READ_ONLY });
    assert.equal(c.getAccessRight("PV"), Channel_ACCESS_RIGHTS.READ_ONLY);
    assert.deepEqual(w.redraws, ["a"]);
});

test("a widget that fails and a hidden widget do not disturb the others", () => {
    const handlers = new Map(), marked = [], mapped = [], frames = [];
    const channel = { getWidgetKeys: () => ["bad", "hidden", "good"] };
    Object.setPrototypeOf(channel, require("../dist/rendererProcess/channel/PvaChannel").PvaChannel.prototype);
    Object.assign(channel, {
        handlePvaGetResult() {}, isConnected: () => true, needsMetadata: () => false, hasOldMetadata: () => false, getValuePvRequest: () => "value", getPvaFieldData: (_, data) => data,
        waitingSamples: new WaitingSamples(),
    });
    let flushes = 0;
    const manager = {
        getChannel: () => channel,
        handleNewValue() {},
        getRoot: () => ({
            getWidgetsManager: () => ({
                getBaseWidget: key => ({ isHidden: () => key === "hidden", isChangedByNewData: () => true }),
                markForRedraw: key => marked.push(key),
            }),
            flushWidgets: () => flushes++,
        }),
    };
    registerChannelUpdates((name, callback) => handlers.set(name, callback), () => manager, () => {}, () => {}, key => {
        mapped.push(key);
        if (key === "bad") throw new RangeError("Maximum call stack size exceeded");
    }, callback => frames.push(callback));
    handlers.get("new-channel-data")({ newDbrData: { "pva://PV": [{ value: 1 }] } });
    for (const frame of frames) frame();
    assert.deepEqual(mapped, ["bad", "hidden", "good"]);
    assert.deepEqual(marked, ["bad", "good"]);
    assert.equal(flushes, 1);
});

test("PVA values that are not plain numbers reach the widgets in a usable form", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    c.connectChannel("pva://PV", "a");
    await w.flush();
    const show = value => {
        w.handlers.get("new-channel-data")({ newDbrData: { "pva://PV": [{ value }] } });
        return c.getWidgetValue("pva://PV");
    };
    assert.deepEqual(show(NaN), NaN);
    assert.deepEqual(show([1, Infinity, NaN]), [1, Infinity, NaN]);
    assert.equal(show(true), 1);
    assert.deepEqual(show([true, false]), [1, 0]);
    assert.deepEqual(show([1, "9007199254740993"]), ["1", "9007199254740993"]);
    assert.deepEqual(show([]), []);
    assert.equal(show({ a: 1 }), '{"a":1}');
});
