// PVs of the display windows against small CA and PVA servers on loopback, with the real epics-tca library.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createMain } = require("./support/main.cjs");
const { createDisplay } = require("./support/display.cjs");
const { Channel_ACCESS_RIGHTS, ChannelSeverity } = require("../dist/common/Epics");
const { createContext, tickUntil, tickSeconds, settle, CA, CaServer, caMessage, caTimeDouble, PVA, PvaServer } = require("./support/epics-servers.cjs");

const WRITE = 4;
const ECA_NORDACCESS = 368;
const servers = [["ca", CaServer], ["pva", PvaServer]];

/** The metadata has more fields than the DBR_TIME sample of the test server. */
function answerMetadata(server) {
    server.onRequest = ({ command, type, id }, socket) => {
        if (command !== CA.READ_NOTIFY || type !== 34) return false;
        const payload = Buffer.alloc(88);
        payload.write("mm", 8);
        payload.writeDoubleBE(server.value, 80);
        socket.write(caMessage(CA.READ_NOTIFY, { type, count: 1, cid: 1, id, payload }));
        return true;
    };
}

async function open(t, protocol, Server) {
    const server = await new Server().start();
    if (protocol === "ca") answerMetadata(server);
    const context = await createContext(t, { [protocol]: server });
    const shared = createMain(context);
    const key = protocol + "://PV";
    const display = id => {
        const window = createDisplay(t, shared, id);
        const value = () => window.renderer.getWidgetValue(key);
        const connected = (description, expected = 1.5) => tickUntil(t, description, () => {
            void window.flush();
            return value() === expected;
        }, 15);
        return { ...window, value, connected };
    };
    return { server, context, shared, key, display };
}

for (const [protocol, Server] of servers) {
    test(`${protocol}: a window that is opened while the server is away connects when it is back`, async t => {
        const { server, key, display } = await open(t, protocol, Server);
        const first = display("1-1"), second = display("1-2");
        first.renderer.connectChannel(key, "a");
        await first.connected("the first window");
        await server.tcp.refuse();
        await tickUntil(t, "the loss of the connection", () => first.value() === undefined);
        second.renderer.connectChannel(key, "b");
        await tickSeconds(t, 1);
        assert.equal(second.value(), undefined);
        const requests = second.requests.length;
        await server.tcp.listen();
        await first.connected("the first window again");
        await second.connected("the second window");
        assert.equal(second.requests.length, requests + 1, "the first request for the metadata is answered, then the monitor starts");
    });

    test(`${protocol}: a short read of a PV that is away has its own time limit`, async t => {
        const { server, context, key, display } = await open(t, protocol, Server);
        server.answerSearch = false;
        const window = display("1-1");
        let reading = window.server.get(key, 1);
        window.renderer.connectChannel(key, "a");
        const createChannel = t.mock.method(context, "createChannel");
        await tickSeconds(t, 1.1);
        assert.equal(await reading, undefined);
        // the other way round: the read must end although the widget waits without a limit
        reading = window.server.get(key, 1);
        await tickSeconds(t, 1.1);
        assert.equal(await reading, undefined);
        assert.equal(createChannel.mock.callCount(), 0, "there is only one search");
        server.answerSearch = true;
        await window.connected("the widget");
        // the search ends with its last user
        server.answerSearch = false;
        const absent = window.server.get(protocol + "://ABSENT", 0.5);
        assert.notEqual(context.getChannel("ABSENT", protocol), undefined);
        await tickSeconds(t, 0.6);
        assert.equal(await absent, undefined);
        assert.equal(context.getChannel("ABSENT", protocol), undefined);
    });

    test(`${protocol}: a PV that is never found does not keep the windows that are closed`, async t => {
        const { server, key, display } = await open(t, protocol, Server);
        server.answerSearch = false;
        const window = display("1-1");
        window.renderer.connectChannel(key, "a");
        await settle();
        const { requests } = window.server.getChannelAgent(key).connection;
        assert.equal(requests.size, 1);
        for (const id of ["1-2", "1-3"]) {
            const other = display(id);
            other.renderer.connectChannel(key, "a");
            const monitoring = other.server.monitor(key);
            const reading = other.server.get(key, 0);
            await settle();
            assert.equal(requests.size, 4);
            other.server.handleWindowClosed();
            assert.equal(await monitoring, undefined);
            assert.equal(await reading, undefined);
            assert.equal(requests.size, 1, "only the first window still waits");
        }
        server.answerSearch = true;
        await window.connected("the first window");
    });

    test(`${protocol}: a script still gets its value after the page of its window was connected again`, async t => {
        const { server, key, display } = await open(t, protocol, Server);
        server.answerSearch = false;
        const window = display("1-1");
        window.renderer.connectChannel(key, "a");
        await settle();
        const reading = window.server.get(key, 30);
        const lost = window.server.get(key, 0);
        window.server.resendAfterReconnect();
        window.renderer.handleIpcReconnected();
        assert.equal(await lost, undefined, "nobody waits for this one any more");
        const { requests } = window.server.getChannelAgent(key).connection;
        assert.equal(requests.size, 2);
        server.answerSearch = true;
        await window.connected("the widget");
        const value = await reading;
        assert.equal(value.value, 1.5);
        assert.equal(requests.size, 0);
    });

    test(`${protocol}: a monitor that is requested while the server is away starts when it is back`, async t => {
        const { server, key, display } = await open(t, protocol, Server);
        const window = display("1-1");
        const meta = window.server.getMeta(key, 0);
        await tickUntil(t, "the metadata", () => window.server.getChannelAgent(key) && server.requests.length > 3);
        await meta;
        await server.tcp.refuse();
        await settle();
        const monitoring = window.server.monitor(key);
        await tickSeconds(t, 1);
        await server.tcp.listen();
        await tickUntil(t, "the first sample", () => {
            void window.flush();
            return window.replies.some(reply => reply.event === "new-channel-data");
        }, 15);
        assert.ok(await monitoring);
    });
}

test("a CA write is not acknowledged, so a busy record cannot hold back a later write", async t => {
    const { server, key, display } = await open(t, "ca", CaServer);
    const window = display("1-1");
    window.renderer.connectChannel(key, "a");
    await window.connected("the widget");
    assert.equal(await window.renderer.put(key, 2), true);
    assert.equal(await window.renderer.put(key, 3), true);
    assert.equal(await window.server.put(key, [1, 2]), false, "the PV is no array");
    await settle();
    assert.equal(server.requested(WRITE).length, 2);
    assert.equal(server.requested(CA.WRITE_NOTIFY).length, 0);

    // the write of a script leaves before the channel is closed again
    const writing = window.server.put("ca://ONCE", 4);
    await tickSeconds(t, 0.5);
    assert.equal(await writing, true);
    await settle();
    assert.equal(server.requested(WRITE).length, 3);
});

test("a changed access right reaches the windows, and nothing is written without permission", async t => {
    const { server, context, key, display } = await open(t, "ca", CaServer);
    const window = display("1-1");
    window.renderer.connectChannel(key, "a");
    await window.connected("the widget");
    const setAccess = async right => {
        const cid = context.getChannel("PV", "ca").getChannelClientID();
        for (const socket of server.tcp.connections) socket.write(caMessage(CA.ACCESS_RIGHTS, { cid, id: right }));
        await settle();
    };
    await setAccess(Channel_ACCESS_RIGHTS.READ_ONLY);
    assert.equal(window.renderer.getAccessRight(key), Channel_ACCESS_RIGHTS.READ_ONLY);
    assert.equal(await window.renderer.put(key, 2), false);
    assert.equal(server.requested(WRITE).length, 0);
    await setAccess(Channel_ACCESS_RIGHTS.READ_WRITE);
    assert.equal(window.renderer.getAccessRight(key), Channel_ACCESS_RIGHTS.READ_WRITE);
    assert.equal(await window.renderer.put(key, 2), true);
    assert.equal(window.replies.filter(reply => reply.event === "channel-access-right").length, 2);
});

test("a PV without read permission is not shown as 0, and connects when the permission is given", async t => {
    const { server, context, key, display } = await open(t, "ca", CaServer);
    let access = Channel_ACCESS_RIGHTS.NO_ACCESS;
    const answer = server.onRequest;
    server.onRequest = (request, socket) => {
        const { command, cid, type, id } = request;
        if (command === CA.CREATE_CHAN) {
            server.create(cid, socket, { access });
            return true;
        }
        if (command === CA.READ_NOTIFY && !(access & 1)) {
            socket.write(caMessage(command, { type, count: 1, cid: ECA_NORDACCESS, id, payload: caTimeDouble(0) }));
            return true;
        }
        return answer(request, socket);
    };
    const window = display("1-1");
    window.renderer.connectChannel(key, "a");
    await tickSeconds(t, 5);
    assert.equal(window.value(), undefined);
    assert.equal(window.renderer.getWidgetSeverity(key), ChannelSeverity.NOT_CONNECTED);
    assert.equal(server.requested(CA.CREATE_CHAN).length, 1, "the channel stays while it waits for the permission");
    assert.equal(server.requested(CA.READ_NOTIFY).length, 0);

    // the server is restarted in the meantime, still without permission
    await server.tcp.refuse();
    await server.tcp.listen();
    await tickUntil(t, "the channel again", () => server.requested(CA.CREATE_CHAN).length === 2, 15);
    access = Channel_ACCESS_RIGHTS.READ_ONLY;
    const { cid } = server.requested(CA.CREATE_CHAN)[1];
    await tickUntil(t, "created", () => context.getChannel("PV", "ca").getStateStr() === "CREATED");
    for (const socket of server.tcp.connections) socket.write(caMessage(CA.ACCESS_RIGHTS, { cid, id: access }));
    await window.connected("the widget");
    assert.equal(window.renderer.getUnit(key), "mm");
    assert.equal(window.renderer.getAccessRight(key), Channel_ACCESS_RIGHTS.READ_ONLY);
});

test("the windows are told when the EPICS client ends", async t => {
    const { context, key, display } = await open(t, "ca", CaServer);
    const window = display("1-1");
    window.renderer.connectChannel(key, "a");
    await window.connected("the widget");
    context.destroyHard();
    assert.equal(window.value(), undefined);
    assert.equal(window.renderer.getWidgetSeverity(key), ChannelSeverity.NOT_CONNECTED);
    assert.equal(await window.server.get(key, 1), undefined);
});

test("pva: a write that the server accepts with a warning is successful", async t => {
    const { server, key, display } = await open(t, "pva", PvaServer);
    const window = display("1-1");
    window.renderer.connectChannel(key, "a");
    await window.connected("the widget");
    const channel = window.server.getChannelAgent(key).connection.channel;
    const results = [1, 2, 3].map(type => ({ type, message: "limit" }));
    channel.putPva = async () => results.shift();
    assert.equal(await window.server.put(key, 1), true);
    assert.equal(await window.server.put(key, 1), false);
    assert.equal(await window.server.put(key, 1), false);
    assert.equal(server.requested(PVA.PUT).length, 0);
});
