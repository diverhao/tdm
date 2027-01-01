// What a web page may do on the server: which programs it can start, and which files it can read and write.
const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, symlinkSync, writeFileSync } = require("node:fs");
const { homedir, tmpdir } = require("node:os");
const { basename, join, relative } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { serve } = require("./support/http.cjs");
const { startWeb, startTdm, until, built, electron } = require("./support/web.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { FileReader } = built("mainProcess/file/FileReader");
const { isFileAllowed, getAllowedFolders, setFileAccessLimit } = built("mainProcess/file/fileAccess");
const { Profile } = built("mainProcess/profile/Profile");
const { getWebRefusal } = built("mainProcess/mainProcess/webRequests");
const { Log, type_log_levels } = built("common/Log");
Log.setLogLevel(type_log_levels.fatal);

const environment = entries => ({ "EPICS Custom Environment": Object.fromEntries(Object.entries(entries).map(([name, value]) => [name, { value }])) });
const display = (windowName, canvas = {}) => {
    const tdl = FileReader.getBlankWhiteTdl();
    Object.assign(tdl.Canvas, { windowName }, canvas);
    return JSON.stringify(tdl);
};
const temporaryFolder = t => {
    const folder = mkdtempSync(join(realpathSync.native(tmpdir()), "tdm-outside-"));
    t.after(() => removeFolder(folder));
    return folder;
};
const messages = page => page.events("dialog-show-message-box").map(({ info }) => [...info.humanReadableMessages, ...info.rawMessages].join("\n"));
/** Also for work that goes on after a request is handled, e.g. a window that was opened reads its file. */
const settle = async (web, page) => {
    for (let ii = 0; ii < 3; ii++) {
        await web.isAnswered(page);
        await delay(5);
    }
};
const openRequest = (page, tdlFileNames, more = {}) => ({
    tdlFileNames, mode: "operating", editable: true, macros: [], windowId: page.id, ...more,
});
/** Open a display from a page, and connect the new page as the browser does. */
const openDisplay = async (web, page, name, more) => {
    const count = page.events("open-display-window-in-web-browser").length;
    page.send("open-tdl-file", openRequest(page, [name], more));
    await until(name, () => page.events("open-display-window-in-web-browser").length > count);
    const { displayWindowId } = page.events("open-display-window-in-web-browser").at(-1);
    const response = await web.request(`/DisplayWindow.html?displayWindowId=${displayWindowId}&nav=new`);
    assert.equal(response.status, 200);
    const newPage = await web.connect(displayWindowId);
    await until("the display", () => newPage.events("new-tdl").length === 1);
    return newPage;
};

test("a web page cannot start programs or act on the server", async t => {
    const outside = temporaryFolder(t);
    const web = await startWeb(t);
    const page = await web.openStartPage();
    const marker = join(outside, "marker");
    const script = join(web.displayFolder, "script.js");
    writeFileSync(script, `require("fs").writeFileSync(${JSON.stringify(marker)}, "");`);
    const ids = { displayWindowId: page.id, widgetKey: "X_1" };

    page.send("execute-command", { displayWindowId: page.id, command: `"${process.execPath}" "${script}"` });
    page.send("window-attached-script", { displayWindowId: page.id, action: "run", script });
    page.send("file-converter-command", { ...ids, command: "start", src: web.displayFolder, dest: outside, depth: 5 });
    page.send("save-video-file", { displayWindowId: page.id, fileName: join(web.displayFolder, "a.webm"), fileContents: "", isFirstPart: true, isLastPart: true });
    await until("the messages", () => messages(page).length === 4);
    assert.ok(messages(page).every(text => text.startsWith("You are not allowed to") && text.includes("--web-full-access")), messages(page).join());
    assert.deepEqual([0, 1].map(index => messages(page)[index].includes(script)), [true, true]);

    // stopping a script that never ran is not worth a message
    page.send("window-attached-script", { displayWindowId: page.id, action: "terminate", script });
    // events that no page sends in web mode
    const spies = [
        t.mock.method(web.main, "quit"), t.mock.method(web.main, "spawnNewTdmProcess", () => {}),
        t.mock.method(web.windows, "createWebDisplayWindow", async () => {}), t.mock.method(electron.Menu, "buildFromTemplate", () => ({ popup() {} })),
        t.mock.method(web.main, "initializeFromProfile", async () => {}),
    ];
    page.send("quit-tdm-process", { confirmToQuit: true });
    page.send("quit-tdm-process", { confirmToQuit: false });
    page.send("open-webpage", { url: "file:///etc/passwd" });
    page.send("show-context-menu", { mode: "operating", displayWindowId: page.id, widgetKeys: [] });
    page.send("show-context-menu-sidebar", { mode: "editing", displayWindowId: page.id, widgetKeys: [] });
    page.send("quit-tdm-process", { confirmToQuit: true }, "0");
    page.send("new-tdm-process", {}, "0");
    page.send("profile-selected", { selectedProfileName: "Web" }, "0");
    page.send("open-default-display-windows", { windowId: page.id }, "0");
    page.send("open-tdl-file", openRequest(page, [join(web.displayFolder, "main.tdl")]), "0");
    await settle(web, page);
    assert.deepEqual(spies.map(spy => spy.mock.callCount()), [0, 0, 0, 0, 0]);
    assert.equal(messages(page).length, 4);
    assert.equal(web.isStopped(), false);
    assert.equal(web.displayIds().length, 1);
    assert.equal((await web.request("/")).status, 200);
    assert.deepEqual(readdirSync(outside), []);
    assert.equal(existsSync(join(web.displayFolder, "a.webm")), false);
});

test("with --web-full-access a web page can run commands and use all files, but not stop the server", async t => {
    const outside = temporaryFolder(t);
    writeFileSync(join(outside, "a.txt"), "text");
    const web = await startWeb(t, { args: { webFullAccess: true } });
    const page = await web.openStartPage();
    const marker = join(outside, "marker");
    page.send("execute-command", { displayWindowId: page.id, command: `"${process.execPath}" -e "fs.writeFileSync(process.argv[1], '')" "${marker}"` });
    await until("the program", () => existsSync(marker));
    page.send("open-text-file", { displayWindowId: page.id, widgetKey: "TextEditor_1", fileName: join(outside, "a.txt"), fileContent: "", manualOpen: false, openNewWindow: false });
    await until("the file", () => page.events("text-file-contents")[0]?.fileContent === "text");
    page.send("save-tdl-file", { windowId: page.id, tdl: { Canvas: {} }, tdlFileName1: join(outside, "b.tdl"), saveId: 1 });
    await until("the saved file", () => page.events("tdl-file-saved").length === 1);
    page.send("quit-tdm-process", { confirmToQuit: true });
    await settle(web, page);
    assert.equal(web.isStopped(), false);
    assert.deepEqual(messages(page), []);
});

test("a web session with the displays of the default folder works", async t => {
    const web = await startWeb(t, {
        prepare: folder => {
            mkdirSync(join(folder, "linac"));
            mkdirSync(join(folder, "library"));
            writeFileSync(join(folder, "main.tdl"), display("Main", { script: "linac/run.py" }));
            writeFileSync(join(folder, "linac/rf.tdl"), display("RF"));
            writeFileSync(join(folder, "linac/run.py"), "print(1)");
            writeFileSync(join(folder, "library/valve.tdl"), display("Valve"));
            writeFileSync(join(folder, "library/found.tdl"), display("Found"));
            writeFileSync(join(folder, "a.svg"), "<svg/>");
            writeFileSync(join(folder, "a.db"), 'record(ai, "A:B") { field(VAL, "1") }');
            return environment({ "Default Search Paths": [join(folder, "library")] });
        },
    });
    const { displayFolder: folder } = web;
    const page = await web.openStartPage();
    const ids = { displayWindowId: page.id, widgetKey: "X_1" };
    const windowName = page => page.events("new-tdl").at(-1).newTdl.Canvas.windowName;
    assert.equal(windowName(page), "Main");

    // links: relative to the display, up and down again, on the search path, absolute, in the same window
    const rf = await openDisplay(web, page, "linac/rf.tdl", { currentTdlFolder: folder });
    assert.equal(windowName(rf), "RF");
    assert.equal(rf.events("new-tdl")[0].tdlFileName, join(folder, "linac/rf.tdl"));
    assert.equal(windowName(await openDisplay(web, rf, "../library/valve.tdl", { currentTdlFolder: join(folder, "linac") })), "Valve");
    assert.equal(windowName(await openDisplay(web, rf, "found.tdl", { currentTdlFolder: join(folder, "linac") })), "Found");
    assert.equal(windowName(await openDisplay(web, page, join(folder, "library/valve.tdl"))), "Valve");
    rf.send("open-tdl-file", openRequest(rf, ["valve.tdl"], { inSameWindow: true, currentTdlFolder: join(folder, "library") }));
    await until("the other display", () => windowName(rf) === "Valve");

    // a display from the computer of the visitor, it has no folder
    page.send("open-tdl-file", openRequest(page, [""], { tdl: JSON.parse(display("Local")) }));
    await until("the local display", () => page.events("open-display-window-in-web-browser").length === 3);

    page.send("read-embedded-display-tdl", {
        ...ids, requestNumber: 3, tdlFileName: "library/valve.tdl", currentTdlFolder: folder, macros: [["A", "1"]],
    });
    await until("the embedded display", () => page.events("read-embedded-display-tdl-reply").length === 1);
    const [embedded] = page.events("read-embedded-display-tdl-reply");
    assert.deepEqual([embedded.tdl.Canvas.windowName, embedded.fullTdlFileName, embedded.requestNumber], ["Valve", join(folder, "library/valve.tdl"), 3]);

    page.send("get-media-content", { ...ids, fullFileName: join(folder, "a.svg") });
    await until("the picture", () => page.events("get-media-content-reply")[0]?.content.startsWith("data:image/svg+xml"));
    page.send("load-db-file-contents", { ...ids, dbFileName: join(folder, "a.db") });
    await until("the database", () => page.events("load-db-file-contents-reply")[0]?.dbFileContents[0].NAME === "A:B");

    page.send("save-tdl-file", { windowId: page.id, tdl: JSON.parse(display("Saved")), tdlFileName1: join(folder, "linac/new.tdl"), saveId: 5 });
    await until("the saved file", () => page.events("tdl-file-saved").length === 1);
    assert.equal(JSON.parse(readFileSync(join(folder, "linac/new.tdl"), "utf-8")).Canvas.windowName, "Saved");
    writeFileSync(join(folder, "main.tdl"), display("Changed"));
    page.send("reload-tdl-file", { displayWindowId: page.id, tdlFileName: join(folder, "main.tdl"), mode: "operating", editable: true, externalMacros: [] });
    await until("the reloaded display", () => windowName(page) === "Changed");

    // the File Browser starts in the folder of the display
    page.send("fetch-folder-content", { ...ids, folderPath: folder });
    await until("the folder", () => page.events("fetch-folder-content-reply")[0]?.folderContent.some(({ name }) => name === "linac"));

    // the TDL Viewer has the script of the display, and the Text Editor shows it read-only
    page.send("create-utility-display-window", {
        utilityType: "TdlViewer", utilityOptions: { tdl: { Canvas: { script: "linac/run.py" } }, externalMacros: [], tdlFileName: join(folder, "main.tdl") }, windowId: page.id,
    });
    const newWindows = () => page.events("open-display-window-in-web-browser");
    await until("the TDL Viewer", () => newWindows().length === 4);
    const viewer = await web.connect(newWindows()[3].displayWindowId);
    await until("the script", () => viewer.events("new-tdl")[0]?.utilityOptions.scriptFileContents === "print(1)");
    viewer.send("open-text-file", { displayWindowId: viewer.id, widgetKey: "TextEditor_1", fileName: join(folder, "linac/run.py"), fileContent: "", manualOpen: false, openNewWindow: false });
    await until("the text", () => viewer.events("text-file-contents").length === 1);
    const [{ fileContent, readable, writable }] = viewer.events("text-file-contents");
    assert.deepEqual([fileContent, readable, writable], ["print(1)", true, false]);
    // a file that does not exist cannot be created by saving
    viewer.send("open-text-file", { displayWindowId: viewer.id, widgetKey: "TextEditor_1", fileName: join(folder, "linac/none.py"), fileContent: "", manualOpen: false, openNewWindow: false });
    await until("the answer", () => viewer.events("text-file-contents").length === 2);
    assert.equal(viewer.events("text-file-contents")[1].readable, false);

    assert.deepEqual([page, rf].flatMap(messages), []);
});

test("a web page can neither read nor write files outside of the folders with displays", async t => {
    const outside = temporaryFolder(t);
    const secret = "the secret";
    for (const [name, contents] of Object.entries({
        "secret.tdl": display(secret), "secret.txt": secret, "secret.py": secret, "secret.svg": secret,
        "secret.db": `record(ai, "${secret}") {}`, "secret.edl": secret,
    })) writeFileSync(join(outside, name), contents);
    const web = await startWeb(t, {
        prepare: folder => {
            symlinkSync(outside, join(folder, "link"));
            symlinkSync(join(outside, "secret.tdl"), join(folder, "innocent.tdl"));
            symlinkSync(join(outside, "created.tdl"), join(folder, "dangling.tdl"));
        },
    });
    const { displayFolder: folder } = web;
    const page = await web.openStartPage();
    const ids = { displayWindowId: page.id, widgetKey: "X_1" };
    const before = readdirSync(outside);
    const upwards = relative(realpathSync.native(folder), outside);

    /** All names that lead to a file in the other folder. */
    const names = name => [
        join(outside, name), `${folder}/${upwards}/${name}`, join(folder, "link", name), `${folder}/link/../${basename(outside)}/${name}`,
    ];
    const requests = [];
    const add = (event, data) => requests.push([event, data]);
    const embedded = (tdlFileName, currentTdlFolder) => ({
        ...ids, requestNumber: 1, tdlFileName, currentTdlFolder, macros: [],
    });
    for (const name of [...names("secret.tdl"), join(folder, "innocent.tdl")]) {
        add("open-tdl-file", openRequest(page, [name]));
        add("open-tdl-file", openRequest(page, [name], { inSameWindow: true }));
        add("reload-tdl-file", { displayWindowId: page.id, tdlFileName: name, mode: "operating", editable: true, externalMacros: [] });
        add("read-embedded-display-tdl", embedded(name, folder));
    }
    // relative names, and a folder that the page has made up
    for (const [name, currentTdlFolder] of [[`${upwards}/secret.tdl`, folder], ["link/secret.tdl", folder], ["secret.tdl", outside]]) {
        add("open-tdl-file", openRequest(page, [name], { currentTdlFolder }));
        add("read-embedded-display-tdl", embedded(name, currentTdlFolder));
    }
    for (const name of names("secret.db")) {
        add("open-tdl-file", openRequest(page, [name]));
        add("load-db-file-contents", { ...ids, dbFileName: name });
    }
    for (const name of names("secret.edl")) add("open-tdl-file", openRequest(page, [name]));
    for (const name of names("secret.svg")) add("get-media-content", { ...ids, fullFileName: name });
    for (const name of names("secret.txt")) {
        for (const openNewWindow of [true, false]) add("open-text-file", { ...ids, fileName: name, fileContent: "", manualOpen: false, openNewWindow });
    }
    for (const name of names("")) {
        add("fetch-folder-content", { ...ids, folderPath: name });
        for (const command of ["fs.readdir", "fs.stat", "fs.isDirectory"]) add("terminal-command", { ...ids, ioId: 1, command, args: [name] });
    }
    // node also takes an address object as file name
    add("terminal-command", { ...ids, ioId: 1, command: "fs.readdir", args: [{ href: `file://${outside}`, protocol: "file:", pathname: outside, hostname: "" }] });
    for (const name of [...names("created.tdl"), ...names("secret.txt"), join(folder, "dangling.tdl")]) {
        add("save-tdl-file", { windowId: page.id, tdl: { Canvas: {} }, tdlFileName1: name, saveId: 1 });
        add("save-data-to-file", { displayWindowId: page.id, data: {}, preferredFileTypes: [], fileName: name });
        add("file-browser-command", { ...ids, command: "create-tdl-file", fullFileName: name });
        add("file-browser-command", { ...ids, command: "create-folder", fullFolderName: name + "-folder" });
    }
    add("file-browser-command", { ...ids, command: "create-folder", fullFolderName: join(folder, "dangling.tdl/") });
    add("file-browser-command", { ...ids, command: "change-item-name", folder: outside, oldName: "secret.txt", newName: "b.txt" });
    add("file-browser-command", { ...ids, command: "change-item-name", folder, oldName: "main.tdl", newName: `${upwards}/main.tdl` });
    add("file-browser-command", { ...ids, command: "change-item-name", folder, oldName: `${upwards}/secret.txt`, newName: "b.txt" });
    add("save-text-file", { ...ids, fileName: join(outside, "secret.txt"), fileContents: "x" });

    for (const [event, data] of requests) {
        const start = page.received.length;
        page.send(event, data);
        await web.isAnswered(page);
        const hasAnswer = () => page.received.slice(start).some(({ eventName }) => eventName !== "pong");
        if (event !== "save-text-file") await until(`the answer to ${event} ${JSON.stringify(data)}`, hasAnswer);
    }
    // the prompt for a file name on the server
    for (const [event, data, name] of [
        ["open-tdl-file", openRequest(page, undefined, { currentTdlFolder: outside }), "secret.tdl"],
        ["load-db-file-contents", ids, join(outside, "secret.db")],
        ["open-text-file", { ...ids, fileName: "", fileContent: "", manualOpen: true, openNewWindow: false }, join(outside, "secret.txt")],
    ]) {
        const [prompts, errors] = [page.events("dialog-show-input-box").length, messages(page).length];
        page.send(event, data);
        await until("the prompt", () => page.events("dialog-show-input-box").length > prompts);
        page.send("input-file-path", { windowId: page.id, fileName: name });
        await until("the message", () => messages(page).length > errors);
    }
    await settle(web, page);

    // the TDL Viewer is opened, but without the script
    for (const [script, tdlFileName] of [["secret.py", join(outside, "a.tdl")], [join(outside, "secret.py"), ""], ["link/secret.py", join(folder, "main.tdl")]]) {
        const count = page.events("open-display-window-in-web-browser").length;
        page.send("create-utility-display-window", { utilityType: "TdlViewer", utilityOptions: { tdl: { Canvas: { script } }, tdlFileName, externalMacros: [] }, windowId: page.id });
        await until("the TDL Viewer", () => page.events("open-display-window-in-web-browser").length > count);
        const viewer = await web.connect(page.events("open-display-window-in-web-browser").at(-1).displayWindowId);
        await until("the display", () => viewer.events("new-tdl").length === 1);
        assert.match(viewer.events("new-tdl")[0].utilityOptions.scriptFileContents, /^You are not allowed to open /);
    }

    assert.equal(page.events("open-display-window-in-web-browser").length, 3, "only the TDL Viewers");
    assert.doesNotMatch(JSON.stringify(page.received), new RegExp(secret));
    assert.deepEqual(page.events("terminal-command-result").filter(({ result }) => result.length > 0), []);
    assert.deepEqual(readdirSync(outside), before);
    assert.equal(readFileSync(join(outside, "secret.txt"), "utf-8"), secret);
    assert.ok(messages(page).filter(text => text.includes("You are not allowed to")).length > 50);
    assert.ok(existsSync(join(folder, "main.tdl")));
});

test("nobody can find out which files exist outside of the folders", async t => {
    const outside = temporaryFolder(t);
    writeFileSync(join(outside, "exists.tdl"), display("x"));
    writeFileSync(join(outside, "exists.txt"), "x");
    const web = await startWeb(t);
    const page = await web.openStartPage();
    const upwards = relative(realpathSync.native(web.displayFolder), outside);
    const ids = { displayWindowId: page.id, widgetKey: "X_1" };
    const answersFor = async name => {
        const start = page.received.length;
        page.send("open-tdl-file", openRequest(page, [join(outside, name + ".tdl")]));
        page.send("open-tdl-file", openRequest(page, [`${upwards}/${name}.tdl`], { currentTdlFolder: web.displayFolder }));
        page.send("load-db-file-contents", { ...ids, dbFileName: `${upwards}/${name}.txt` });
        page.send("open-text-file", { ...ids, fileName: join(outside, name + ".txt"), fileContent: "", manualOpen: false, openNewWindow: false });
        page.send("get-media-content", { ...ids, fullFileName: join(outside, name + ".txt") });
        page.send("save-data-to-file", { displayWindowId: page.id, data: {}, preferredFileTypes: [], fileName: join(outside, name + ".txt") });
        page.send("fetch-folder-content", { ...ids, folderPath: join(outside, name + ".txt") });
        await settle(web, page);
        return page.received.slice(start).filter(({ eventName }) => eventName !== "pong").map(message => JSON.stringify(message).replaceAll(name, "?")).sort();
    };
    const existing = await answersFor("exists");
    assert.ok(existing.length >= 9);
    assert.deepEqual(existing, await answersFor("absent"));
});

test("a converted display does not show the parts that come from another folder", async t => {
    const outside = temporaryFolder(t);
    const template = text => `<display version="2.0.0"><height>20</height><widget type="label" version="2.0.0"><text>${text}</text></widget></display>`;
    writeFileSync(join(outside, "secret.bob"), template("the secret"));
    const web = await startWeb(t, {
        prepare: folder => {
            writeFileSync(join(folder, "own.bob"), template("the own part"));
            const widgets = ["own.bob", join(outside, "secret.bob")].map(file => `<widget type="template" version="2.0.0"><file>${file}</file></widget>`);
            writeFileSync(join(folder, "main.bob"), `<display version="2.0.0">${widgets.join("")}</display>`);
        },
    });
    const page = await openDisplay(web, await web.openStartPage(), join(web.displayFolder, "main.bob"));
    const text = JSON.stringify(page.events("new-tdl"));
    assert.match(text, /the own part/);
    assert.doesNotMatch(text, /the secret/);
});

test("a display on a web server can only open the displays beside it", async t => {
    const requested = [];
    const address = await serve(t, (request, response) => {
        requested.push(request.url);
        response.end(display(request.url));
    });
    const web = await startWeb(t, { prepare: () => environment({ "Default TDL Files": [`${address}/displays/main.tdl`] }) });
    const page = await web.openStartPage();
    const other = await openDisplay(web, page, "rf/a.tdl", { currentTdlFolder: `${address}/displays` });
    assert.equal(other.events("new-tdl")[0].tdlFileName, `${address}/displays/rf/a.tdl`);

    const refused = [
        `${address}/a.tdl`, `${address}/displays/../a.tdl`, `${address}/displays/..%2fa.tdl`, `${address}/displays/%2e%2e/a.tdl`,
        `${address}/displays-private/a.tdl`, address.replace("http://", "http://127.0.0.1@") + "/displays/../a.tdl", "http://a.tdl", "/etc/a.tdl",
    ];
    for (const name of refused) {
        const count = messages(page).length;
        page.send("open-tdl-file", openRequest(page, [name]));
        await until(`the message for ${name}`, () => messages(page).length > count);
        assert.match(messages(page).at(-1), /You are not allowed to open/, name);
    }
    page.send("save-tdl-file", { windowId: page.id, tdl: { Canvas: {} }, tdlFileName1: `${address}/displays/b.tdl`, saveId: 1 });
    await until("the message", () => /not allowed to write/.test(messages(page).at(-1)));
    assert.deepEqual(requested, ["/displays/main.tdl", "/displays/rf/a.tdl"]);
});

test("the data of an archive is available in a web page", async t => {
    const queries = [];
    const address = await serve(t, (request, response) => {
        const { pathname, searchParams } = new URL(request.url, "http://host");
        queries.push([pathname, searchParams.get("pv")]);
        response.end(JSON.stringify([{ meta: { name: "A:B" }, data: [{ secs: 1, nanos: 0, val: 3.5, severity: 0, status: 0 }] }]));
    });
    const web = await startWeb(t, { prepare: () => environment({ "Archiver Appliance Retrieval Address": [`${address}/retrieval`, ""] }) });
    const page = await web.openStartPage();
    page.send("request-archive-data", { displayWindowId: page.id, widgetKey: "DataViewer_1", channelName: "ca://A:B", startTime: 0, endTime: 5000 });
    await until("the data", () => page.events("new-archive-data").length === 1);
    assert.deepEqual(page.events("new-archive-data")[0].archiveData, [[1000], [3.5]]);
    assert.deepEqual(queries, [["/retrieval/data/getData.json", "optimized_3000(A:B)"]]);
});

test("in desktop mode all files can be used", async t => {
    const web = await startWeb(t);
    assert.equal(isFileAllowed("/etc/hosts", "read"), false);
    const outside = temporaryFolder(t);
    writeFileSync(join(outside, "a.tdl"), display("A"));
    await startTdm(t);
    assert.equal(isFileAllowed("/etc/hosts", "write"), true);
    assert.equal((await FileReader.readTdlFile(join(outside, "a.tdl"))).tdl.Canvas.windowName, "A");
    assert.equal(web.isStopped(), false);
});

/** A profile and a folder, without a web server. */
function limitTo(t, folder, entries, profilesFileName = "") {
    const profile = new Profile("Web", environment(entries(folder)));
    setFileAccessLimit({ getProfile: () => profile, getProfilesFileName: () => profilesFileName });
    t.after(() => setFileAccessLimit(undefined));
    return profile;
}

test("bookmarks, default displays and search paths decide about each file", t => {
    const folder = temporaryFolder(t);
    for (const name of ["displays/fixed", "displays/.git", "open", "read", "private", "library", "real"]) mkdirSync(join(folder, name), { recursive: true });
    for (const name of ["displays/main.tdl", "displays/profiles.json", "real/linked.tdl", "real/beside.tdl"]) writeFileSync(join(folder, name), "{}");
    symlinkSync(join(folder, "real/linked.tdl"), join(folder, "displays/linked.tdl"));
    symlinkSync(join(folder, "displays"), join(folder, "alias"));
    symlinkSync("loop", join(folder, "displays/loop"));
    const profile = limitTo(t, folder, folder => ({
        "File Browser Bookmarks": [["", "Yes"], ["private", "Yes"], null, [join(folder, "open"), "YES"], [join(folder, "read"), "No"], [join(folder, "displays/fixed"), "No"]],
        "Default TDL Files": ["", null, join(folder, "alias/main.tdl"), join(folder, "displays/linked.tdl")],
        "Default Search Paths": ["", 5, join(folder, "library")],
    }), join(folder, "alias/profiles.json"));

    const check = (name, read, write) => {
        const fileName = name.startsWith("/") || name === "" ? name : `${folder}/${name}`;
        assert.deepEqual([isFileAllowed(fileName, "read"), isFileAllowed(fileName, "write")], [read, write], name);
    };
    for (const name of ["open", "open/a/b.tdl", "displays/main.tdl", "alias/main.tdl", "displays/new/a.tdl", "library/a.tdl", "displays/linked.tdl", "real/beside.tdl",
        "private/../displays/a.tdl", "displays/fixed/../a.tdl"]) check(name, true, true);
    // the bookmark of a part of the displays protects this part, also from renaming what is around it
    for (const name of ["read", "read/a", "displays/fixed", "displays/fixed/a.tdl", "displays", "library"]) check(name, true, false);
    for (const name of ["", " ", "/", "private", "private/a", "displays-private", "displays/../private", "displays/a\0",
        "displays/.git", "displays/.git/config", "displays/loop", "displays/loop/a", "displays/profiles.json", "/etc/passwd", homedir()]) check(name, false, false);

    // For Windows a missing folder before ".." and a name below a file are no obstacles. Both are in an allowed folder.
    const isWindows = process.platform === "win32";
    for (const name of ["displays/missing/../a.tdl", "displays/main.tdl/a"]) check(name, isWindows, isWindows);
    check("displays/missing/../../private/a", false, false);

    if (existsSync(join(folder, "DISPLAYS"))) {
        // the disk does not distinguish upper and lower case
        check("DISPLAYS/Main.TDL", true, true);
        check("displays/FIXED/a.tdl", true, false);
        check("displays/Profiles.JSON", false, false);
        check("Private/a", false, false);
    }
    assert.ok(getAllowedFolders(profile).includes(join(folder, "library")));
});

test("the profiles file is refused under all its names", t => {
    const folder = temporaryFolder(t);
    const profilesFile = join(folder, "profiles.json");
    writeFileSync(profilesFile, "{}");
    writeFileSync(join(folder, "a.json"), "{}");
    linkSync(profilesFile, join(folder, "b.json"));
    limitTo(t, folder, () => ({ "File Browser Bookmarks": [["/", "Yes"]] }), profilesFile);
    assert.equal(isFileAllowed(join(folder, "a.json"), "write"), true);
    const { dev, ino } = statSync(profilesFile);
    // the last two are other names of the same file on macOS
    const names = [profilesFile, join(folder, "b.json"), `/System/Volumes/Data${profilesFile}`, `/.vol/${dev}/${ino}`].filter(name => existsSync(name));
    assert.ok(names.length >= 2);
    for (const name of names) assert.deepEqual([isFileAllowed(name, "read"), isFileAllowed(name, "write")], [false, false], name);
    assert.equal(isFileAllowed(folder, "write"), false);
});

test("the folders with displays cannot be renamed, also when they are in another one", t => {
    const folder = temporaryFolder(t);
    mkdirSync(join(folder, "opi/linac"), { recursive: true });
    mkdirSync(join(folder, "opi/ring"));
    writeFileSync(join(folder, "opi/linac/main.tdl"), "{}");
    limitTo(t, folder, folder => ({ "Default Search Paths": [folder], "Default TDL Files": [join(folder, "opi/linac/main.tdl")] }));
    const canWrite = name => isFileAllowed(join(folder, name), "write");
    assert.deepEqual(["", "opi", "opi/linac"].map(canWrite), [false, false, false]);
    assert.deepEqual(["opi/ring", "opi/linac/main.tdl", "opi/linac/new.tdl", "new"].map(canWrite), [true, true, true, true]);
    assert.equal(isFileAllowed(join(folder, "opi"), "read"), true);
});

test("a bookmark can be a folder on a web server", t => {
    limitTo(t, "", () => ({ "File Browser Bookmarks": [["https://host/shared", "Yes"], ["https:", "Yes"]], "Default TDL Files": ["https://", "https://other/a/main.tdl"] }));
    for (const [name, isReadable] of [
        ["https://other/a/b.tdl", true], ["https://other/b.tdl", false],
        ["https://host/shared/a.tdl", true], ["https://host/shared/rf/a.tdl?x=1", true], ["https://host/a.tdl", false], ["https://host/shared-2/a.tdl", false],
        ["http://host/shared/a.tdl", false], ["https://host:8443/shared/a.tdl", false], ["https://host/shared/%2e%2e%2fa.tdl", false], ["https://host/shared/%zz", false],
    ]) assert.deepEqual([isFileAllowed(name, "read"), isFileAllowed(name, "write")], [isReadable, false], name);
});

test("the search path ./ does not open the whole disk to a server that was started in /", async t => {
    const folder = temporaryFolder(t);
    const library = temporaryFolder(t);
    symlinkSync("/", join(library, "disk"));
    writeFileSync(join(library, "a.tdl"), "{}");
    const profile = limitTo(t, folder, () => ({ "Default Search Paths": ["./", join(library, "disk"), library], "Default TDL Files": ["/main.tdl"] }));
    t.mock.method(process, "cwd", () => "/");
    assert.equal(isFileAllowed("/etc/hosts", "read"), false);
    assert.equal(isFileAllowed("etc/hosts", "read"), false);
    // the default display itself can be used
    assert.deepEqual(["/main.tdl", "/other.tdl"].map(name => isFileAllowed(name, "read")), [true, false]);
    // the disk is not searched, so the answer for a wrong name is that the file was not found
    assert.equal(await FileReader.findFile("a.tdl", profile), join(library, "a.tdl"));
    assert.equal(await FileReader.findFile("etc/hosts", profile), undefined);
    await assert.rejects(FileReader.findFile("etc/hosts", profile, "/"), /You are not allowed to open/);
    process.cwd.mock.mockImplementation(() => folder);
    assert.equal(isFileAllowed("a.tdl", "read"), true);
    assert.equal(isFileAllowed("/etc/hosts", "read"), false);
});

test("the home folder is not opened to visitors because it is a search path of each new profile", t => {
    const home = temporaryFolder(t);
    // the home folder has this name on Windows
    const name = process.platform === "win32" ? "USERPROFILE" : "HOME";
    const previous = process.env[name];
    process.env[name] = home;
    t.after(() => { process.env[name] = previous; });
    mkdirSync(join(home, "displays"));
    for (const name of ["letter.txt", "displays/a.tdl"]) writeFileSync(join(home, name), "{}");
    const readable = entries => {
        limitTo(t, home, () => entries);
        return ["letter.txt", "displays/a.tdl"].map(name => isFileAllowed(join(home, name), "read"));
    };
    assert.deepEqual(readable({ "Default Search Paths": ["$HOME"] }), [false, false]);
    // neither a folder above it
    assert.deepEqual(readable({ "Default Search Paths": [join(home, "..")] }), [false, false]);
    assert.deepEqual(readable({ "Default Search Paths": ["$HOME", "$HOME/displays"] }), [false, true]);
    assert.deepEqual(readable({ "File Browser Bookmarks": [[home, "Yes"]] }), [true, true]);
});

test("nothing is allowed before a profile is selected", t => {
    setFileAccessLimit({ getProfile: () => undefined, getProfilesFileName: () => "" });
    t.after(() => setFileAccessLimit(undefined));
    assert.equal(isFileAllowed(tmpdir(), "read"), false);
});

test("full access only changes the events that start programs", () => {
    const command = { displayWindowId: "0-1", command: "ls" };
    assert.equal(getWebRefusal("execute-command", command, false).length, 2);
    assert.equal(getWebRefusal("execute-command", command, true), undefined);
    assert.deepEqual(getWebRefusal("quit-tdm-process", { confirmToQuit: true }, true), []);
    // it can write any text, and a web page is never asked before it closes
    const answer = { displayWindowId: "0-1", widgetKey: "", select: "save", fileName: "/a.py", fileContent: "", dataType: "text" };
    assert.deepEqual(getWebRefusal("window-will-be-closed-user-select", answer, true), []);
    assert.equal(getWebRefusal("ca-get", { channelName: "A", ioTimeout: 1 }, false), undefined);
});
