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
const { Context } = require("../../dist/mainProcess/epics-tca");
const { Profile } = require("../../dist/mainProcess/profile/Profile");
const { isRunning, readProcessIds, stopAll } = require("../support/child-process.cjs");
const { createDisplay, createMain } = require("../support/display.cjs");
const { decodeText } = require("../../dist/rendererProcess/channel/characterText");

const host = "127.0.0.1";
const arch = process.env.EPICS_HOST_ARCH || (process.platform === "darwin"
    ? (process.arch === "arm64" ? "darwin-aarch64" : "darwin-x86")
    : (process.arch === "arm64" ? "linux-aarch64" : "linux-x86_64"));
const pathFolders = (process.env.PATH ?? "").split(delimiter);

function pvxsBinaries() {
    const names = ["softIocPVX", "pvxget", "pvxput"];
    const dirs = process.env.PVXS_BIN ? [process.env.PVXS_BIN] : [join(homedir(), "Tools", "pvxs", "bin", arch), ...pathFolders];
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
    // TDM and the IOC would start the caRepeater of an EPICS installation, which goes on after the test
    delete process.env.PATH;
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
        'record(calcout, "' + name + ':BUSY") { field(CALC, "1") field(OOPT, "Every Time") field(ODLY, "2") }',
        'record(waveform, "' + waveform + '") { field(FTVL, "DOUBLE") field(NELM, "4") }',
        'record(int64out, "' + name + ':INT64") { field(VAL, "17") field(PINI, "YES") }',
        'record(ao, "' + name + ':TEMP") { field(VAL, "21.5") field(EGU, "\u00b0C") field(PINI, "YES") }',
        'record(lso, "' + name + ':TEXT") { field(SIZV, "80") }',
        'record(waveform, "' + name + ':CHARS") { field(FTVL, "CHAR") field(NELM, "16") }',
        'record(calc, "' + name + ':CALC") { field(INPA, "' + name + ':a:link:longer:than:39:characters.VAL CP") }',
        ...["X", "Y"].map(member => 'record(ao, "' + name + ":" + member + '") { field(VAL, "1") field(PINI, "YES") '
            + 'info(Q:group, {"' + name + ':GROUP": {"' + member + '": {+type:"plain", +channel:"VAL", +putorder:0}}}) }'),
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
    await shared.agents.createAndInitContext();
    const context = shared.agents.getContext();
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
    // two writes to a record that is busy for two seconds do not hold back other requests to the IOC
    channels.connectChannel(name + ":BUSY.PROC", "test");
    await until("busy record", () => channels.getWidgetValue(name + ":BUSY.PROC") !== undefined);
    const start = Date.now();
    for (let i = 0; i < 2; i++) assert.ok(await channels.put(name + ":BUSY.PROC", 1));
    assert.equal(await channels.readChannel(name + ":STATE", "probe"), 1);
    assert.ok(Date.now() - start < 1000);
    const [temperature, text, groupX, groupY] = [":TEMP", ":TEXT", ":GROUP/X", ":GROUP/Y"].map(suffix => pv + suffix);
    for (const key of [temperature, text, groupX, groupY]) channels.connectChannel(key, "test");
    await until("PVA text that is not ASCII", () => channels.getWidgetValue(temperature) === 21.5);
    assert.equal(channels.getUnit(temperature), "\u00b0C");
    assert.ok(await channels.put(text, "5 \u00b5m wide"));
    await until("PVA write of text that is not ASCII", () => channels.getWidgetValue(text) === "5 \u00b5m wide");
    await until("members of a PVA group", () => channels.getWidgetValue(groupX) === 1 && channels.getWidgetValue(groupY) === 1);
    assert.ok(await channels.put(groupY, 99));
    await until("PVA write of a later member", () => channels.getWidgetValue(groupY) === 99);
    assert.match(await tool(pvxget, name + ":X"), /value double = 1\b/);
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
    // text in arrays of characters: a waveform, and the link and text fields of a record
    const chars = name + ":CHARS", record = "ca://" + name + ":CALC";
    const finish = async (description, promise) => {
        let result;
        promise.then(value => { result = { value }; });
        await until(description, () => result !== undefined);
        return result.value;
    };
    for (const key of [chars, "pva://" + chars]) {
        channels.connectChannel(key, "test");
        await until(key + " connected", () => channels.findChannel(key)?.isConnected());
        const text = () => decodeText(channels.getWidgetValue(key) ?? []);
        assert.equal(await finish("write of a text", channels.putText(key, "/data/run2")), undefined);
        await until("text in " + key, () => text() === "/data/run2");
        assert.equal(await finish("write of a text that is not ASCII", channels.putText(key, "5 \u00b5m 21 \u00b0C")), undefined);
        await until("text that is not ASCII in " + key, () => text() === "5 \u00b5m 21 \u00b0C");
        assert.deepEqual(channels.getWidgetValue(key).slice(2, 4), [-62, -75]);
        assert.match(await finish("write of a long text", channels.putText(key, "x".repeat(16))), /space for 15/);
        assert.equal(await finish("write of a full text", channels.putText(key, "x".repeat(15))), undefined);
        await until("full text in " + key, () => text() === "x".repeat(15));
    }
    // the server uses one type for signed and unsigned bytes, 200 and -56 are the same
    assert.ok(await channels.put(chars, [200, -5, 100]));
    await until("signed bytes", () => [chars, "pva://" + chars].every(key => String(channels.getWidgetValue(key)) === "-56,-5,100"));
    assert.equal(await finish("fields in full", channels.hasFullTextFields(record, "probe")), true);
    assert.equal(await finish("no such record", channels.hasFullTextFields(record + ":NONE", "probe")), false);
    const link = await finish("long link", channels.readChannel(record + ".INPA$", "probe"));
    assert.match(decodeText(link), /:a:link:longer:than:39:characters\.VAL .*CP/);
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
    // the metadata of connected CA PVs is changed, without a new value
    const monitorCount = key => context.getChannel(key, "ca").getMonitors().length;
    await until("the property monitors", () => [name, name + ":STATE", waveform].every(key => monitorCount(key) === 2));
    for (const [field, value] of [["EGU", "kV"], ["PREC", "3"], ["HOPR", "90"], [":STATE.ONAM", "Opened"], [":WAVE.EGU", "counts"]]) {
        await tool(pvxput, name + (field.startsWith(":") ? "" : ".") + field, value);
    }
    await until("changed metadata", () => channels.getUnit(name) === "kV" && channels.getPrecision(name) === 3 && channels.getUnit(waveform) === "counts"
        && channels.findChannel(name).getUpperDisplayLimit() === 90 && channels.getWidgetValue(name + ":STATE") === "Opened");
    assert.equal(channels.getWidgetValue(name), 7.125);
    assert.deepEqual(channels.getWidgetValue(waveform), [42]);
    assert.ok(await channels.put(name + ":STATE", "Closed"));
    await until("write of a state after the change", () => channels.getWidgetValue(name + ":STATE", true) === 0);
    channels.destroyChannel(pv, "test");
    assert.ok(await channels.put(name, 3.25));
    await until("remaining field monitor", () => channels.getWidgetValue(pv + "/value") === 3.25);
    await until("private CA repeater registration", () => !udp.getPromises().getAllPromiseNames().includes("CA_REPEATER_CONFIRM"));
    await stopIoc();
    await until("CA and PVA disconnect", () => [name, pv + "/value"].every(key => channels.getWidgetValue(key) === undefined));
    // a display that is opened during the outage, with PVs that the first one still waits for
    const late = createDisplay(t, shared, "1-2");
    for (const key of [name, pv + "/value"]) late.renderer.connectChannel(key, "test");
    await startIoc();
    assert.match(await tool(pvxget, name), /1\.25/);
    await until("CA and PVA monitors after IOC restart", () =>
        [name, pv + "/value"].every(key => channels.getWidgetValue(key) === 1.25), 15000);
    await until("the display that was opened during the outage", () => {
        void late.flush();
        return [name, pv + "/value"].every(key => late.renderer.getWidgetValue(key) === 1.25);
    });
    late.server.handleWindowClosed();
    await tool(pvxput, name, "6.5");
    await until("updates after IOC restart", () => [name, pv + "/value"].every(key => channels.getWidgetValue(key) === 6.5));
    await until("the metadata after IOC restart", () => channels.getUnit(name) === "V" && channels.getPrecision(name) === 2);
    await until("the property monitor after IOC restart", () => monitorCount(name) === 2);
    await tool(pvxput, name + ".EGU", "MV");
    await until("a unit that is changed after IOC restart", () => channels.getUnit(name) === "MV");
    channels.destroyAllChannels();
    assert.equal(shared.agents.getChannelAgents().size, 0);
});

test("the caRepeater of EPICS base gives us the beacons, and goes on after TDM", { timeout: 15000 }, async t => {
    const program = [join(homedir(), "Tools", "epics-base", "bin", arch), ...pathFolders]
        .map(folder => resolve(folder, "caRepeater")).find(file => existsSync(file));
    if (!program) return t.skip("there is no caRepeater on this computer");
    const [ca, repeater, , search, beacon] = await ports();
    const root = mkdtempSync(join(tmpdir(), "tdm-repeater-"));
    // it becomes the real program with the same process ID, which is needed to stop it
    const pidFile = join(root, "pid");
    writeFileSync(join(root, "caRepeater"), `#!/bin/sh\necho $$ > '${pidFile}' || exit 1\nexec '${program}'\n`, { mode: 0o755 });
    const until = async (description, ready) => {
        for (const start = Date.now(); !ready(); await delay(20)) assert.ok(Date.now() - start < 5000, description);
    };
    process.env.PATH = root;
    const context = new Context({
        EPICS_CA_AUTO_ADDR_LIST: "NO", EPICS_CA_ADDR_LIST: host, EPICS_CA_SERVER_PORT: String(ca), EPICS_CA_REPEATER_PORT: String(repeater),
        EPICS_PVA_AUTO_ADDR_LIST: "NO", EPICS_PVA_ADDR_LIST: host + ":" + search, EPICS_PVA_BROADCAST_PORT: String(beacon),
    });
    const ioc = createSocket("udp4");
    t.after(() => {
        context.destroyHard();
        ioc.close();
        delete process.env.PATH;
        stopAll(pidFile);
        rmSync(root, { recursive: true, force: true });
    });
    await context.initialize();
    const udp = context.getUdpTransport();
    await until("no confirmation", () => !udp.getPromises().getAllPromiseNames().includes("CA_REPEATER_CONFIRM"));
    const message = Buffer.alloc(16);
    [13, 0, 13, 5064].forEach((value, index) => message.writeUInt16BE(value, index * 2));
    ioc.send(message, repeater, host);
    await until("no beacon", () => udp.getCaBeacon(host + ":5064") !== undefined);
    assert.equal(context.caRepeaterLauncher.thread, undefined);
    context.destroyHard();
    await delay(100);
    const pids = readProcessIds(pidFile);
    assert.deepEqual(pids.map(isRunning), [true], "our repeater is running, not another one on the same port");
    process.kill(pids[0]);
    await until("the process is still in the list of the system", () => !isRunning(pids[0]));
});
