const test = require("node:test");
const assert = require("node:assert/strict");
const { createSocket } = require("node:dgram");
const { once } = require("node:events");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { startTdm, until, profilesJson, electron, built, epicsTca } = require("./support/tdm.cjs");
const { FileReader } = built("mainProcess/file/FileReader");
const { Macros } = built("common/Macros");
const { getNewInstanceArgs } = built("mainProcess/mainProcess/MainProcess");
const { hideOraclePassword } = built("mainProcess/profile/hideOraclePassword");
const { BrowserWindow, app } = electron;

const settled = () => new Promise(resolve => setTimeout(resolve, 30));
const entry = value => ({ DESCRIPTION: "", value });
const environment = entries => ({ "EPICS Custom Environment": entries });
const displays = tdm => Object.values(tdm.windows.getAgents())
    .filter(agent => agent.getId() !== "0" && tdm.windows.isRegularWindow(agent));

function writeDisplay(folder, name) {
    const file = join(folder, name);
    writeFileSync(file, JSON.stringify(FileReader.getBlankWhiteTdl()));
    return file;
}

test("all files, the profile and the macros of the command line are used", async t => {
    const { folder } = await startTdm(t, { profile: null });
    const files = [writeDisplay(folder, "b.tdl"), writeDisplay(folder, "c.tdl")];
    const defaultFile = writeDisplay(folder, "default.tdl");
    const profiles = { ...profilesJson("Other", "Ops"), Ops: environment({ "Default TDL Files": entry([defaultFile]), Macros: entry([["SYS", "LINAC"], ["ID", "1"]]) }) };
    const args = { cwd: folder, fileNames: ["b.tdl", files[1]], macros: [["SYS", "RNG"]], profile: "Ops" };

    const tdm = await startTdm(t, { profiles, args, profile: null });
    await until("the displays", () => displays(tdm).length === 2);
    assert.equal(tdm.main.getProfiles().getSelectedProfileName(), "Ops");
    assert.deepEqual(displays(tdm).map(agent => agent.getTdlFileName()).sort(), files);
    assert.deepEqual(displays(tdm).map(agent => new Macros(agent.getMacros()).apply("$(SYS)$(ID)")), ["RNG1", "RNG1"]);

    const withDefaults = await startTdm(t, { profiles, args: { ...args, alsoOpenDefaults: true }, profile: null });
    await until("the displays", () => displays(withDefaults).length === 3);
    // the files of the command line do not become defaults
    const profile = withDefaults.main.getProfiles().getSelectedProfile();
    assert.deepEqual(profile.getEntry("EPICS Custom Environment", "Default TDL Files"), [defaultFile]);
});

test("a profile alone starts from the command line, an unknown one leaves the choice to the user", async t => {
    const known = await startTdm(t, { args: { profile: "Ops" }, profile: null });
    await until("the profile", () => known.mainWindow().page.events("after-profile-selected").length === 1);
    assert.deepEqual(displays(known), []);

    const unknown = await startTdm(t, { args: { profile: "Nobody", fileNames: ["/a.tdl"] }, profile: null });
    await settled();
    assert.equal(unknown.main.getProfiles().getSelectedProfile(), undefined);
    assert.equal(unknown.mainWindow().page.events("after-profile-selected").length, 0);
});

test("a second click on a profile does not start it again", async t => {
    const tdm = await startTdm(t, { profiles: profilesJson("Ops", "Other"), profile: null });
    const { page } = tdm.mainWindow();
    tdm.mainWindow().setTitle("TDM Main Window");
    for (const selectedProfileName of ["Ops", "Ops", "Other"]) page.send("profile-selected", { selectedProfileName });
    await until("the profile", () => page.events("after-profile-selected").length === 1);
    await settled();
    assert.equal(page.events("after-profile-selected").length, 1);
    assert.equal(tdm.contexts.length, 1);
    assert.equal(tdm.main.getProfiles().getSelectedProfileName(), "Ops");
    assert.equal(tdm.mainWindow().getTitle(), "TDM Main Window -- Ops");
});

test("a profile that cannot be started is reported and can be selected again", async t => {
    const tdm = await startTdm(t, { profile: null });
    const channels = tdm.main.getChannelAgentsManager();
    const { page } = tdm.mainWindow();
    const { createAndInitContext } = channels;
    channels.createAndInitContext = async () => { throw new Error("no network"); };
    page.send("profile-selected", { selectedProfileName: "Ops" });
    await until("the message", () => page.events("dialog-show-message-box").length === 1);
    assert.equal(tdm.main.getProfiles().getSelectedProfile(), undefined, "a file that is opened now does not get a display without PVs");
    channels.createAndInitContext = createAndInitContext;
    page.send("profile-selected", { selectedProfileName: "Ops" });
    await until("the profile", () => page.events("after-profile-selected").length === 1);
});

test("a profile keeps the settings that it was started with", async t => {
    const visitors = disablePut => ({ "For All Profiles": {}, Visitors: environment({ "Disable PUT": entry(disablePut) }) });
    const tdm = await startTdm(t, { profiles: visitors("YES"), profile: null });
    const channels = tdm.main.getChannelAgentsManager();
    const { createAndInitContext } = channels;
    const other = join(tdm.folder, "other.json");
    writeFileSync(other, JSON.stringify({ "For All Profiles": {}, Ops: {} }));
    const file = tdm.windows.getMainWindowAgent().getMainWindowFile();
    channels.createAndInitContext = async () => {
        // the user has saved the profile again, and a file dialog was still open
        assert.equal(await file.saveProfiles({ modifiedProfiles: visitors("NO"), filePath1: tdm.settings }), true);
        await file.openProfiles({ profilesFileName1: other });
        await createAndInitContext();
    };
    const { page } = tdm.mainWindow();
    page.send("profile-selected", { selectedProfileName: "Visitors" });
    await until("the profile", () => page.events("after-profile-selected").length === 1);
    const profiles = tdm.main.getProfiles();
    assert.equal(profiles.getSelectedProfile().getEntry("EPICS Custom Environment", "Disable PUT"), "YES");
    assert.equal(profiles.getFilePath(), tdm.settings);
    assert.equal(profiles.getProfile("Visitors").getEntry("EPICS Custom Environment", "Disable PUT"), "NO", "for the next start");
});

test("the macros of the command line also count when the default displays are opened again, and for a new display", async t => {
    const { folder } = await startTdm(t, { profile: null });
    const file = writeDisplay(folder, "default.tdl");
    const profiles = { ...profilesJson("Ops"), Ops: environment({ "Default TDL Files": entry([file]), Macros: entry([["SYS", "common"]]) }) };
    const macros = [["SYS", "call"], ["SYS", "common"]];
    for (const args of [{ fileNames: [], profile: "Ops", alsoOpenDefaults: true }, {}]) {
        const profile = args.profile === undefined ? "Ops" : null;
        const tdm = await startTdm(t, { profiles, args: { ...args, macros: [["SYS", "call"]] }, profile });
        await until("the default display", () => displays(tdm).length === 1);
        assert.deepEqual(displays(tdm)[0].getMacros(), macros);
        // it is the same display
        await tdm.windows.openDefaultDisplayWindows("0");
        assert.equal(displays(tdm).length, 1);
        await tdm.windows.createBlankDisplayWindow("0");
        assert.deepEqual(displays(tdm)[1].getMacros(), macros);
    }
});

test("a file that the user opens by hand gets the macros of the command line, a link of a display does not", async t => {
    const { folder } = await startTdm(t, { profile: null });
    const first = writeDisplay(folder, "first.tdl");
    const tdm = await startTdm(t, { args: { macros: [["AREA", "north"]], profile: "Ops", fileNames: [first] }, profile: null });
    const areas = file => displays(tdm).filter(agent => agent.getTdlFileName() === file).map(agent => new Macros(agent.getMacros()).apply("$(AREA)"));
    await until("the display of the command line", () => areas(first).length === 1);
    let count = 0;
    /** The macro in a new file that this window opens, chosen in the file dialog or by its name */
    const open = async (page, { isInDialog = false, ...fields } = {}) => {
        const file = writeDisplay(folder, `${++count}.tdl`);
        t.mock.method(electron.dialog, "showOpenDialog", async () => ({ canceled: false, filePaths: [file] }));
        page.send("open-tdl-file", { tdlFileNames: isInDialog ? undefined : [file], mode: "operating", editable: false, macros: [], windowId: page.id, ...fields });
        await until(file, () => areas(file).length === 1);
        return areas(file)[0];
    };
    const pageOf = agent => until("the page", () => agent.getBrowserWindow()?.page?.events("new-tdl").length > 0 && agent.getBrowserWindow().page);
    const { page: main } = tdm.mainWindow();
    const display = await pageOf(displays(tdm)[0]);
    const openTool = async (utilityType, utilityOptions) => {
        main.send("create-utility-display-window", { utilityType, utilityOptions, windowId: "0" });
        return pageOf(await until(utilityType, () => displays(tdm).find(agent => agent.getUtilityType() === utilityType)));
    };

    // the buttons of the main window, and a file that is dropped on it
    assert.deepEqual([await open(main, { isInDialog: true }), await open(main)], ["north", "north"]);
    assert.equal(await open(display, { isInDialog: true }), "north");
    assert.equal(await open(await openTool("FileBrowser", { path: "/", modal: false })), "north");
    // a file that is dropped on a display gets the macros of the display, too
    assert.equal(await open(display, { openedByHand: true, macros: [["B", "1"]] }), "north");
    assert.equal(await open(display, { openedByHand: true, macros: [["AREA", "east"]] }), "east");

    // an Action Button without "Use Parent Macros", and the copy of such a display in the TDL Viewer
    assert.equal(await open(display, { macros: [["B", "1"]] }), "$(AREA)");
    const viewer = await openTool("TdlViewer", { tdl: FileReader.getBlankWhiteTdl(), tdlFileName: "", tdlFolder: folder, externalMacros: [] });
    assert.equal(await open(viewer), "$(AREA)");

    // the same file is the same display
    t.mock.method(electron.dialog, "showOpenDialog", async () => ({ canceled: false, filePaths: [first] }));
    main.send("open-tdl-file", { mode: "operating", editable: false, macros: [], windowId: "0" });
    await settled();
    assert.deepEqual(areas(first), ["north"]);
});

test("a main window that lost its connection gets what it has missed", async t => {
    const tdm = await startTdm(t, { profile: null });
    const { page } = tdm.mainWindow();
    const clients = tdm.main.getIpcManager().getClients();
    const reconnect = async (hasProfiles, profilesFileName = tdm.settings) => {
        const { connect, send } = page;
        page.send = (eventName, data) => send.call(page, eventName, { ...data, hasProfiles, profilesFileName });
        await connect(true);
        delete page.send;
    };
    const lose = async () => {
        page.socket.terminate();
        await until("the lost connection", () => clients["0"] === undefined);
        page.received.length = 0;
    };
    // the profiles got lost, or not: then the page may have changes
    await lose();
    await reconnect(false);
    await until("the profiles", () => page.events("after-main-window-gui-created").length === 1);
    await lose();
    await reconnect(true);
    await until("the port", () => page.events("update-ws-opener-port").length === 1);
    await settled();
    assert.deepEqual(page.received.map(({ eventName }) => eventName), ["update-ws-opener-port"]);

    // another profiles file was opened while there was no connection
    await lose();
    const other = join(tdm.folder, "other.json");
    writeFileSync(other, JSON.stringify(profilesJson("Ops", "Night")));
    await tdm.windows.getMainWindowAgent().getMainWindowFile().openProfiles({ profilesFileName1: other });
    await reconnect(true);
    await until("the other profiles", () => page.events("after-main-window-gui-created").length === 1);
    assert.equal(page.events("after-main-window-gui-created")[0].profilesFileName, other);

    // the profile was started while there was no connection
    await lose();
    await tdm.main.initializeFromProfile("Ops", undefined);
    await reconnect(true, other);
    await until("the profile", () => page.events("after-profile-selected").length === 1);
    assert.deepEqual(page.events("after-profile-selected"), [{ profileName: "Ops" }]);

    // the gallery may still have the picture of a window that was closed while there was no connection
    const display = await tdm.open("/a.tdl"), closed = await tdm.open("/b.tdl");
    await lose();
    closed.getBrowserWindow().destroy();
    await reconnect(true, other);
    const openWindowIds = () => page.events("new-thumbnail").find(data => data.openWindowIds !== undefined)?.openWindowIds;
    await until("the open windows", () => openWindowIds() !== undefined);
    assert.deepEqual([openWindowIds().includes(display.getId()), openWindowIds().includes(closed.getId())], [true, false]);
});

test("the main window gets the port that the server has found", async t => {
    const { IpcManagerOnMainProcess } = built("mainProcess/mainProcess/IpcManagerOnMainProcess");
    const { createServer } = require("node:net");
    const other = createServer().listen(0, "127.0.0.1");
    await once(other, "listening");
    t.after(() => other.close());
    const occupied = other.address().port;
    const main = { getMainProcessMode: () => "desktop" };
    const ipcManager = new IpcManagerOnMainProcess(main, occupied);
    await ipcManager.portPromise;
    t.after(() => ipcManager.getWsServer().close());
    assert.equal(ipcManager.getPort(), ipcManager.getWsServer().address().port);
    assert.notEqual(ipcManager.getPort(), occupied);
});

test("the main window never gets a port to which the browser does not connect", async t => {
    const { IpcManagerOnMainProcess } = built("mainProcess/mainProcess/IpcManagerOnMainProcess");
    const { createServer } = require("node:net");
    const refused = [4045, 4190, 5060, 5061];
    // both the first choice and the next one after an occupied port
    const other = createServer().listen(4044, "127.0.0.1");
    // it may be occupied by another program already
    await Promise.race([once(other, "listening"), new Promise(resolve => other.on("error", resolve))]);
    t.after(() => other.close());
    for (const port of [4044, ...refused]) {
        const ipcManager = new IpcManagerOnMainProcess({ getMainProcessMode: () => "desktop" }, port);
        await ipcManager.portPromise;
        t.after(() => ipcManager.getWsServer().close());
        assert.ok(ipcManager.getPort() > port && ipcManager.getPort() < port + 100, `${ipcManager.getPort()} for ${port}`);
        assert.ok(!refused.includes(ipcManager.getPort()), `${ipcManager.getPort()}`);
    }
});

test("New TDM in the Dock is the same as in the main window", { skip: process.platform !== "darwin" }, async t => {
    const tdm = await startTdm(t);
    const spawned = t.mock.method(tdm.main, "spawnNewTdmProcess", () => {});
    tdm.windows.setDockMenu();
    app.dockMenu.items.find(({ label }) => label === "New TDM").click();
    assert.equal(spawned.mock.callCount(), 1);
});

test("a profile without archive settings and default displays can be started", async t => {
    const archive = { "Oracle database password": entry("secret"), "Oracle database username": entry("me") };
    const tdm = await startTdm(t, { profiles: { ...profilesJson("Ops"), Ops: { Archive: archive } } });
    assert.equal(tdm.main.getSql(), undefined);
    await tdm.windows.openDefaultDisplayWindows("0");
    assert.deepEqual(displays(tdm), []);
});

test("default displays that are not a list do not stop the profile", async t => {
    const tdm = await startTdm(t, { profiles: { ...profilesJson("Ops"), Ops: environment({ "Default TDL Files": entry("/a.tdl") }) } });
    await tdm.windows.openDefaultDisplayWindows("0");
    assert.deepEqual(displays(tdm), []);
});

test("a damaged profiles file is reported, not overwritten, and TDM starts", async t => {
    const text = '{ "Ops": {}, ';
    const tdm = await startTdm(t, { profiles: text, profile: null });
    await until("the message", () => tdm.mainWindow().page.events("dialog-show-message-box").length === 1);
    const [{ info }] = tdm.mainWindow().page.events("dialog-show-message-box");
    assert.ok(info.humanReadableMessages[0].includes(tdm.settings));
    // saving asks for another file, because no file belongs to the profiles in memory
    assert.equal(tdm.main.getProfiles().getFilePath(), "");
    assert.equal(readFileSync(tdm.settings, "utf8"), text);
});

test("the web server does not run without a profile", async t => {
    await startTdm(t, { profiles: profilesJson(), args: { mainProcessMode: "web" }, profile: null });
    await settled();
    assert.deepEqual(app.exitCodes, [1]);
    assert.equal(BrowserWindow.windows.length, 0);
});

test("the web server uses the profile of the command line, and does not run when it does not exist", async t => {
    const profiles = profilesJson("Ops", "Visitors");
    const start = async profile => {
        const tdm = await startTdm(t, { profiles, args: { mainProcessMode: "web", profile } });
        await settled();
        return tdm.main.getProfiles().getSelectedProfileName();
    };
    assert.equal(await start(""), "Ops");
    assert.equal(await start("Visitors"), "Visitors");
    assert.deepEqual(app.exitCodes, []);
    // another profile may allow the visitors to write
    assert.equal(await start("Visitor"), "");
    assert.deepEqual(app.exitCodes, [1]);
    // these are only settings for the real ones
    assert.equal(await start("For All Profiles"), "");
    assert.deepEqual(app.exitCodes, [1]);
});

test("the web server does not run without EPICS", async t => {
    const module = epicsTca("Context/Context"), { Context } = module;
    module.Context = class extends Context { initialize = async () => { throw new Error("no socket"); }; };
    t.after(() => { module.Context = Context; });
    await startTdm(t, { args: { mainProcessMode: "web" } });
    await settled();
    assert.deepEqual(app.exitCodes, [1]);
});

test("the web server does not read its own fonts, the pages run on other computers", async t => {
    const tdm = await startTdm(t, { args: { mainProcessMode: "web" } });
    await settled();
    assert.deepEqual(app.exitCodes, []);
    assert.deepEqual(tdm.main.getLocalFontNames(), []);
});

test("the fonts are sent to the displays that are already open", async t => {
    const tdm = await startTdm(t);
    const agent = await tdm.open("/a.tdl");
    const { page } = agent.getBrowserWindow();
    await until("the fonts", () => page.events("local-font-names").length === 1);
    assert.deepEqual(page.events("local-font-names")[0], { localFontNames: ["Alpha", "Zeta"] });
    tdm.main.readLocalFontNames();
    await until("the new scan", () => page.events("local-font-names").length === 2);
});

test("CA Snooper and Casw work again after their last window was closed", async t => {
    const tdm = await startTdm(t);
    // a local CA repeater, and any free port for the search messages
    const repeater = createSocket("udp4").bind(0, "127.0.0.1");
    await once(repeater, "listening");
    t.after(() => repeater.close());
    tdm.contexts[0].getEnv = name => name === "EPICS_CA_REPEATER_PORT" ? repeater.address().port : 0;
    for (const [create, get, stop] of [["createCaSnooperServer", "getCaSnooperServer", "stopCaSnooperServer"], ["createCaswServer", "getCaswServer", "stopCaswServer"]]) {
        const [first, second] = [await tdm.open(`/${create}1.tdl`), await tdm.open(`/${create}2.tdl`)];
        tdm.main[create](first.getId());
        tdm.main[create](second.getId());
        const { udpServer } = tdm.main[get]();
        assert.deepEqual(tdm.main[get]().getDisplayWindowIds(), [first.getId(), second.getId()]);
        assert.notEqual(udpServer, undefined);
        first.getBrowserWindow().destroy();
        assert.equal(tdm.main[get]().udpServer, udpServer);
        second.getBrowserWindow().destroy();
        assert.equal(tdm.main[get]().udpServer, undefined);

        const third = await tdm.open(`/${create}3.tdl`);
        tdm.main[create](third.getId());
        await until("the new socket", () => { try { return tdm.main[get]().udpServer.address().port > 0; } catch { return false; } });
        assert.deepEqual(tdm.main[get]().getDisplayWindowIds(), [third.getId()]);
        tdm.main[get]()[stop](third.getId());
    }
});

test("the log goes to the present log file only, and stops when it is removed", async t => {
    const tdm = await startTdm(t);
    const write = process.stdout.write;
    t.after(() => { process.stdout.write = write; });
    const lines = [];
    // node --test reads the standard output of this file
    process.stdout.write = (chunk, encoding, callback) => { lines.push(String(chunk)); (typeof encoding === "function" ? encoding : callback)?.(); return true; };
    const [first, second] = ["first.log", "second.log"].map(name => join(tdm.folder, name));
    const setLogFile = name => {
        writeFileSync(tdm.settings, JSON.stringify({ "For All Profiles": { Log: { "General Log File": entry(name) } } }));
        tdm.main.enableLogToFile();
    };
    let calls = 0;
    const print = text => new Promise(resolve => process.stdout.write(text + "\n", () => { calls++; resolve(); }));

    setLogFile(first);
    await print("one");
    setLogFile(first);
    setLogFile(second);
    await print("two");
    setLogFile("");
    await print("three");
    writeFileSync(tdm.settings, JSON.stringify(profilesJson("Ops")));
    tdm.main.enableLogToFile();
    await until("the files", () => existsSync(second) && readFileSync(second, "utf8").includes("two") && readFileSync(first, "utf8").includes("one"));
    await settled();
    const count = (text, word) => text.split("\n").filter(line => line === word).length;
    assert.deepEqual(["one", "two", "three"].map(word => count(readFileSync(first, "utf8"), word)), [1, 0, 0]);
    assert.deepEqual(["one", "two", "three"].map(word => count(readFileSync(second, "utf8"), word)), [0, 1, 0]);
    assert.deepEqual(["one\n", "two\n", "three\n"].map(line => lines.filter(text => text === line).length), [1, 1, 1]);
    assert.equal(calls, 3);
});

test("a disk that hangs does not fill the memory with lines of the log", async t => {
    const tdm = await startTdm(t);
    const write = process.stdout.write;
    t.after(() => { process.stdout.write = write; });
    process.stdout.write = () => true;
    writeFileSync(tdm.settings, JSON.stringify({ "For All Profiles": { Log: { "General Log File": entry(join(tdm.folder, "tdm.log")) } } }));
    tdm.main.enableLogToFile();
    const written = [];
    const stream = { writableLength: 0, write(chunk) { written.push(chunk); this.writableLength += chunk.length; } };
    const { getLogStream } = tdm.main;
    tdm.main.getLogStream = () => stream;
    t.after(() => { tdm.main.getLogStream = getLogStream; });
    const megabyte = "x".repeat(1024 * 1024);
    for (let i = 0; i < 100; i++) process.stdout.write(megabyte);
    assert.ok(written.length >= 16 && written.length < 20, `${written.length}`);
    const skipped = 100 - written.length;
    stream.writableLength = 0;
    process.stdout.write("again\n");
    process.stdout.write("and again\n");
    assert.match(written.at(-3), new RegExp(` ${skipped} lines are missing here\\.\n$`));
    assert.deepEqual(written.slice(-2), ["again\n", "and again\n"]);
});

test("a folder or a read-only file is not a log file", { skip: process.getuid?.() === 0 }, async t => {
    const tdm = await startTdm(t);
    const file = join(tdm.folder, "old.log");
    writeFileSync(file, "", { mode: 0o444 });
    for (const [name, expected] of [[tdm.folder, ""], [file, ""], [join(tdm.folder, "new.log"), join(tdm.folder, "new.log")]]) {
        writeFileSync(tdm.settings, JSON.stringify({ "For All Profiles": { Log: { "General Log File": entry(name) } } }));
        assert.equal(tdm.main.getLogFileName(), expected);
    }
});

test("a log file that could not be written goes on a minute later", async t => {
    const tdm = await startTdm(t);
    const write = process.stdout.write;
    t.after(() => { process.stdout.write = write; });
    process.stdout.write = () => true;
    let minutes = 0;
    const now = performance.now.bind(performance);
    t.mock.method(performance, "now", () => now() + minutes * 60000);
    const log = join(tdm.folder, "tdm.log");
    const setLogFile = name => {
        writeFileSync(tdm.settings, JSON.stringify({ "For All Profiles": { Log: { "General Log File": entry(name) } } }));
        tdm.main.enableLogToFile();
    };
    const fail = async () => {
        tdm.main.getLogStream().destroy(new Error("ENOSPC: no space left on device, write"));
        await until("the error", () => tdm.main.getLogStream() === undefined);
    };
    const read = () => readFileSync(log, "utf8").trim().split("\n");

    setLogFile(log);
    process.stdout.write("one\n");
    await until("the file", () => existsSync(log) && read().includes("one"));
    await fail();
    process.stdout.write("two\n");
    assert.equal(tdm.main.getLogStream(), undefined);

    // the disk is still full
    minutes = 1;
    process.stdout.write("three\n");
    await fail();
    minutes = 2;
    process.stdout.write("four\n");
    process.stdout.write("five\n");
    await until("the new lines", () => read().includes("five"));
    const lines = read();
    assert.deepEqual(lines.slice(-2), ["four", "five"]);
    assert.match(lines.at(-3), /\[warn\] This file could not be written for some time/);
    assert.equal(lines.includes("two"), false);

    // the user does not want a log file any more
    await fail();
    setLogFile("");
    minutes = 3;
    process.stdout.write("six\n");
    assert.equal(tdm.main.getLogStream(), undefined);
    await settled();
    assert.equal(read().includes("six"), false);
});

test("a new TDM does not attach to the running one", () => {
    assert.deepEqual(getNewInstanceArgs(["/tdm", "--attach", "9527", "--profile", "Ops", "/a.tdl"]), ["/tdm", "--profile", "Ops", "/a.tdl", "--attach", "-1"]);
    assert.deepEqual(getNewInstanceArgs(["/electron", ".", "--attach", "/a.tdl"]), ["/electron", ".", "/a.tdl", "--attach", "-1"]);
    assert.deepEqual(getNewInstanceArgs(["/tdm", "--attach", "-2"]), ["/tdm", "--attach", "-1"]);
});

test("the database password does not leave the main process in web mode", () => {
    const contents = { Archive: { "Oracle database password": entry("secret"), "Oracle database username": entry("me") } };
    const result = hideOraclePassword(contents);
    assert.equal(JSON.stringify(result).includes("secret"), false);
    assert.equal(result.Archive["Oracle database username"].value, "me");
    assert.equal(contents.Archive["Oracle database password"].value, "secret");
    assert.deepEqual(hideOraclePassword({}), {});
});
