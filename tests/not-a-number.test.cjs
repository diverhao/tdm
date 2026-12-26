const { test } = require("node:test");
const assert = require("node:assert/strict");
const { network } = require("./support/network.cjs");
const { createDisplay } = require("./support/display.cjs");
const { built } = require("./support/main.cjs");
const { CaServer, connect, createContext, tca } = require("./support/epics-servers.cjs");
const { Dbr } = built("mainProcess/epics-tca/Channel/Dbr");

/** Send a new sample of a simulated CA channel to all its monitors. */
function send(n, name, sample) {
    const channel = n.connections.get("ca://" + name);
    Object.assign(channel.dbr, sample);
    for (const callback of channel.monitors.values()) callback();
}

test("a PV that turns NaN or infinite shows it together with its alarm, and recovers", async t => {
    const n = network();
    const w = createDisplay(t, n, "1-1", { text: ["PV"] });
    w.renderer.connectAllChannels();
    await w.flush();
    assert.equal(w.renderer.getWidgetValue("PV"), 5);
    for (const [value, severity] of [[NaN, 3], [Infinity, 2], [-Infinity, 1], [[1, NaN, 3], 3], [7, 0]]) {
        send(n, "PV", { value, severity });
        await w.flush();
        assert.deepEqual(w.renderer.getWidgetValue("PV"), value);
        assert.equal(w.renderer.getWidgetSeverity("PV"), severity);
    }
});

test("a PV that is NaN when a window opens connects and follows the later values", async t => {
    const n = network();
    const first = createDisplay(t, n, "1-1", { text: ["PV"] });
    first.renderer.connectAllChannels();
    await first.flush();
    send(n, "PV", { value: NaN, severity: 3 });
    await first.flush();
    const second = createDisplay(t, n, "1-2", { text: ["PV"] });
    second.renderer.connectAllChannels();
    await second.flush();
    assert.ok(second.renderer.findChannel("PV").isConnected());
    assert.deepEqual([second.renderer.getWidgetValue("PV"), second.renderer.getWidgetSeverity("PV")], [NaN, 3]);
    send(n, "PV", { value: 3, severity: 0 });
    await second.flush();
    assert.deepEqual([second.renderer.getWidgetValue("PV"), second.renderer.getWidgetSeverity("PV")], [3, 0]);
});

test("NaN and Infinity from an IOC reach the callers of epics-tca", async t => {
    const ca = await new CaServer().start();
    const context = await createContext(t, { ca });
    const channel = await connect(t, context, "A", "ca");
    for (const value of [NaN, Infinity, -Infinity]) {
        ca.value = value;
        assert.equal((await channel.get(undefined, tca.Channel_DBR_TYPES.DBR_TIME_DOUBLE, 1)).value, value);
    }
});

test("a decoded waveform keeps its NaN elements, and the caller gets a copy", () => {
    const payload = Buffer.alloc(16 + 3 * 8);
    [1, NaN, Infinity].forEach((value, index) => payload.writeDoubleBE(value, 16 + index * 8));
    const dbr = new Dbr();
    dbr.decodeBuffer(payload, tca.Channel_DBR_TYPES.DBR_TIME_DOUBLE, 3);
    assert.deepEqual(dbr.getValue(), [1, NaN, Infinity]);
    dbr.getValue().push(4);
    dbr.getMeta().severity = 3;
    assert.equal(dbr.getValue().length, 3);
    assert.equal(dbr.getMeta().severity, 0);
});
