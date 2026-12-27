const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { network } = require("./support/network.cjs");
const { createIoc } = require("./support/ioc.cjs");
const { createDisplay } = require("./support/display.cjs");
const { Channel_ACCESS_RIGHTS, ChannelSeverity } = require("../dist/common/Epics");
const { ChannelConnector } = require("../dist/rendererProcess/channel/ChannelConnector");
const { ReadWriteIos } = require("../dist/rendererProcess/channel/ReadWriteIos");
const { registerChannelUpdates } = require("../dist/rendererProcess/channel/ChannelUpdates");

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
        assert.deepEqual(names.map(name => c.getWidgetValue(name) !== undefined), [true, true, true]);
        ioc.writes.length = 0;
        for (const [name, input] of [["ca://PV", "3.75"], ["pva://PV", "3.75"], ["ca://STATE", 1]]) {
            assert.equal(await c.put(name, input), false, name);
            assert.match(c.findInputProblem(name, input), /being read again/);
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
        handlePvaGetResult() {}, isConnected: () => true, needsMetadata: () => false, getValuePvRequest: () => "value", getPvaFieldData: (_, data) => data,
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
