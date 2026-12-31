const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createServer } = require("node:net");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { deserialize, serialize } = require("node:v8");
const WebSocket = require("ws");
const { startTdm, until, electron, built } = require("./support/tdm.cjs");
const { FileReader } = built("mainProcess/file/FileReader");
const openerServerModule = built("mainProcess/mainProcess/WsOpenerServer");
const { WsOpenerServer } = openerServerModule;
const { Macros } = built("common/Macros");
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

test("files from outside get the macros of the running TDM behind their own ones, also without a main window", async t => {
    const tdm = await startTdm(t, { args: { macros: [["AREA", "north"]] } });
    const file = join(displayFolder(tdm, "caller"), "pump.tdl"), other = join(displayFolder(tdm, "other"), "pump.tdl");
    const areas = file => Object.values(tdm.windows.getAgents()).filter(agent => agent.getTdlFileName() === file)
        .map(agent => new Macros(agent.getMacros()).apply("$(AREA)"));
    const attach = async macros => {
        await openTdlFilesAsRequestedByAnotherInstance([], tdm.main, commandLine({ fileNames: [file], macros }));
        await new Promise(resolve => setTimeout(resolve, 30));
        return areas(file);
    };
    assert.deepEqual(await attach([]), ["north"]);
    // the same macros mean the same display
    assert.deepEqual(await attach([["AREA", "north"]]), ["north"]);
    assert.deepEqual(await attach([["AREA", "east"]]), ["north", "east"]);

    tdm.mainWindow().close();
    await until("the main window to close", () => tdm.windows.getMainWindowAgent() === undefined);
    await openTdlFilesAsRequestedByAnotherInstance([other], tdm.main);
    await until("the display", () => areas(other).length === 1);
    assert.deepEqual(areas(other), ["north"]);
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
        // Electron removes white space at the end of the message, there is the number of entries. Then nothing arrives.
        const message = serialize(data);
        const isCut = /\s/.test(String.fromCharCode(message.at(-1)));
        app.emit("second-instance", {}, [], "/", isCut ? null : deserialize(message));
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

test("a file from the Finder asks for the lock only when Electron is ready, and opens in the first TDM", async t => {
    const tdm = await startTdm(t);
    const file = join(displayFolder(tdm, "finder"), "pump.tdl");
    answerSecondInstances(t, tdm);
    let setReady, isFirst = true;
    const ready = new Promise(resolve => { setReady = resolve; });
    t.mock.method(app, "whenReady", () => ready);
    const lock = t.mock.method(app, "requestSingleInstanceLock", () => isFirst);
    let prevented = 0;
    const openFile = () => app.emit("open-file", { preventDefault: () => prevented++ }, file);
    openFile();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual([prevented, lock.mock.callCount()], [1, 0], "macOS never gets ready if the lock is refused earlier");
    setReady();
    await until("the display", () => openedFiles(tdm).length === 1);
    assert.deepEqual(openedFiles(tdm), [file]);
    isFirst = false;
    openFile();
    await until("the second request", () => lock.mock.callCount() === 2);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(openedFiles(tdm).length, 1);
});

test("a TDM that gets the lock while it hands over its files opens them itself", t => {
    const answers = [false, true];
    const lock = t.mock.method(app, "requestSingleInstanceLock", () => answers.shift());
    assert.equal(openTdlInFirstExistingInstance(commandLine({ attach: -2, fileNames: ["/a.tdl"] })), false);
    assert.equal(lock.mock.callCount(), 2);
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

/** Profiles with a default display, "Visitors" is the second one. */
const profilesWith = (folder, defaultFile) => {
    const visitors = { "EPICS Custom Environment": {
        "Default Search Paths": { value: [folder] }, "Default TDL Files": { value: [defaultFile] }, Macros: { value: [["SYS", "common"]] },
    } };
    return { "For All Profiles": {}, Ops: {}, Visitors: visitors };
};

for (const attach of ["--attach", "--attach <port>"]) {
    test(`${attach} uses the profile, the macros and the option for the default displays`, async t => {
        const { folder: root } = await startTdm(t, { profile: null });
        const [caller, defaults] = ["caller", "defaults"].map(name => displayFolder({ folder: root }, name));
        writeFileSync(join(caller, "user.tdl"), JSON.stringify(FileReader.getBlankWhiteTdl()));
        const tdm = await startTdm(t, { profiles: profilesWith(defaults, "pump.tdl"), profile: null });
        const request = { cwd: caller, fileNames: ["user.tdl"], profile: "Visitors", macros: [["SYS", "call"]], alsoOpenDefaults: true };
        if (attach === "--attach") {
            answerSecondInstances(t, tdm);
            assert.equal(openTdlInFirstExistingInstance(commandLine({ ...request, attach: -2 })), true);
        } else {
            assert.equal(await openTdlInSpecificExistingInstance(commandLine({ ...request, attach: await openerPort(tdm) })), true);
        }
        await until("the displays", () => openedFiles(tdm).length === 2);
        assert.equal(tdm.main.getProfiles().getSelectedProfileName(), "Visitors");
        // the caller has a file with the name of the default display, too
        assert.deepEqual(openedFiles(tdm).sort(), [join(caller, "user.tdl"), join(defaults, "pump.tdl")]);
        for (const agent of Object.values(tdm.windows.getAgents()).filter(agent => agent.getTdlFileName().endsWith(".tdl"))) {
            assert.deepEqual(agent.getMacros(), [["SYS", "call"], ["SYS", "common"]]);
        }
    });
}

test("a request that no profile can handle is refused, and the main window tells why", async t => {
    const tdm = await startTdm(t, { profile: null });
    const file = join(displayFolder(tdm, "caller"), "pump.tdl");
    const { page } = tdm.mainWindow();
    const messages = () => page.events("dialog-show-message-box").map(({ info }) => info.rawMessages[0]);
    const attach = async profile => openTdlInSpecificExistingInstance(commandLine({ attach: await openerPort(tdm), fileNames: [file], profile }));
    for (const profile of ["Missing", "For All Profiles"]) assert.equal(await attach(profile), false);
    await until("the messages", () => messages().length === 2);
    assert.deepEqual(messages(), ["The profile Missing does not exist.", "The profile For All Profiles does not exist."]);

    const { Profiles } = built("mainProcess/profile/Profiles");
    const { getProfiles } = tdm.main;
    tdm.main.getProfiles = () => new Profiles("", {});
    assert.equal(await attach(""), false);
    await until("the message", () => messages().length === 3);
    assert.match(messages()[2], /^There is no profile\. Create/);
    tdm.main.getProfiles = getProfiles;
    assert.deepEqual([tdm.main.getProfiles().getSelectedProfile(), openedFiles(tdm)], [undefined, []]);

    // a running profile stays, whatever is asked for
    assert.equal(await attach(""), true);
    await until("the display", () => openedFiles(tdm).length === 1);
    assert.equal(await attach("Missing"), true);
});

test("a file waits for the profile that is being started", async t => {
    const tdm = await startTdm(t, { profiles: { "For All Profiles": {}, Ops: {}, Visitors: {} }, profile: null });
    const file = join(displayFolder(tdm, "caller"), "pump.tdl");
    const channels = tdm.main.getChannelAgentsManager();
    const { createAndInitContext } = channels;
    let finish;
    channels.createAndInitContext = () => new Promise((resolve, reject) => { finish = { resolve, reject }; });
    const { page } = tdm.mainWindow();
    const start = async () => {
        finish = undefined;
        page.send("profile-selected", { selectedProfileName: "Visitors" });
        await until("the start", () => finish !== undefined);
        const opened = openTdlFilesAsRequestedByAnotherInstance([file], tdm.main);
        await new Promise(resolve => setTimeout(resolve, 30));
        assert.deepEqual(openedFiles(tdm), []);
        return opened;
    };
    const failing = start();
    await until("the start", () => finish !== undefined);
    setTimeout(() => finish.reject(new Error("no network")), 50);
    await failing;
    // the user has chosen another profile than the one that would be started for this file
    assert.deepEqual([tdm.main.getProfiles().getSelectedProfile(), openedFiles(tdm)], [undefined, []]);

    const working = start();
    await until("the start", () => finish !== undefined);
    setTimeout(() => createAndInitContext().then(finish.resolve), 50);
    await working;
    await until("the display", () => openedFiles(tdm).length === 1);
    assert.equal(tdm.main.getProfiles().getSelectedProfileName(), "Visitors");
});

/** Start TDM with the profiles Linac and Ring. The page of its main window is not loaded before `finishLoading` is called. */
async function startSlowly(t, args) {
    const { folder } = await startTdm(t, { profile: null });
    const [own, other] = ["own", "other"].map(name => join(displayFolder({ folder }, name), "pump.tdl"));
    const environment = system => ({ "EPICS Custom Environment": { Macros: { value: [["SYS", system]] } } });
    let main, finishLoading;
    // the first part of the main process that is created
    openerServerModule.WsOpenerServer = class extends WsOpenerServer {
        constructor(mainProcess, ...others) {
            super(mainProcess, ...others);
            main = mainProcess;
        }
    };
    const started = startTdm(t, { profiles: { "For All Profiles": {}, Linac: environment("linac"), Ring: environment("ring") }, args: { fileNames: [own], ...args }, profile: null });
    openerServerModule.WsOpenerServer = WsOpenerServer;
    const { load } = electron.BrowserWindow;
    const loading = new Promise(resolve => { finishLoading = resolve; });
    electron.BrowserWindow.load = async (window, url) => {
        if (new URL(url).searchParams.has("mainWindowId")) await loading;
        await load(window, url);
    };
    const systems = () => Object.fromEntries(Object.values(main.getWindowAgentsManager().getAgents()).filter(agent => agent.getTdlFileName().endsWith(".tdl"))
        .map(agent => [agent.getTdlFileName() === own ? "own" : "other", new Macros(agent.getMacros()).apply("$(SYS)")]));
    return { main, other, started, finishLoading, systems, port: await openerPort({ main }) };
}

for (const from of ["another TDM", "the file manager"]) {
    test(`a file from ${from} that comes while TDM starts waits for the profile of the command line`, async t => {
        const { main, other, port, started, finishLoading, systems } = await startSlowly(t, { profile: "Ring" });
        if (from === "another TDM") {
            // it does not have to wait
            assert.equal(await openTdlInSpecificExistingInstance(commandLine({ attach: port, profile: "Linac", fileNames: [other] })), true);
        } else {
            void openTdlFilesAsRequestedByAnotherInstance([other], main);
        }
        await new Promise(resolve => setTimeout(resolve, 30));
        finishLoading();
        await started;
        await until("both displays", () => Object.keys(systems()).length === 2);
        assert.equal(main.getProfiles().getSelectedProfileName(), "Ring");
        // the macros of the profile are for the files of the command line
        assert.deepEqual(systems(), { own: "ring", other: "$(SYS)" });
    });
}

test("a file that comes while TDM starts is opened at once if the command line has no profile", async t => {
    const { main, other, port, started, finishLoading, systems } = await startSlowly(t, { fileNames: [] });
    assert.equal(await openTdlInSpecificExistingInstance(commandLine({ attach: port, profile: "Linac", fileNames: [other] })), true);
    await until("the display", () => systems().other === "linac");
    assert.equal(main.getProfiles().getSelectedProfileName(), "Linac");
    finishLoading();
    await started;
});

test("a file that comes while TDM starts is opened although the profile of the command line fails", async t => {
    const { main, other, port, started, finishLoading, systems } = await startSlowly(t, { profile: "Ring" });
    const channels = main.getChannelAgentsManager(), { createAndInitContext } = channels;
    channels.createAndInitContext = async () => {
        channels.createAndInitContext = createAndInitContext;
        throw new Error("no network");
    };
    assert.equal(await openTdlInSpecificExistingInstance(commandLine({ attach: port, profile: "Linac", fileNames: [other] })), true);
    finishLoading();
    await started;
    await until("the display", () => systems().other !== undefined);
    assert.equal(main.getProfiles().getSelectedProfileName(), "Linac");
});

test("a web server never hands over its files to a desktop TDM", async t => {
    const lock = t.mock.method(app, "requestSingleInstanceLock", () => false);
    assert.equal(openTdlInFirstExistingInstance(commandLine({ attach: -2, mainProcessMode: "web", fileNames: ["/a.tdl"] })), false);
    assert.equal(lock.mock.callCount(), 0);
    const desktop = await startTdm(t);
    const opened = t.mock.method(desktop.main.getWsOpenerServer(), "handleMessage", () => {});
    const args = commandLine({ attach: await openerPort(desktop), mainProcessMode: "web", fileNames: ["/a.tdl"] });
    assert.equal(await openTdlInSpecificExistingInstance(args), false);
    assert.equal(opened.mock.callCount(), 0);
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
