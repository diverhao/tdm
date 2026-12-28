// How the samples of a PV get from its subscription to several windows and scripts.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { network } = require("./support/network.cjs");
const { createDisplay } = require("./support/display.cjs");
const { ChannelSeverity } = require("../dist/common/Epics");
const { ChannelMonitor_STATES } = require("epics-tca");

const key = "pva://PV";
const samplesOf = (window, name) => window.replies.filter(reply => reply.event === "new-channel-data")
    .flatMap(({ newDbrData }) => newDbrData[name] ?? []);

/** A monitor of a PVA server: the first update has all fields, the next ones only those that have changed. */
async function updateByFields(n) {
    const channel = await n.context.createChannel("PV", "pva");
    n.context.createChannel = async () => channel;
    let publish;
    channel.createMonitorPva = async (_, path, callback) => {
        publish = data => callback({ getPvaData: () => data, getPvaType: channel.getPvaType, getOverrunType: () => undefined });
        publish(structuredClone(channel.pva));
        return { getState: () => ChannelMonitor_STATES.SUBSCRIBED, destroyHard() {} };
    };
    return { channel, publish: data => publish(data) };
}

test("a window that joins a PVA subscription gets all fields, also those that have not changed for a long time", async t => {
    const n = network();
    const { channel, publish } = await updateByFields(n);
    // a read takes long, and the PV changes all the time
    channel.getPva = () => assert.fail("a second read of the PV is not necessary");
    const first = createDisplay(t, n, "1-1"), second = createDisplay(t, n, "1-2"), third = createDisplay(t, n, "1-3");
    first.renderer.connectChannel(key, "a");
    await first.flush();
    publish({ value: 9 });
    publish({ alarm: { severity: 1 } });
    second.renderer.connectChannel(key, "b");
    await second.flush();
    publish({ value: 10 });
    await Promise.all([first.flush(), second.flush()]);
    for (const { renderer } of [first, second]) {
        assert.equal(renderer.getWidgetValue(key), 10);
        assert.equal(renderer.getUnit(key), "m");
        assert.equal(renderer.getWidgetSeverity(key), ChannelSeverity.MINOR);
    }

    // the PV comes back with another structure, nothing of the old one is left
    channel.destroySoftCallback();
    publish({ value: 1 });
    third.renderer.connectChannel(key, "c");
    await third.flush();
    assert.deepEqual(samplesOf(third, key), [{ value: 1 }]);
});

test("a widget and the script of the same window get the present value, whoever comes first", async t => {
    const n = network();
    const messages = [];
    const script = { readyState: 1, bufferedAmount: 0, send: text => messages.push(JSON.parse(text).dbrDataObj) };
    for (const name of ["pva://PV", "ca://PV", "glb://PV"]) {
        const value = { "pva://PV": 8, "ca://PV": 5, "glb://PV": 0 }[name];
        for (const scriptIsFirst of [true, false]) {
            const w = createDisplay(t, n);
            messages.length = 0;
            const connect = [() => w.server.getScriptMonitors().monitor(script, name, name), () => w.renderer.connectChannel(name, "a")];
            for (const action of scriptIsFirst ? connect : connect.reverse()) {
                await action();
                await w.flush();
            }
            await new Promise(resolve => setTimeout(resolve, 105));
            assert.equal(w.renderer.getWidgetValue(name), value, name);
            assert.deepEqual(messages.map(message => message[name].value), [value], name);
            assert.equal(messages[0][name].channelName, name);
            w.renderer.destroyAllChannels();
            assert.equal(n.agents.getChannelAgents().size, 1, "the script keeps its own subscription");
            w.server.handleWindowClosed();
            assert.equal(n.agents.getChannelAgents().size, 0);
        }
    }
});

test("each script connection has its own PVs and gets plain JSON", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const monitors = w.server.getScriptMonitors();
    const createScript = () => {
        const script = { readyState: 1, bufferedAmount: 0, messages: [], send: text => script.messages.push(...Object.entries(JSON.parse(text).dbrDataObj)) };
        script.values = () => script.messages.splice(0).map(([name, { value }]) => [name, value]);
        return script;
    };
    const [one, two] = [createScript(), createScript()];
    await monitors.monitor(one, "ca://PV", "PV");
    await monitors.monitor(one, "ca://PV", "ca://PV");
    await monitors.monitor(two, "ca://PV", "PV");
    await monitors.monitor(two, "ca://OTHER", "OTHER");
    const { dbr, monitors: subscriptions } = n.connections.get("ca://PV");
    const publish = value => { dbr.value = value; subscriptions.get("")(); };
    publish(NaN);
    publish([1, -Infinity]);
    publish(7);
    await new Promise(resolve => setTimeout(resolve, 105));
    assert.deepEqual(one.values(), [5, null, [1, null], 7].map(value => ["PV", value]).concat([5, null, [1, null], 7].map(value => ["ca://PV", value])));
    assert.deepEqual(two.values(), [...[5, null, [1, null], 7].map(value => ["PV", value]), ["OTHER", 5]]);

    monitors.remove(two);
    assert.deepEqual([...n.agents.getChannelAgents().keys()], ["ca://PV"]);
    assert.equal(monitors.connections.size, 1);
    monitors.removeAll();
    assert.equal(monitors.connections.size, 0);
    assert.equal(n.connections.size, 0);
});

test("a script gets each PVA sample with all fields, also when only one of them has changed", async t => {
    const n = network();
    const { publish } = await updateByFields(n);
    const w = createDisplay(t, n);
    const samples = [];
    const script = { readyState: 1, bufferedAmount: 0, send: text => samples.push(JSON.parse(text).dbrDataObj[key]) };
    const monitors = w.server.getScriptMonitors();
    await monitors.monitor(script, key, key);
    publish({ alarm: { severity: 1 } });
    publish({ value: 9 });
    await new Promise(resolve => setTimeout(resolve, 105));
    assert.deepEqual(samples.map(({ value, alarm, display }) => [value, alarm.severity, display.units]), [[8, 2, "m"], [8, 1, "m"], [9, 1, "m"]]);

    // the connection is full after the first large sample, then the others wait for the next time
    samples.length = 0;
    script.send = text => { samples.push(JSON.parse(text).dbrDataObj); script.bufferedAmount = 2 ** 24; };
    await monitors.monitor(script, "ca://PV", "PV");
    await monitors.monitor(script, "ca://OTHER", "OTHER");
    publish({ value: 10 });
    await new Promise(resolve => setTimeout(resolve, 105));
    assert.equal(samples.length, 1);
    script.send = text => samples.push(JSON.parse(text).dbrDataObj);
    script.bufferedAmount = 0;
    await new Promise(resolve => setTimeout(resolve, 105));
    assert.deepEqual(samples.flatMap(Object.keys).sort(), ["OTHER", "PV", key]);
    monitors.removeAll();
});

test("a script gets the answer to its read although the display releases the PV", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const monitors = w.server.getScriptMonitors();
    const script = { readyState: 1, bufferedAmount: 0, send() {} };
    w.renderer.connectChannel("PV", "a");
    await w.flush();
    const read = monitors.get(script, "ca://PV", 1);
    w.server.removeChannel("ca://PV");
    assert.equal((await read).value, 5);
    assert.equal(n.connections.size, 0);

    // the script ends while its read still waits for the PV
    n.context.createChannel = () => new Promise(() => {});
    const waiting = monitors.get(script, "ca://AWAY", 3600);
    monitors.remove(script);
    assert.equal(await waiting, undefined);
    assert.equal(n.agents.getChannelAgents().size, 0);
});

test("a window that is not connected gets only the present value of each PV when it is connected again", async t => {
    const n = network();
    const { channel, publish } = await updateByFields(n);
    const w = createDisplay(t, n);
    const names = [key, "loc://X"];
    for (const name of names) w.renderer.connectChannel(name, "a");
    await w.flush();
    w.replies.length = 0;
    w.agent.isConnected = false;
    for (let value = 100; value < 200; value++) {
        publish({ value });
        assert.ok(await w.server.put("loc://X", value));
        if (value % 10 === 0) w.server.flushNewChannelData();
    }
    assert.deepEqual(w.replies, []);
    w.agent.isConnected = true;
    w.server.flushNewChannelData();
    assert.deepEqual(names.map(name => samplesOf(w, name).length), [1, 1]);
    assert.equal(samplesOf(w, key)[0].value, 199);
    assert.equal(samplesOf(w, key)[0].display.units, "m", "a PVA update alone would be incomplete");
    await w.flush();
    assert.deepEqual(names.map(name => w.renderer.getWidgetValue(name)), [199, 199]);
    assert.equal(channel.pva.value, 8);
});

test("a window that could not receive all samples of a PV is told so", async t => {
    const n = network();
    const w = createDisplay(t, n);
    for (const name of ["ca://PV", "ca://OTHER"]) w.renderer.connectChannel(name, "a");
    await w.flush();
    const { dbr, monitors } = n.connections.get("ca://PV"), other = n.connections.get("ca://OTHER");
    const send = value => {
        dbr.value = value;
        monitors.get("")();
    };
    const batches = () => w.replies.splice(0).filter(({ event }) => event === "new-channel-data")
        .map(({ newDbrData, incomplete }) => [Object.entries(newDbrData).map(([name, samples]) => [name, samples.map(({ value }) => value)]), incomplete]);
    send(1);
    w.server.flushNewChannelData();
    batches();
    w.agent.isConnected = false;
    send(1000);
    w.server.flushNewChannelData();
    send(1);
    other.dbr.value = 3;
    other.monitors.get("")();
    w.server.flushNewChannelData();
    w.agent.isConnected = true;
    w.server.flushNewChannelData();
    assert.deepEqual(batches(), [[[["ca://PV", [1]], ["ca://OTHER", [3]]], { "ca://PV": [0] }]], "the other PV had only this sample");
    send(2);
    w.server.flushNewChannelData();
    assert.deepEqual(batches(), [[[["ca://PV", [2]]], undefined]]);
});

test("after the window lost its connection it is told the present state of every PV", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const names = ["ca://PV", "pva://PV", "loc://X", "ca://GONE"];
    for (const name of names) w.renderer.connectChannel(name, "a");
    await w.flush();
    w.replies.length = 0;
    n.connections.get("ca://GONE").destroySoftCallback();
    // all this has not reached the window
    w.replies.length = 0;
    w.server.resendAfterReconnect();
    assert.deepEqual(names.map(name => samplesOf(w, name).map(({ value }) => value)), [[5], [8], [0], []]);
    assert.deepEqual(w.replies.filter(reply => reply.event === "channel-disconnected").map(({ channelName }) => channelName), ["ca://GONE"]);
});

test("samples are collected for a tenth of a second, and nothing runs while no PV changes", async t => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const n = network();
    const w = createDisplay(t, n);
    w.renderer.connectChannel("ca://PV", "a");
    await w.flush();
    // a CA PV gets a second subscription after its first value
    t.mock.timers.tick(2000);
    w.replies.length = 0;
    const setTimeoutMock = t.mock.method(globalThis, "setTimeout");
    const { dbr, monitors } = n.connections.get("ca://PV");
    t.mock.timers.tick(10000);
    assert.equal(setTimeoutMock.mock.callCount(), 0);
    for (dbr.value = 1; dbr.value <= 5; dbr.value++) monitors.get("")();
    assert.equal(setTimeoutMock.mock.callCount(), 1);
    assert.equal(w.replies.length, 0);
    t.mock.timers.tick(100);
    assert.equal(w.replies.length, 1);
    assert.deepEqual(samplesOf(w, "ca://PV").map(({ value }) => value), [1, 2, 3, 4, 5]);
    monitors.get("")();
    w.server.handleWindowClosed();
    t.mock.timers.tick(1000);
    assert.equal(w.replies.length, 1);
});

test("nothing runs while the page is away, whatever waits for it", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const n = network();
    const w = createDisplay(t, n);
    w.renderer.connectChannel("ca://PV", "a");
    await w.flush();
    t.mock.timers.tick(2000);
    const { dbr, monitors } = n.connections.get("ca://PV");
    w.agent.isConnected = false;
    dbr.value = 7;
    monitors.get("")();
    const setTimeoutMock = t.mock.method(globalThis, "setTimeout");
    for (let i = 0; i < 100; i++) t.mock.timers.tick(100);
    assert.equal(setTimeoutMock.mock.callCount(), 0);
    // a page that is only slow is asked again
    w.agent.client = {};
    monitors.get("")();
    t.mock.timers.tick(100);
    assert.equal(setTimeoutMock.mock.callCount(), 2);
    w.replies.length = 0;
    w.agent.isConnected = true;
    w.server.resendAfterReconnect();
    assert.deepEqual(samplesOf(w, "ca://PV").map(({ value }) => value), [7]);
});

test("what a PV sends just before it is lost still reaches the window and the script", async t => {
    const n = network();
    const w = createDisplay(t, n, "1-1", { plot: ["PV"] });
    const messages = [];
    const script = { readyState: 1, bufferedAmount: 0, send: text => messages.push(JSON.parse(text).dbrDataObj.PV.value) };
    w.renderer.connectChannel("PV", "plot");
    await w.server.getScriptMonitors().monitor(script, "ca://PV", "PV");
    await w.flush();
    const { dbr, monitors, destroySoftCallback } = n.connections.get("ca://PV");
    w.replies.length = 0;
    for (dbr.value of [90, 500]) monitors.get("")();
    destroySoftCallback();
    assert.deepEqual(w.replies.map(({ event }) => event), ["new-channel-data", "channel-disconnected"]);
    assert.deepEqual(samplesOf(w, "ca://PV").map(({ value }) => value), [90, 500]);
    assert.deepEqual(messages.slice(-2), [90, 500]);
    assert.equal(w.renderer.getWidgetValue("PV"), undefined);
    // the window cannot take them
    w.agent.isConnected = false;
    monitors.get("")();
    destroySoftCallback();
    w.agent.isConnected = true;
    await w.flush();
    assert.equal(samplesOf(w, "ca://PV").length, 2);
});

test("a read does not go before the older samples that still wait, and not after a newer one", async t => {
    for (const [name, sample] of [
        ["ca://PV", (value, time) => ({ value, severity: 0, status: 0, secondsSinceEpoch: time, nanoSeconds: 5 })],
        ["pva://PV", (value, time) => ({ value, timeStamp: { secondsPastEpoch: time, nanoseconds: 5 } })],
    ]) {
        const n = network();
        const w = createDisplay(t, n, "1-1", { plot: [name] });
        w.renderer.connectChannel(name, "plot");
        await w.flush();
        const channel = n.connections.get(name);
        const publish = (value, time) => {
            for (const data of [channel.dbr, channel.pva]) Object.assign(data, sample(value, time));
            channel.monitors.get("")();
        };
        channel.get = channel.getPva = async () => reply;
        // within the deadband of the record, so there is no update
        let reply = sample(8, 21);
        publish(7, 20);
        assert.equal(await w.renderer.readChannel(name, "terminal"), 8);
        assert.equal(w.renderer.getWidgetValue(name), 8);
        await w.flush();
        assert.equal(w.renderer.getWidgetValue(name), 8, name);
        assert.deepEqual(w.mapped.at(-1).batch[name].map(({ value }) => value), [7], "a plot still gets the update");
        // the update came right after the reply
        reply = sample(8.5, 22);
        publish(9, 23);
        assert.equal(await w.renderer.readChannel(name, "terminal"), 8.5);
        await w.flush();
        assert.equal(w.renderer.getWidgetValue(name), 9, name);
    }
});

test("an update that comes together with the answer to a read stays the present value, also without a later time stamp", async t => {
    const ca = (value, severity, nanoSeconds) => ({ value, severity, status: 0, secondsSinceEpoch: 1000, nanoSeconds });
    const pva = (value, severity, nanoseconds) => ({ value, alarm: { severity }, timeStamp: { secondsPastEpoch: 1700000000, nanoseconds } });
    const withoutTime = (value, severity) => ({ value, alarm: { severity }, timeStamp: undefined });
    for (const [name, sample] of [["ca://PV", ca], ["pva://PV", pva], ["pva://PV", withoutTime]]) {
        const n = network();
        const w = createDisplay(t, n, "1-1", { plot: [name] });
        w.renderer.connectChannel(name, "plot");
        await w.flush();
        const channel = n.connections.get(name);
        channel.get = channel.getPva = async () => {
            // both were in one packet, so the update is here before anybody gets the answer
            for (const data of [channel.dbr, channel.pva]) Object.assign(data, sample(9, 2, 5));
            channel.monitors.get("")();
            return sample(8, 0, 5);
        };
        assert.equal(await w.renderer.readChannel(name, "terminal"), 8);
        await w.flush();
        assert.deepEqual([w.renderer.getWidgetValue(name), w.renderer.getWidgetSeverity(name)], [9, ChannelSeverity.MAJOR], name);
        // without an update meanwhile the answer is the newest value, also with the same time
        channel.get = channel.getPva = async () => sample(10, 0, 5);
        assert.equal(await w.renderer.readChannel(name, "terminal"), 10);
        await w.flush();
        assert.equal(w.renderer.getWidgetValue(name), 10, name);
    }
});

test("a window that joins a CA subscription keeps what it has read when its page is connected again", async t => {
    const n = network();
    const first = createDisplay(t, n, "1-1"), second = createDisplay(t, n, "1-2");
    first.renderer.connectChannel("PV", "a");
    await first.flush();
    n.connections.get("ca://PV").dbr.value = 5.2;
    second.renderer.connectChannel("PV", "a");
    await second.flush();
    assert.equal(second.renderer.getWidgetValue("PV"), 5.2);
    second.renderer.handleIpcReconnected();
    second.server.resendAfterReconnect();
    // the value waits for the metadata
    await second.flush();
    assert.equal(second.renderer.getWidgetValue("PV"), 5.2);
});

test("the first value of a PVA widget does not wait for the end of the period", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const w = createDisplay(t, network());
    w.renderer.connectChannel(key, "a");
    w.renderer.connectChannel("pva://STATE", "a");
    for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve));
    const batches = w.replies.filter(reply => reply.event === "new-channel-data");
    assert.deepEqual(batches.map(({ newDbrData }) => Object.keys(newDbrData)), [[key, "pva://STATE"]]);
});
