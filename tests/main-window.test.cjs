const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { renderToString } = require("react-dom/server");
const { Log } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { verifyIpcMainWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");
const { Profiles } = require("../dist/mainProcess/profile/Profiles");
const { MainWindowProfileEditPage } = require("../dist/rendererProcess/mainWindow/MainWindowProfileEditPage");
const { MainWindowProfileRunPage } = require("../dist/rendererProcess/mainWindow/MainWindowProfileRunPage");
const { MainWindowStartupPage } = require("../dist/rendererProcess/mainWindow/MainWindowStartupPage");
const { mainWindowState } = require("../dist/rendererProcess/windows/MainWindow/MainWindowClient");
const { IpcManagerOnMainWindow } = require("../dist/rendererProcess/windows/MainWindow/IpcManagerOnMainWindow");
const { moveShownProperty } = require("../dist/rendererProcess/mainWindow/moveShownProperty");

/** A main window that only records what it sends to the main process. */
function mainWindow(profiles, { selected = "", answer } = {}) {
    const requests = [], messages = [];
    const client = {
        getProfiles: () => profiles, getSelectedProfileName: () => selected, getSelectedProfile: () => profiles[selected],
        getMainProcessMode: () => "desktop", getWindowId: () => "0", getEnvOs: () => ({}), getEnvDefault: () => ({}), getWsOpenerPort: () => 9527,
        saveProfiles: () => client.getIpcManager().sendFromRendererProcess("save-profiles", { modifiedProfiles: structuredClone(profiles) }),
        getPrompt: () => ({ showInputBox: async info => typeof answer === "function" ? answer(info) : answer }),
        getIpcManager: () => ({
            sendFromRendererProcess(event, data) {
                verifyIpcMainWinToMainProcEvent(event, data);
                requests.push({ event, data });
            },
            handleDialogShowMessageBox: (_, { info }) => messages.push(info.humanReadableMessages[0]),
            showWaitingProfiles() {}, isAnotherFileWaiting: () => false,
        }),
        setState(state) { client.state = state; }, forceUpdate() {},
        isSaved: () => true, setEditedProfiles() {}, getNextSaveId: () => 1, getProfilesFileName: () => "/profiles.json",
    };
    return { client, requests, messages };
}

test("a property moves past the entries that are not shown", () => {
    const isShown = name => !name.startsWith("hidden");
    const move = (names, name, direction) => {
        const object = Object.fromEntries(names.map(name => [name, { name }]));
        const isMoved = moveShownProperty(object, name, direction, isShown);
        assert.ok(Object.entries(object).every(([name, value]) => value.name === name));
        return [isMoved, Object.keys(object).join(" ")];
    };
    assert.deepEqual(move(["hidden1", "a", "b"], "a", -1), [false, "hidden1 a b"]);
    assert.deepEqual(move(["hidden1", "a", "b"], "b", -1), [true, "hidden1 b a"]);
    assert.deepEqual(move(["a", "hidden1", "hidden2", "b", "c"], "a", 1), [true, "hidden1 hidden2 b a c"]);
    assert.deepEqual(move(["a", "hidden1", "hidden2", "b"], "b", -1), [true, "b a hidden1 hidden2"]);
    assert.deepEqual(move(["a", "b", "hidden1"], "b", 1), [false, "a b hidden1"]);
    assert.deepEqual(move(["a", "b"], "c", 1), [false, "a b"]);
});

test("the common settings stay in front of the first profile", () => {
    const { client, requests } = mainWindow({ "For All Profiles": {}, A: { About: {} }, B: { About: {} } });
    const page = new MainWindowStartupPage(client);
    page.moveProfile("A", -1);
    assert.deepEqual(requests, []);
    page.moveProfile("B", -1);
    assert.deepEqual(Object.keys(requests[0].data.modifiedProfiles), ["For All Profiles", "B", "A"]);
    assert.equal(new Profiles("", requests[0].data.modifiedProfiles).getFirstProfileName(), "B");
});

test("the log file name is asked for, saved, and kept after Cancel", async () => {
    const profiles = { "For All Profiles": { Log: { "General Log File": { value: " " } } } };
    let shown;
    const { client, requests } = mainWindow(profiles, { answer: info => { shown = info.defaultContent; return "/tmp/tdm.log"; } });
    await new MainWindowStartupPage(client).changeLogFile();
    assert.equal(shown, "", "no blank in front of the new name");
    assert.equal(requests[0].data.modifiedProfiles["For All Profiles"].Log["General Log File"].value, "/tmp/tdm.log");

    const cancelled = mainWindow(profiles, { answer: undefined });
    await new MainWindowStartupPage(cancelled.client).changeLogFile();
    assert.deepEqual(cancelled.requests, []);

    // a file that was written by hand
    for (const common of [undefined, {}, { Log: {}, Site: { Name: { value: "lab" } } }]) {
        const incomplete = mainWindow({ "For All Profiles": common, Ops: {} }, { answer: "/tmp/tdm.log" });
        await new MainWindowStartupPage(incomplete.client).changeLogFile();
        const saved = incomplete.requests[0].data.modifiedProfiles["For All Profiles"];
        assert.equal(saved.Log["General Log File"].value, "/tmp/tdm.log");
        assert.deepEqual(saved.Site, common?.Site);
        Profiles.validateProfiles({ "For All Profiles": saved });
    }
});

test("display files that are dropped on a profile are opened with it", t => {
    t.mock.method(React, "useCallback", callback => callback);
    window.electronAPI = { getFilePath: file => file.path };
    t.after(() => { delete window.electronAPI; });
    const { client, requests } = mainWindow({ Ops: {} });
    const page = new MainWindowStartupPage(client);
    const drop = (profileName, ...paths) => mount(t, page._ElementProfileBlock, { profileName }).find("div")
        .onDrop({ preventDefault() {}, stopPropagation() {}, dataTransfer: { files: paths.map(path => ({ path })) } });
    drop("Ops", "");
    drop("+", "/a.tdl");
    assert.deepEqual(requests, []);
    drop("Ops", "/a.tdl", "", "/b.tdl");
    assert.equal(requests[0].event, "profile-selected");
    assert.deepEqual([requests[0].data.selectedProfileName, requests[0].data.profilesFileName], ["Ops", "/profiles.json"]);
    assert.deepEqual(requests[0].data.args.fileNames, ["/a.tdl", "/b.tdl"]);
});

test("the editor shows a profile without categories and a choices field that is not a list", () => {
    const render = (profile, categoryName) => {
        const page = new MainWindowProfileEditPage(mainWindow({ Ops: profile }).client);
        page.setLocalProfile(profile);
        page.setSelectedCategoryName(categoryName);
        return renderToString(React.createElement(page._ElementCategory));
    };
    assert.match(render({}, ""), /does not exist/);
    const html = render({ Lab: { Mode: { value: "YES", DESCRIPTION: "Mode of the lab", choices: "YES,NO" }, broken: null } }, "Lab");
    assert.match(html, /Mode of the lab/);
    assert.match(html, /<input[^>]*value="YES"/);
});

test("the selected choice follows a renamed choice and is replaced when it is deleted", t => {
    const edit = (value, choices) => {
        const category = { Mode: { value, choices, DESCRIPTION: "" } };
        const page = new MainWindowProfileEditPage(mainWindow({}).client);
        const [addButton] = page._propertyEditor._ElementChoicePropertyControls({ category, propertyName: "Mode", isEditing: true, setIsEditing() {} }).props.children;
        const { render } = mount(t, page._propertyEditor._ElementChoicePropertyValue, { propertyName: "Mode", category, isEditing: true });
        const row = index => render().filter(({ type }) => type === page._propertyEditor._ElementChoicePropertyChoicesItem)[index].props;
        return {
            mode: category.Mode, add: () => addButton.props.handleClick(), rename: (index, text) => row(index).onChange(text), remove: index => row(index).onDelete(),
            texts: () => category.Mode.choices.map((_, index) => row(index).choice),
        };
    };
    const renamed = edit("B", ["A", "B", "C"]);
    renamed.remove(0);
    assert.deepEqual(renamed.texts(), ["B", "C"]);
    assert.equal(renamed.mode.value, "B");
    // on the way to the new name it is the same as the other choice
    for (const text of ["", "C", "C2"]) renamed.rename(0, text);
    assert.deepEqual(renamed.mode, { value: "C2", choices: ["C2", "C"], DESCRIPTION: "" });

    const other = edit("12", ["1", "12"]);
    for (const text of ["12", "123"]) other.rename(0, text);
    assert.deepEqual(other.mode, { value: "12", choices: ["123", "12"], DESCRIPTION: "" });

    // a value that is not one of the choices
    const unlisted = edit("AB", ["A", "C"]);
    for (const text of ["AB", "ABC"]) unlisted.rename(0, text);
    assert.deepEqual(unlisted.mode, { value: "AB", choices: ["ABC", "C"], DESCRIPTION: "" });

    const empty = edit("", []);
    empty.add();
    empty.rename(0, "ON");
    assert.equal(empty.mode.value, "ON");

    const deleted = edit("B", ["A", "B"]);
    deleted.remove(1);
    assert.equal(deleted.mode.value, "A");
    deleted.rename(0, "A2");
    assert.equal(deleted.mode.value, "A2");
    deleted.remove(0);
    assert.deepEqual(deleted.mode, { value: "", choices: [], DESCRIPTION: "" });
    // the menu shows the first new choice, and choosing the only one there is changes nothing
    deleted.add();
    deleted.add();
    assert.equal(deleted.mode.value, "new-choice");
    deleted.rename(0, "ON");
    assert.deepEqual(deleted.mode, { value: "ON", choices: ["ON", "new-choice-1"], DESCRIPTION: "" });
});

test("a profile cannot take the names that have another meaning", t => {
    const profiles = { "For All Profiles": {}, Ops: { About: {} }, Test: {} };
    const { client, requests, messages } = mainWindow(profiles);
    const page = new MainWindowProfileEditPage(client);
    page.setOrigProfileName("Ops");
    const save = localProfileName => {
        page.setLocalProfile({ About: { edited: {} } });
        mount(t, page._ElementTitleControls, { profileName: "Ops", localProfileName }).render()
            .find(({ props }) => props.children === "Save and return").props.handleClick();
    };
    // the start page shows a name with more spaces like the one without them, and a number would come before all other names
    for (const name of ["", "  ", "+", "Test", "For All Profiles", "Test ", "For  All Profiles", "23"]) save(name);
    assert.equal(messages.length, 8);
    assert.deepEqual(requests, []);
    save("Operation");
    assert.deepEqual(requests[0].data.modifiedProfiles, { "For All Profiles": {}, Operation: { About: { edited: {} } }, Test: {} });
    assert.deepEqual(Object.keys(profiles), ["For All Profiles", "Operation", "Test"]);
});

test("the File Browser starts in the first folder of the profile, also on Windows", t => {
    const openPath = environment => {
        const { client, requests } = mainWindow({ Ops: { "EPICS Custom Environment": environment } }, { selected: "Ops" });
        const page = new MainWindowProfileRunPage(client);
        mount(t, page.ProfileRunPage).render().find(({ props }) => props.children === "File Browser").props.handleClick();
        return requests[0].data.utilityOptions.path;
    };
    assert.equal(openPath({ "Default TDL Files": { value: ["a.tdl", "C:\\tdl\\main.tdl"] }, "Default Search Paths": { value: ["/x"] } }), "C:\\tdl");
    assert.equal(openPath({ "Default TDL Files": { value: ["a.tdl"] }, "Default Search Paths": { value: ["", "/displays"] } }), "/displays");
    assert.equal(openPath(undefined), "$HOME");
});

test("the log is opened from the main window", t => {
    const { client, requests } = mainWindow({ Ops: {} }, { selected: "Ops" });
    mount(t, new MainWindowProfileRunPage(client).ProfileRunPage).render().find(({ props }) => props.children === "TDM Log").props.handleClick();
    assert.deepEqual(requests, [{ event: "create-utility-display-window", data: { utilityType: "LogViewer", utilityOptions: {}, windowId: "0" } }]);
});

test("closing the window asks only while a profile is edited and has changes, and it always gets an answer", t => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const profiles = { "For All Profiles": {}, Ops: { About: { Site: { value: "old", DESCRIPTION: "" } } }, Test: {} };
    const { client, messages } = mainWindow(profiles);
    const answers = [];
    let box;
    const prompt = { createElement: (_, info) => { box = info; } };
    const press = text => {
        const { handleClick } = box.buttons.find(button => button.text === text);
        box = undefined;
        handleClick();
    };
    // no connection
    const ipc = new IpcManagerOnMainWindow(client, -1);
    ipc.sendFromRendererProcess = (event, data) => {
        verifyIpcMainWinToMainProcEvent(event, data);
        assert.equal(event, "main-window-will-be-closed-user-select");
        answers.push(JSON.parse(JSON.stringify(data)));
    };
    let page;
    Object.assign(client, { getPrompt: () => prompt, getState: () => client.state, getProfileEditPage: () => page });
    const close = () => ipc.handleWindowWillBeClosed(undefined, {});
    const assertClosesAtOnce = () => {
        close();
        assert.equal(box, undefined);
        assert.deepEqual(answers.splice(0), [{ select: "don't save" }]);
    };

    // the page is not there yet
    assertClosesAtOnce();
    page = new MainWindowProfileEditPage(client);
    client.state = mainWindowState.edit;
    const { render } = mount(t, page._Element, { profileName: "Ops" });
    const title = () => render().find(({ type }) => type === page._ElementTitle).props;
    title();
    assertClosesAtOnce();

    page.getLocalProfile().About.Site.value = "new";
    client.state = mainWindowState.run;
    assertClosesAtOnce();
    client.state = mainWindowState.edit;
    close();
    assert.deepEqual(box.humanReadableMessages, ["Save changes to this profile before closing?"]);
    assert.deepEqual(answers, [], "the window stays open until the user answers");
    box.onDismiss();
    close();
    press("Cancel");
    close();
    press("Don't Save");
    assert.deepEqual(answers.splice(0), [{ select: "cancel" }, { select: "cancel" }, { select: "don't save" }]);

    // the file may not be written, so the editor stays as it is
    close();
    press("Save");
    assert.deepEqual(answers.splice(0), [{
        select: "save", modifiedProfiles: { ...profiles, Ops: { About: { Site: { value: "new", DESCRIPTION: "" } } } }, filePath1: "/profiles.json", saveId: 1,
    }]);
    assert.equal(profiles.Ops.About.Site.value, "old");
    assert.ok(page.isModified());

    // a new name is a change, too
    page.getLocalProfile().About.Site.value = "old";
    assertClosesAtOnce();
    title().setLocalProfileName("Operation");
    title();
    close();
    press("Save");
    assert.deepEqual(Object.keys(answers.splice(0)[0].modifiedProfiles), ["For All Profiles", "Operation", "Test"]);
    assert.deepEqual(messages, []);
    title().setLocalProfileName("Test");
    title();
    close();
    press("Save");
    assert.deepEqual(answers.splice(0), [{ select: "cancel" }]);
    assert.match(messages[0], /conflicts with an existing profile name/);
    assert.deepEqual(Object.keys(profiles), ["For All Profiles", "Ops", "Test"]);
});
