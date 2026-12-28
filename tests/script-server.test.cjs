// The WebSocket server for the scripts that are attached to displays, and the clients for JavaScript and Python.
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { once } = require("node:events");
const { chmodSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:net");
const { join } = require("node:path");
const WebSocket = require("ws");
const { startTdm, until, built } = require("./support/tdm.cjs");
const { WsPvServer } = built("mainProcess/mainProcess/WsPvServer");
const { WsPvClient } = built("mainProcess/mainProcess/WsPvClient");

async function open(t) {
    const tdm = await startTdm(t);
    const agent = await tdm.open("/a.tdl");
    const { server } = tdm.main.getWsPvServer();
    if (server.address() === null) await once(server, "listening");
    const { port } = server.address();
    const channels = agent.getDisplayWindowChannelsManager();
    const createClient = () => {
        const client = new WsPvClient({ displayWindowId: agent.getId(), port, script: "a.js" });
        t.after(() => client.ws.terminate());
        return client;
    };
    return { ...tdm, agent, port, server, channels, createClient };
}

test("two scripts of one display monitor their own PVs, and one can end without the other", async t => {
    const { channels, createClient, main } = await open(t);
    const [one, two] = [createClient(), createClient()];
    const values = { one: [], two: [], both: [] };
    one.monitor("glb://A", ({ value }) => values.one.push(value));
    one.monitor("glb://BOTH", ({ value }) => values.both.push(value));
    two.monitor("loc://B", ({ value }) => values.two.push(value));
    two.monitor("glb://BOTH", ({ value }) => values.both.push(value));
    const agents = main.getChannelAgentsManager().getChannelAgents();
    await until("the first values", () => values.one.length === 2 && values.two.length === 2 && values.both.length === 4);
    one.put("glb://A", 1);
    one.put("loc://B", 2);
    one.put("glb://BOTH", 3);
    await until("the new values", () => values.one.at(-1) === 1 && values.two.at(-1) === 2 && values.both.length === 6);
    assert.equal(agents.size, 3);
    one.ws.close();
    await until("the end of one", () => agents.size === 2);
    two.put("glb://BOTH", 4);
    await until("the value for the other", () => values.both.at(-1) === 4);
    assert.equal(values.both.length, 7);
    two.ws.close();
    await until("the end of both", () => channels.getScriptMonitors().connections.size === 0 && agents.size === 0);
});

test("a read is answered also if there is nothing to read", async t => {
    const { createClient, port } = await open(t);
    const client = createClient();
    const replies = [];
    client.get("not a name", 1, reply => replies.push(reply));
    client.displayWindowId = client.workerData.displayWindowId = "0-99";
    client.get("glb://A", 1, reply => replies.push(reply));
    client.workerData.displayWindowId = undefined;
    client.get("glb://A", 1, reply => replies.push(reply));
    client.put("glb://A", 1);
    client.monitor("glb://A", reply => replies.push(reply));
    await until("the replies", () => replies.length === 4);
    assert.deepEqual(replies.map(({ channelName, value }) => [channelName, value]),
        [["not a name", undefined], ["glb://A", undefined], ["glb://A", undefined], ["glb://A", undefined]]);
    assert.deepEqual(client.getChannels, {});

    // requests without a name are answered, too
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    t.after(() => socket.terminate());
    await once(socket, "open");
    for (const text of ["null", "3", "{}", "no JSON", '{"command":"GET","id":"7"}']) socket.send(text);
    const [reply] = await once(socket, "message");
    assert.equal(JSON.parse(reply).id, "7");
});

test("each read of a script has a time limit", async t => {
    const { channels, port } = await open(t);
    const limits = [];
    t.mock.method(channels.getScriptMonitors(), "get", async (client, name, timeout) => { limits.push(timeout); });
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    t.after(() => socket.terminate());
    await once(socket, "open");
    const requested = ["0", "0.5", "120", "3600", "1e9", "1e999", "-1", "null", '"5"'];
    for (const timeout of requested) {
        socket.send(`{"command":"GET","channelName":"ca://AWAY","displayWindowId":"${channels.window.getId()}","timeout":${timeout}}`);
    }
    await until("the requests", () => limits.length === requested.length);
    assert.deepEqual(limits, [60, 0.5, 120, 3600, 3600, 1, 1, 1, 1]);
});

test("the first read of a monitor does not bring an old value back", async t => {
    const { channels, createClient } = await open(t);
    const client = createClient();
    const answers = [], values = [], reads = [];
    t.mock.method(channels.getScriptMonitors(), "get", () => new Promise(resolve => answers.push(resolve)));
    client.monitor("glb://A", ({ value }) => values.push(value));
    client.get("glb://A", 1, ({ value }) => reads.push(value));
    await until("the monitor", () => values.length === 1 && answers.length === 2);
    client.put("glb://A", 7);
    await until("the new value", () => values.at(-1) === 7);
    answers.forEach(answer => answer(undefined));
    await until("the other read", () => reads.length === 1);
    assert.deepEqual(values, [0, 7]);
    assert.deepEqual(client.getChannels, {});
});

test("a read that was dropped from the full buffer is forgotten", async t => {
    const { createClient } = await open(t);
    const client = createClient();
    client.dataTmpMax = 3;
    const answered = [];
    for (let i = 0; i < 6; i++) client.get(i < 5 ? "glb://A" : "glb://B", 1, () => answered.push(i));
    assert.deepEqual(Object.values(client.getChannels).map(({ size }) => size), [2, 1]);
    await until("the answers", () => answered.length === 3);
    assert.deepEqual(answered, [3, 4, 5]);
    assert.deepEqual(client.getChannels, {});
});

test("a read ends without a value when the connection is closed, also one that starts after that", async t => {
    const { channels, createClient } = await open(t);
    const client = createClient();
    const asked = [], replies = [], values = [];
    t.mock.method(channels.getScriptMonitors(), "get", () => new Promise(resolve => asked.push(resolve)));
    client.get("glb://A", 60, reply => replies.push(reply));
    client.get("loc://B", 60, reply => replies.push(reply));
    client.monitor("glb://C", ({ value }) => values.push(value));
    await until("the requests", () => asked.length === 3 && values.length === 1);
    client.ws.terminate();
    await until("the end of the reads", () => replies.length === 2);
    client.get("glb://D", 0.01, reply => replies.push(reply));
    assert.equal(replies.length, 2);
    await until("the end of the late read", () => replies.length === 3);
    assert.deepEqual(replies.map(({ channelName, value }) => [channelName, value]),
        [["glb://A", undefined], ["loc://B", undefined], ["glb://D", undefined]]);
    assert.deepEqual(values, [0], "the monitor has a newer value than its first read");
    assert.deepEqual(client.getChannels, {});
});

test("a stopped script loses its connections, those of the other windows stay", async t => {
    const { agent, createClient, server, ...tdm } = await open(t);
    const other = createClient(), silent = createClient();
    other.workerData = { ...other.workerData, displayWindowId: (await tdm.open("/b.tdl")).getId() };
    const [one, two] = [createClient(), createClient()];
    const values = [];
    for (const client of [one, two, other]) client.get("glb://A", 1, ({ value }) => values.push(value));
    await until("the scripts", () => values.length === 3 && silent.ws.readyState === WebSocket.OPEN);
    // it is not known yet which script this is, the Python client tells it with its first message
    silent.ws.send(JSON.stringify({ command: "LOG", type: "debug", args: "Opened connection", displayWindowId: agent.getId() }));
    // a script belongs to the window that has started it, also if it asks for the PVs of another one
    other.workerData.displayWindowId = agent.getId();
    other.get("glb://A", 1, ({ value }) => values.push(value));
    await until("the message", () => values.length === 4);
    silent.ws.send('{"command":"GET","channelName":"X","id":"7"}');
    await once(silent.ws, "message");

    agent.getDisplayWindowAttachedScript().terminateWebSocketClientThread();
    await until("the end of the connections", () => server.clients.size === 1);
    assert.deepEqual([one, two, silent, other].map(({ ws }) => ws.readyState === WebSocket.OPEN), [false, false, false, true]);
});

test("a script whose program is a wrapper ends when the next one starts, and when the window is closed", { skip: process.platform === "win32" }, async t => {
    const { agent, server, port, ...tdm } = await open(t);
    const [wrapper, script, list] = ["python.sh", "a.py", "pids.txt"].map(name => join(tdm.folder, name));
    t.mock.method(tdm.main.getProfiles().getSelectedProfile(), "getEntry", (category, entry) => entry === "Python Command" ? wrapper : undefined);
    // Node.js instead of Python. This shell waits for its child and does not stop it when it is stopped.
    writeFileSync(wrapper, `#!/bin/sh\n"${process.execPath}" "$@"\n`);
    chmodSync(wrapper, 0o755);
    writeFileSync(script, `const [port, displayWindowId] = process.argv.slice(2);
        const socket = new (require(${JSON.stringify(require.resolve("ws"))}))("ws://127.0.0.1:" + port);
        socket.on("open", () => {
            require("fs").appendFileSync(${JSON.stringify(list)}, process.pid + "\\n");
            setInterval(() => socket.send(JSON.stringify({ command: "PUT", channelName: "glb://PID", displayWindowId, value: process.pid })), 10);
        });
        socket.on("close", () => process.exit());`);
    let started = [];
    const pids = () => started = existsSync(list) ? readFileSync(list, "utf8").trim().split("\n").map(Number) : started;
    const isRunning = pid => { try { return process.kill(pid, 0); } catch { return false; } };
    // the folder with the list is already removed then
    t.after(() => started.filter(isRunning).forEach(pid => process.kill(pid, "SIGKILL")));

    const writers = [];
    t.mock.method(agent.getDisplayWindowChannelsManager(), "putFromScript", async (key, pid) => { writers.push(pid); });
    const start = async count => {
        agent.getDisplayWindowAttachedScript().createWebSocketClientThread(port, script);
        await until("the writes", () => pids().length === count && writers.includes(pids()[count - 1]));
        return pids()[count - 1];
    };
    const first = await start(1);
    const second = await start(2);
    await until("the end of the first script", () => !isRunning(first));
    writers.length = 0;
    await until("more writes", () => writers.length > 5);
    assert.deepEqual([...new Set(writers)], [second]);
    assert.equal(server.clients.size, 1);
    agent.getBrowserWindow().destroy();
    await until("the end of the second script", () => !isRunning(second) && server.clients.size === 0);
});

test("a web page cannot connect, and an invalid frame does not disturb the others", async t => {
    const { port, createClient } = await open(t);
    const page = new WebSocket(`ws://127.0.0.1:${port}`, { origin: "https://evil.example" });
    const [error] = await once(page, "error");
    assert.match(error.message, /401/);
    // this is what the WebSocket library of Python sends
    const python = new WebSocket(`ws://127.0.0.1:${port}`, { origin: `http://127.0.0.1:${port}` });
    await once(python, "open");
    python._socket.write(Buffer.from([0xff, 0xff, 0xff]));
    await once(python, "close");
    const client = createClient();
    const values = [];
    client.get("glb://A", 1, ({ value }) => values.push(value));
    await until("the value", () => values.length === 1);
});

test("the next port is used when one is occupied, and other errors are reported", async t => {
    const blocker = createServer().listen(0, "127.0.0.1");
    await once(blocker, "listening");
    t.after(() => blocker.close());
    const { port } = blocker.address();
    const log = t.mock.method(console, "log", () => {});
    const logged = text => log.mock.calls.some(call => String(call.arguments).includes(text));
    const pvServer = new WsPvServer({}, port);
    t.after(() => pvServer.quit());
    await until("another port", () => pvServer.server.address()?.port > port);
    assert.equal(pvServer.getPort(), pvServer.server.address().port);

    const createServerAgain = t.mock.method(pvServer, "createServer", () => {});
    pvServer.server.emit("error", Object.assign(new Error("no permission"), { code: "EACCES" }));
    assert.ok(logged("no permission"));
    pvServer.port = port + 99;
    pvServer.server.emit("error", Object.assign(new Error("in use"), { code: "EADDRINUSE" }));
    assert.ok(logged("are occupied"));
    assert.equal(createServerAgain.mock.callCount(), 0);
});

test("the JavaScript client sends its buffer once and does not send back what it receives", async t => {
    const { createClient, server } = await open(t);
    const received = [];
    server.on("connection", socket => socket.on("message", text => received.push(JSON.parse(text))));
    const client = createClient();
    const values = [];
    client.put("glb://A", 5);
    client.monitor("glb://A", ({ value }) => values.push(value));
    client.monitor("glb://A", () => assert.fail("only the first request is used"));
    assert.equal(client.dataTmp.length, 4);
    await until("the values", () => values.length === 2);
    assert.deepEqual(client.dataTmp, []);
    assert.deepEqual(received.map(({ command }) => command), ["PUT", "GET", "MONITOR", "LOG"]);
});

test("a write that waits for the connection keeps the array as it was at the call", async t => {
    const { createClient, server } = await open(t);
    const received = [];
    server.on("connection", socket => socket.on("message", text => received.push(JSON.parse(text))));
    const client = createClient();
    const waveform = [7, 10];
    client.put("glb://A", waveform);
    waveform[0] = 19;
    client.put("glb://B", waveform);
    await until("the writes", () => received.length === 2);
    assert.deepEqual(received.map(({ value }) => value), [[7, 10], [19, 10]]);
});

test("a write that waits for the connection of the Python client keeps the list, too", { skip: spawnSync("python3", ["--version"]).status !== 0 }, () => {
    // without a connection, and without the two libraries for it
    const { stdout, stderr } = spawnSync("python3", ["-B", "-c", `
import json, sys, types
sys.argv = ["a.py", "9527", "1-1"]
sent = []
app = types.SimpleNamespace(send=sent.append)
sys.modules["rel"] = types.ModuleType("rel")
sys.modules["websocket"] = types.SimpleNamespace(WebSocketApp=lambda *args, **handlers: app, WebSocketException=Exception, enableTrace=lambda on: None)
from WsPvClient import WsPvClient
client = WsPvClient()
waveform = [7, 10]
client.put("A", waveform)
waveform[0] = 19
client.put("B", waveform)
client.on_open(app)
print(json.dumps([message["value"] for message in map(json.loads, sent) if message["command"] == "PUT"]))
`], { encoding: "utf8", cwd: join(__dirname, "../src/mainProcess/mainProcess") });
    assert.equal(stdout, "[[7, 10], [19, 10]]\n", stderr);
});
