// CA Snooper and Casw receive UDP packets that any program in the network can send.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createSocket } = require("node:dgram");
const { once } = require("node:events");
require("./support/electron.cjs");
const { until } = require("./support/tdm.cjs");
const { built } = require("./support/main.cjs");
const { CaSnooperServer } = built("mainProcess/mainProcess/CaSnooperServer");
const { CaswServer } = built("mainProcess/mainProcess/CaswServer");
const { decodeCaMessages } = built("mainProcess/mainProcess/caMessages");
const { DisplayWindowAgent } = built("mainProcess/windows/DisplayWindow/DisplayWindowAgent");

const VERSION = 0, SEARCH = 6, BEACON = 13, REPEATER_CONFIRM = 17, REPEATER_REGISTER = 24;
const host = "127.0.0.1";

function message(command, { dataType = 0, count = 0, parameter1 = 0, parameter2 = 0, payload = "", payloadSize } = {}) {
    const paddedSize = Math.ceil(Buffer.byteLength(payload) / 8) * 8;
    const data = Buffer.alloc(16 + paddedSize);
    data.writeUInt16BE(command, 0);
    data.writeUInt16BE(payloadSize ?? paddedSize, 2);
    data.writeUInt16BE(dataType, 4);
    data.writeUInt16BE(count, 6);
    data.writeUInt32BE(parameter1, 8);
    data.writeUInt32BE(parameter2, 12);
    data.write(payload, 16);
    return data;
}
const search = name => message(SEARCH, { payload: name });
const beacon = (count, parameter2) => message(BEACON, { count, parameter2 });

/** A window that shows the data, which arrive in batches. */
function createTool(Server, env, ids = ["1-1"]) {
    const windows = Object.fromEntries(ids.map(id => {
        const batches = [], errors = [];
        const window = Object.assign(Object.create(DisplayWindowAgent.prototype), {
            batches, errors, isReading: true,
            getDisplayWindowIpc: () => ({ isReadyForChannelData: () => window.isReading }),
            sendFromMainProcess: (_, { data }) => batches.push(data),
            showError: texts => errors.push(...texts),
        });
        return [id, window];
    }));
    const main = {
        getProfiles: () => ({ getSelectedProfile: () => env && {} }),
        getChannelAgentsManager: () => ({ getContext: () => ({ getEnv: name => env[name] }) }),
        getWindowAgentsManager: () => ({ getAgent: id => windows[id] }),
    };
    const server = new Server(main, ids[0]);
    ids.forEach(server.addDisplayWindowId);
    return { server, windows };
}

test("damaged packets give the messages before the damage", () => {
    const names = packet => decodeCaMessages(packet).map(({ command, payload }) => [command, payload.toString().replace(/\0+$/, "")]);
    const good = Buffer.concat([message(VERSION), search("PV:ONE"), search("PV:LONGER")]);
    const expected = [[VERSION, ""], [SEARCH, "PV:ONE"], [SEARCH, "PV:LONGER"]];
    assert.deepEqual(names(good), expected);
    for (const size of [1, 6, 15]) assert.deepEqual(names(Buffer.concat([good, Buffer.alloc(size, 1)])), expected);
    for (const size of [0, 3, 8, 15]) assert.deepEqual(names(Buffer.alloc(size)), []);
    assert.deepEqual(names(good.subarray(0, -8)), expected.slice(0, 2));
    assert.deepEqual(names(message(SEARCH, { payload: "A", payloadSize: 0xffff })), []);
});

test("search requests and beacons are decoded", () => {
    const snooper = createTool(CaSnooperServer, { EPICS_CA_SERVER_PORT: 0 }).server;
    const rows = snooper.decodeCaUdpMessage(Buffer.concat([message(VERSION), search("A"), beacon(1, 2), search("B:C")]), { address: "10.0.0.7", port: 1234 });
    assert.deepEqual(rows.map(({ msSinceEpoch, ...row }) => row), ["A", "B:C"].map(channelName => ({ ip: "10.0.0.7", port: 1234, channelName })));

    const casw = createTool(CaswServer, { EPICS_CA_REPEATER_PORT: 0, EPICS_CA_SERVER_PORT: 6064 }).server;
    const beacons = casw.decodeCaUdpMessage(Buffer.concat([beacon(5064, 0x0a000002), search("A"), beacon(0, 0xc0a80101)]));
    assert.deepEqual(beacons.map(({ ip, port }) => `${ip}:${port}`), ["10.0.0.2:5064", "192.168.1.1:6064"], "an old server does not tell its port");
});

test("CA Snooper reads only search request names and ignores bytes after their terminator", () => {
    const { server } = createTool(CaSnooperServer, { EPICS_CA_SERVER_PORT: 0 });
    const request = (id, payload) => message(SEARCH, { dataType: 5, count: 13, parameter1: id, parameter2: id, payload });
    const packet = Buffer.concat([
        request(50, "PV:ONE"),
        // Search replies share the command. Their payload is the server version.
        message(SEARCH, { dataType: 5064, parameter1: 0xffffffff, parameter2: 50, payload: "\0\r" }),
        request(51, "PV:ONE\0Q"),
        message(SEARCH, { dataType: 5064, parameter1: 0x0a000007, parameter2: 51, payload: "\0\r" }),
        // A version with a nonzero high byte must be rejected from the header alone.
        message(SEARCH, { dataType: 5064, parameter1: 0xffffffff, parameter2: 51, payload: "\x01\x02" }),
        message(SEARCH),
        request(52, "\0unused"),
        request(53, "12345678"),
        // Older clients may leave the protocol version at zero.
        message(SEARCH, { dataType: 5, parameter1: 54, parameter2: 54, payload: "PV:OLD" }),
        request(55, "PV:µA\0X"),
    ]);
    const rows = server.decodeCaUdpMessage(packet, { address: "10.0.0.7", port: 1234 });
    assert.deepEqual(rows.map(row => row.channelName), ["PV:ONE", "PV:ONE", "12345678", "PV:OLD", "PV:µA"]);
});

test("many packets are sent to each window together, empty ones not at all", async t => {
    const { server, windows } = createTool(CaSnooperServer, { EPICS_CA_SERVER_PORT: 0 }, ["1-1", "closed", "1-2"]);
    windows.closed = undefined;
    server.createServer();
    t.after(server.closeServer);
    await once(server.udpServer, "listening");
    const { port } = server.udpServer.address();
    const client = createSocket("udp4");
    t.after(() => client.close());
    const send = packet => new Promise(resolve => client.send(packet, port, host, resolve));
    for (const packet of [Buffer.alloc(0), Buffer.alloc(8), message(VERSION)]) await send(packet);
    for (let i = 0; i < 20; i++) await send(search("PV" + i));
    const rows = id => windows[id].batches.flat().map(({ channelName }) => channelName);
    await until("the packets", () => rows("1-2").length === 20);
    for (const id of ["1-1", "1-2"]) {
        assert.deepEqual(rows(id), Array.from({ length: 20 }, (_, i) => "PV" + i));
        assert.ok(windows[id].batches.length <= 3 && windows[id].batches.every(batch => batch.length > 0));
    }
    assert.deepEqual(server.getDisplayWindowIds(), ["1-1", "1-2"]);
});

test("a page that does not read its messages gets no packets, the others do", async t => {
    const repeater = createSocket("udp4").bind(0, host);
    await once(repeater, "listening");
    t.after(() => repeater.close());
    const env = { EPICS_CA_REPEATER_PORT: repeater.address().port, EPICS_CA_SERVER_PORT: 0 };
    for (const [Server, packet] of [[CaSnooperServer, search("PV")], [CaswServer, beacon(5064, 0x7f000001)]]) {
        const { server, windows } = createTool(Server, env, ["1-1", "1-2"]);
        server.createServer();
        t.after(server.closeServer);
        await once(server.udpServer, "listening");
        const receive = async count => {
            repeater.send(packet, server.udpServer.address().port, host);
            await until("the packet", () => windows["1-2"].batches.length === count);
        };
        windows["1-1"].isReading = false;
        await receive(1);
        assert.deepEqual(windows["1-1"].batches, [], Server.name);
        windows["1-1"].isReading = true;
        await receive(2);
        assert.equal(windows["1-1"].batches.length, 1, Server.name);
    }
});

test("the windows of a tool are told when it cannot listen any more", async t => {
    const other = createSocket("udp4").bind(0, host);
    await once(other, "listening");
    t.after(() => other.close());
    const env = { EPICS_CA_REPEATER_PORT: other.address().port, EPICS_CA_SERVER_PORT: 0 };
    for (const [Server, message] of [[CaSnooperServer, "CA snooper service has stopped"], [CaswServer, "casw service has stopped"]]) {
        const { server, windows } = createTool(Server, env, ["1-1", "1-2"]);
        server.createServer();
        t.after(server.closeServer);
        await once(server.udpServer, "listening");
        server.udpServer.emit("error", new Error("the network is down"));
        assert.deepEqual(Object.values(windows).map(({ errors }) => errors), [[message], [message]]);
        // a window that asks again gets a new socket, see MainProcess
        assert.equal(server.udpServer, undefined);
    }
});

test("Casw registers at the CA repeater until it is confirmed, and again when the repeater may be another one", async t => {
    const repeater = createSocket("udp4").bind(0, host);
    await once(repeater, "listening");
    t.after(() => repeater.close());
    const registrations = [];
    repeater.on("message", (packet, { port }) => registrations.push({ command: packet.readUInt16BE(0), address: [...packet.subarray(12)], port }));
    const { server, windows } = createTool(CaswServer, { EPICS_CA_REPEATER_PORT: repeater.address().port, EPICS_CA_SERVER_PORT: 5064 });
    t.after(server.closeServer);
    // the clock of the test, the sockets need no timers
    const { setTimeout: realSetTimeout } = globalThis;
    const pause = () => new Promise(resolve => realSetTimeout(resolve, 5));
    const count = async expected => {
        for (let i = 0; i < 100 && registrations.length < expected; i++) await pause();
        await pause();
        assert.equal(registrations.length, expected);
    };
    t.mock.timers.enable({ apis: ["setTimeout"] });
    server.createServer();
    await count(1);
    assert.deepEqual(registrations[0], { command: REPEATER_REGISTER, address: [127, 0, 0, 1], port: server.udpServer.address().port });
    for (const expected of [2, 3]) {
        t.mock.timers.tick(1000);
        await count(expected);
    }
    const confirmed = once(server.udpServer, "message");
    repeater.send(message(REPEATER_CONFIRM), registrations[0].port, host);
    await confirmed;
    t.mock.timers.tick(19000);
    await count(3);
    t.mock.timers.tick(1000);
    await count(4);
    t.mock.timers.tick(1000);
    await count(5);

    const received = once(server.udpServer, "message");
    repeater.send(beacon(5064, 0x7f000001), registrations[0].port, host);
    await received;
    t.mock.timers.tick(100);
    assert.deepEqual(windows["1-1"].batches.map(batch => batch.map(({ ip, port }) => [ip, port])), [[["127.0.0.1", 5064]]]);
    server.stopCaswServer("1-1");
    t.mock.timers.tick(60000);
    await count(5);
});

test("a tool that cannot start says its own name", () => {
    assert.deepEqual(createTool(CaswServer, undefined).windows["1-1"].errors, ["Failed to start casw service"]);
    assert.deepEqual(createTool(CaSnooperServer, undefined).windows["1-1"].errors, ["Failed to start CA snooper service"]);
});
