// How the samples of a PV get from its subscription to several windows and scripts.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { network } = require("./support/network.cjs");
const { createDisplay } = require("./support/display.cjs");
const { ChannelSeverity } = require("../dist/common/Epics");

const key = "pva://PV";
const samplesOf = (window, name) => window.replies.filter(reply => reply.event === "new-channel-data")
    .flatMap(({ newDbrData }) => newDbrData[name] ?? []);

/** A monitor of a PVA server: the first update has all fields, the next ones only those that have changed. */
async function updateByFields(n) {
    const channel = await n.context.createChannel("PV", "pva");
    n.context.createChannel = async () => channel;
    let publish;
    channel.createMonitorPva = async (_, path, callback) => {
        publish = data => callback({ getPvaData: () => data });
        publish(structuredClone(channel.pva));
        return { destroyHard() {} };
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

test("the first value of a PVA widget does not wait for the end of the period", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const w = createDisplay(t, network());
    w.renderer.connectChannel(key, "a");
    w.renderer.connectChannel("pva://STATE", "a");
    for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve));
    const batches = w.replies.filter(reply => reply.event === "new-channel-data");
    assert.deepEqual(batches.map(({ newDbrData }) => Object.keys(newDbrData)), [[key, "pva://STATE"]]);
});
