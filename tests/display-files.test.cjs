const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const https = require("node:https");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const { mkdirSync, mkdtempSync, writeFileSync } = fs;
const { tmpdir } = require("node:os");
const { join, parse } = require("node:path");
const { serve } = require("./support/http.cjs");
const { startTdm, until, built } = require("./support/tdm.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { getParentFolder, joinFilePath } = built("common/filePath");
const { FileReader } = built("mainProcess/file/FileReader");
const { readRemoteText } = built("mainProcess/file/readRemoteText");

const display = { Canvas: { widgetKey: "Canvas" }, Label_1: { widgetKey: "Label_1", text: "caf\u00e9" } };
const strip = ["StripConfig 1.2", "Strip.Time.Timespan 300", "Strip.Curve.0.Name A:B", "Strip.Curve.0.Units V", ""].join("\n");

function folder(t) {
    const path = mkdtempSync(join(tmpdir(), "tdm-files-"));
    t.after(() => removeFolder(path));
    return path;
}

/** An absolute path as a part of another one, on Windows without "C:" */
const withoutDisk = path => path.slice(parse(path).root.length);

/** The generated widget names are different each time. */
const withoutKeys = tdl => JSON.parse(JSON.stringify(Object.values(tdl)).replace(/(DataViewer)_[\w-]+/g, "$1"));

test("a display is the same from the disk and from a web server", async t => {
    const path = folder(t);
    const url = await serve(t, (request, response) => {
        if (request.url === "/old/a.tdl") response.writeHead(302, { location: "../new/a.tdl" }).end();
        else response.end(request.url.endsWith(".stp") ? strip : "\ufeff" + JSON.stringify(display));
    });
    writeFileSync(join(path, "a.tdl"), JSON.stringify(display));
    writeFileSync(join(path, "a.stp"), strip);
    // from an editor on Windows
    writeFileSync(join(path, "b.TDL"), "\ufeff" + JSON.stringify(display));

    assert.deepEqual((await FileReader.readTdlFile("a.tdl", undefined, path)).tdl, display);
    assert.deepEqual((await FileReader.readTdlFile("b.TDL", undefined, path)).tdl, display);
    assert.deepEqual((await FileReader.readTdlFile(url + "/a.tdl?view=1#entry")).tdl, display);
    // the server moved this file
    assert.deepEqual(await FileReader.readTdlFile("a.tdl", undefined, url + "/old"), { tdl: display, fullTdlFileName: url + "/old/a.tdl" });

    const local = await FileReader.readTdlFile(join(path, "a.stp"));
    const remote = await FileReader.readTdlFile(url + "/a.stp");
    assert.ok(Object.keys(remote.tdl).some(key => key.startsWith("DataViewer_")));
    assert.deepEqual(withoutKeys(remote.tdl), withoutKeys(local.tdl));
});

test("an absolute path means only this file, a relative one is searched", async t => {
    const root = folder(t);
    const write = (name, ...folders) => folders.forEach(folder => {
        mkdirSync(join(root, folder), { recursive: true });
        writeFileSync(join(root, folder, name), JSON.stringify(display));
    });
    write("pump.tdl", "ops", "training/ops", "links/ops");
    write("fan.tdl", "training/ops");
    // the path of the missing file, below a search folder and below the folder of the display with the link
    const path = withoutDisk(root);
    write("pump.tdl", join("training", path, "gone"), join("links", path, "gone"));
    const profile = { getSearchPaths: () => [join(root, "training")], getEntry: () => [] };
    const links = join(root, "links");
    const find = async (name, from) => (await FileReader.readTdlFile(name, profile, from))?.fullTdlFileName;
    for (const from of [undefined, links]) {
        assert.equal(await find(join(root, "ops/pump.tdl"), from), join(root, "ops/pump.tdl"));
        assert.equal(await find(join(root, "gone/pump.tdl"), from), undefined);
        assert.equal(await FileReader.findFile(join(root, "gone/pump.tdl"), profile, from), undefined);
    }
    assert.equal(await find("ops/pump.tdl"), join(root, "training/ops/pump.tdl"));
    assert.equal(await find("ops/pump.tdl", links), join(links, "ops/pump.tdl"), "first beside the display with the link");
    assert.equal(await find("ops/fan.tdl", links), join(root, "training/ops/fan.tdl"), "then in the search folders");
});

test("a file on Windows has the same name however its path is written", async t => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    t.after(() => Object.defineProperty(process, "platform", platform));
    t.mock.method(fs.promises, "access", async () => {});
    const names = ["C:\\maps\\Panel.tdl", "C:/maps/Panel.tdl", "c:\\maps\\Panel.tdl", "\\\\server\\share\\maps\\a.tdl", "//server/share/maps/a.tdl"];
    const find = () => Promise.all(names.map(name => FileReader.resolveTdlFileName(name)));
    Object.defineProperty(process, "platform", { value: "linux" });
    assert.deepEqual(await find(), names, "no change on another system");
    Object.defineProperty(process, "platform", { value: "win32" });
    const [panel, shared] = [names[0], names[3]];
    assert.deepEqual(await find(), [panel, panel, panel, shared, shared]);
    // the windows add the names in a display to its folder
    assert.equal(joinFilePath(getParentFolder(shared), "panel #1.png"), "\\\\server\\share\\maps\\panel #1.png");
    assert.equal(await FileReader.resolveTdlFileName("http://host/maps//a.tdl"), "http://host/maps//a.tdl");
});

test("files that are not a display are refused", async t => {
    const path = folder(t);
    for (const [ii, contents] of ["{}", "[]", "null", "5", `{"Canvas":null}`, `{"Canvas":[]}`, `{"error":"not found"}`].entries()) {
        const name = join(path, ii + ".tdl");
        writeFileSync(name, contents);
        assert.equal(await FileReader.readTdlFile(name), undefined, contents);
    }
    assert.equal(await FileReader.readTdlFile(join(path, "missing.tdl")), undefined);
});

test("errors tell the file and the reason", async t => {
    const path = folder(t);
    const broken = join(path, "broken.tdl");
    writeFileSync(broken, `{"Canvas": {},}`);
    await assert.rejects(FileReader.readTdlFile(broken), error => error.message.includes(broken) && /not a valid JSON file: .*JSON/.test(error.message));
    assert.throws(() => FileReader.readJSONsync(join(path, "missing.json")), /ENOENT.*missing\.json/);

    const url = await serve(t, (_, response) => response.writeHead(404).end(JSON.stringify(display)));
    for (const name of ["a.tdl", "a.edl", "a.stp"]) {
        await assert.rejects(FileReader.readTdlFile(`${url}/${name}`), new RegExp(`${name}: HTTP 404`));
    }
    for (const name of ["a.bob", "a.plt"]) {
        await assert.rejects(FileReader.readTdlFile(`${url}/${name}`), /not supported at a web address/);
    }
    await assert.rejects(FileReader.readDb(`${url}/a.db`), /not supported at a web address/);
});

test("TDM goes on while a disk does not answer", { skip: process.platform === "win32" && "it has no named pipes" }, async t => {
    const path = folder(t);
    const label = `<widget type="label"><text>A</text></widget>`;
    const read = { tdl: FileReader.readTdlFile, stp: FileReader.readTdlFile, bob: FileReader.readTdlFile, db: FileReader.readDb };
    const contents = { tdl: JSON.stringify(display), stp: strip, bob: `<display version="2.0.0">${label}</display>`, db: 'record(ai, "A") {}' };
    const checks = t.mock.method(fs, "existsSync");
    for (const [type, text] of Object.entries(contents)) {
        // reading a pipe waits until somebody writes, here it is this process: it must not wait, too
        const pipe = join(path, "a." + type);
        execFileSync("mkfifo", [pipe]);
        const rescue = spawn("/bin/sh", ["-c", `sleep 10; echo > "$1"`, "sh", pipe], { stdio: "ignore", detached: true });
        let isRead = false;
        const result = read[type]("a." + type, undefined, path).finally(() => { isRead = true; });
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(isRead, false, type);
        process.kill(-rescue.pid);
        await fs.promises.writeFile(pipe, text);
        const answer = await result;
        assert.ok(type === "db" ? answer[0].NAME === "A" : Object.keys(answer.tdl).length === 2, type);
    }
    assert.deepEqual(checks.mock.calls.filter(({ arguments: [name] }) => String(name).startsWith(path)), []);
});

test("a file that is asked for again while it is being read opens in one window", async t => {
    const tdm = await startTdm(t);
    const file = join(tdm.folder, "a.tdl");
    writeFileSync(file, JSON.stringify(FileReader.getBlankWhiteTdl()));
    const { readFile } = fs.promises;
    const waiting = [];
    t.mock.method(fs.promises, "readFile", async (name, ...rest) => {
        if (name === file) await new Promise(resolve => waiting.push(resolve));
        return readFile(name, ...rest);
    });
    const open = () => tdm.windows.createDisplayWindows([file], "operating", false, [], undefined, "0");
    const requests = [open(), open(), open()];
    await until("the requests", () => waiting.length === 3);
    // the disk may answer in any order
    for (const answer of waiting.reverse()) answer();
    await Promise.all(requests);
    assert.equal(Object.values(tdm.windows.getAgents()).filter(agent => agent.getTdlFileName() === file).length, 1);
    assert.equal(tdm.mainWindow().page.events("dialog-show-message-box").length, 0);
});

test("a display that was saved with the extension .json can be opened again", async t => {
    const tdm = await startTdm(t);
    writeFileSync(join(tdm.folder, "a.json"), JSON.stringify(FileReader.getBlankWhiteTdl()));
    // the profiles are JSON, too, but not a display
    await tdm.windows.createDisplayWindows([join(tdm.folder, "a.json"), tdm.settings], "operating", true, [], undefined, "0");
    const fileNames = () => Object.values(tdm.windows.getAgents()).map(agent => agent.getTdlFileName());
    await until("the display", () => fileNames().includes(join(tdm.folder, "a.json")));
    assert.ok(!fileNames().includes(tdm.settings));
    const messages = () => tdm.mainWindow().page.events("dialog-show-message-box");
    await until("the message", () => messages().length === 1);
    assert.deepEqual(messages()[0].info.humanReadableMessages, [`Failed to open file ${tdm.settings}`]);

    // TDM only opens the known ones
    writeFileSync(join(tdm.folder, "b.TDL"), JSON.stringify(FileReader.getBlankWhiteTdl()));
    writeFileSync(join(tdm.folder, "b.txt"), JSON.stringify(FileReader.getBlankWhiteTdl()));
    await tdm.windows.createDisplayWindows(["b.TDL", "b.txt", ""].map(name => name && join(tdm.folder, name)), "operating", true, [], undefined, "0");
    await until("the display", () => fileNames().includes(join(tdm.folder, "b.TDL")));
    await until("the message", () => messages().length === 2);
    assert.deepEqual(messages()[1].info.humanReadableMessages, [`Failed to open file ${join(tdm.folder, "b.txt")}`]);
});

test("a display with a wrong window name can be opened", async t => {
    const tdm = await startTdm(t, { page: { rendersAtOnce: false } });
    const tdl = FileReader.getBlankWhiteTdl();
    tdl.Canvas.windowName = 5;
    // in a window without a page that is already loaded
    tdm.windows.createDisplayWindow({
        tdl, tdlFileName: "/a.tdl", mode: "operating", editable: true, macros: [], hide: false, windowId: "0", utilityOptions: { modal: true },
    });
    // the page repairs it
    await until("the display", () => Object.values(tdm.windows.getAgents()).some(agent =>
        agent.getBrowserWindow()?.page?.events("new-tdl").some(({ tdlFileName }) => tdlFileName === "/a.tdl")));
});

test("a window tells that a database file at a web address is not supported", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    page.send("load-db-file-contents", { displayWindowId: page.id, widgetKey: "ChannelGraph_1", dbFileName: "http://127.0.0.1/a.db" });
    await until("the message", () => page.events("dialog-show-message-box").length === 1);
    assert.match(JSON.stringify(page.events("dialog-show-message-box")[0]), /not supported at a web address/);
});

test("reading from a web server ends when the server stalls or redirects for ever", { timeout: 5000 }, async t => {
    const url = await serve(t, (request, response) => {
        if (request.url === "/loop") response.writeHead(302, { location: "/loop" }).end();
        else if (request.url === "/body") response.writeHead(200).write("{");
    });
    await assert.rejects(readRemoteText(url + "/headers", 50), /no complete answer within 0.05 s/);
    await assert.rejects(readRemoteText(url + "/body", 50), /no complete answer within 0.05 s/);
    await assert.rejects(readRemoteText(url + "/loop"), /too many redirects/);
});

test("an answer that is not used is not read to its end", { timeout: 5000 }, async t => {
    let numClosed = 0;
    const url = await serve(t, (request, response) => {
        if (request.url === "/file") {
            response.end("x");
            return;
        }
        response.on("close", () => numClosed++);
        // the rest never comes
        response.writeHead({ "/moved": 302, "/part": 206 }[request.url] ?? 404, { location: "/file" }).write("<html>");
    });
    assert.equal(await readRemoteText(url + "/moved"), "x");
    await assert.rejects(readRemoteText(url + "/missing"), /HTTP 404/);
    await assert.rejects(readRemoteText(url + "/part"), /HTTP 206/, "a part is not the file");
    await until("the end of the connections", () => numClosed === 3);
});

test("a kept connection that the server has closed is replaced, an incomplete file is an error", async t => {
    // a reset can overtake the data before it on Windows, so it comes later
    const sockets = new Set();
    let requests = 0;
    const url = await serve(t, (request, response) => {
        requests++;
        const isKept = sockets.has(request.socket);
        sockets.add(request.socket);
        if (!isKept) response.end("x");
        else if (request.url === "/closed") request.socket.destroy();
        else response.writeHead(200, { "content-length": 10 }).write("x", () => setTimeout(() => request.socket.resetAndDestroy(), 50));
    });
    const read = async path => {
        const text = await readRemoteText(url + path);
        // the connection is free again after the end of the reply
        await new Promise(setImmediate);
        return text;
    };
    assert.equal(await read("/closed"), "x");
    assert.equal(await read("/closed"), "x");
    assert.equal(requests, 3);
    await assert.rejects(read("/cut"), /cut: /);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(requests, 4);
});

test("self-signed certificates are accepted for the display file only", async t => {
    const url = await serve(t, (_, response) => response.end(JSON.stringify(display)));
    const requests = [];
    t.mock.method(https, "get", (address, options, callback) => {
        requests.push(options);
        return http.get(address.href.replace("https:", "http:"), callback);
    });
    const before = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    assert.deepEqual((await FileReader.readTdlFile(url.replace("http:", "https:") + "/a.tdl")).tdl, display);
    assert.deepEqual(requests.map(options => options.rejectUnauthorized), [false]);
    assert.equal(process.env.NODE_TLS_REJECT_UNAUTHORIZED, before);
});
