// Opt in with npm run test:epics. This test uses PVXS for the PVA server
// and command-line cross-checks. The only PVs it writes belong to its own IOC.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn, execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { createSocket } = require("node:dgram");
const { once } = require("node:events");
const { existsSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { homedir, tmpdir } = require("node:os");
const { resolve, join, delimiter } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { promisify } = require("node:util");
const { Profile } = require("../../dist/mainProcess/profile/Profile");
const { createDisplay, createMain } = require("../support/display.cjs");

const host = "127.0.0.1";
function pvxsBinaries() {
    const names = ["softIocPVX", "pvxget", "pvxput"];
    const arch = process.env.EPICS_HOST_ARCH || (process.platform === "darwin"
        ? (process.arch === "arm64" ? "darwin-aarch64" : "darwin-x86")
        : (process.arch === "arm64" ? "linux-aarch64" : "linux-x86_64"));
    const dirs = process.env.PVXS_BIN ? [process.env.PVXS_BIN] : [
        join(homedir(), "Tools", "pvxs", "bin", arch), ...(process.env.PATH ?? "").split(delimiter),
    ];
    const dir = dirs.find(dir => names.every(name => existsSync(resolve(dir, name))));
    assert.ok(dir, "Set PVXS_BIN to the directory containing softIocPVX, pvxget and pvxput.");
    return names.map(name => resolve(dir, name));
}

// Reserve distinct ephemeral ports before starting either side.
async function ports() {
    const sockets = [];
    try {
        for (let i = 0; i < 5; i++) {
            const socket = createSocket("udp4");
            socket.bind(0, host);
            await once(socket, "listening");
            sockets.push(socket);
        }
        return sockets.map(socket => socket.address().port);
    } finally {
        for (const socket of sockets) socket.close();
    }
}

test("CA and PVXS over loopback through the renderer and main process", { timeout: 35000 }, async t => {
    const [softIoc, pvxget, pvxput] = pvxsBinaries();
    const [ca, repeater, pva, search, beacon] = await ports();
    // The node:test runner isolates this file in its own process. Discard any
    // inherited site addresses, and pass discovery settings through TDM's Profile.
    for (const key of Object.keys(process.env)) {
        if (key.startsWith("EPICS_") || key.startsWith("PVXS_")) delete process.env[key];
    }
    const root = mkdtempSync(join(tmpdir(), "tdm-pvxs-"));
    const name = "TDM:TEST:" + randomUUID().slice(0, 12);
    const caSettings = {
        EPICS_CA_AUTO_ADDR_LIST: "NO", EPICS_CA_ADDR_LIST: host + ":" + ca,
        EPICS_CA_SERVER_PORT: String(ca), EPICS_CA_REPEATER_PORT: String(repeater),
    };
    const pvaSettings = {
        // With client and IOC on the same host, use separate ports for
        // client beacons and unicast IOC discovery across server restarts.
        EPICS_PVA_AUTO_ADDR_LIST: "NO", EPICS_PVA_ADDR_LIST: host + ":" + search,
        EPICS_PVA_SERVER_PORT: String(pva), EPICS_PVA_BROADCAST_PORT: String(beacon),
    };
    const options = { cwd: root, env: {
        ...process.env, HOME: root, ...caSettings, ...pvaSettings,
        EPICS_CAS_INTF_ADDR_LIST: host, EPICS_CAS_SERVER_PORT: String(ca),
        EPICS_CAS_AUTO_BEACON_ADDR_LIST: "NO", EPICS_CAS_BEACON_ADDR_LIST: host, EPICS_CAS_BEACON_PORT: String(repeater),
        EPICS_PVAS_INTF_ADDR_LIST: host, EPICS_PVAS_SERVER_PORT: String(pva), EPICS_PVAS_BROADCAST_PORT: String(search),
        EPICS_PVAS_AUTO_BEACON_ADDR_LIST: "NO", EPICS_PVAS_BEACON_ADDR_LIST: host + ":" + beacon,
    } };
    const category = settings => Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, { value }]));
    const profile = new Profile("Regression", {
        "EPICS CA Settings": category(caSettings), "EPICS PVA Settings": category(pvaSettings),
        "EPICS Custom Environment": category({ "Disable PUT": "No", "Default Protocol": "CA" }),
    });
    const shared = createMain();
    shared.main.getProfiles = () => ({ getSelectedProfile: () => profile });
    const display = createDisplay(t, shared);
    const channels = display.renderer;
    const pv = "pva://" + name;
    const waveform = name + ":WAVE";
    const pvaWaveform = "pva://" + waveform;
    const longPV = pv + ":INT64";
    const db = [
        'record(ao, "' + name + '") { field(VAL, "1.25") field(PREC, "2") field(EGU, "V") field(PINI, "YES") }',
        'record(bo, "' + name + ':STATE") { field(ZNAM, "Closed") field(ONAM, "Open") field(PINI, "YES") }',
        'record(waveform, "' + waveform + '") { field(FTVL, "DOUBLE") field(NELM, "4") }',
        'record(int64out, "' + name + ':INT64") { field(VAL, "17") field(PINI, "YES") }',
    ];
    writeFileSync(join(root, "test.db"), db.join("\n") + "\n");
    let ioc;
    let log = "";
    const startIoc = async () => {
        log = "";
        ioc = spawn(softIoc, ["-S", "-d", "test.db"], options);
        for (const stream of [ioc.stdout, ioc.stderr]) stream.on("data", chunk => { log += chunk; });
        await once(ioc, "spawn");
        await until("IOC startup failed", () => log.includes("iocRun: All initialization complete"));
    };
    const stopIoc = async () => {
        if (ioc?.pid && ioc.exitCode === null && ioc.signalCode === null) {
            const exited = once(ioc, "exit");
            ioc.kill("SIGTERM");
            const fallback = setTimeout(() => ioc.kill("SIGKILL"), 1500);
            await exited;
            clearTimeout(fallback);
        }
        ioc = undefined;
    };
    t.after(async () => {
        channels.destroyAllChannels();
        shared.agents.getContext()?.destroyHard();
        await stopIoc();
        rmSync(root, { recursive: true, force: true });
    });
    const tool = async (binary, ...args) => (await promisify(execFile)(binary, ["-w", "4", ...args], { ...options, timeout: 6000 })).stdout;
    const until = async (description, ready, timeout = 6000) => {
        const start = Date.now();
        do {
            await display.flush();
            if (ready()) return;
            if (ioc && (ioc.exitCode !== null || ioc.signalCode !== null)) break;
            await delay(25);
        } while (Date.now() - start < timeout);
        assert.fail(description + "\n" + log + "\n" + JSON.stringify(display.replies.slice(-8)).slice(-3000));
    };
    await startIoc();
    assert.match(await tool(pvxget, name), /1\.25/);
    const initializing = shared.agents.createAndInitContext();
    const context = shared.agents.getContext();
    // epics-tca 1.1.33's watchdog probes the machine-wide port 5065 even
    // when a private repeater port is configured, and spawns a second worker.
    // Only suppress that probe. Run and verify the real private repeater.
    const intervals = context.getIntervals();
    const start = intervals.startInterval;
    const guard = t.mock.method(intervals, "startInterval", name => {
        if (name !== "CHECK_CA_REPEATER") start.call(intervals, name);
    });
    await initializing;
    guard.mock.restore();
    const udp = context.getUdpTransport();
    assert.deepEqual(udp.getCaBroadcastAddresses(), [[ca, host]]);
    assert.deepEqual(udp.getPvaBroadcastAddresses(), [[search, host]]);
    assert.equal(udp.getPvaBeaconPort(), beacon);
    for (const key of [name, pv, pv + "/value", name + ":STATE", pv + ":STATE", waveform, pvaWaveform, longPV]) {
        channels.connectChannel(key, "test");
    }
    await until("initial CA/PVA values", () => channels.getWidgetValue(name) === 1.25 &&
        channels.getWidgetValue(pv) === 1.25 && channels.getWidgetValue(pv + "/value") === 1.25);
    assert.equal(channels.getUnit(name), "V");
    assert.equal(channels.getUnit(pv), "V");
    assert.equal(channels.getPrecision(name), 2);
    assert.equal(channels.getPrecision(pv), 2);
    assert.equal(await channels.readChannel(name + ".SEVR", "probe"), channels.getWidgetSeverity(name));
    assert.equal(await channels.put(name + ".SEVR", 2), false);
    assert.equal(await channels.readChannel(pv, "probe"), 1.25);
    await until("CA and PVA enum labels", () => channels.getWidgetValue(name + ":STATE") === "Closed" &&
        channels.getWidgetValue(pv + ":STATE") === "Closed");
    assert.ok(await channels.put(name, 2.5));
    await until("CA write read over PVA", () => channels.getWidgetValue(pv) === 2.5);
    assert.ok(await channels.put(pv, 7.75));
    await until("PVA write read over CA", () => channels.getWidgetValue(name) === 7.75);
    assert.match(await tool(pvxget, name), /7\.75/);
    assert.ok(await channels.put(pv + ":STATE", "Open"));
    await until("enum write", () => channels.getWidgetValue(name + ":STATE") === "Open");
    await tool(pvxput, name, "4.5");
    await until("external PVXS write", () => [name, pv, pv + "/value"].every(key => channels.getWidgetValue(key) === 4.5));
    for (const key of [name, pv]) {
        const timestamp = channels.getTimeStamp(key).getUnixTimeMs();
        assert.ok(Math.abs(Date.now() - timestamp) < 10000, key + " timestamp " + timestamp);
    }
    assert.ok(await channels.put(waveform, [1.25, -2, 3.5, 9]));
    await until("CA waveform read over PVA", () => channels.getWidgetValue(pvaWaveform)?.at(-1) === 9);
    assert.deepEqual(channels.getWidgetValue(pvaWaveform), [1.25, -2, 3.5, 9]);
    assert.ok(await channels.put(pvaWaveform, [7, 6, 5]));
    await until("PVXS waveform read over CA", () => channels.getWidgetValue(waveform)?.at(-1) === 5);
    assert.deepEqual(channels.getWidgetValue(waveform), [7, 6, 5]);
    assert.deepEqual(await channels.readChannel(waveform, "graph"), [7, 6, 5]);
    assert.ok(await channels.put(pvaWaveform, [42]));
    await until("single-element waveform", () => channels.getWidgetValue(waveform)?.[0] === 42);
    assert.deepEqual(channels.getWidgetValue(waveform), [42]);
    assert.deepEqual(await channels.readChannel(waveform, "graph"), [42]);
    assert.equal(channels.getWidgetValue(longPV), 17);
    const exact = "9007199254740993";
    assert.ok(await channels.put(longPV, 1234));
    assert.equal(await channels.put(longPV, exact), false);
    assert.equal(await channels.readChannel(longPV, "graph"), 1234);
    await tool(pvxput, name + ":INT64", exact);
    assert.match(await tool(pvxget, name + ":INT64"), new RegExp(exact));
    await until("exact PVA int64 monitor", () => channels.getWidgetValue(longPV) === exact);
    assert.equal(await channels.readChannel(longPV, "graph"), exact);
    assert.equal(await channels.readChannel(name, "graph"), 4.5);
    assert.equal(await channels.readChannel(pv, "graph"), 4.5);
    assert.equal(await channels.readChannel(pv + "/display/precision", "graph"), 2);
    assert.equal(await channels.readChannel(name + ".RTYP", "probe"), "ao");
    channels.destroyChannel(name, "test");
    assert.ok(await channels.put(pv + "/value", 7.125));
    await until("PVA after CA release", () => channels.getWidgetValue(pv) === 7.125);
    channels.connectChannel(name, "test");
    await until("CA reconnected", () => channels.getWidgetValue(name) === 7.125);
    channels.destroyChannel(pv, "test");
    assert.ok(await channels.put(name, 3.25));
    await until("remaining field monitor", () => channels.getWidgetValue(pv + "/value") === 3.25);
    await until("private CA repeater registration", () => !udp.getPromises().getAllPromiseNames().includes("CA_REPEATER_CONFIRM"));
    await stopIoc();
    await until("CA and PVA disconnect", () => [name, pv + "/value"].every(key => channels.getWidgetValue(key) === undefined));
    await startIoc();
    assert.match(await tool(pvxget, name), /1\.25/);
    await until("CA and PVA monitors after IOC restart", () =>
        [name, pv + "/value"].every(key => channels.getWidgetValue(key) === 1.25), 15000);
    await tool(pvxput, name, "6.5");
    await until("updates after IOC restart", () => [name, pv + "/value"].every(key => channels.getWidgetValue(key) === 6.5));
    channels.destroyAllChannels();
    assert.equal(shared.agents.getChannelAgents().size, 0);
});
