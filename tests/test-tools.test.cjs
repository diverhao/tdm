// The tools of the other tests: a mistake in them would hide a mistake in TDM.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { createSocket, Socket } = require("node:dgram");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { createConnection } = require("node:net");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { mount } = require("./support/mount.cjs");
const { keepOnThisComputer } = require("./support/loopback.cjs");
const { readProcessIds, stopAll } = require("./support/child-process.cjs");
const { host, until, CA, CaServer, caMessage, PVA, PvaServer, pvaMessage, pvaString, uint16, uint32 } = require("./support/epics-servers.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");

test("the test servers understand their requests whatever the parts are in which these arrive", async t => {
    const text = data => Buffer.concat([data, Buffer.alloc(8 - data.length % 8)]);
    const longName = "\u00b5" + "x".repeat(300);
    const create = (cid, name) => pvaMessage(PVA.CREATE_CHANNEL, Buffer.concat([uint16(1), uint32(cid), pvaString(name)]), 0);
    for (const [Server, messages, requests, answers] of [
        [CaServer, [caMessage(CA.CREATE_CHAN, { cid: 7, id: 13, payload: text(Buffer.from("PV:A")) }), caMessage(CA.ECHO), caMessage(CA.EVENT_ADD, { type: 20, id: 3, payload: Buffer.alloc(16, 5) })],
            [[CA.CREATE_CHAN, "PV:A"], [CA.ECHO, ""], [CA.EVENT_ADD, 0x0505]], [CA.ACCESS_RIGHTS, CA.CREATE_CHAN, CA.ECHO, CA.EVENT_ADD]],
        [PvaServer, [create(1, "PV:A"), create(2, longName), pvaMessage(PVA.ECHO, Buffer.from([9]), 0)],
            [[PVA.CREATE_CHANNEL, "PV:A"], [PVA.CREATE_CHANNEL, longName], [PVA.ECHO, "09"]], [2, PVA.VALIDATION, PVA.CREATE_CHANNEL, PVA.CREATE_CHANNEL, PVA.ECHO]],
    ]) {
        const server = await new Server().start(), stream = Buffer.concat(messages);
        t.after(() => server.stop());
        const isCa = Server === CaServer;
        const describe = ({ command, name, text, mask, payload }) => [command, isCa ? mask ?? text : name ?? payload.toString("hex")];
        // at once, in single bytes, and in two parts that are cut in a header, behind it and in a payload
        const cuts = [[], [...stream.keys()].slice(1), [3], [16], [20], [messages[0].length + 5]];
        for (const positions of cuts) {
            server.requests.length = 0;
            const socket = createConnection({ port: server.tcp.port, host, noDelay: true });
            const received = [];
            socket.on("data", data => received.push(data));
            t.after(() => socket.destroy());
            for (const [i, start] of [0, ...positions].entries()) {
                socket.write(stream.subarray(start, positions[i]));
                await new Promise(setImmediate);
            }
            const commands = () => {
                const data = Buffer.concat(received), result = [];
                for (let i = 0; i + 8 <= data.length; i += isCa ? 16 + data.readUInt16BE(i + 2) : 8 + (data[i + 2] & 1 ? 0 : data.readUInt32LE(i + 4))) {
                    result.push(isCa ? data.readUInt16BE(i) : data[i + 3]);
                }
                return result;
            };
            await until("the answers", () => commands().length >= answers.length);
            assert.deepEqual(server.requests.map(describe), requests);
            assert.deepEqual(commands(), answers);
            socket.destroy();
        }
    }
});

test("the texts of the PVA test server have the size of their bytes", () => {
    const sizes = [["", "00"], ["\u00b5", "02"], ["x".repeat(253), "fd"], ["x".repeat(254), "fefe000000"], ["x".repeat(256), "fe00010000"]];
    for (const [text, size] of sizes) assert.equal(pvaString(text).toString("hex"), size + Buffer.from(text).toString("hex"));
});

test("a test sends UDP messages only to this computer", async t => {
    const sent = [], refused = [];
    t.mock.method(Socket.prototype, "send", function (...args) { sent.push(args); });
    keepOnThisComputer(address => refused.push(address));
    const socket = createSocket("udp4"), data = Buffer.from("a"), noCallback = undefined;
    t.after(() => socket.close());
    const allowed = [[data, 5064, "127.0.0.1"], ["10.0.0.1", 5064, "127.0.0.2"], [data, 0, 1, 5064, "localhost"], [data, 5064], [data, 5076, "224.0.0.128", noCallback]];
    for (const args of allowed) socket.send(...args);
    assert.deepEqual([sent, refused], [allowed, []]);

    const error = await new Promise(resolve => socket.send(data, 5064, "10.0.0.1", resolve));
    assert.match(error.message, /10\.0\.0\.1/);
    for (const args of [["127.0.0.1", 5064, "10.0.0.2"], [data, 0, 1, 5064, "255.255.255.255"], [data, 5064, "127.0.0.1.example"]]) socket.send(...args);
    t.mock.method(socket, "remoteAddress", () => ({ address: "192.0.2.1", port: 5064, family: "IPv4" }));
    socket.send(data);
    assert.deepEqual([sent.length, refused], [allowed.length, ["10.0.0.1", "10.0.0.2", "255.255.255.255", "127.0.0.1.example", "192.0.2.1"]]);
});

test("a signal goes only to a program that has reported its process ID", t => {
    const folder = mkdtempSync(join(tmpdir(), "tdm-process-"));
    t.after(() => removeFolder(folder));
    const file = join(folder, "started");
    const kill = t.mock.method(process, "kill", () => true);
    // there is no report, or it is not complete
    for (const text of [undefined, "", "12"]) {
        if (text !== undefined) writeFileSync(file, text);
        stopAll(file);
        assert.deepEqual(readProcessIds(file), []);
    }
    for (const text of ["\n", " \n", "0\n", "-5\n", "1\n", "12 13\n", "12\nx\n", "1e3\n", "99999999999999999999\n"]) {
        writeFileSync(file, text);
        assert.throws(() => stopAll(file), /is not a process ID/, JSON.stringify(text));
    }
    assert.equal(kill.mock.callCount(), 0);
    writeFileSync(file, "4001\n4002\n");
    stopAll(file);
    assert.deepEqual(kill.mock.calls.map(({ arguments: args }) => args), [[4001, 0], [4001], [4002, 0], [4002]]);
});

test("a component in a test ends its effects as in the page", t => {
    for (const hook of ["useEffect", "useLayoutEffect"]) {
        const active = [];
        const component = ({ name }) => {
            React[hook](() => {
                active.push(name);
                return () => active.splice(active.indexOf(name), 1);
            }, [name]);
            React[hook](() => {});
            return null;
        };
        const props = { name: "a" };
        const { render, unmount } = mount(t, component, props);
        render();
        render();
        assert.deepEqual(active, ["a"]);
        props.name = "b";
        render();
        assert.deepEqual(active, ["b"]);
        unmount();
        unmount();
        assert.deepEqual(active, []);
    }
});
