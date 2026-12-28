// The first page of the main window, on which the user chooses a profile, and the page of the chosen profile
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openMainWindow } = require("./support/browser-window.cjs");

const forAll = file => ({ "For All Profiles": { Log: { "General Log File": { value: file, DESCRIPTION: "" } } } });
const profile = { About: { Site: { value: "lab", DESCRIPTION: "" } } };

/** The main window with the names of the profiles that it shows */
function open(t, profiles, options) {
    const window = openMainWindow(t, profiles, options);
    const { page, take } = window;
    const block = name => page.find(name).parentNode;
    return {
        ...window, block,
        names: () => page.all("select").filter(select => select.options.some(({ value }) => value === "Clone")).map(select => page.text(select.parentNode.parentNode)),
        choose: (name, entry) => page.choose(page.menusWith(entry, block(name))[0], entry),
        saved: () => take("save-profiles").map(({ modifiedProfiles }) => Object.keys(modifiedProfiles)),
    };
}

test("a click on a profile selects it, and the page of the profile follows when the main process is ready", t => {
    const { page, take, names, receive } = open(t, { ...forAll(""), Ops: profile, Test: profile });
    assert.deepEqual(names(), ["Ops", "Test"]);
    page.click("Test");
    assert.deepEqual(take(), [{ event: "profile-selected", data: { selectedProfileName: "Test", profilesFileName: "/profiles.json" } }]);
    assert.deepEqual(names(), ["Ops", "Test"]);
    receive("after-profile-selected", { profileName: "Test" });
    assert.ok(page.has("Exit") && page.has("Test"));
});

test("profiles are created, copied and moved, and every change is saved", t => {
    const { page, names, choose, saved, client } = open(t, { ...forAll(""), Ops: profile });
    page.click("+");
    choose("Ops", "Clone");
    choose("Ops", "Clone");
    page.click("+");
    assert.deepEqual(names(), ["Ops", "Untitled-1", "Ops-1", "Ops-1-1", "Untitled-1-1"]);
    assert.equal(saved().length, 4);
    choose("Ops-1", "Move Up");
    choose("Ops", "Move Down");
    assert.deepEqual(names(), ["Ops-1", "Ops", "Untitled-1", "Ops-1-1", "Untitled-1-1"]);
    assert.deepEqual(saved().at(-1), ["For All Profiles", ...names()]);
    // nothing to do
    choose("Ops-1", "Move Up");
    choose("Untitled-1-1", "Move Down");
    assert.deepEqual(saved(), []);
    // a copy is independent
    const profiles = client.getProfiles();
    profiles["Ops-1"].About.Site.value = "other";
    assert.equal(profiles.Ops.About.Site.value, "lab");
    assert.ok(Object.keys(profiles["Untitled-1"]).length > 0, "a new profile has the default settings");
});

test("a copy gets a name that does not look like that of another profile", t => {
    const { names, choose, saved } = open(t, { ...forAll(""), Ops: profile, "Ops-1 ": profile });
    choose("Ops", "Clone");
    assert.deepEqual(saved(), [["For All Profiles", "Ops", "Ops-1 ", "Ops-1-1"]]);
    assert.equal(new Set(names()).size, 3);
});

test("the page tells if the log file and the profiles file can be used", t => {
    const { page, receive } = open(t, forAll("/log.txt"));
    const says = text => page.text().includes(text);
    assert.ok(says("Log file is set as /log.txt, but it is not accessible"));
    receive("log-file-name", { logFileName: "/log.txt", profilesFileName: "/other.json" });
    assert.ok(says("TDM is writing log to /log.txt.") && says("/other.json"));
    receive("after-main-window-gui-created", { profiles: forAll(" "), profilesFileName: "", envDefault: {}, envOs: {}, logFileName: "", site: "" });
    assert.ok(says("Log file is not set in setting file.") && says("current profiles are not saved on hard drive"));
});

test("the log file is changed in a prompt", async t => {
    const { page, take } = open(t, forAll("/log.txt"));
    const clickHere = () => page.click(page.withText("here").at(-1));
    clickHere();
    page.click("Cancel");
    await page.settle();
    assert.deepEqual(take(), []);
    clickHere();
    const box = page.all("input").at(-1);
    assert.equal(box.value, "/log.txt");
    page.type(box, "/new.txt");
    page.click("OK");
    await page.settle();
    assert.equal(take("save-profiles")[0].modifiedProfiles["For All Profiles"].Log["General Log File"].value, "/new.txt");
    assert.ok(page.text().includes("Log file is set as /new.txt"));
});

test("the profiles file is opened or saved under another name from the menu", t => {
    const { page, take } = open(t, { Ops: profile }, { profilesFileName: "" });
    const menu = page.menusWith("Save profiles as")[0];
    page.choose(menu, "Open profiles file");
    page.choose(menu, "Save profiles as");
    page.click(page.withText("here")[0]);
    assert.deepEqual(take().map(({ event, data }) => [event, data]), [
        ["open-profiles", {}], ["save-profiles-as", { modifiedProfiles: { Ops: profile } }], ["save-profiles-as", { modifiedProfiles: { Ops: profile } }],
    ]);
});

const closeQuestion = "main-window-will-be-closed-user-select";
const opened = (profiles, profilesFileName) => ["after-main-window-gui-created", {
    profiles: { ...forAll(""), ...profiles }, profilesFileName, envDefault: {}, envOs: {}, logFileName: "", site: "",
}];

test("closing the window asks about changes that could not be saved", t => {
    const { page, take, receive } = open(t, { ...forAll(""), Ops: profile });
    const close = () => {
        receive("window-will-be-closed", {});
        return take(closeQuestion)[0]?.select;
    };
    assert.equal(close(), "don't save");
    page.click("+");
    assert.equal(take("save-profiles")[0].filePath1, "/profiles.json");
    receive("log-file-name", { logFileName: "", profilesFileName: "/profiles.json" });
    assert.equal(close(), "don't save");

    // the user cancels the file dialog
    page.click("+");
    take();
    assert.equal(close(), undefined);
    assert.ok(page.text().includes("Save changes to the profiles before closing?"));
    page.click("Save");
    const [{ select, modifiedProfiles, filePath1 }] = take(closeQuestion);
    assert.deepEqual([select, Object.keys(modifiedProfiles).length, filePath1], ["save", 4, "/profiles.json"]);
    receive("log-file-name", { logFileName: "", profilesFileName: "/other.json" });
    assert.equal(close(), "don't save");

    // a profile that runs uses the changes, the user did not want to save them
    page.click("+");
    receive("after-profile-selected", { profileName: "Ops" });
    assert.equal(close(), "don't save");
});

test("a change that could not be saved is asked for, although an older one was saved in the meantime", t => {
    const { page, take, receive } = open(t, { ...forAll(""), Ops: profile });
    const isAsking = () => {
        receive("window-will-be-closed", {});
        const isAsking = take(closeQuestion).length === 0;
        if (isAsking) page.click("Cancel");
        return isAsking;
    };
    const saved = saveId => receive("log-file-name", { logFileName: "", profilesFileName: "/profiles.json", saveId });
    page.click("+");
    page.click("+");
    const [first, second] = take("save-profiles").map(({ saveId }) => saveId);
    saved(first);
    assert.equal(isAsking(), true);
    saved(second);
    assert.equal(isAsking(), false);
    // "Save profiles as" saves everything
    page.click("+");
    saved(undefined);
    assert.equal(isAsking(), false);
});

test("after a profile was saved the closing window asks again only for newer changes", t => {
    const { page, take, receive, choose, client } = open(t, { ...forAll(""), Ops: profile });
    choose("Ops", "Edit");
    const site = () => client.getProfileEditPage().getLocalProfile().About.Site;
    const save = value => {
        site().value = value;
        receive("window-will-be-closed", {});
        assert.ok(page.text().includes("Save changes to this profile before closing?"));
        page.click("Save");
        return take(closeQuestion)[0].modifiedProfiles;
    };
    const saved = () => {
        receive("log-file-name", { logFileName: "", profilesFileName: "/new.json" });
        receive("window-will-be-closed", {});
    };
    page.type(page.all("input").find(({ value }) => value === "Ops"), "Operation");
    assert.equal(save("first").Operation.About.Site.value, "first");
    // the user goes on while the file dialog is open
    site().value = "second";
    saved();
    assert.deepEqual(take(closeQuestion), []);
    page.click("Save");
    assert.deepEqual(take(closeQuestion).map(({ modifiedProfiles }) => [Object.keys(modifiedProfiles), modifiedProfiles.Operation.About.Site.value]),
        [[["For All Profiles", "Operation"], "second"]]);
    saved();
    assert.deepEqual(take(closeQuestion), [{ select: "don't save" }]);

    // the file dialog is cancelled, and the changes are discarded
    save("third");
    page.click("Discard changes");
    page.choose(page.menusWith("Save profiles as")[0], "Save profiles as");
    assert.equal(take("save-profiles-as")[0].modifiedProfiles.Operation.About.Site.value, "second");
    saved();
    assert.equal(client.getProfiles().Operation.About.Site.value, "second");
});

test("a profiles file that is read slowly does not take away the profile that is being edited", t => {
    const { page, take, names, receive, choose, client } = open(t, { ...forAll(""), Ops: profile });
    // without changes the editor closes, the other file may not have this profile
    choose("Ops", "Edit");
    receive(...opened({ Night: profile }, "/b.json"));
    assert.deepEqual([names(), page.text().includes("/b.json")], [["Night"], true]);

    choose("Night", "Edit");
    client.getProfileEditPage().getLocalProfile().About.Site.value = "new";
    receive(...opened({ Other: profile }, "/c.json"));
    assert.ok(page.has("Discard changes"));
    // the first attempt fails, and the profile is still there
    let request;
    for (let i = 0; i < 2; i++) {
        page.click("Save and return");
        [request] = take("save-profiles");
        assert.deepEqual([request.filePath1, request.modifiedProfiles.Night.About.Site.value], ["/b.json", "new"]);
        assert.ok(page.has("Discard changes"));
    }
    receive("log-file-name", { logFileName: "", profilesFileName: "/c.json", saveId: request.saveId });
    assert.deepEqual([names(), client.getProfilesFileName()], [["Other"], "/c.json"]);

    // the window closes while the other file waits
    choose("Other", "Edit");
    client.getProfileEditPage().getLocalProfile().About.Site.value = "new";
    receive(...opened({ Ops: profile }, "/d.json"));
    receive("window-will-be-closed", {});
    page.click("Save");
    assert.equal(take(closeQuestion)[0].filePath1, "/c.json");
    receive("log-file-name", { logFileName: "", profilesFileName: "/d.json" });
    receive("window-will-be-closed", {});
    assert.deepEqual(take(closeQuestion), [{ select: "don't save" }]);
});

test("changes that are made while a profile is saved stay in the editor although another profiles file is waiting", t => {
    const { page, take, names, receive, choose, client } = open(t, { ...forAll(""), Ops: profile });
    choose("Ops", "Edit");
    const site = () => client.getProfileEditPage().getLocalProfile().About.Site;
    site().value = "first";
    receive(...opened({ Other: profile }, "/b.json"));
    const save = () => {
        page.click("Save and return");
        const [{ saveId, modifiedProfiles }] = take("save-profiles");
        return { value: modifiedProfiles.Ops.About.Site.value, finish: () => receive("log-file-name", { logFileName: "", profilesFileName: "/b.json", saveId }) };
    };
    const first = save();
    site().value = "second";
    first.finish();
    assert.ok(page.has("Discard changes"));
    const second = save();
    second.finish();
    assert.deepEqual([first.value, second.value, names()], ["first", "second", ["Other"]]);
});

test("a profile that is edited goes into the present contents of its file when that was opened again", t => {
    const { page, take, receive, choose, client } = open(t, { ...forAll(""), Ops: profile, Night: profile });
    const site = value => ({ About: { Site: { value, DESCRIPTION: "" } } });
    const saved = () => {
        const { "For All Profiles": _, ...profiles } = take("save-profiles")[0].modifiedProfiles;
        return Object.entries(profiles).map(([name, { About }]) => [name, About.Site?.value]);
    };
    const edit = value => {
        choose("Ops", "Edit");
        client.getProfileEditPage().getLocalProfile().About.Site.value = value;
    };
    edit("new");
    // somebody else has changed the other profile
    receive(...opened({ Ops: profile, Night: site("other") }, "/profiles.json"));
    page.click("Save and return");
    assert.deepEqual(saved(), [["Ops", "new"], ["Night", "other"]]);
    // the page has the same profiles as the file
    page.click("+");
    assert.deepEqual(saved().slice(0, 2), [["Ops", "new"], ["Night", "other"]]);

    edit("newer");
    const [event, data] = opened({ Ops: site("theirs") }, "/profiles.json");
    receive(event, { ...data, logFileName: "/theirs.txt" });
    page.click("Discard changes");
    assert.equal(client.getLogFileName(), "/theirs.txt");
    page.click("+");
    assert.deepEqual(saved()[0], ["Ops", "theirs"]);
});

for (const button of ["Save and return", "Discard changes"]) {
    test(`a profile that is started from outside waits for "${button}" in the editor`, t => {
        const { page, take, receive, choose, client } = open(t, { ...forAll(""), Ops: profile });
        choose("Ops", "Edit");
        client.getProfileEditPage().getLocalProfile().About.Site.value = "new";
        // a file was opened from the file manager, the profile runs already
        receive("after-profile-selected", { profileName: "Ops" });
        assert.ok(page.has(button) && !page.has("Exit"));
        page.click(button);
        assert.equal(take("save-profiles").length, button === "Save and return" ? 1 : 0);
        assert.ok(page.has("Exit"));
    });
}

test("a profile that is started from outside closes an editor without changes, and is shown only once", t => {
    const { page, receive, choose, client } = open(t, { ...forAll(""), Ops: profile });
    choose("Ops", "Edit");
    receive("after-profile-selected", { profileName: "Ops" });
    assert.ok(page.has("Exit"));
    const runPage = client.getProfileRunPage();
    receive("after-profile-selected", { profileName: "Ops" });
    assert.equal(client.getProfileRunPage(), runPage);
});

test("in web mode the profiles cannot be chosen or changed", t => {
    const { page, take } = open(t, { ...forAll(""), Ops: profile }, { isDesktop: false });
    page.click("Ops");
    assert.deepEqual(take(), []);
    assert.equal(page.has("+"), false);
    assert.equal(page.all("select").length, 0);
});

test("the pictures of the open windows are shown under the buttons, and they work like the windows", t => {
    const { page, receive, take } = open(t, { Ops: profile });
    receive("after-profile-selected", { profileName: "Ops" });
    receive("new-thumbnail", { data: { "1-1": { image: "data:1", windowName: "Vacuum", tdlFileName: "/v.tdl" }, "1-2": { image: "data:2" } } });
    const pictures = () => page.all("img").filter(({ attributes }) => attributes.src.startsWith("data:"));
    const point = (picture, type) => page.send(picture, type, type === "mouseover" ? {} : { relatedTarget: document.body });
    assert.deepEqual(pictures().map(({ attributes }) => attributes.src), ["data:1", "data:2"]);
    point(pictures()[0], "mouseover");
    assert.ok(page.has("Vacuum") && page.has("/v.tdl"));
    receive("new-thumbnail", { data: { "1-1": { image: "data:new" } } });
    point(pictures()[0], "mouseout");
    assert.equal(page.has("Vacuum"), false);
    point(pictures()[0], "mouseover");
    assert.ok(page.has("Vacuum"), "a new picture keeps the names");
    receive("new-thumbnail", { data: { "1-1": { image: "data:new", windowName: "Valve", tdlFileName: "/w.tdl" } } });
    assert.ok(page.has("Valve") && page.has("/w.tdl") && !page.has("Vacuum"), "the window shows another display");
    receive("new-thumbnail", { data: { "1-3": { image: "data:3", windowName: "Magnet", tdlFileName: "/m.tdl" } } });
    point(pictures()[0], "mouseout");
    point(pictures()[2], "mouseover");
    assert.ok(page.has("Magnet"));
    receive("new-thumbnail", { data: { "1-3": null } });
    assert.equal(page.has("Magnet"), false, "the window is closed");
    page.click(pictures()[0]);
    assert.deepEqual(take(), [{ event: "focus-window", data: { displayWindowId: "1-1" } }]);
    page.click(pictures()[1], { button: 1 });
    assert.deepEqual(take(), [{ event: "close-window", data: { displayWindowId: "1-2" } }]);
    receive("new-thumbnail", { data: { "1-2": null } });
    assert.deepEqual(pictures().map(({ attributes }) => attributes.src), ["data:new"]);

    // the page had no connection while a window was closed
    receive("new-thumbnail", { data: { "1-4": { image: "data:4" } } });
    receive("new-thumbnail", { data: {}, openWindowIds: ["0", "1-4", "1-5"] });
    assert.deepEqual(pictures().map(({ attributes }) => attributes.src), ["data:4"]);
});

test("the buttons of a profile open, create and quit", async t => {
    const { page, receive, take } = open(t, { Ops: profile });
    receive("after-profile-selected", { profileName: "Ops" });
    for (const button of ["Open file", "Create new display", "Open default windows", "New TDM process", "Help", "Exit"]) page.click(button);
    assert.deepEqual(take().map(({ event }) => event), ["open-tdl-file", "create-blank-display-window", "open-default-display-windows", "new-tdm-process", "open-webpage", "quit-tdm-process"]);
    page.click("Open file from remote");
    page.click("Cancel");
    await page.settle();
    assert.deepEqual(take(), []);
    page.click("Open file from remote");
    page.type(page.all("input").at(-1), "http://server/a.tdl");
    page.click("OK");
    await page.settle();
    assert.deepEqual(take("open-tdl-file").map(({ tdlFileNames }) => tdlFileNames), [["http://server/a.tdl"]]);
});
