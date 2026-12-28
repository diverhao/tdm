// PVs of the display windows against small CA and PVA servers on loopback, with the real epics-tca library.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createMain } = require("./support/main.cjs");
const { createDisplay } = require("./support/display.cjs");
const { Channel_ACCESS_RIGHTS, ChannelSeverity } = require("../dist/common/Epics");
const { EpicsMonitor } = require("../dist/mainProcess/channel/EpicsMonitor");
const { createContext, tickUntil, tickSeconds, settle, until, connect, CA, CaServer, caMessage, caTimeDouble, PVA, PvaServer, pvaMessage, statusError, uint32 } = require("./support/epics-servers.cjs");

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

/** The server refuses to send updates, all other requests are answered. */
function refuseSubscriptions(server, context, protocol) {
    const answer = server.onRequest;
    const refusal = { count: 0, end: () => server.onRequest = answer };
    server.onRequest = (request, socket) => {
        const { command, type, count, cid, id } = request;
        if (command !== (protocol === "ca" ? CA.EVENT_ADD : PVA.MONITOR)) return answer(request, socket);
        refusal.count++;
        socket.write(protocol === "ca"
            ? caMessage(CA.ERROR, { cid: context.getChannel("PV", "ca").getChannelClientID(), id: 72, payload: caMessage(command, { type, count, cid, id }) })
            : pvaMessage(command, Buffer.concat([uint32(id), Buffer.from([8]), statusError("no")])));
        return true;
    };
    return refusal;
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

for (const [protocol, Server] of servers) {
    test(`${protocol}: a refused subscription does not look like a live value, and is requested again`, async t => {
        const { server, context, key, display } = await open(t, protocol, Server);
        const refusal = refuseSubscriptions(server, context, protocol);
        const window = display("1-1");
        window.renderer.connectChannel(key, "a");
        await tickUntil(t, "the refusal", () => refusal.count === 1);
        await settle();
        await window.flush();
        assert.equal(window.value(), undefined);
        const messages = [];
        const script = { readyState: 1, bufferedAmount: 0, send: text => messages.push(JSON.parse(text).dbrDataObj[key].value) };
        await window.server.getScriptMonitors().monitor(script, key, key);
        assert.equal(context.getChannel("PV", protocol).getMonitors().length, 0);
        // after 5 s, then after 10 s
        await tickSeconds(t, 6);
        assert.equal(refusal.count, 3);
        refusal.end();
        await tickSeconds(t, 5);
        await window.flush();
        assert.equal(window.value(), undefined);
        await window.connected("the widget");
        await tickSeconds(t, 0.2);
        assert.deepEqual(messages, [1.5]);
        assert.ok(context.getChannel("PV", protocol).getMonitors().length >= 1);
    });

    test(`${protocol}: a refused subscription is requested again as soon as the server is restarted`, async t => {
        const { server, context, key, display } = await open(t, protocol, Server);
        const refusal = refuseSubscriptions(server, context, protocol);
        const window = display("1-1");
        window.renderer.connectChannel(key, "a");
        // after 5, 10 and 30 s, the next one would come after 60 s
        await tickUntil(t, "the refusals", () => refusal.count === 4, 60);
        await server.tcp.refuse();
        await tickSeconds(t, 3);
        refusal.end();
        await server.tcp.listen();
        await window.connected("the widget");
        await tickSeconds(t, 70);
        assert.equal(context.getChannel("PV", protocol).getMonitors().filter(monitor => !monitor.isForProperties()).length, 1);
    });

    test(`${protocol}: an answer that comes together with the loss of the PV does not make it look connected`, async t => {
        const { server, context, key, display } = await open(t, protocol, Server);
        const window = display("1-1");
        window.renderer.connectChannel(key, "a");
        await window.connected("the widget");
        await window.flush();
        const answer = server.onRequest;
        const channel = context.getChannel("PV", protocol);
        const events = () => window.replies.map(({ event }) => event);
        const isRead = ({ command, subcommand }) => protocol === "ca" ? command === CA.READ_NOTIFY : command === PVA.GET && subcommand !== 8;
        server.onRequest = (request, socket) => {
            if (!isRead(request)) return answer(request, socket);
            server.answerSearch = false;
            socket.cork();
            if (!answer(request, socket)) server.reply(request, socket);
            const cid = channel.getChannelClientID();
            socket.write(protocol === "ca" ? caMessage(CA.SERVER_DISCONN, { cid })
                : pvaMessage(PVA.DESTROY_CHANNEL, Buffer.concat([uint32(channel.getChannelServerID()), uint32(cid)])));
            socket.uncork();
            return true;
        };
        window.replies.length = 0;
        assert.equal(await window.renderer.readChannel(key, "terminal"), undefined);
        await window.flush();
        assert.deepEqual(events().slice(-2), ["channel-disconnected", "channel-io-result"]);
        assert.equal(window.value(), undefined);
        assert.equal(window.renderer.getAccessRight(key), protocol === "ca" ? Channel_ACCESS_RIGHTS.READ_WRITE : Channel_ACCESS_RIGHTS.NOT_AVAILABLE);
    });
}

test("ca: metadata that a connected server never sends is asked for again, and nothing piles up", async t => {
    const { server, context, key, display } = await open(t, "ca", CaServer);
    const answer = server.onRequest;
    server.onRequest = ({ command }) => command === CA.READ_NOTIFY;
    const window = display("1-1");
    window.renderer.connectChannel(key, "a");
    const pending = () => context.getReadWriteIos().getPendingIds().length;
    await tickUntil(t, "the request", () => pending() === 1);
    for (let i = 2; i <= 5; i++) {
        window.renderer.handleIpcReconnected();
        window.server.resendAfterReconnect();
        await until("the next request", () => pending() === i);
    }
    server.onRequest = request => request.command === CA.ECHO ? false : request.command === CA.READ_NOTIFY;
    await tickSeconds(t, 30.5);
    assert.equal(pending(), 0);
    server.onRequest = answer;
    await window.connected("the widget");
});

test("ca: the value of the metadata does not look like a live one for ever when the server sends no update", async t => {
    const { server, key, display } = await open(t, "ca", CaServer);
    const answer = server.onRequest;
    let sendUpdate, isHeld = true;
    server.onRequest = (request, socket) => {
        const { command, type, id, mask } = request;
        if (command !== CA.EVENT_ADD || !isHeld) return answer(request, socket);
        // the value and the alarm, the other subscription is for the properties
        if (mask === 5) sendUpdate = () => socket.write(caMessage(CA.EVENT_ADD, { type, count: 1, cid: 1, id, payload: caTimeDouble(42) }));
        return true;
    };
    const first = display("1-1"), second = display("1-2");
    first.renderer.connectChannel(key, "a");
    await first.connected("the first window");
    await tickSeconds(t, 5);
    second.renderer.connectChannel(key, "a");
    await second.connected("the second window");
    assert.equal(first.value(), 1.5, "a slow start is not a fault");
    // the connection is not silent, the server answers the echo of the client
    await tickSeconds(t, 65, () => false, 500);
    assert.deepEqual([first.value(), second.value()], [undefined, undefined], "nobody knows the present value");
    isHeld = false;
    sendUpdate();
    await first.connected("the first window after the update", 42);
    await second.connected("the second window after the update", 42);
});

test("pva: a closed window takes its subscription along that never got a value, the other fields go on", async t => {
    const { server, context, key, display } = await open(t, "pva", PvaServer);
    const window = display("1-1");
    window.renderer.connectChannel(key, "a");
    await window.connected("the widget");
    server.onRequest = ({ command }) => command === PVA.MONITOR;
    const monitors = context.getChannel("PV", "pva").getMonitors();
    for (const id of ["1-2", "1-3"]) {
        const other = display(id);
        other.renderer.connectChannel(key + "/value", "a");
        await until("the subscription", () => monitors.length === 2);
        other.server.handleWindowClosed();
        assert.equal(monitors.length, 1);
    }
    await until("not cancelled", () => server.requested(PVA.DESTROY_REQUEST).length === 2);
    assert.equal(window.value(), 1.5);
});

test("a closed window does not wait for the first value of a subscription that others still need", async () => {
    const monitor = new EpicsMonitor();
    const { promise, resolve } = Promise.withResolvers();
    const listener = () => ({ onData: () => {}, onDisconnect: () => {} });
    const open = listener(), closed = listener(), late = listener();
    const waits = [open, closed].map(window => monitor.subscribe(window, () => promise));
    monitor.unsubscribe(closed);
    assert.equal(await Promise.race([waits[1], settle().then(() => "it still waits")]), false);
    waits.push(monitor.subscribe(late, () => assert.fail("a second subscription")));
    resolve({ getState: () => undefined, destroyHard: () => {} });
    assert.deepEqual([await waits[0], await waits[2]], [true, true]);
});

test("pva: a slow write is never done after it was reported as failed", async t => {
    const { server, key, display } = await open(t, "pva", PvaServer);
    const window = display("1-1");
    window.renderer.connectChannel(key, "a");
    await window.connected("the widget");
    const sendTypes = [];
    server.onRequest = (request, socket) => {
        if (request.command !== PVA.PUT || request.subcommand !== 8) return false;
        sendTypes.push(() => server.reply(request, socket));
        return true;
    };
    // the message to the main process takes 0.25 s
    const send = window.renderer.getIpc().sendFromRendererProcess;
    window.renderer.getIpc = () => ({ sendFromRendererProcess: (event, data) => { setTimeout(() => send(event, data), event === "pva-put" ? 250 : 0); } });
    const written = () => server.requested(PVA.PUT).filter(({ subcommand }) => subcommand === 0).length;
    for (const [index, delay, isWritten] of [[0, 0.8, true], [1, 1.1, false]]) {
        const before = written();
        let result;
        void window.renderer.put(key, 5).then(isSent => { result = isSent; });
        t.mock.timers.tick(250);
        await until("no request", () => sendTypes.length === index + 1);
        await tickSeconds(t, delay);
        assert.equal(result, isWritten ? undefined : false);
        sendTypes[index]();
        await settle();
        assert.equal(result, isWritten);
        assert.equal(written() - before, Number(isWritten));
    }
});

for (const isReversed of [false, true]) {
    test(`pva: quick writes of a script keep their order while the type of the PV is not known, its answers come in ${isReversed ? "another" : "the same"} order`, async t => {
        const { server, key, display } = await open(t, "pva", PvaServer);
        const channels = display("1-1").server;
        const requests = [];
        let isConnecting = true;
        server.onRequest = (request, socket) => {
            if (request.command !== PVA.GET_FIELD) return false;
            if (isConnecting) socket.write(pvaMessage(PVA.GET_FIELD, Buffer.concat([uint32(request.id), statusError("not yet")])));
            else requests.push(() => server.reply(request, socket));
            return true;
        };
        // the PV is connected without its type
        const monitoring = channels.monitor(key);
        await tickUntil(t, "the subscription", () => server.requested(PVA.MONITOR).length > 1);
        assert.equal(await monitoring, true);
        isConnecting = false;
        const writes = [1, 2].map(value => channels.putFromScript(key, value));
        await until("no requests", () => requests.length === 2);
        if (isReversed) requests.reverse();
        requests[0]();
        await settle();
        // the type is known now
        writes.push(channels.putFromScript(key, 3));
        await settle();
        requests[1]();
        assert.deepEqual(await Promise.all(writes), [true, true, true]);
        const values = server.requested(PVA.PUT).filter(({ subcommand }) => subcommand === 0).map(({ payload }) => payload.readDoubleLE(11));
        assert.deepEqual(values, [1, 2, 3]);
    });
}

test("pva: a write right after the PV is back does not overtake one that has waited for the PV", async t => {
    const { server, key, display } = await open(t, "pva", PvaServer);
    const channels = display("1-1").server;
    const monitoring = channels.monitor(key);
    await tickUntil(t, "the subscription", () => server.requested(PVA.MONITOR).length > 1);
    await monitoring;
    const answers = [];
    server.onRequest = (request, socket) => request.command === PVA.GET_FIELD && answers.push(() => server.reply(request, socket)) > 0;
    server.answerSearch = false;
    server.tcp.drop();
    await until("the PV is not lost", () => !channels.getChannelAgent(key).isConnected());
    const writes = [channels.putFromScript(key, 1)];
    server.answerSearch = true;
    await tickSeconds(t, 0.8, () => answers.length === 1, 20);
    // connected again, but its type is not known yet
    writes.push(channels.putFromScript(`${key}/value`, 2));
    await until("no request", () => answers.length === 2);
    for (const answer of answers) {
        answer();
        await settle();
    }
    assert.deepEqual(await Promise.all(writes), [true, true]);
    const values = server.requested(PVA.PUT).filter(({ subcommand }) => subcommand === 0).map(({ payload }) => payload.readDoubleLE(11));
    assert.deepEqual(values, [1, 2]);
});

test("pva: the writes of a script to several PVs reach the server in their order", async t => {
    const { server, display } = await open(t, "pva", PvaServer);
    const channels = display("1-1").server;
    const names = ["ENABLE", "GO"], monitoring = names.map(name => channels.monitor(`pva://${name}`));
    await tickUntil(t, "the subscriptions", () => server.requested(PVA.MONITOR).length > 3);
    await Promise.all(monitoring);
    // before each value the server tells its type, here in a packet of its own
    let answers = Promise.resolve();
    server.onRequest = (request, socket) => {
        if (request.command !== PVA.PUT || request.subcommand !== 8) return false;
        answers = answers.then(settle).then(() => server.reply(request, socket));
        return true;
    };
    // the script has sent all of them at once
    const writes = [["ENABLE", 0], ["ENABLE", 1], ["GO", 2]].map(([name, value]) => channels.putFromScript(`pva://${name}`, value));
    assert.deepEqual(await Promise.all(writes), [true, true, true]);
    const values = server.requested(PVA.PUT).filter(({ subcommand }) => subcommand === 0).map(({ payload }) => payload.readDoubleLE(11));
    assert.deepEqual(values, [0, 1, 2]);
});

test("the EPICS statistics tell a PV of the other protocol from one with the same name", async t => {
    const ca = await new CaServer().start(), pva = await new PvaServer().start();
    const context = await createContext(t, { ca, pva });
    const { agents, profile } = createMain(context);
    await Promise.all([connect(t, context, "A", "ca"), connect(t, context, "A", "pva")]);
    ca.answerSearch = pva.answerSearch = false;
    for (const protocol of ["ca", "pva"]) void context.createChannel("ABSENT", protocol);
    // the traffic of the last second has an entry for each connection
    t.mock.timers.tick(1000);
    const names = () => Object.values(agents.generateEpicsStats().tcp).map(({ channels }) => channels);
    assert.deepEqual(names(), [["A"], ["pva://A"], ["ABSENT", "pva://ABSENT"]]);
    profile.defaultProtocol = "PVA";
    assert.deepEqual(names(), [["ca://A"], ["A"], ["ca://ABSENT", "ABSENT"]]);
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
