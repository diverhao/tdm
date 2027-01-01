// Every way in which TDM writes a file: what is in it, and what happens to the old file and to the user's work when the
// file cannot be written.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join, resolve, sep } = require("node:path");
const { test } = require("node:test");
const { openLiveDisplay, widgetTdl, definitions, editing, operating } = require("./support/live-display.cjs");
const { startTdm, until, electron, built } = require("./support/tdm.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { writeFileSafely } = built("mainProcess/file/writeFileSafely");
const { FileReader } = built("mainProcess/file/FileReader");

test("a running display is saved without its values, its rules and its macros", async t => {
    // these have no definition that a display file can hold, or need a real browser
    const others = ["Canvas", "GroupSelection2", "MouseSelectionRegion", "ErrorBox", "FileConverter", "ProfilesViewer", "TdlViewer", "TextEditor", "ChannelGraph"];
    const rules = [{ id: "1", boolExpression: "[ca://$(P)] > 6", propertyName: "X", propertyValue: "[ca://$(P)] * 10" }];
    const pvs = () => ({ "ca://A": { value: 7, units: "mm" }, "pva://A": { value: 7 } });
    let numMoved = 0;
    for (const type of Object.keys(definitions.type_widget_tdl_schema_registry).filter(type => !others.includes(type))) {
        const widget = widgetTdl(type, `${type}_1`, { style: { left: 20, top: 30 }, channelNames: ["ca://$(P)"], rules });
        const display = await openLiveDisplay(t, pvs(), [widget], { mode: editing, externalMacros: [["P", "A"]] });
        const { ioc, setMode, settle, get } = display;
        assert.equal(get(`${type}_1`).getType(), type, "not an error box");
        const file = display.root.getDisplayWindowClient().getDisplayWindowFile();
        const contents = () => JSON.stringify(file.generateTdl(), null, 4);
        const before = contents();
        await setMode(operating);
        if (get(`${type}_1`).getAllStyle().left === 70) numMoved++;
        ioc.set("ca://A", { value: 8, severity: 2 });
        await settle();
        assert.equal(contents(), before, `${type} while it runs`);
        ioc.disconnect("ca://A");
        await settle();
        assert.equal(contents(), before, `${type} without its PV`);
        await setMode(editing);
        assert.equal(contents(), before, `${type} after it has run`);
    }
    assert.ok(numMoved > 20, `the rule works for ${numMoved} types`);
});

/** From now on the disk is full: a file gets only the first bytes of its new contents. */
function fillDisk(t) {
    const write = fs.writeFileSync;
    return t.mock.method(fs, "writeFileSync", (target, contents, ...rest) => {
        write(target, contents.slice(0, 3), ...rest);
        throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
    });
}

test("when a file cannot be written the old one stays, the user is told and nothing counts as saved", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open(join(tdm.folder, "a.tdl"));
    const page = display.getBrowserWindow().page, mainPage = tdm.mainWindow().page;
    const about = { displayWindowId: display.getId(), widgetKey: "TextEditor_1" };
    const tdl = FileReader.getBlankWhiteTdl();
    const saves = {
        "a.tdl": () => page.send("save-tdl-file", { windowId: display.getId(), tdl, tdlFileName1: join(tdm.folder, "a.tdl"), saveId: 1 }),
        "a.db": () => page.send("save-text-file", { ...about, fileName: join(tdm.folder, "a.db"), fileContents: "new contents" }),
        "a.json": () => page.send("save-data-to-file", {
            displayWindowId: display.getId(), fileName: join(tdm.folder, "a.json"), data: { x: [1, 2] }, preferredFileTypes: ["json"],
        }),
        "profiles.json": () => mainPage.send("save-profiles", { modifiedProfiles: { "For All Profiles": {}, Ops: {}, Linac: {} } }),
    };
    const messages = () => [...page.events("dialog-show-message-box"), ...mainPage.events("dialog-show-message-box")].map(({ info }) => info);
    const confirmations = () => [
        page.events("tdl-file-saved"), page.events("update-text-editor-modified-status"), mainPage.events("log-file-name"),
    ].map(events => events.length);
    const old = Object.fromEntries(Object.keys(saves).map(name => [name, name === "profiles.json" ? fs.readFileSync(join(tdm.folder, name), "utf-8") : `old ${name}`]));
    // the display that the window has opened, otherwise the user would be asked before it is overwritten
    old["a.tdl"] = JSON.stringify(tdl);
    for (const [name, contents] of Object.entries(old)) fs.writeFileSync(join(tdm.folder, name), contents);
    const files = fs.readdirSync(tdm.folder), confirmed = confirmations();

    const disk = fillDisk(t);
    for (const [name, save] of Object.entries(saves)) {
        const count = messages().length;
        save();
        await until(`the message about ${name}`, () => messages().length === count + 1);
        assert.equal(messages().at(-1).messageType, "error");
        assert.ok(messages().some(({ humanReadableMessages }) => humanReadableMessages.join().includes(name)), name);
        assert.equal(fs.readFileSync(join(tdm.folder, name), "utf-8"), old[name], name);
    }
    disk.mock.restore();
    assert.deepEqual(confirmations(), confirmed);
    assert.deepEqual(fs.readdirSync(tdm.folder), files, "no temporary file is left");
    // the main window still shows the new profile, so it can be selected
    assert.ok("Linac" in tdm.main.getProfiles().serialize());

    // there is space again
    for (const save of Object.values(saves)) save();
    await until("the confirmations", () => confirmations().every((count, index) => count === confirmed[index] + 1));
    await until("the data", () => fs.readFileSync(join(tdm.folder, "a.json"), "utf-8") !== old["a.json"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(join(tdm.folder, "a.tdl"), "utf-8")), JSON.parse(JSON.stringify(tdl)));
    assert.equal(fs.readFileSync(join(tdm.folder, "a.db"), "utf-8"), "new contents");
    assert.deepEqual(JSON.parse(fs.readFileSync(join(tdm.folder, "a.json"), "utf-8")), { x: [1, 2] });
    assert.ok("Linac" in JSON.parse(fs.readFileSync(join(tdm.folder, "profiles.json"), "utf-8")));
    assert.equal(messages().length, 4);
});

test("a text file that is saved while its window closes keeps its encoding, and the window stays if this fails", async t => {
    const tdm = await startTdm(t);
    const file = join(tdm.folder, "a.db"), degree = Buffer.from([0xb0, 0x43]);
    fs.writeFileSync(file, degree);
    const display = await tdm.open("/a.tdl");
    const page = display.getBrowserWindow().page, about = { displayWindowId: display.getId(), widgetKey: "TextEditor_1" };
    page.send("open-text-file", { ...about, openNewWindow: false, fileName: file, fileContent: "", manualOpen: false });
    const { fileContent, encoding } = (await until("the text", () => page.events("text-file-contents")[0]));
    page.hasChanges = true;
    const close = async () => {
        page.window.close();
        await until("the question", () => page.isAsking);
        page.isAsking = false;
        page.send("window-will-be-closed-user-select", { ...about, select: "save", fileName: file, fileContent: `5 ${fileContent}`, dataType: "text", encoding });
    };
    const disk = fillDisk(t);
    await close();
    await until("the message", () => page.events("dialog-show-message-box").length === 1);
    assert.equal(page.window.isDestroyed(), false);
    assert.deepEqual(fs.readFileSync(file), degree);
    disk.mock.restore();
    await close();
    await until("the window to close", () => page.window.isDestroyed());
    assert.deepEqual(fs.readFileSync(file), Buffer.concat([Buffer.from("5 "), degree]));
});

test("a picture or a PDF file that cannot be written is reported", async t => {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const window = display.getBrowserWindow(), utilities = display.getDisplayWindowUtilities();
    window.webContents.printToPDF = async () => Buffer.from("pdf");
    for (const [index, [name, save]] of [["a.png", utilities.takeScreenshot], ["a.pdf", utilities.printToPdf]].entries()) {
        const filePath = join(tdm.folder, "no such folder", name);
        t.mock.method(electron.dialog, "showSaveDialog", async () => ({ canceled: false, filePath }));
        await save();
        const { info } = await until("the message", () => window.page.events("dialog-show-message-box")[index]);
        assert.equal(info.messageType, "error");
        assert.ok(info.humanReadableMessages[0].includes(name));
    }
});

test("a file that cannot take over the name of the old one is written in place", t => {
    const folder = fs.mkdtempSync(join(require("node:os").tmpdir(), "tdm-save-"));
    t.after(() => removeFolder(folder));
    const file = join(folder, "a.tdl");
    fs.writeFileSync(file, "old contents");
    // another program holds the file open on Windows
    t.mock.method(fs, "renameSync", () => { throw Object.assign(new Error("operation not permitted"), { code: "EPERM" }); });
    writeFileSafely(file, "new");
    assert.equal(fs.readFileSync(file, "utf-8"), "new");
    assert.deepEqual(fs.readdirSync(folder), ["a.tdl"]);
});

test("a wrong profiles file does not replace the profiles that are in use", async t => {
    const tdm = await startTdm(t, { profile: null });
    const page = tdm.mainWindow().page;
    const profiles = tdm.main.getProfiles(), before = JSON.stringify(profiles.serialize());
    const wrong = join(tdm.folder, "wrong.json");
    const messages = () => page.events("dialog-show-message-box");
    for (const [index, contents] of ["{ not JSON", "[1, 2]", '{"Ops": 5}'].entries()) {
        fs.writeFileSync(wrong, contents);
        page.send("open-profiles", { profilesFileName1: wrong });
        await until("the message", () => messages().length === index + 1);
        assert.match(messages()[index].info.humanReadableMessages[0], /wrong\.json is not a valid TDM profiles file/);
        assert.equal(fs.readFileSync(wrong, "utf-8"), contents, "the file stays as it is");
    }
    assert.equal(JSON.stringify(profiles.serialize()), before);
    assert.equal(profiles.getFilePath(), tdm.settings);

    // a file that does not exist is created, a good one is used
    const created = join(tdm.folder, "created.json");
    page.send("open-profiles", { profilesFileName1: created });
    await until("the new file", () => profiles.getFilePath() === created);
    assert.ok(fs.existsSync(created));
    page.send("open-profiles", { profilesFileName1: tdm.settings });
    await until("the old file", () => profiles.getFilePath() === tdm.settings);
    assert.equal(JSON.stringify(profiles.serialize()), before);
});

test("each part of the main process that writes files is known here", () => {
    const folder = resolve(__dirname, "../src/mainProcess");
    const pattern = /\bfs(\.promises)?\.(writeFile|appendFile|createWriteStream|rename|copyFile|cp|rm|unlink|mkdir|truncate)\w*\(|\bwriteFileSafely\(/;
    const writers = fs.readdirSync(folder, { recursive: true }).filter(name => name.endsWith(".ts") && pattern.test(fs.readFileSync(join(folder, name), "utf-8")))
        .map(name => name.split(sep).at(-1));
    assert.deepEqual(writers.sort(), [
        "writeFileSafely.ts",
        "DisplayWindowFile.ts", "DisplayWindowTextEditor.ts", "MainWindowFile.ts", // through writeFileSafely(), and videos in parts
        "DisplayWindowUtilities.ts", // new pictures, see window-pictures.test.cjs
        "DisplayWindowFileBrowser.ts", "Profiles.ts", // never replace a file, see file-browser.test.cjs and profiles.test.cjs
        "MainProcess.ts", // the log
        "tdmInstances.ts", // the browser data of a second TDM, see browser-data.test.cjs
        "lastDialogFolder.ts", // a file of its own in the data of TDM, see dialog-folder.test.cjs
        "EdlFileConverter.ts", "FileReader.ts", // the results of the file converter
    ].sort(), "a file of the user is written with writeFileSafely(). Test the new way to write, then add it to this list");
});
