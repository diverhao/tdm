const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, linkSync, mkdirSync, mkdtempSync, promises, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } = require("node:fs");
const { homedir, tmpdir } = require("node:os");
const { join, relative } = require("node:path");
const { startTdm, until, electron, built } = require("./support/tdm.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { isPathInside } = built("common/isPathInside");
const { FileReader } = built("mainProcess/file/FileReader");
const { setFileAccessLimit } = built("mainProcess/file/fileAccess");
const { DisplayWindowAgent } = built("mainProcess/windows/DisplayWindow/DisplayWindowAgent");
const { DisplayWindowFileBrowser } = built("mainProcess/windows/DisplayWindow/DisplayWindowFileBrowser");
const { TdlPreviewer } = built("mainProcess/windows/TdlPreviewer");
const { verifyIpcDispWinToMainProcEvent, verifyIpcMainProcToDispWinEvent } = built("common/types/IpcEventArgType");

/** The requests of one File Browser widget. */
function createBrowser(t, { mode = "desktop", bookmarks } = {}) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-browser-"));
    t.after(() => removeFolder(folder));
    const sent = [], errors = [];
    const profile = { getEntry: (_, entry) => entry === "File Browser Bookmarks" ? bookmarks?.(folder) : undefined };
    const main = { getMainProcessMode: () => mode, getProfiles: () => ({ getSelectedProfile: () => profile }) };
    setFileAccessLimit(mode === "web" ? { getProfile: () => profile, getProfilesFileName: () => "" } : undefined);
    t.after(() => setFileAccessLimit(undefined));
    const browser = new DisplayWindowFileBrowser({
        getWindowAgentsManager: () => ({ getMainProcess: () => main }),
        showError: messages => errors.push(messages),
        sendFromMainProcess(event, data) {
            const payload = JSON.parse(JSON.stringify(data));
            verifyIpcMainProcToDispWinEvent(event, payload);
            sent.push(payload);
        },
    });
    const ids = { displayWindowId: "1-1", widgetKey: "FileBrowser_1" };
    return {
        folder, errors, browser, sent,
        read: async folderPath => {
            await browser.readFolder({ ...ids, folderPath });
            return sent.pop();
        },
        command: (command, data) => {
            browser.executeFileBrowserCommand({ ...ids, command, ...data });
            return sent.pop();
        },
    };
}

test("a path is inside a folder by its names, not by its text", () => {
    for (const [folder, target] of [
        ["/data/displays", "/data/displays"], ["/data/displays/", "/data/displays/a/b.tdl"], ["/", "/etc"],
        ["/data/a.tdl", "/data/a.tdl"], ["/data/displays", "/data/x/../displays/./a"], ["C:\\Data", "c:/data/a.tdl"],
    ]) assert.equal(isPathInside(folder, target), true, `${folder} ${target}`);
    for (const [folder, target] of [
        ["/data/displays", "/data/displays/../../etc"], ["/data/displays", "/data/displays-private"],
        ["/data/displays", "/home/me/data/displays"], ["", "/etc"], ["", ""], ["data", "/data"], ["data", "data/a"],
        ["/data/displays", "/data"], ["/data/Displays", "/data/displays"], ["C:\\Data", "D:\\Data"], ["C:\\Data", "/Data"],
    ]) assert.equal(isPathInside(folder, target), false, `${folder} ${target}`);
});

test("a folder with a broken link can be listed", async t => {
    const { folder, read, errors } = createBrowser(t);
    for (let i = 0; i < 40; i++) writeFileSync(join(folder, `${i}.tdl`), "x".repeat(i));
    mkdirSync(join(folder, "sub"));
    symlinkSync("/no/such/target", join(folder, ".#main.tdl"));
    symlinkSync("sub", join(folder, "link"));
    const { folderContent, success, folderPath } = await read(folder);
    assert.deepEqual([success, folderPath], [undefined, folder]);
    assert.deepEqual(folderContent.map(({ name }) => name), readdirSync(folder));
    const item = name => folderContent.find(item => item.name === name);
    assert.equal(item("39.tdl").size, 39);
    assert.deepEqual([".#main.tdl", "sub", "link", "1.tdl"].map(name => item(name).type), ["file", "folder", "folder", "file"]);
    assert.deepEqual(errors, []);

    const missing = join(folder, "missing");
    const failed = await read(missing);
    assert.deepEqual([failed.success, failed.folderPath, failed.folderContent], [false, missing, []]);
    assert.equal(errors.length, 1);
});

test("only the last request to read a folder gets a reply", async t => {
    const { folder, browser, sent, errors } = createBrowser(t);
    const { readdir } = promises;
    let finishFirst;
    const read = (widgetKey, folderPath) => browser.readFolder({ displayWindowId: "1-1", widgetKey, folderPath });
    t.mock.method(promises, "readdir", async path => {
        await new Promise(resolve => { finishFirst = resolve; });
        return readdir(path);
    }, { times: 1 });
    writeFileSync(join(folder, "a.tdl"), "");
    const first = read("FileBrowser_1", folder);
    await read("FileBrowser_1", folder);
    await read("FileBrowser_2", folder);
    rmSync(join(folder, "a.tdl"));
    finishFirst();
    await first;
    assert.deepEqual(sent.map(({ widgetKey, folderContent }) => [widgetKey, folderContent.length]), [["FileBrowser_1", 1], ["FileBrowser_2", 1]]);
    assert.deepEqual(errors, []);
});

test("a superseded folder read cannot show an error after navigation", async t => {
    const { folder, browser, sent, errors } = createBrowser(t);
    const read = folderPath => browser.readFolder({ displayWindowId: "1-1", widgetKey: "FileBrowser_1", folderPath });
    await Promise.all([read(join(folder, "missing")), read(folder)]);
    assert.deepEqual(sent.map(reply => reply.folderPath), [folder]);
    assert.deepEqual(errors, []);
});

test("a case-only rename changes the spelling on disk and preserves other directory entries", t => {
    const { folder, command, errors } = createBrowser(t);
    const rename = (oldName, newName) => command("change-item-name", { folder, oldName, newName }).success;
    writeFileSync(join(folder, "Panel.tdl"), "display");
    assert.equal(rename("Panel.tdl", "panel.tdl"), true);
    assert.deepEqual(readdirSync(folder), ["panel.tdl"]);
    linkSync(join(folder, "panel.tdl"), join(folder, "copy.tdl"));
    assert.equal(rename("panel.tdl", "PANEL.tdl"), true);
    assert.equal(rename("PANEL.tdl", "copy.tdl"), false);
    mkdirSync(join(folder, "Archive"));
    assert.equal(rename("Archive", "archive"), true);
    assert.deepEqual(readdirSync(folder).sort(), ["PANEL.tdl", "archive", "copy.tdl"]);
    assert.equal(readFileSync(join(folder, "PANEL.tdl"), "utf8"), "display");
    assert.equal(readFileSync(join(folder, "copy.tdl"), "utf8"), "display");
    assert.equal(errors.length, 1);

    // On a case-sensitive volume both spellings can be present, even for the same inode.
    if (!existsSync(join(folder, "panel.tdl"))) {
        linkSync(join(folder, "PANEL.tdl"), join(folder, "panel.tdl"));
        assert.equal(rename("PANEL.tdl", "panel.tdl"), false);
        assert.match(errors.at(-1).join(), /already exists/);
    }
});

test("a renamed file does not take the place of a link, also if the target of this link is away", t => {
    const { folder, command, errors } = createBrowser(t);
    writeFileSync(join(folder, "a.tdl"), "");
    symlinkSync("/no/such/target", join(folder, "alias.tdl"));
    assert.equal(command("change-item-name", { folder, oldName: "a.tdl", newName: "alias.tdl" }).success, false);
    assert.deepEqual(readdirSync(folder), ["a.tdl", "alias.tdl"]);
    assert.match(errors[0].join(), /already exists/);
});

test("the home folder, '..' and a relative folder are resolved", async t => {
    const { folder, read } = createBrowser(t);
    mkdirSync(join(folder, "sub"));
    assert.equal((await read("$HOME")).resolvedFolderPath, homedir());
    assert.equal((await read(`${folder}/sub/..`)).resolvedFolderPath, folder);
    assert.equal((await read(relative(process.cwd(), folder))).resolvedFolderPath, folder);
});

test("in web mode only the bookmarked folders can be read", async t => {
    const { folder, read, errors } = createBrowser(t, { mode: "web", bookmarks: folder => [["", ""], [join(folder, "displays"), "No"]] });
    for (const name of ["displays", "displays/linac", "displays-private"]) mkdirSync(join(folder, name));
    const displays = join(folder, "displays");
    assert.deepEqual((await read(displays)).folderContent.map(({ name }) => name), ["linac"]);
    assert.equal((await read(join(displays, "linac"))).success, undefined);
    for (const path of [folder, displays + "-private", displays + "/..", displays + "/../displays-private", "/etc", "$HOME", "displays", ""]) {
        assert.equal((await read(path)).success, false, path);
    }
    assert.equal(errors.length, 8);
});

test("a bookmark check distinguishes folders from displays without needing access to their parent", async t => {
    const { folder, browser, sent, errors } = createBrowser(t, {
        mode: "web", bookmarks: root => [[join(root, "Archive.tdl"), "No"], [join(root, "Panel.tdl"), "No"]],
    });
    mkdirSync(join(folder, "Archive.tdl"));
    writeFileSync(join(folder, "Panel.tdl"), "");
    const check = async (fullFileName, bookmarkType) => {
        const message = { command: "check-bookmark", displayWindowId: "1-1", widgetKey: "FileBrowser_1", fullFileName };
        verifyIpcDispWinToMainProcEvent("file-browser-command", message);
        await browser.executeFileBrowserCommand(message);
        const reply = sent.pop();
        assert.deepEqual([reply.fullFileName, reply.success, reply.bookmarkType], [fullFileName, bookmarkType !== undefined, bookmarkType]);
    };
    const listing = t.mock.method(promises, "readdir");
    await check(join(folder, "Archive.tdl"), "folder");
    if (existsSync(join(folder, "ARCHIVE.tdl"))) await check(join(folder, "ARCHIVE.tdl"), "folder");
    await check(join(folder, "Panel.tdl"), "file");
    await check(join(folder, "Archive.tdl", "missing"));
    await check(folder);
    assert.equal(listing.mock.callCount(), 0);
    assert.deepEqual(errors, []);
});

test("in web mode every path of a command must be in a folder with write permission", t => {
    const { folder, command, errors } = createBrowser(t, {
        mode: "web", bookmarks: folder => [[join(folder, "open"), "YES"], [join(folder, "fixed"), "No"]],
    });
    for (const name of ["open", "fixed", "other"]) mkdirSync(join(folder, name));
    const open = join(folder, "open"), fixed = join(folder, "fixed"), other = join(folder, "other");
    for (const [name, data] of [
        ["create-tdl-file", { folder: open, fullFileName: join(other, "a.tdl") }],
        ["create-tdl-file", { fullFileName: open + "/../other/a.tdl" }],
        ["create-tdl-file", { fullFileName: join(fixed, "a.tdl") }],
        ["create-folder", { folder: open, fullFolderName: join(other, "a") }],
    ]) assert.equal(command(name, data).success, false, name);
    assert.equal(command("create-tdl-file", { fullFileName: join(open, "a.tdl") }).success, true);
    assert.equal(command("change-item-name", { folder: open, oldName: "a.tdl", newName: "../other/a.tdl" }).success, false);
    assert.equal(command("change-item-name", { folder: open, oldName: "a.tdl", newName: "b.tdl" }).success, true);
    assert.equal(command("create-folder", { fullFolderName: join(open, "a") }).success, true);
    assert.deepEqual([readdirSync(open), readdirSync(fixed), readdirSync(other)], [["a", "b.tdl"], [], []]);
    assert.equal(errors.length, 5);
});

test("a new display never replaces an existing file", t => {
    const { folder, command, errors } = createBrowser(t);
    const file = join(folder, "Untitled-1.tdl");
    assert.equal(command("create-tdl-file", { fullFileName: file }).success, true);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf-8")), JSON.parse(JSON.stringify(FileReader.getBlankWhiteTdl())));
    writeFileSync(file, "the work of somebody else");
    assert.equal(command("create-tdl-file", { fullFileName: file }).success, false);
    assert.equal(readFileSync(file, "utf-8"), "the work of somebody else");
    assert.equal(errors.length, 1);
    // without a folder the file would land in the working directory of TDM
    assert.equal(command("create-tdl-file", { fullFileName: "Untitled-1.tdl" }).success, false);
    assert.equal(existsSync("Untitled-1.tdl"), false);
});

test("the preview shows the file that was selected last", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/browser.tdl");
    const page = display.getBrowserWindow().page;
    const files = ["a", "b", "c", "broken"].map(name => join(tdm.folder, `${name}.tdl`));
    for (const file of files) writeFileSync(file, JSON.stringify(FileReader.getBlankWhiteTdl()));
    writeFileSync(files[3], "{ not a display");
    const select = (tdlFileName, widgetKey = "FileBrowser_1") => page.send("fetch-thumbnail", { displayWindowId: display.getId(), widgetKey, tdlFileName });

    select(files[0]);
    await until("the picture", () => page.events("fetch-thumbnail-reply").length === 1);
    const preview = tdm.windows.previewDisplayWindowAgent;
    const previewPage = preview.getBrowserWindow().page;

    // three selections while the page is busy: the first is on its way, the second is not worth a picture
    previewPage.rendersAtOnce = false;
    for (const file of files.slice(0, 3)) select(file);
    select(files[1], "FileBrowser_2");
    const waiting = () => previewPage.events("new-tdl").at(-1);
    await until("the first file", () => waiting().tdlFileName === files[0] && previewPage.events("new-tdl").length === 3);
    previewPage.render(waiting());
    await until("the last file", () => waiting().tdlFileName === files[2]);
    previewPage.render(waiting());
    await until("the other widget", () => waiting().tdlFileName === files[1]);
    previewPage.render(waiting());
    await until("the pictures", () => page.events("fetch-thumbnail-reply").length === 3);
    assert.deepEqual(page.events("fetch-thumbnail-reply").slice(1).map(({ widgetKey, tdlFileName }) => [widgetKey, tdlFileName]),
        [["FileBrowser_1", files[2]], ["FileBrowser_2", files[1]]]);

    // a damaged file is reported and does not stop the next one
    previewPage.rendersAtOnce = true;
    select(files[3]);
    await until("the message", () => page.events("dialog-show-message-box").length === 1);
    select(files[0]);
    await until("the next picture", () => page.events("fetch-thumbnail-reply").length === 4);
    assert.equal(tdm.windows.previewDisplayWindowAgent, preview, "a damaged file does not cost a new window");

    // it is not reported when the user has already selected another file
    let failReading;
    const { readTdlFile } = FileReader;
    const reading = t.mock.method(FileReader, "readTdlFile", (name, ...args) => name === files[1]
        ? new Promise((_, reject) => { failReading = () => reject(new Error("no such file")); }) : readTdlFile(name, ...args));
    select(files[1]);
    await until("the file", () => failReading);
    select(files[0]);
    await until("the next selection", () => tdm.windows.getTdlPreviewer()._waitingRequests.size === 1);
    failReading();
    await until("the picture", () => page.events("fetch-thumbnail-reply").length === 5);
    assert.equal(page.events("dialog-show-message-box").length, 1);
    reading.mock.restore();
});

test("a preview window that never gets ready is replaced for the next request", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/browser.tdl");
    const { page } = display.getBrowserWindow();
    const tdlFileName = join(tdm.folder, "a.tdl");
    writeFileSync(tdlFileName, JSON.stringify(FileReader.getBlankWhiteTdl()));
    await tdm.preloaded();
    const { load } = electron.BrowserWindow;
    t.after(() => { electron.BrowserWindow.load = load; });
    electron.BrowserWindow.load = async (window, url) => {
        await load(window, url);
        window.page.rendersAtOnce = false;
    };
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const turns = async isReady => { for (let i = 0; i < 5000 && !isReady(); i++) await new Promise(setImmediate); assert.ok(isReady()); };
    const select = () => page.send("fetch-thumbnail", { displayWindowId: display.getId(), widgetKey: "FileBrowser_1", tdlFileName });
    select();
    await turns(() => tdm.windows.previewDisplayWindowAgent?.getBrowserWindow()?.page?.events("new-tdl").length > 0);
    const first = tdm.windows.previewDisplayWindowAgent;
    t.mock.timers.tick(10000);
    await turns(() => page.events("dialog-show-message-box").length === 1);
    assert.equal(tdm.windows.getAgent(first.getId()), undefined);
    electron.BrowserWindow.load = load;
    select();
    await turns(() => page.events("fetch-thumbnail-reply").length === 1);
});

test("a preview window that hangs does not stop the next request", async t => {
    const folder = mkdtempSync(join(tmpdir(), "tdm-preview-"));
    t.after(() => removeFolder(folder));
    const tdlFileName = join(folder, "a.tdl");
    writeFileSync(tdlFileName, JSON.stringify(FileReader.getBlankWhiteTdl()));
    const never = new Promise(() => {});
    const renders = [never, true, true], pictures = [never, "data:"];
    const preview = {
        setTdl() {}, setTdlFileName() {}, setInitialMode() {}, setEditable() {}, setMacros() {},
        getDisplayWindowLifeCycleManager: () => ({ updateTdl: async () => renders.shift() }),
        getDisplayWindowUtilities: () => ({ captureImage: async () => pictures.shift() }),
    };
    const errors = [], images = [];
    const requester = Object.assign(Object.create(DisplayWindowAgent.prototype), {
        showError: (_, [reason]) => errors.push(reason), sendFromMainProcess: (_, { image }) => images.push(image),
    });
    const previewer = new TdlPreviewer({
        getMainProcess: () => ({ getProfiles: () => ({ getSelectedProfile: () => undefined }) }),
        createPreviewDisplayWindow: async () => preview, getAgent: id => id === "1-1" ? requester : undefined,
    });
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const request = widgetKey => previewer.requestPreview({ displayWindowId: "1-1", widgetKey, tdlFileName });
    const finished = request("FileBrowser_1");
    request("FileBrowser_2");
    request("FileBrowser_3");
    // its window is closed before it is its turn
    previewer.requestPreview({ displayWindowId: "1-2", widgetKey: "FileBrowser_4", tdlFileName });
    // the time must not go on when the next request is reading its file
    await until("the first request to time out", () => { t.mock.timers.tick(renders.length === 2 && errors.length === 0 ? 10000 : 0); return errors.length === 1; });
    await until("the second request to time out", () => { t.mock.timers.tick(pictures.length === 1 && errors.length === 1 ? 10000 : 0); return errors.length === 2; });
    await finished;
    assert.deepEqual(errors, ["Error: The preview did not finish in 10 s.", "Error: The picture did not finish in 10 s."]);
    assert.deepEqual(images, ["data:"]);

    // a network disk does not answer
    const { readTdlFile } = FileReader;
    let numReads = 0;
    t.mock.method(FileReader, "readTdlFile", (...args) => ++numReads === 1 ? never : readTdlFile(...args));
    renders.push(true);
    pictures.push("data:2");
    const next = request("FileBrowser_1");
    request("FileBrowser_2");
    t.mock.timers.tick(10000);
    await next;
    assert.deepEqual([errors[2], images], ["Error: Reading the file did not finish in 10 s.", ["data:", "data:2"]]);
});
