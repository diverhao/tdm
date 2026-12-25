const { test } = require("node:test");
const assert = require("node:assert/strict");
const { network } = require("./support/network.cjs");
const { createDisplay } = require("./support/display.cjs");
const { ChannelSeverity, Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");
const { CaChannel } = require("../dist/rendererProcess/channel/CaChannel");
const { PvaChannel } = require("../dist/rendererProcess/channel/PvaChannel");
const { ReadWriteIos } = require("../dist/rendererProcess/channel/ReadWriteIos");
const { CaChannelAgent } = require("../dist/mainProcess/channel/CaChannelAgent");
const { PvaChannelAgent } = require("../dist/mainProcess/channel/PvaChannelAgent");
const { searchAddressList } = require("../dist/mainProcess/channel/ChannelAgentsManager");

test("profile addresses preserve explicit ports, implicit defaults and automatic broadcasts", () => {
    const list = searchAddressList("127.0.0.1:5100, 127.0.0.1:5200 127.0.0.1:5100 ioc ioc:5076");
    assert.equal(list.hosts, "127.0.0.1 ioc");
    assert.deepEqual(list.withPorts([[5076, "127.0.0.1"], [5076, "ioc"], [5076, "10.0.0.255"]]), [
        [5100, "127.0.0.1"], [5200, "127.0.0.1"], [5076, "ioc"], [5076, "10.0.0.255"],
    ]);
    for (const invalid of [undefined, "DO NOT SET", "ioc:0", "ioc:65536", "host:unknown"]) {
        assert.equal(searchAddressList(invalid), undefined);
    }
});

test("same bare PV has four distinct agents, explicit protocols override the default", async t => {
    const n = network();
    n.profile.defaultProtocol = "PVA";
    const w = createDisplay(t, n, "1-1", { plot: ["PV", "pva://PV", "ca://PV", "loc://PV = 2", "glb://PV = 3"] });
    const c = w.renderer;
    c.connectAllChannels();
    await w.flush();
    assert.equal(n.agents.getChannelAgents().size, 4);
    assert.equal(c.getChannels().size, 4);
    assert.ok(c.findChannel("ca://PV") instanceof CaChannel);
    assert.ok(c.findChannel("PV") instanceof PvaChannel);
    assert.ok(w.server.getChannelAgent("ca://PV") instanceof CaChannelAgent);
    assert.ok(w.server.getChannelAgent("pva://PV") instanceof PvaChannelAgent);
    assert.equal(c.findChannel("PV"), c.getChannel("pva://PV"));
    assert.deepEqual(n.creations.sort(), ["ca://PV", "pva://PV"]);
    assert.equal(c.getWidgetValue("PV"), 8);
    assert.equal(c.getWidgetValue("ca://PV"), 5);
    assert.equal(c.getWidgetValue("loc://PV"), 2);
    assert.equal(c.getWidgetValue("glb://PV"), 3);
    assert.equal(c.getUnit("PV"), "m");
    assert.equal(c.getUnit("ca://PV"), "V");
    assert.equal(c.getWidgetSeverity("PV"), ChannelSeverity.MAJOR);
    assert.equal(c.getTimeStamp("PV").getUnixTimeMs(), 1700000000500);
    assert.deepEqual(w.mapped.map(x => x.key), ["plot"]);
    c.destroyAllChannels();
    assert.equal(n.connections.size, 0);
});

test("CA severity view shares a monitor, batched samples keep their original values, disconnect drops queued data", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    const pv = c.connectChannel("PV", "first");
    assert.equal(c.connectChannel("ca://PV.SEVR", "second"), pv);
    await w.flush();
    assert.equal(c.getWidgetValue("PV.SEVR"), ChannelSeverity.MINOR);
    const ca = n.connections.get("ca://PV");
    assert.equal(ca.monitors.size, 1);
    for (const value of [1, 7, 9]) {
        ca.dbr.value = value;
        ca.monitors.get("")();
    }
    await w.flush();
    assert.deepEqual(w.mapped.at(-1).batch["ca://PV"].map(item => item.value), [1, 7, 9]);
    assert.equal(c.getWidgetValue("PV"), 9);
    assert.equal(c.getPrecision("PV"), 2);
    assert.equal(c.getServerAddr("PV"), "127.0.0.1:1234");
    ca.monitors.get("")();
    ca.destroySoftCallback();
    await w.flush();
    assert.equal(c.getWidgetValue("PV"), undefined);
    assert.equal(c.getWidgetSeverity("PV"), ChannelSeverity.NOT_CONNECTED);
    ca.monitors.get("")();
    await w.flush();
    assert.equal(c.getWidgetValue("PV"), 9);
    c.destroyChannel("PV", "first");
    assert.deepEqual(n.cancellations, []);
    c.destroyChannel("PV.SEVR", "second");
    assert.deepEqual(n.cancellations, ["ca://PV"]);
});

test("a CA severity view reads the alarm and cannot write through to the record value", async t => {
    const n = network();
    const w = createDisplay(t, n, "1-1", {}, [["PV", "TEST"]]);
    const c = w.renderer;
    const severity = "ca://$(PV).SEVR";
    c.connectChannel("TEST", "first");
    c.connectChannel(severity, "second");
    await w.flush();
    assert.equal(await c.readChannel(severity, "probe"), ChannelSeverity.MINOR);
    assert.equal(c.getAccessRight(severity), Channel_ACCESS_RIGHTS.READ_ONLY);
    assert.equal(c.getAccessRightStr(severity), "READ_ONLY");
    assert.equal(c.getValueForDisplay(severity), ChannelSeverity.MINOR);
    assert.equal(c.getValue(severity), ChannelSeverity.MINOR);
    assert.equal(c.getSnapshot(severity).value, ChannelSeverity.MINOR);
    assert.equal(await c.put(severity, 0), false);
    assert.equal(await c.writeAndReadChannel("TEST.SEVR", "2", "terminal"), undefined);
    assert.deepEqual(n.writes, []);
    assert.equal(c.getWidgetValue("TEST"), 5);
    assert.equal(c.getAccessRight("TEST"), Channel_ACCESS_RIGHTS.READ_WRITE);
    assert.deepEqual(n.creations, ["ca://TEST"]);
});

test("CA waveforms retain their shape and use dynamic counts only on CA 4.13 or later", async t => {
    for (const minor of [12, 13]) {
        const n = network();
        const w = createDisplay(t, n);
        const create = n.context.createChannel;
        const counts = [];
        n.context.createChannel = async (...args) => {
            const channel = await create(...args);
            channel.getValueCount = () => 8;
            channel.getServerCaMinorVersion = () => minor;
            channel.get = async (_, type, count) => {
                counts.push(count);
                return channel.dbr;
            };
            const monitor = channel.createMonitor;
            channel.createMonitor = (...args) => {
                counts.push(args[3]);
                return monitor(...args);
            };
            return channel;
        };
        w.renderer.connectChannel("WAVE", "plot");
        await w.flush();
        assert.deepEqual(w.renderer.getWidgetValue("WAVE"), [5]);
        assert.deepEqual(await w.renderer.readChannel("WAVE", "probe"), [5]);
        assert.deepEqual(counts, Array(3).fill(minor >= 13 ? 0 : 8));
        w.renderer.destroyAllChannels();
    }
});

test("PVA subfields share one transport but keep separate monitors and relative write paths", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    const full = "pva://PV";
    const child = "pva://PV/display/precision";
    c.connectChannel(full, "first");
    c.connectChannel(child, "second");
    await w.flush();
    const pva = n.connections.get(full);
    assert.deepEqual(n.creations, [full]);
    assert.deepEqual([...pva.monitors.keys()].sort(), ["", "display.precision"]);
    assert.equal(c.getWidgetValue(child), 3);
    assert.equal(await c.readChannel(child, "inspect"), 3);
    assert.equal(await c.readChannel(full + "/display/units", "inspect"), "m");
    assert.ok(await c.put(child, 5));
    await w.flush();
    assert.deepEqual(n.writes, [{ key: full, path: "display.precision", value: 5 }]);
    assert.equal(c.getWidgetValue(child), 5);
    c.destroyWidgetChannels("second");
    await w.flush();
    assert.deepEqual([...pva.monitors.keys()], [""]);
    assert.deepEqual(n.cancellations, []);
    assert.ok(await c.put(full, 6.5));
    await w.flush();
    assert.equal(c.getWidgetValue(full), 6.5);
    c.destroyWidgetChannels("first");
    assert.deepEqual(n.cancellations, [full]);
});

test("script writes resolve PVA value, nested and enum fields and reject lossy int64 writes", async t => {
    const n = network();
    const w = createDisplay(t, n);
    assert.ok(await w.server.put("pva://PV", 1.5));
    assert.ok(await w.server.put("pva://PV/display/precision", 4));
    assert.ok(await w.server.put("pva://STATE", 1));
    assert.ok(await w.server.put("pva://LONG", Number.MAX_SAFE_INTEGER));
    assert.equal(await w.server.put("pva://LONG", Number.MAX_SAFE_INTEGER + 1), false);
    assert.equal(await w.server.put("pva://PV/missing", 1), false);
    assert.deepEqual(n.writes, [
        { key: "pva://PV", path: "value", value: 1.5 },
        { key: "pva://PV", path: "display.precision", value: 4 },
        { key: "pva://STATE", path: "value.index", value: 1 },
        { key: "pva://LONG", path: "value", value: Number.MAX_SAFE_INTEGER },
    ]);
    assert.equal(n.connections.size, 0);
    assert.equal(n.agents.getChannelAgents().size, 0);
});

test("CA and PVA enum labels and raw values are distinct and writes wait for acknowledgement", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    c.connectChannel("STATE", "a");
    c.connectChannel("pva://STATE", "b");
    await w.flush();
    assert.equal(c.getWidgetValue("STATE"), "Open");
    assert.equal(c.getWidgetValue("pva://STATE"), "Closed");
    assert.equal(c.getWidgetValue("pva://STATE", true), 0);
    assert.ok(await c.put("STATE", "Closed"));
    assert.ok(await c.put("pva://STATE", "Open"));
    await w.flush();
    assert.deepEqual(n.writes, [
        { key: "ca://STATE", value: 0, waitNotify: true },
        { key: "pva://STATE", path: "value.index", value: 1 },
    ]);
    assert.equal(c.getWidgetValue("STATE"), "Closed");
    assert.equal(c.getWidgetValue("pva://STATE"), "Open");
    n.connections.get("ca://STATE").put = async () => 0;
    assert.equal(await c.put("STATE", 1), false);
});

test("one-shot read and put with readback cannot delete an existing subscription", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    const channel = c.connectChannel("PV", "terminal");
    await w.flush();
    assert.equal(await c.readChannel("PV", "terminal"), 5);
    assert.equal(await c.writeAndReadChannel("PV", "9.5", "terminal"), 9.5);
    assert.equal(c.findChannel("PV"), channel);
    assert.deepEqual([...channel.getWidgetKeys()], ["terminal"]);
    assert.equal(await c.readChannel("other", "terminal"), 5);
    assert.equal(c.findChannel("other"), undefined);
    assert.deepEqual(n.cancellations, ["ca://other"]);
    assert.equal(Object.keys(ReadWriteIos.getInstance().registry).length, 0);
});

test("a second display receives a snapshot from a shared monitor and closing it releases only that listener", async t => {
    const n = network();
    const a = createDisplay(t, n, "1-1");
    const b = createDisplay(t, n, "1-2");
    a.renderer.connectChannel("PV", "a");
    await a.flush();
    b.renderer.connectChannel("PV", "b");
    await b.flush();
    assert.deepEqual(n.creations, ["ca://PV"]);
    assert.equal(b.mapped[0].batch["ca://PV"][0].value, 5);
    b.server.handleWindowClosed();
    assert.ok(await a.renderer.put("PV", 18));
    await Promise.all([a.flush(), b.flush()]);
    assert.equal(a.renderer.getWidgetValue("PV"), 18);
    assert.equal(b.renderer.getWidgetValue("PV"), 5);
    a.server.handleWindowClosed();
    assert.equal(n.connections.size, 0);
});

test("closing a display cancels CA and PVA monitors even when creation finishes later", async t => {
    for (const [key, method] of [["ca://PV", "createMonitor"], ["pva://PV", "createMonitorPva"]]) {
        const n = network();
        const w = createDisplay(t, n);
        const create = n.context.createChannel;
        const pending = Promise.withResolvers();
        let starts = 0, stops = 0;
        n.context.createChannel = async (...args) => {
            const channel = await create(...args);
            channel[method] = () => {
                starts++;
                return pending.promise;
            };
            return channel;
        };
        const subscription = w.server.monitor(key);
        await w.flush();
        assert.equal(starts, 1);
        w.server.handleWindowClosed();
        pending.resolve({ destroyHard() { stops++; } });
        assert.equal(await subscription, undefined);
        assert.equal(stops, 1);
        assert.equal(n.agents.getChannelAgents().size, 0);
        assert.equal(n.connections.size, 0);
    }
});

test("a late snapshot cannot overwrite newer monitor data in a joining display", async t => {
    const n = network();
    const a = createDisplay(t, n, "1-1");
    const b = createDisplay(t, n, "1-2");
    const key = "ca://PV";
    await a.server.monitor(key);
    const ca = n.connections.get(key);
    const snapshot = Promise.withResolvers();
    ca.get = () => snapshot.promise;
    const subscription = b.server.monitor(key);
    await b.flush();
    ca.dbr.value = 42;
    ca.monitors.get("")();
    snapshot.resolve({ value: 5 });
    assert.ok(await subscription);
    await b.flush();
    const samples = b.replies.find(reply => reply.event === "new-channel-data").newDbrData[key];
    assert.deepEqual(samples.map(sample => sample.value), [42]);
});

test("releasing during a pending connection cancels the old request, late replies cannot overwrite its replacement", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    const create = n.context.createChannel;
    const pending = Promise.withResolvers();
    n.context.createChannel = () => pending.promise;
    c.connectChannel("PV", "old");
    const { ioId } = w.requests[0];
    c.destroyWidgetChannels("old");
    n.context.createChannel = create;
    c.connectChannel("PV", "new");
    await w.flush();
    pending.resolve(undefined);
    w.handlers.get("ca-get-result")({ channelName: "ca://PV", ioId, newDbrData: { value: -1 } });
    await w.flush();
    assert.equal(c.getWidgetValue("PV"), 5);
    assert.equal(w.requests.filter(x => x.event === "ca-monitor").length, 1);
    assert.equal(n.agents.getChannelAgents().size, 1);
    assert.deepEqual(ReadWriteIos.getInstance().registry, {});
});

test("temporary read timeouts clean up the widget, pending I/O and main-process binding", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const pending = Promise.withResolvers();
    n.context.createChannel = () => pending.promise;
    assert.equal(await w.renderer.readChannel("ABSENT", "graph", 0.01), undefined);
    assert.equal(w.renderer.getChannels().size, 0);
    assert.equal(n.agents.getChannelAgents().size, 0);
    assert.deepEqual(ReadWriteIos.getInstance().registry, {});
    pending.resolve(undefined);
    await w.flush();
});
