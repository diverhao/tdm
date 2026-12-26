const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } = require("node:fs");
const { homedir, tmpdir } = require("node:os");
const { join, relative } = require("node:path");
const { startTdm, until, built } = require("./support/tdm.cjs");
const { isPathInside } = built("common/isPathInside");
const { FileReader } = built("mainProcess/file/FileReader");
const { setFileAccessLimit } = built("mainProcess/file/fileAccess");
const { DisplayWindowAgent } = built("mainProcess/windows/DisplayWindow/DisplayWindowAgent");
const { DisplayWindowFileBrowser } = built("mainProcess/windows/DisplayWindow/DisplayWindowFileBrowser");
const { TdlPreviewer } = built("mainProcess/windows/TdlPreviewer");
const { verifyIpcMainProcToDispWinEvent } = built("common/types/IpcEventArgType");

/** The requests of one File Browser widget. */
function createBrowser(t, { mode = "desktop", bookmarks } = {}) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-browser-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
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
        folder, errors,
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
});

test("a preview window that hangs does not stop the next request", async t => {
    const folder = mkdtempSync(join(tmpdir(), "tdm-preview-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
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
        createPreviewDisplayWindow: async () => preview, getAgent: () => requester,
    });
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const request = widgetKey => previewer.requestPreview({ displayWindowId: "1-1", widgetKey, tdlFileName });
    const finished = request("FileBrowser_1");
    request("FileBrowser_2");
    request("FileBrowser_3");
    await until("the first request to time out", () => { t.mock.timers.tick(renders.length < 3 ? 10000 : 0); return errors.length === 1; });
    await until("the second request to time out", () => { t.mock.timers.tick(pictures.length < 2 ? 10000 : 0); return errors.length === 2; });
    await finished;
    assert.deepEqual(errors, ["Error: The preview did not finish in 10 s.", "Error: The picture did not finish in 10 s."]);
    assert.deepEqual(images, ["data:"]);
});
