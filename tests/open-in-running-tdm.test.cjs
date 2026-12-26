const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createServer } = require("node:net");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const WebSocket = require("ws");
const { startTdm, until, electron, built } = require("./support/tdm.cjs");
const { FileReader } = built("mainProcess/file/FileReader");
const { WsOpenerServer } = built("mainProcess/mainProcess/WsOpenerServer");
const {
    openTdlInFirstExistingInstance, openTdlInNewInstance, openTdlInSpecificExistingInstance, openTdlFilesAsRequestedByAnotherInstance,
} = built("mainProcess/global/tdmInstances");
const { app } = electron;

const commandLine = args => ({
    macros: [], settings: "", profile: "", alsoOpenDefaults: false, fileNames: [], attach: -1, flexibleAttach: true, cwd: "/",
    mainProcessMode: "desktop", httpServerPort: 3000, httpServerBasePath: "/", site: "", ...args,
});
const openedFiles = tdm => Object.values(tdm.windows.getAgents()).map(agent => agent.getTdlFileName()).filter(name => name.endsWith(".tdl"));

function displayFolder(tdm, name) {
    const folder = join(tdm.folder, name);
    mkdirSync(folder);
    writeFileSync(join(folder, "pump.tdl"), JSON.stringify(FileReader.getBlankWhiteTdl()));
    return folder;
}
const openerPort = async tdm => {
    const { server } = tdm.main.getWsOpenerServer();
    if (server.address() === null) await once(server, "listening");
    return server.address().port;
};

test("tdm --attach <port> opens a relative file name from the folder of the caller, with its macros", async t => {
    const tdm = await startTdm(t);
    const folder = displayFolder(tdm, "caller");
    const args = commandLine({ attach: await openerPort(tdm), cwd: folder, fileNames: ["pump.tdl"], macros: [["SYS", "ring"]] });
    assert.equal(await openTdlInSpecificExistingInstance(args), true);
    await until("the display", () => openedFiles(tdm).includes(join(folder, "pump.tdl")));
    const display = Object.values(tdm.windows.getAgents()).find(agent => agent.getTdlFileName() === join(folder, "pump.tdl"));
    assert.deepEqual(display.getMacros().find(([name]) => name === "SYS"), ["SYS", "ring"]);
});

/** Let this TDM be the first instance. A second one asks for the lock and hands over its files. */
function answerSecondInstances(t, tdm) {
    const mainProcessModule = built("mainProcess/mainProcess/MainProcess");
    const { MainProcess } = mainProcessModule;
    mainProcessModule.MainProcess = function () { return tdm.main; };
    openTdlInNewInstance({});
    mainProcessModule.MainProcess = MainProcess;
    t.after(() => ["second-instance", "open-file"].forEach(name => app.removeAllListeners(name)));
    t.mock.method(app, "requestSingleInstanceLock", (data = null) => {
        app.emit("second-instance", {}, [], "/", data);
        return false;
    });
}

test("tdm --attach opens all files in the running TDM", async t => {
    const tdm = await startTdm(t);
    const [folder, other] = [displayFolder(tdm, "caller"), displayFolder(tdm, "other")];
    answerSecondInstances(t, tdm);
    const files = [join(folder, "pump.tdl"), join(other, "pump.tdl")];
    assert.equal(openTdlInFirstExistingInstance(commandLine({ attach: -2, cwd: folder, fileNames: ["pump.tdl", files[1]] })), true);
    await until("the displays", () => openedFiles(tdm).length === 2);
    assert.deepEqual(openedFiles(tdm).sort(), files);

    // a relative name does not keep the others from opening
    const third = join(displayFolder(tdm, "third"), "pump.tdl");
    app.emit("second-instance", {}, [], "/", { fileNames: ["pump.tdl", third] });
    await until("the third display", () => openedFiles(tdm).length === 3);
    assert.ok(openedFiles(tdm).includes(third));
});

test("several files start the profile of a TDM that has none selected, once", async t => {
    const tdm = await startTdm(t, { profile: null });
    const files = [join(displayFolder(tdm, "a"), "pump.tdl"), join(displayFolder(tdm, "b"), "pump.tdl")];
    answerSecondInstances(t, tdm);
    openTdlInFirstExistingInstance(commandLine({ attach: -2, fileNames: files }));
    await until("the displays", () => openedFiles(tdm).length === 2);
    assert.deepEqual(openedFiles(tdm).sort(), files);
    assert.equal(tdm.contexts.length, 1);
});

test("tdm --attach without a file only brings the main window to the front", async t => {
    const tdm = await startTdm(t, { profile: null });
    answerSecondInstances(t, tdm);
    const { focused } = tdm.mainWindow();
    const windowCount = electron.BrowserWindow.windows.length;
    openTdlInFirstExistingInstance(commandLine({ attach: -2 }));
    await until("the main window", () => tdm.mainWindow().focused === focused + 1);
    assert.equal(await openTdlInSpecificExistingInstance(commandLine({ attach: await openerPort(tdm), profile: "Ops", alsoOpenDefaults: true })), true);
    await until("the main window", () => tdm.mainWindow().focused === focused + 2);
    // a TDM that starts by itself asks only for the lock
    app.emit("second-instance", {}, [], "/", null);
    app.emit("second-instance", {}, [], "/", { fileNames: "a.tdl" });
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(tdm.mainWindow().focused, focused + 2);
    assert.equal(electron.BrowserWindow.windows.length, windowCount);
    assert.equal(tdm.main.getProfiles().getSelectedProfile(), undefined);
});

test("a file is opened also after the main window was closed", async t => {
    const tdm = await startTdm(t);
    const folder = displayFolder(tdm, "caller");
    await tdm.open("/a.tdl");
    tdm.mainWindow().close();
    await until("the main window to close", () => tdm.windows.getMainWindowAgent() === undefined);
    await openTdlFilesAsRequestedByAnotherInstance([join(folder, "pump.tdl")], tdm.main);
    await until("the display", () => openedFiles(tdm).includes(join(folder, "pump.tdl")));
});

test("without a profile a file is not opened, and nothing breaks", async t => {
    const tdm = await startTdm(t);
    const folder = displayFolder(tdm, "caller");
    const { Profiles } = built("mainProcess/profile/Profiles");
    const noProfile = new Profiles("", { "For All Profiles": {} });
    tdm.main.getProfiles = () => noProfile;
    const started = t.mock.method(tdm.main, "initializeFromProfile", async () => {});
    await openTdlFilesAsRequestedByAnotherInstance([join(folder, "pump.tdl")], tdm.main);
    await openTdlFilesAsRequestedByAnotherInstance(["pump.tdl"], tdm.main);
    assert.equal(started.mock.callCount(), 0);
    assert.deepEqual(openedFiles(tdm), []);
});

test("wrong messages and broken frames on the opener port do no harm", async t => {
    const tdm = await startTdm(t);
    const opened = t.mock.method(tdm.main.getWsOpenerServer(), "handleMessage", () => {});
    const port = await openerPort(tdm);
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    await once(client, "open");
    const good = commandLine({ fileNames: ["/a.tdl"] });
    for (const text of ["not JSON", "null", "[]", "{}", JSON.stringify({ ...good, fileNames: "a.tdl" }), JSON.stringify({ ...good, macros: [["A"]] })]) {
        client.send(text);
    }
    client.send(JSON.stringify(good));
    const [answer] = await once(client, "message");
    assert.deepEqual(JSON.parse(answer), { messageDelivered: "success" });
    assert.equal(opened.mock.callCount(), 1);

    // reserved bits in the header of the frame
    client._socket.write(Buffer.from([0xf1, 0x80, 0, 0, 0, 0]));
    await once(client, "close");
    const next = new WebSocket(`ws://127.0.0.1:${port}`);
    await once(next, "open");
    next.terminate();
});

test("a web server does not confirm files that it cannot open", async t => {
    const tdm = await startTdm(t, { args: { mainProcessMode: "web" } });
    const client = new WebSocket(`ws://127.0.0.1:${await openerPort(tdm)}`);
    t.after(() => client.terminate());
    const answers = [];
    client.on("message", text => answers.push(text.toString()));
    await once(client, "open");
    client.send(JSON.stringify(commandLine({ fileNames: ["/a.tdl"] })));
    client.ping();
    await once(client, "pong");
    assert.deepEqual(answers, []);
    assert.deepEqual(openedFiles(tdm), []);
});

test("a TDM that does not answer in time does not get the files later", async t => {
    // it accepts the connection, but it is too busy for the WebSocket handshake
    const sockets = [];
    const busy = createServer(socket => sockets.push(socket)).listen(0, "127.0.0.1");
    await once(busy, "listening");
    t.after(() => busy.close());
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const result = openTdlInSpecificExistingInstance(commandLine({ attach: busy.address().port, fileNames: ["a.tdl"] }));
    while (sockets.length === 0) await new Promise(resolve => setImmediate(resolve));
    const closed = once(sockets[0], "close");
    sockets[0].resume().on("error", () => {});
    t.mock.timers.tick(1000);
    assert.equal(await result, false);
    await closed;
});

test("no TDM on the given port: the caller opens the files itself", async t => {
    const unused = createServer().listen(0, "127.0.0.1");
    await once(unused, "listening");
    const { port } = unused.address();
    unused.close();
    await once(unused, "close");
    assert.equal(await openTdlInSpecificExistingInstance(commandLine({ attach: port })), false);
});

test("a busy opener port: try the next one, or quit if the user has chosen it", async t => {
    const other = createServer().listen(0, "127.0.0.1");
    await once(other, "listening");
    t.after(() => other.close());
    const { port } = other.address();
    const main = { getWindowAgentsManager: () => ({ getMainWindowAgent: () => undefined }) };

    electron.app.exitCodes.length = 0;
    const fixed = new WsOpenerServer(main, port, false);
    await until("the exit", () => electron.app.exitCodes.length === 1);
    assert.deepEqual(electron.app.exitCodes, [1]);
    fixed.quit();

    const flexible = new WsOpenerServer(main, port, true);
    await until("the next port", () => flexible.server.address() !== null);
    t.after(() => flexible.quit());
    assert.ok(flexible.getPort() > port);
    assert.equal(flexible.getPort(), flexible.server.address().port);
});
