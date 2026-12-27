// Updates that a real server sends, through the connection, the monitor and the decoders.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { settle, until, tickUntil, connect, createContext, PVA, PvaServer, pvaMessage, statusOk, statusError, uint32 } = require("../support/epics-servers.cjs");
const { createMain } = require("../support/main.cjs");

const hex = text => Buffer.from(text.replaceAll(/\s+/g, ""), "hex");
const name = text => Buffer.from([text.length, ...Buffer.from(text)]).toString("hex");

/** A server with one PV whose type and updates are given as bytes. */
async function createServer(typeHex, firstUpdate) {
    const server = await new PvaServer().start();
    const send = (socket, command, id, ...payload) => socket.write(pvaMessage(command, Buffer.concat([uint32(id), ...payload])));
    server.onRequest = ({ command, id, subcommand }, socket) => {
        if (command === PVA.GET_FIELD) send(socket, command, id, statusOk, hex(typeHex));
        else if (command === PVA.MONITOR && subcommand === 0x08) send(socket, command, id, Buffer.from([0x08]), statusOk, hex(typeHex));
        else if (command === PVA.MONITOR && subcommand === 0x44) {
            server.update = update => send(socket, command, id, Buffer.from([0x00]), hex(update));
            server.update(firstUpdate);
        } else return false;
        return true;
    };
    return server;
}

test("an image PV without a frame is subscribed, and the first frame arrives later", async t => {
    // {value: union {byteValue: byte[], ubyteValue: ubyte[]}, uniqueId: int}
    const type = `80 00 02 ${name("value")} 81 00 02 ${name("byteValue")} 28 ${name("ubyteValue")} 2c ${name("uniqueId")} 22`;
    // pvDatabase servers mark the whole structure in the first update, also the union without a selected member
    const server = await createServer(type, "01 01 ff 07000000 00");
    const context = await createContext(t, { pva: server });
    const channel = await connect(t, context, "IMAGE", "pva");
    const updates = [];
    const monitor = await channel.createMonitorPva(undefined, "", monitor => updates.push(monitor.getPvaData()));
    assert.equal(monitor?.getStateStr(), "SUBSCRIBED");
    assert.deepEqual(updates, [{ value: { index: -1, value: undefined }, uniqueId: 7 }]);

    server.update("01 06 01 03 0a14ff 08000000 00");
    await settle();
    assert.deepEqual(updates[1], { value: { index: 1, value: [10, 20, 255] }, uniqueId: 8 });
});

test("a unit that is not ASCII, a NaN value and a variant union array do not stop the updates", async t => {
    // {value: double, units: string, items: any[]}
    const type = `80 00 03 ${name("value")} 43 ${name("units")} 60 ${name("items")} 8a`;
    const server = await createServer(type, "01 01 000000000000f87f 03c2b043 02 01 22 07000000 00 00");
    const context = await createContext(t, { pva: server });
    const channel = await connect(t, context, "TEMPERATURE", "pva");
    const updates = [];
    await channel.createMonitorPva(undefined, "", monitor => updates.push(monitor.getPvaData()));
    server.update("01 02 000000000000f83f 00");
    await settle();
    assert.deepEqual(updates, [
        { value: NaN, units: "\u00b0C", items: [{ type: { typeIndex: "0x22" }, value: 7 }, {}] },
        { value: 1.5 },
    ]);
});

/** Two fields of one PV in a display, and what the display gets for them. */
async function showFields(t, pva) {
    const context = await createContext(t, { pva });
    const { agents } = createMain(context);
    const [value, flag] = ["value", "flag"].map(field => {
        const log = [];
        const listener = { onData: sample => log.push(sample), onDisconnect: () => log.push("lost") };
        const agent = agents.createChannelAgent(`pva://A/${field}`, "1");
        agent.attach(listener);
        void agent.createMonitor(listener);
        return { agent, listener, log };
    });
    const channel = await connect(t, context, "A", "pva");
    await until("no values", () => value.log.length === 1 && flag.log.length === 1);
    const [socket] = pva.tcp.connections;
    /** Send a message for the subscription of one field. */
    const send = (field, subcommand, ...payload) => {
        const { id } = pva.requested(PVA.MONITOR).findLast(({ subcommand, payload }) => subcommand === 8 && payload.includes(field));
        socket.write(pvaMessage(PVA.MONITOR, Buffer.concat([uint32(id), Buffer.from([subcommand]), ...payload])));
    };
    return { context, channel, value, flag, send };
}

for (const [description, subcommand, ...payload] of [
    ["ends with a last value", 0x10, statusOk, hex("01 02 07000000 00")],
    ["ends without a value", 0x10, statusOk],
    ["ends with an error", 0x10, statusError("gone")],
    ["cannot be read", 0x00, hex("01 06 07000000 0000")],
    ["is one byte too short", 0x00, hex("01 02 070000 00")],
]) {
    test("PVA: a subscription that " + description + " starts again, the other fields of the PV go on", async t => {
        const pva = await new PvaServer().start();
        pva.type = { value: "int", flag: "int" };
        pva.update = hex("01 01 01000000 02000000 00");
        const { channel, value, flag, send } = await showFields(t, pva);
        pva.onRequest = ({ command }) => command === PVA.GET;
        let isRead = false;
        void channel.getPva().finally(() => { isRead = true; });

        send("value", subcommand, ...payload);
        await until("not lost", () => value.log.at(-1) === "lost");
        assert.deepEqual(value.log.slice(1, -1), description.includes("last value") ? [{ value: 7 }] : []);
        assert.equal(value.agent.getPresentSample(), undefined);
        send("flag", 0x00, hex("01 04 03000000 00"));
        await until("the other field is lost", () => flag.log.length === 2);
        assert.deepEqual(flag.agent.getPresentSample(), { value: 1, flag: 3 });
        assert.deepEqual([channel.getStateStr(), isRead, pva.requested(PVA.DESTROY_CHANNEL).length], ["CREATED", false, 0]);

        const { length } = value.log;
        t.mock.timers.tick(9500);
        await settle();
        assert.equal(value.log.length, length);
        await tickUntil(t, "no value after the new start", () => value.log.length > length);
        assert.deepEqual(value.agent.getPresentSample(), { value: 1, flag: 2 });
        assert.equal(flag.log.length, 2);
    });
}

test("PVA: the connection is made again when the server refers to a type that is not known", async t => {
    const pva = await new PvaServer().start();
    pva.type = { value: "any", flag: "int" };
    // the first value has no type
    pva.update = hex("01 01 ff 02000000 00");
    const { context, value, send } = await showFields(t, pva);
    assert.deepEqual(value.log, [{ value: {}, flag: 2 }]);
    send("value", 0x00, hex("01 02 fe0400 07000000 00"));
    await until("the connection stays open", () => value.log.at(-1) === "lost");
    await connect(t, context, "A", "pva");
    await until("no value after the reconnect", () => value.log.length > 2);
    assert.equal(pva.tcp.accepted, 2);
});

test("PVA: a server that does not tell the type of a PV is asked again, its updates are read with the type of the subscription", async t => {
    const pva = await new PvaServer().start();
    pva.type = { value: "any" };
    pva.update = hex(`01 02 80 00 01 ${name("first")} 22 05000000 00`);
    pva.onRequest = ({ command }) => command === PVA.GET_FIELD;
    const context = await createContext(t, { pva });
    const agent = createMain(context).agents.createChannelAgent("pva://A", "1");
    const listener = { onData() {}, onDisconnect() {} };
    agent.attach(listener);
    let metadata = "nothing";
    void agent.getMeta(0, listener).then(result => { metadata = result; });
    const asked = count => tickUntil(t, "no request for the type", () => pva.requested(PVA.GET_FIELD).length === count);
    await asked(1);
    t.mock.timers.tick(10100);
    await asked(2);
    assert.equal(await agent.createMonitor(listener), true);
    const { id } = pva.requested(PVA.MONITOR)[0];
    const [socket] = pva.tcp.connections;
    socket.write(pvaMessage(PVA.MONITOR, Buffer.concat([uint32(id), hex(`00 01 02 80 00 01 ${name("second")} 22 07000000 00`)])));
    await settle();
    assert.deepEqual(agent.getPresentSample().value.value, { second: 7 });

    assert.equal(metadata, "nothing");
    // the time that a server has for an answer
    t.mock.timers.tick(30100);
    await settle();
    assert.equal(metadata, undefined);
    pva.onRequest = () => false;
    assert.ok((await agent.getMeta(0, listener)).pvaType.fields.value);
});
