// The tools that are opened in their own window: from the button in the main window, through the main process, to the page
const assert = require("node:assert/strict");
const { test } = require("node:test");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { startTdm, until, electron } = require("./support/tdm.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const { mount } = require("./support/mount.cjs");
const { Log } = require("../dist/common/Log");
const { MainWindowProfileRunPage } = require("../dist/rendererProcess/mainWindow/MainWindowProfileRunPage");

/** The buttons, the widget in the window that each of them opens, and a part of what the user sees there */
const tools = {
    "Data Viewer": ["DataViewer", "Time since now"],
    "Probe": ["Probe", "Probe for"],
    "Channel Graph": ["ChannelGraph", "Channel Graph for"],
    "Seq Graph": ["SeqGraph", "Edit Program Code"],
    "PV Table": ["PvTable", "Take value snapshot"],
    "PV Monitor": ["PvMonitor", "PV Monitor for"],
    "CaSnooper": ["CaSnooper", "Channel Access Snooper"],
    "Casw": ["Casw", "Channel Access Server Watcher"],
    "Calculator": ["Calculator", ""],
    "Profile and runtime info": ["ProfilesViewer", "EPICS Network Statistics"],
    "TDM Log": ["LogViewer", "You are viewing the TDM log"],
    "File Converter": ["FileConverter", "This tool converts"],
    "File Browser": ["FileBrowser", "File Browser for"],
};

/** What the button in the main window sends to the main process */
function pressButton(t, button) {
    const requests = [];
    const page = new MainWindowProfileRunPage({
        getSelectedProfileName: () => "Ops", getSelectedProfile: () => ({}), getWindowId: () => "0", getWsOpenerPort: () => 1,
        getIpcManager: () => ({ sendFromRendererProcess: (event, data) => requests.push({ event, data }) }),
    });
    mount(t, page.ProfileRunPage).render().find(({ props }) => props.children === button).props.handleClick();
    assert.equal(requests[0].event, "create-utility-display-window");
    return requests[0].data;
}

test("each tool of the main window opens and shows itself", async t => {
    const messages = {};
    await t.test("the main process sends the window what it needs", async t => {
        const tdm = await startTdm(t);
        // the network of the test has no environment
        tdm.contexts[0].getEnvInstance = () => undefined;
        for (const [button, [utilityType]] of Object.entries(tools)) {
            tdm.mainWindow().page.send("create-utility-display-window", pressButton(t, button));
            messages[button] = await until(`the window of ${button}`, () => electron.BrowserWindow.getAllWindows()
                .flatMap(window => window.page?.events("new-tdl") ?? []).find(message => message.utilityType === utilityType));
        }
    });
    const window = openWindow(t);
    const errors = t.mock.method(Log, "error", () => {});
    let updateId = 0;
    for (const [button, [type, text]] of Object.entries(tools)) {
        // each of them is the first message for its own window
        window.receive("new-tdl", { ...structuredClone(messages[button]), updateId: ++updateId });
        // the first widget is the tool, some have a plot as the second one
        const [key] = window.widgets().getBaseWidgets().keys();
        assert.equal(window.get(key).getType(), type);
        assert.ok(window.page.text().includes(text), `${button}: ${window.page.text()}`);
    }
    assert.deepEqual(errors.mock.calls.map(({ arguments: args }) => args), []);
});

test("a tool that is opened for a PV connects it, and the PV is in the saved display", t => {
    const window = openWindow(t);
    for (const utilityType of ["Probe", "PvTable", "PvMonitor", "DataViewer", "ChannelGraph"]) {
        window.loadTool(utilityType, { channelNames: ["pv1"] });
        assert.ok(window.widgets().getChannelsManager().getChannels().has("ca://pv1"), utilityType);
        const [, tool] = Object.values(window.client.getDisplayWindowFile().generateTdl());
        assert.deepEqual([tool.type, tool.channelNames], [utilityType, ["pv1"]]);
        assert.equal(window.client.getIsUtilityWindow(), true);
    }
});

test("a conversion that cannot be started keeps the results of the last one and does not count the time", t => {
    const { page, socket, take, tick, loadTool, receive } = openWindow(t);
    const widgetKey = loadTool("FileConverter", {});
    const reply = message => { receive("file-converter-command-reply", { widgetKey, ...message }); tick(100); };
    const file = { srcFileName: "/old/a.bob", destFileName: "/new/a.tdl" };
    page.click("Start");
    assert.deepEqual(take("file-converter-command").map(({ command }) => command), ["start"]);
    reply({ type: "one-file-conversion-started", ...file, status: "converting" });
    reply({ type: "one-file-conversion-finished", ...file, status: "success", timeDurationMs: 5 });
    reply({ type: "all-file-conversion-finished", status: "success" });
    assert.ok(page.has("/old/a.bob"));

    socket.readyState = WebSocket.CLOSING;
    page.click("Start");
    tick(3000);
    assert.deepEqual(["/old/a.bob", "Start", "Stop", "Converting ...", "Elapsed 3 s"].map(text => page.has(text)), [true, true, false, false, false]);
    assert.ok(page.has("Failed to start the conversion."));

    socket.readyState = WebSocket.OPEN;
    take();
    page.click("Start");
    tick(3000);
    assert.deepEqual(["/old/a.bob", "Start", "Stop", "Converting ...", "Elapsed 3 s"].map(text => page.has(text)), [false, false, true, true, true]);
});
