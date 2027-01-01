// Units, limits, precision and state names that are changed in a running IOC, over Channel Access.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createMain } = require("./support/main.cjs");
const { createDisplay } = require("./support/display.cjs");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { type_log_levels } = require("epics-tca");
const { createContext, tickSeconds, tickUntil, settle, until, CA, CaServer, caMessage, caTimeDouble } = require("./support/epics-servers.cjs");

const TIME_DOUBLE = 20, CTRL_DOUBLE = 34, PROPERTY = 8;

/** A CA server whose PVs have the same unit. It can change, as after a caput to EGU. */
class UnitServer extends CaServer {
    unit = "mm";
    subscriptions = new Map();

    ctrlDouble() {
        const payload = Buffer.alloc(88);
        payload.write(this.unit, 8);
        payload.writeDoubleBE(this.value, 80);
        return payload;
    }

    reply(request, socket) {
        const { command, id, type, mask } = request;
        if (command === CA.EVENT_CANCEL) this.subscriptions.delete(id);
        if (type !== CTRL_DOUBLE || ![CA.READ_NOTIFY, CA.EVENT_ADD].includes(command)) {
            super.reply(request, socket);
            return;
        }
        const send = () => socket.write(caMessage(command, { type, count: 1, cid: 1, id, payload: this.ctrlDouble() }));
        if (mask === PROPERTY) this.subscriptions.set(id, send);
        send();
    }

    changeUnit(unit) {
        this.unit = unit;
        for (const send of this.subscriptions.values()) send();
    }

    propertyRequests = () => this.requested(CA.EVENT_ADD).filter(({ mask }) => mask === PROPERTY);
    valueRequests = () => this.requested(CA.EVENT_ADD).filter(({ mask }) => mask !== PROPERTY);
}

async function open(t, options) {
    const server = await new UnitServer().start();
    const context = await createContext(t, { ca: server, ...options });
    const shared = createMain(context);
    const window = (id, names) => {
        const display = createDisplay(t, shared, id);
        for (const name of names) display.renderer.connectChannel(name, "a");
        const units = () => names.map(name => display.renderer.getUnit(name));
        const values = () => names.map(name => display.renderer.getWidgetValue(name));
        const isConnected = () => { void display.flush(); return values().every(value => value === server.value); };
        return { ...display, units, isConnected, connected: () => tickUntil(t, "the PVs of " + id, isConnected, 15, 50) };
    };
    const monitors = name => context.getChannel(name, "ca")?.getMonitors().length ?? 0;
    return { server, context, shared, window, monitors };
}

test("each PV gets one property monitor after its value, in small groups, and all windows get the changes", async t => {
    const { server, window, monitors } = await open(t);
    const names = Array.from({ length: 120 }, (_, index) => `PV${index}`);
    // One second after its first sample each PV gets its property monitor. The clock stands still until all samples have
    // arrived, also on a busy computer. They have another value than the answers before.
    const samples = [];
    server.value = 1;
    server.onRequest = (request, socket) => request.command === CA.EVENT_ADD && samples.push(() => server.reply(request, socket)) > 0;
    const first = window("1-1", names);
    await tickUntil(t, "the monitors", () => samples.length === 120, 15, 50);
    server.onRequest = () => false;
    server.value = 1.5;
    for (const send of samples) send();
    await until("the samples", first.isConnected);
    await tickSeconds(t, 0.8);
    await settle();
    assert.equal(server.propertyRequests().length, 0, "the values come first");
    // all of them join the queue, and it starts its first group
    for (const time of [200, 10]) t.mock.timers.tick(time);
    await until("the first group", () => server.propertyRequests().length >= 50);
    await settle();
    assert.equal(server.propertyRequests().length, 50);
    await tickUntil(t, "all groups", () => server.propertyRequests().length === 120, 3, 10);
    assert.deepEqual([...new Set(server.propertyRequests().map(({ type, count }) => `${type} ${count}`))], [`${CTRL_DOUBLE} 1`]);

    const second = window("1-2", ["PV0", "PV1"]);
    await second.connected();
    await tickSeconds(t, 2);
    assert.equal(server.propertyRequests().length, 120, "one for each PV, not for each window");
    first.replies.length = 0;
    server.changeUnit("cm");
    await until("the new unit", () => [...first.units(), ...second.units()].every(unit => unit === "cm"));
    assert.equal(first.replies.filter(({ event }) => event === "ca-get-meta-result").length, 120);
    assert.deepEqual([first.renderer.getWidgetValue("PV5"), first.renderer.getSnapshot("PV5").value], [1.5, 1.5]);
    // the same properties again are no news
    server.changeUnit("cm");
    await settle();
    assert.equal(first.replies.filter(({ event }) => event === "ca-get-meta-result").length, 120);

    first.server.handleWindowClosed();
    await settle();
    assert.deepEqual([server.subscriptions.size, monitors("PV0"), monitors("PV2")], [2, 2, 0]);
    second.server.handleWindowClosed();
    await settle();
    assert.equal(monitors("PV0"), 0);
});

test("a PV that only a script reads has no property monitor, and it ends with the last window", async t => {
    const { server, shared, window, monitors } = await open(t);
    const messages = [];
    const client = { readyState: 1, bufferedAmount: 0, send: text => messages.push(JSON.parse(text).dbrDataObj.PV) };
    const page = window("1-1", []);
    void page.server.getScriptMonitors().monitor(client, "ca://PV", "PV");
    await tickUntil(t, "the script", () => messages.length > 0, 15);
    await tickSeconds(t, 2);
    assert.deepEqual([server.valueRequests().length, server.propertyRequests().length], [1, 0]);

    // a short read or write of a window does not change this
    page.renderer.connectChannel("PV", "a");
    await tickUntil(t, "the widget", page.isConnected);
    await tickUntil(t, "the property monitor", () => server.subscriptions.size === 1);
    server.changeUnit("cm");
    await until("the new unit", () => page.renderer.getUnit("PV") === "cm");
    page.renderer.destroyAllChannels();
    await settle();
    assert.deepEqual([server.subscriptions.size, monitors("PV")], [0, 1]);
    assert.equal(messages.some(message => "units" in message), false);
    page.server.getScriptMonitors().removeAll();
    assert.equal(shared.agents.getChannelAgents().size, 0);
});

test("after a reconnect there is again one property monitor, and a window closed before it starts leaves none", async t => {
    const { server, context, window, monitors } = await open(t);
    const first = window("1-1", ["PV"]);
    await first.connected();
    for (let count = 1; count <= 4; count++) {
        await tickUntil(t, "a property monitor", () => server.propertyRequests().length === count);
        await until("its answer", () => monitors("PV") === 2);
        server.unit = `mm${count}`;
        server.subscriptions.clear();
        server.tcp.drop();
        await tickUntil(t, "the loss", () => !first.renderer.getChannel("ca://PV").isConnected());
        assert.equal(monitors("PV"), 1);
        await first.connected();
        await tickUntil(t, "the unit after the restart", () => first.units()[0] === server.unit);
    }
    first.server.handleWindowClosed();
    const requests = server.propertyRequests().length;
    await tickSeconds(t, 3);
    assert.equal(server.propertyRequests().length, requests);
    assert.deepEqual(Object.keys(context.getResolvedChannelsByName()), []);
});

/** Replace the answer to a property monitor. */
function answerPropertyMonitors(server, answer) {
    server.onRequest = (request, socket) => {
        if (request.command !== CA.EVENT_ADD || request.mask !== PROPERTY) return false;
        answer(request, socket);
        return true;
    };
}

test("a server that refuses property monitors is no error, and nothing is cancelled that it does not have", async t => {
    const { server, window, monitors } = await open(t, { logLevel: type_log_levels.error });
    const errors = [];
    t.mock.method(console, "log", (...args) => errors.push(args.join(" ")));
    t.mock.method(console, "error", (...args) => errors.push(args.join(" ")));
    const ECA_BADMASK = 330, ECA_GETFAIL = 152;
    answerPropertyMonitors(server, ({ type, count, cid, id }, socket) => {
        // one PV has the monitor, but it only gets an error
        if (cid % 2) {
            socket.write(caMessage(CA.EVENT_ADD, { type, count, cid: ECA_GETFAIL, id, payload: server.ctrlDouble() }));
            return;
        }
        const header = caMessage(CA.EVENT_ADD, { type, count, cid, id });
        socket.write(caMessage(CA.ERROR, { cid: 1, id: ECA_BADMASK, payload: Buffer.concat([header, Buffer.from("bad mask")]) }));
    });
    const page = window("1-1", ["PV1", "PV2"]);
    await page.connected();
    await tickUntil(t, "the requests", () => server.propertyRequests().length === 2);
    await settle();
    page.replies.length = 0;
    await tickSeconds(t, 5);
    assert.deepEqual(page.replies, []);
    assert.equal(page.isConnected(), true);
    page.server.handleWindowClosed();
    await settle();
    // the value of each PV, and the property monitor that has got an error
    assert.equal(server.requested(CA.EVENT_CANCEL).length, 3);
    assert.deepEqual([monitors("PV1"), monitors("PV2"), server.tcp.accepted], [0, 0, 1]);
    assert.deepEqual(errors.filter(line => /error/i.test(line)), []);
});

test("a server that closes the connection because of property monitors is not asked again and again", async t => {
    const { server, window } = await open(t);
    answerPropertyMonitors(server, (_, socket) => socket.destroy());
    const page = window("1-1", ["PV1", "PV2", "PV3"]);
    await page.connected();
    await tickSeconds(t, 30);
    assert.equal(server.tcp.accepted, 3, "it was asked on two connections");
    assert.equal(page.isConnected(), true);
});

/** A gateway that does not answer the property monitors of the first PV, and can lose a PV without closing the connection. */
async function openGateway(t) {
    const opened = await open(t);
    const { server } = opened;
    const CREATE_CH_FAIL = 26;
    // the ID that the client has given to each PV
    const clientIDs = new Map(), create = server.create.bind(server);
    let socket;
    server.create = (cid, newSocket) => {
        socket = newSocket;
        clientIDs.set(server.nextServerID, cid);
        create(cid, socket);
    };
    const firstPv = () => Math.min(...clientIDs.values());
    server.onRequest = ({ command, mask, cid }) => command === CA.EVENT_ADD && mask === PROPERTY && clientIDs.get(cid) === firstPv();
    return { ...opened, loseFirstPv: () => socket.write(caMessage(CREATE_CH_FAIL, { cid: firstPv() })) };
}

test("a gateway that loses one PV again and again is still asked for the properties of the others", async t => {
    const { server, window, loseFirstPv } = await openGateway(t);
    const page = window("1-1", ["PV1", "PV2"]);
    await page.connected();
    for (let count = 2; count <= 5; count++) {
        await tickUntil(t, "the requests", () => server.propertyRequests().length === count);
        await settle();
        loseFirstPv();
        await tickUntil(t, "the loss", () => !page.isConnected(), 5, 10);
        await page.connected();
    }
    assert.equal(server.tcp.accepted, 1);
    server.changeUnit("cm");
    await tickUntil(t, "the new unit", () => page.units()[1] === "cm");
});

test("windows that come and go leave nothing behind when the server never answers", async t => {
    const { server, shared, window, monitors } = await openGateway(t);
    const client = { readyState: 1, bufferedAmount: 0, send() {} };
    // a script keeps the PV
    void window("1-1", []).server.getScriptMonitors().monitor(client, "ca://PV", "PV");
    for (let count = 1; count <= 5; count++) {
        const page = window(`2-${count}`, ["PV"]);
        await page.connected();
        await tickUntil(t, "the request", () => server.propertyRequests().length === count);
        page.server.handleWindowClosed();
    }
    await tickSeconds(t, 15);
    assert.equal(monitors("PV"), 1);
    await settle();
    assert.equal(server.requested(CA.EVENT_CANCEL).length, 5);
    assert.equal(shared.agents.getChannelAgents().size, 1);
});

test("a change that arrives together with the answer to a read is not lost", async t => {
    const { server, window } = await open(t);
    const first = window("1-1", ["PV"]);
    await first.connected();
    await tickUntil(t, "the property monitor", () => server.subscriptions.size === 1);
    await settle();
    server.onRequest = ({ command, type, id }, socket) => {
        if (command !== CA.READ_NOTIFY || type !== CTRL_DOUBLE) return false;
        const reply = caMessage(command, { type, count: 1, cid: 1, id, payload: server.ctrlDouble() });
        const [subscription] = server.subscriptions.keys();
        server.unit = "cm";
        socket.write(Buffer.concat([reply, caMessage(CA.EVENT_ADD, { type, count: 1, cid: 1, id: subscription, payload: server.ctrlDouble() })]));
        return true;
    };
    const second = window("1-2", ["PV"]);
    await second.connected();
    await settle();
    assert.deepEqual([first.units(), second.units()], [["cm"], ["cm"]]);
});

test("a change between the opening of a window and the property monitor reaches the window", async t => {
    const { server, window } = await open(t);
    const page = window("1-1", ["PV"]);
    await page.connected();
    assert.deepEqual(page.units(), ["mm"]);
    server.unit = "cm";
    await tickUntil(t, "the new unit", () => page.units()[0] === "cm");
});

test("a window that cannot take messages gets only the last of the changes later", async t => {
    const { server, window } = await open(t);
    const display = window("1-1", ["PV"]);
    await display.connected();
    await tickUntil(t, "the monitor", () => server.propertyRequests().length === 1, 3);
    await settle();
    display.replies.length = 0;
    display.agent.isConnected = false;
    display.agent.client = {};
    for (const unit of ["cm", "m", "km"]) server.changeUnit(unit);
    await settle();
    await tickSeconds(t, 0.5);
    assert.deepEqual(display.replies, []);
    display.agent.isConnected = true;
    await tickUntil(t, "the unit", () => display.units()[0] === "km", 1);
    assert.equal(display.replies.filter(({ event }) => event === "ca-get-meta-result").length, 1);
    assert.equal(display.renderer.getWidgetValue("PV"), server.value);
});

test("a button sends the present number of its state after the states of a running PV were renamed", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const key = "ca://M";
    const display = await openLiveDisplay(t, { [key]: { type: "ENUM", labels: ["Idle", "Run", "Stop"] } }, [
        widgetTdl("ChoiceButton", "ChoiceButton_1", { channelNames: [key], text: { useChannelItems: true }, style: { left: 10, top: 10, width: 300, height: 30 } }),
        widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: [key], style: { left: 10, top: 50, width: 300, height: 30 } }),
    ]);
    const { page, ioc, operator, element, settle, writes, text } = display;
    const button = name => page.all(undefined, element("ChoiceButton_1")).filter(node => page.text(node) === name).at(-1);
    t.mock.timers.tick(1000);
    t.mock.timers.tick(1);
    await settle();
    assert.equal(ioc.countPropertyMonitors(key), 1);
    ioc.set(key, { labels: ["Idle", "Stop", "Run"] });
    await settle();
    operator.click(button("Stop"));
    assert.deepEqual(await writes(), [[key, 1]]);
    await settle();
    assert.equal(text("TextUpdate_1"), "Stop");
});
