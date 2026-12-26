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
    assert.deepEqual(take(), [{ event: "profile-selected", data: { selectedProfileName: "Test" } }]);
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
    page.click(pictures()[0]);
    assert.deepEqual(take(), [{ event: "focus-window", data: { displayWindowId: "1-1" } }]);
    page.click(pictures()[1], { button: 1 });
    assert.deepEqual(take(), [{ event: "close-window", data: { displayWindowId: "1-2" } }]);
    receive("new-thumbnail", { data: { "1-2": null } });
    assert.deepEqual(pictures().map(({ attributes }) => attributes.src), ["data:new"]);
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
