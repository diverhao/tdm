// Updates that a real server sends, through the connection, the monitor and the decoders.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { settle, connect, createContext, PVA, PvaServer, pvaMessage, statusOk, uint32 } = require("../support/epics-servers.cjs");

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
