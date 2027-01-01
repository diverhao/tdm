const { test } = require("node:test");
const assert = require("node:assert/strict");
const { chmodSync, existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { built } = require("./support/main.cjs");
const { Profile } = built("mainProcess/profile/Profile");
const { Profiles } = built("mainProcess/profile/Profiles");
const { isCategoryDescription } = built("common/ProfileCategoryGenerators");
const { startTdm, until, profilesJson, electron: { dialog } } = require("./support/tdm.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");

const environment = entries => ({ "EPICS Custom Environment": Object.fromEntries(Object.entries(entries).map(([name, value]) => [name, { value }])) });

test("profile getters use the defaults when a category, an entry or a value is missing", () => {
    const id = "DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830";
    for (const contents of [{}, { "EPICS Custom Environment": { [id]: "text" } }, environment({ "Default Mode": undefined, "Macros": undefined, "Editable": undefined })]) {
        const profile = new Profile("A", contents);
        assert.equal(profile.getSearchPaths(), undefined);
        assert.deepEqual(profile.getMacros(), []);
        assert.equal(profile.getMode(), "operating");
        assert.equal(profile.getManuallyOpenedTdlMode(), "operating");
        assert.equal(profile.getEditable(), false);
        assert.equal(profile.getManuallyOpenedTdlEditable(), false);
        assert.equal(profile.getEntry("Archive", "Oracle database password"), undefined);
    }
    const profile = new Profile("A", environment({
        "Default Search Paths": ["/a"], "Macros": [["S", "1"]], "Default Mode": "editing",
        "Manually Opened TDL Mode": "editing", "Editable": "Yes", "Manually Opened TDL Editable": "Yes",
    }));
    assert.deepEqual(profile.getSearchPaths(), ["/a"]);
    assert.deepEqual(profile.getMacros(), [["S", "1"]]);
    assert.equal(profile.getMode(), "editing");
    assert.equal(profile.getManuallyOpenedTdlMode(), "editing");
    assert.equal(profile.getEditable(), true);
    assert.equal(profile.getManuallyOpenedTdlEditable(), true);
});

test("settings with an unexpected value do not stop displays from opening, and a blank does not allow writing", t => {
    t.mock.method(process.stdout, "write", () => true);
    const get = entries => new Profile("A", environment(entries));
    assert.deepEqual(get({ "Default Search Paths": "/a" }).getSearchPaths(), ["/a"]);
    assert.deepEqual(get({ "Default Search Paths": ["/a", ["/b"]] }).getSearchPaths(), ["/a"]);
    assert.deepEqual(get({ Macros: ["SYS=RING", ["S", ""], ["A"]] }).getMacros(), [["S", ""]]);
    assert.deepEqual(get({ Macros: "SYS=RING" }).getMacros(), []);
    assert.equal(get({ "Default Mode": "Operating" }).getMode(), "operating");
    assert.equal(get({ "Default Mode": "Editing " }).getMode(), "editing");
    assert.equal(get({ "Manually Opened TDL Mode": "x" }).getManuallyOpenedTdlMode(), "operating");
    assert.equal(get({ "Disable PUT": "YES " }).getDisablePut(), "YES");
    assert.equal(get({}).getDisablePut(), "");
    const logFile = value => new Profiles("", { "For All Profiles": { Log: { "General Log File": { value } } } }).getLogFile();
    assert.deepEqual([logFile("/a.log"), logFile(["/a.log"]), new Profiles("", {}).getLogFile()], ["/a.log", "", ""]);
});

test("a profile keeps its effect, its order and its descriptions when all profiles are saved", () => {
    const description = "DESCRIPTION_0b1c2d3e-0000-4000-8000-000000000000";
    const custom = "EPICS Custom Environment", entry = value => ({ value, DESCRIPTION: "" });
    const contents = () => ({ [custom]: { [description]: "Our settings", "Python Command": entry("py"), "Default Mode": entry("editing") }, Lab: {} });
    const saved = new Profiles("", { Ops: contents(), Night: {} }).serialize();
    for (const [name, json] of Object.entries({ Ops: contents(), Night: {} })) {
        const [before, after] = [new Profile(name, json), new Profile(name, saved[name])];
        assert.equal(saved[name]["EPICS CA Settings"].EPICS_CA_AUTO_ADDR_LIST.value, "DO NOT SET");
        assert.deepEqual(after.getSearchPaths(), before.getSearchPaths() ?? []);
        for (const getter of ["getManuallyOpenedTdlEditable", "getEditable", "getMode", "getManuallyOpenedTdlMode", "getMacros", "getDefaultTdlFiles"]) {
            assert.deepEqual(after[getter](), before[getter](), `${name} ${getter}`);
        }
    }
    assert.deepEqual(Object.keys(saved.Ops[custom]).slice(0, 4), [description, "Python Command", "Default Mode", "Default TDL Files"]);
    assert.deepEqual(Object.keys(saved.Ops[custom]).filter(isCategoryDescription), [description]);
    // the default text is better than none
    const read = { Ops: { [custom]: {} } };
    Profiles.validateProfiles(read);
    const [name] = Object.keys(new Profiles("", read).serialize().Ops[custom]);
    assert.match(read.Ops[custom][Object.keys(read.Ops[custom])[0]], /Put your description/);
    assert.match(new Profiles("", read).serialize().Ops[custom][name], /^Application and EPICS-related settings/);
});

test("the EPICS settings are texts, entries without a value are not set", () => {
    const contents = {
        "EPICS CA Settings": {
            "DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830": "text",
            "EPICS_CA_ADDR_LIST": { value: [" 10.0.0.1 ", "DO NOT SET", null] },
            "EPICS_CA_AUTO_ADDR_LIST": { DESCRIPTION: "no value" },
            "EPICS_CA_CONN_TMO": { value: 30 },
            "Other": { value: ["DO NOT SET"] },
        },
    };
    const original = structuredClone(contents);
    const settings = new Profile("A", contents).convertToTcaInput()["EPICS CA Settings"];
    assert.deepEqual({ ...settings, EPICS_CA_ADDR_LIST: settings.EPICS_CA_ADDR_LIST.split(/\s+/) }, {
        EPICS_CA_ADDR_LIST: ["10.0.0.1", "0.0.0.0.0"], EPICS_CA_CONN_TMO: "30", Other: "DO NOT SET",
    });
    assert.deepEqual(contents, original);
});

test("the first profile is never the one with the common settings", () => {
    const first = names => new Profiles("", Object.fromEntries(names.map(name => [name, {}]))).getFirstProfileName();
    assert.equal(first(["For All Profiles", "A", "B"]), "A");
    assert.equal(first(["A", "For All Profiles", "B"]), "A");
    assert.equal(first(["A"]), "A");
    // names that are numbers come first in a JavaScript object
    assert.equal(first(["For All Profiles", "2025"]), "2025");
    assert.equal(first(["For All Profiles"]), "");
    assert.equal(first([]), "");
    // an empty name means that no profile is selected
    assert.equal(first(["", "A"]), "A");
    const profiles = new Profiles("", { "": {}, A: {} });
    assert.equal(profiles.getSelectedProfile(), undefined);
    assert.throws(() => profiles.setSelectedProfileName(""), /No such a profile/);
});

test("a missing profiles file is created, an invalid one is reported and not changed", t => {
    const path = mkdtempSync(join(tmpdir(), "tdm-profiles-"));
    t.after(() => removeFolder(path));
    const profiles = new Profiles("", {});

    const created = join(path, "folder", "new.json");
    assert.equal(Profiles.readProfilesJsonSync(created), undefined);
    profiles.createProfiles(created);
    assert.equal(profiles.getFilePath(), created);
    assert.ok("For All Profiles" in JSON.parse(readFileSync(created, "utf8")));
    profiles.createProfiles(created);
    assert.deepEqual(profiles.getProfileNames(), ["For All Profiles"]);

    const invalid = join(path, "invalid.json");
    for (const [contents, reason] of [[`{"A": {},}`, /JSON/], [`{"A": 5}`, /Profile A is not an object/], ["null", /not a valid profiles file/],
        ["42", /are not an object/], ["[]", /are not an object/]]) {
        writeFileSync(invalid, contents);
        assert.throws(() => profiles.createProfiles(invalid), error => error.message.includes(invalid) && reason.test(error.message));
        assert.equal(readFileSync(invalid, "utf8"), contents);
        assert.equal(profiles.getFilePath(), created);
    }

    const impossible = join(invalid, "below-a-file.json");
    assert.throws(() => profiles.createProfiles(impossible), /does not exist and cannot be created: /);
    assert.ok(!existsSync(impossible));
});

// ------------------------- the profiles file and the main window -------------------------

const read = fileName => JSON.parse(readFileSync(fileName, "utf-8"));
const settled = () => new Promise(resolve => setTimeout(resolve, 30));

/** TDM before a profile is selected, and the messages that its main window shows */
async function startWithProfiles(t, profiles = profilesJson("Ops")) {
    const tdm = await startTdm(t, { profile: null, profiles });
    const { page } = tdm.mainWindow();
    return {
        ...tdm, page, profiles: tdm.main.getProfiles(), files: tdm.windows.getMainWindowAgent().getMainWindowFile(),
        errors: () => page.events("dialog-show-message-box").map(({ info }) => info.humanReadableMessages.join(" ")),
        saved: count => until(`answer ${count}`, () => page.events("log-file-name").length === count),
    };
}

test("a selected profile has the settings that the main window shows, whether or not they can be saved", async t => {
    const { page, profiles, settings } = await startWithProfiles(t);
    const old = readFileSync(settings, "utf-8");
    t.mock.method(dialog, "showSaveDialog", async () => ({ canceled: true, filePath: "" }));
    const { accessSync } = require("node:fs");
    t.mock.method(require("node:fs"), "accessSync", (name, mode) => {
        if (name === settings) throw new Error("EACCES");
        return accessSync(name, mode);
    });
    const modifiedProfiles = { ...profilesJson(), Ops: environment({ "Disable PUT": "YES" }) };
    page.send("save-profiles", { modifiedProfiles, filePath1: settings });
    await until("the dialog", () => dialog.showSaveDialog.mock.callCount() === 1);
    await settled();
    assert.equal(profiles.getProfile("Ops").getDisablePut(), "YES");
    assert.deepEqual([readFileSync(settings, "utf-8"), profiles.getFilePath(), page.events("log-file-name").length], [old, settings, 0]);
});

test("a profiles file that somebody else has changed is not overwritten", async t => {
    const { page, settings, folder, errors, saved } = await startWithProfiles(t);
    const save = (...names) => page.send("save-profiles", { modifiedProfiles: profilesJson(...names), filePath1: settings });
    save("Ops", "Night");
    await saved(1);
    writeFileSync(settings, JSON.stringify(profilesJson("Ops", "Friday")));
    save("Ops", "Night", "Late");
    await until("the message", () => errors().length === 1);
    assert.match(errors()[0], /The profiles are not saved: file .*profiles\.json was changed after it was opened or saved in this window\./);
    assert.ok("Friday" in read(settings));

    // the user keeps the own changes in another file, or opens the file again
    const other = join(folder, "other.json");
    t.mock.method(dialog, "showSaveDialog", async () => ({ canceled: false, filePath: other }));
    page.send("save-profiles-as", { modifiedProfiles: profilesJson("Ops", "Night", "Late") });
    await saved(2);
    assert.ok("Late" in read(other));
    page.send("open-profiles", { profilesFileName1: settings });
    await until("the file", () => page.events("after-main-window-gui-created").length === 2);
    save("Ops", "Friday", "Saturday");
    await saved(3);
    assert.deepEqual(Object.keys(read(settings)), ["For All Profiles", "Ops", "Friday", "Saturday"]);
    assert.equal(errors().length, 1);
});

test("a profiles file that another TDM saves at the same moment is not replaced", async t => {
    const { page, settings, errors, saved } = await startWithProfiles(t);
    const fs = require("node:fs");
    const { fsyncSync } = fs;
    const sync = t.mock.method(fs, "fsyncSync", descriptor => {
        fsyncSync(descriptor);
        writeFileSync(settings, JSON.stringify(profilesJson("Ops", "Friday")));
    });
    const save = (...names) => page.send("save-profiles", { modifiedProfiles: profilesJson(...names), filePath1: settings });
    save("Ops", "Night");
    await until("the message", () => errors().length === 1);
    assert.match(errors()[0], /^Failed to save file .*profiles\.json/);
    assert.ok("Friday" in read(settings));
    sync.mock.restore();
    save("Ops", "Night");
    await until("the second message", () => errors().length === 2);
    assert.match(errors()[1], /was changed after it was opened/);

    // the user knows about the file that is chosen in the dialog
    t.mock.method(dialog, "showSaveDialog", async () => ({ canceled: false, filePath: settings }));
    page.send("save-profiles-as", { modifiedProfiles: profilesJson("Ops", "Night") });
    await saved(1);
    assert.ok("Night" in read(settings));
});

test("two requests to save that arrive together are both carried out", async t => {
    const { page, settings, errors } = await startWithProfiles(t);
    // as after several quick clicks while the main process writes to a slow disk
    page.socket._socket.cork();
    for (const [saveId, name] of ["Night", "Late"].entries()) {
        page.send("save-profiles", { modifiedProfiles: profilesJson("Ops", name), filePath1: settings, saveId });
    }
    page.socket._socket.uncork();
    await until("an answer or a message for each request", () => page.events("log-file-name").length + errors().length === 2);
    assert.deepEqual(errors(), []);
    assert.deepEqual(page.events("log-file-name").map(({ saveId }) => saveId), [0, 1]);
    assert.ok("Late" in read(settings));
});

test("the user chooses another file when the folder of the profiles file cannot be opened any more", { skip: process.platform === "win32" || process.getuid() === 0 }, async t => {
    const { page, settings, folder, errors, saved } = await startWithProfiles(t);
    const otherFolder = mkdtempSync(join(tmpdir(), "tdm-other-")), other = join(otherFolder, "profiles.json");
    t.after(() => removeFolder(otherFolder));
    t.mock.method(dialog, "showSaveDialog", async () => ({ canceled: false, filePath: other }));
    chmodSync(folder, 0);
    try {
        page.send("save-profiles", { modifiedProfiles: profilesJson("Ops", "Night"), filePath1: settings });
        await until("the file or a message", () => existsSync(other) || errors().length > 0);
    } finally {
        chmodSync(folder, 0o700);
    }
    await saved(1);
    assert.deepEqual(errors(), []);
    assert.ok("Night" in read(other));
});

test("the profiles are saved under another name as they are when the file dialog is answered", async t => {
    const { page, settings, folder, profiles, files, saved } = await startWithProfiles(t);
    const other = join(folder, "other.json");
    let answer;
    t.mock.method(dialog, "showSaveDialog", () => new Promise(resolve => { answer = resolve; }));
    const savedAs = files.saveProfilesAs({ modifiedProfiles: profilesJson("Ops") });
    page.send("save-profiles", { modifiedProfiles: profilesJson("Ops", "Night"), filePath1: settings });
    await saved(1);
    answer({ canceled: false, filePath: other });
    assert.equal(await savedAs, true);
    assert.deepEqual([settings, other].map(name => "Night" in read(name)), [true, true]);
    assert.deepEqual([profiles.getProfileNames(), profiles.getFilePath()], [["For All Profiles", "Ops", "Night"], other]);
});

test("each profiles file only gets its own profiles while another file is opened", async t => {
    const { page, settings, folder, profiles, files, saved } = await startWithProfiles(t);
    const [slow, fast] = ["slow.json", "fast.json"].map((name, index) => {
        writeFileSync(join(folder, name), JSON.stringify(profilesJson(["Slow", "Fast"][index])));
        return join(folder, name);
    });
    // the user chooses a second file while the first one is still read
    const fileAccess = files.getFileAccess(), { openFile } = fileAccess;
    let deliver;
    fileAccess.openFile = async (name, ...others) => {
        const file = await openFile(name, ...others);
        if (name === slow) await new Promise(resolve => { deliver = resolve; });
        return file;
    };
    const first = files.openProfiles({ profilesFileName1: slow });
    await files.openProfiles({ profilesFileName1: fast });
    await until("the first file", () => deliver);
    deliver();
    await first;
    assert.deepEqual([profiles.getFilePath(), profiles.getProfileNames()], [fast, ["For All Profiles", "Fast"]]);

    // the page still shows the profiles of the previous file
    page.send("save-profiles", { modifiedProfiles: profilesJson("Ops", "Untitled-1"), filePath1: settings });
    await saved(1);
    assert.equal(page.events("log-file-name")[0].profilesFileName, fast);
    assert.deepEqual([settings, fast].map(name => Object.keys(read(name)).slice(1)), [["Ops", "Untitled-1"], ["Fast"]]);
    assert.deepEqual([profiles.getFilePath(), profiles.getProfileNames()], [fast, ["For All Profiles", "Fast"]]);
});

test("the texts of the profiles files that were opened are not kept", async t => {
    const { settings, folder, files, profiles } = await startWithProfiles(t);
    const other = join(folder, "other.json");
    writeFileSync(other, JSON.stringify(profilesJson("Other", "Night")));
    for (const profilesFileName1 of [other, settings]) await files.openProfiles({ profilesFileName1 });
    const known = [settings, other].map(name => profiles._fileContents.get(name));
    assert.ok(known.every(text => text !== undefined && !text.includes("Ops") && !text.includes("Other")), "only a checksum");
    writeFileSync(other, "changed");
    assert.deepEqual([profiles.isFileChanged(settings), profiles.isFileChanged(other)], [false, true]);
});

test("the profiles file of an editor on Windows can be opened", async t => {
    const { page, folder, files, profiles, errors } = await startWithProfiles(t);
    const other = join(folder, "other.json");
    writeFileSync(other, "\ufeff" + JSON.stringify(profilesJson("Other")));
    await files.openProfiles({ profilesFileName1: other });
    assert.deepEqual([errors(), profiles.getFilePath(), profiles.getFirstProfileName()], [[], other, "Other"]);
    // the mark is not taken for a change of somebody else
    page.send("save-profiles", { modifiedProfiles: profilesJson("Other", "Night"), filePath1: other });
    await until("the file", () => page.events("log-file-name").length === 1);
    assert.ok("Night" in read(other));
});

test("the previous profiles file can be saved again and again while another file is used", async t => {
    const { page, settings, folder, files, errors, saved } = await startWithProfiles(t);
    const other = join(folder, "other.json");
    writeFileSync(other, JSON.stringify(profilesJson("Other")));
    await files.openProfiles({ profilesFileName1: other });
    for (const [index, name] of ["First", "Second"].entries()) {
        page.send("save-profiles", { modifiedProfiles: profilesJson("Ops", name), filePath1: settings });
        await saved(index + 1);
        assert.ok(name in read(settings));
    }
    assert.deepEqual(errors(), []);
});

test("the profiles in use do not replace the ones that the user has just saved over their file", { skip: process.getuid?.() === 0 }, async t => {
    const { page, settings, folder, files, errors, saved } = await startWithProfiles(t);
    const other = join(folder, "other.json");
    writeFileSync(other, JSON.stringify(profilesJson("Other")));
    // the editor still has a profile of the first file, which cannot be written
    await files.openProfiles({ profilesFileName1: other });
    require("node:fs").chmodSync(settings, 0o444);
    t.mock.method(dialog, "showSaveDialog", async () => ({ canceled: false, filePath: other }));
    page.send("save-profiles", { modifiedProfiles: profilesJson("Ops", "Night"), filePath1: settings });
    await saved(1);
    assert.ok("Night" in read(other));
    // the start page shows what was in the file before
    page.send("save-profiles", { modifiedProfiles: profilesJson("Other", "Late"), filePath1: other });
    await until("an answer or a message", () => page.events("log-file-name").length + errors().length === 2);
    assert.match(errors()[0] ?? "", /was changed after it was opened or saved in this window/);
    assert.ok("Night" in read(other));
});

test("a change of the profiles file directly after it was read is not overwritten", async t => {
    const { page, settings, files, errors } = await startWithProfiles(t);
    const fileAccess = files.getFileAccess(), { openFile } = fileAccess;
    fileAccess.openFile = async (...args) => {
        const file = await openFile(...args);
        // another TDM saves its profiles while the contents are on their way
        writeFileSync(settings, JSON.stringify(profilesJson("Ops", "Friday")));
        return file;
    };
    await files.openProfiles({ profilesFileName1: settings });
    await until("the profiles", () => page.events("after-main-window-gui-created").length === 2);
    assert.equal("Friday" in page.events("after-main-window-gui-created")[1].profiles, false);
    page.send("save-profiles", { modifiedProfiles: profilesJson("Ops", "Night"), filePath1: settings });
    await until("the message", () => errors().length === 1);
    assert.match(errors()[0], /was changed after it was opened or saved in this window/);
    assert.ok("Friday" in read(settings));
});

test("the answer tells which request to save was carried out", async t => {
    const { page, settings, saved } = await startWithProfiles(t);
    page.send("save-profiles", { modifiedProfiles: profilesJson("Ops", "Night"), filePath1: settings, saveId: 7 });
    await saved(1);
    page.send("main-window-will-be-closed-user-select", { select: "save", modifiedProfiles: profilesJson("Ops"), filePath1: settings, saveId: 8 });
    await saved(2);
    assert.deepEqual(page.events("log-file-name").map(({ saveId }) => saveId), [7, 8]);
});

test("a profile is only started from the file that the page shows", async t => {
    const { page, profiles, settings, folder } = await startWithProfiles(t);
    const other = join(folder, "other.json");
    writeFileSync(other, JSON.stringify(profilesJson("Ops", "Night")));
    const shown = () => page.events("after-main-window-gui-created").map(({ profilesFileName }) => profilesFileName);
    page.send("open-profiles", { profilesFileName1: other });
    await until("the other file", () => shown().length === 2);
    // the click was on its way when the page got the other profiles
    page.send("profile-selected", { selectedProfileName: "Ops", profilesFileName: settings });
    await until("the profiles again", () => shown().length === 3);
    assert.deepEqual([shown().at(-1), profiles.getSelectedProfile()], [other, undefined]);
    page.send("profile-selected", { selectedProfileName: "Ops", profilesFileName: other });
    await until("the profile", () => page.events("after-profile-selected").length === 1);
});

test("profiles that could not be read again are not written", async t => {
    const { page, settings, errors } = await startWithProfiles(t);
    const old = readFileSync(settings, "utf-8");
    const name = "DESCRIPTION_0b1c2d3e-0000-4000-8000-000000000000";
    page.send("save-profiles", { modifiedProfiles: { Ops: { Lab: { [name]: { value: "a" } } } }, filePath1: settings });
    await until("the message", () => errors().length === 1);
    assert.equal(readFileSync(settings, "utf-8"), old);
});

test("the profiles file cannot be the log file, also under another name", async t => {
    const { main, settings, folder } = await startWithProfiles(t);
    const setLogFile = value => {
        writeFileSync(settings, JSON.stringify({ "For All Profiles": { Log: { "General Log File": { value, DESCRIPTION: "" } } } }));
        return main.getLogFileName();
    };
    const link = join(folder, "link.log");
    symlinkSync(settings, link);
    for (const name of [settings, join(folder, ".", "profiles.json"), `${folder}//profiles.json`, link, `${settings} `]) assert.equal(setLogFile(name), "", name);
    assert.equal(setLogFile(join(folder, "tdm.log")), join(folder, "tdm.log"));
});

test("a main window that hangs is not closed without a question until a profile is started", async t => {
    const { mainWindow } = await startWithProfiles(t);
    const window = mainWindow();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    window.webContents.hanging = true;
    const close = async () => {
        window.close();
        t.mock.timers.tick(5100);
        for (let i = 0; i < 4; i++) await new Promise(setImmediate);
    };
    await close();
    assert.deepEqual([dialog.questions.length, window.isDestroyed()], [1, false]);
    dialog.answer = 0;
    await close();
    assert.deepEqual([dialog.questions.length, window.isDestroyed()], [2, true]);
});
