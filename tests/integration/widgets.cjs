// Run with Electron against the production HTML and webpack bundle, like renderer.cjs: every type of widget is shown
// while the display runs, while it is edited, and with its settings in the sidebar.
const assert = require("node:assert/strict");
const { app, BrowserWindow } = require("electron");
const { once } = require("node:events");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { dist, built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { network } = require("../support/network.cjs");
const { DbdReader } = built("mainProcess/file/DbdReader");
const { IpcManagerOnMainProcess } = built("mainProcess/mainProcess/IpcManagerOnMainProcess");
const { DisplayWindowAgent } = built("mainProcess/windows/DisplayWindow/DisplayWindowAgent");
const { DisplayWindowChannel } = built("mainProcess/windows/DisplayWindow/DisplayWindowChannel");
const definitions = built("common/types/type_widget_tdl");
const { generateDefaultProfile, generateForAllProfilesProfile } = built("common/ProfileCategoryGenerators");

const userData = mkdtempSync(join(tmpdir(), "tdm-widgets-"));
app.setPath("userData", userData);
app.dock?.hide();
app.on("window-all-closed", () => {});

// The file converter is a program of its own, the Canvas is in every display
const skipped = ["Canvas", "FileConverter"];
const channels = { loc: "loc://value = 42.5", enum: "ca://STATE", pva: "pva://VAL", none: undefined };
// they never ask for a PV
const withoutChannel = ["Terminal", "ProfilesViewer", "TdlViewer", "ErrorBox"];
// tools with a window of their own, the editor has no settings for them
const withoutSidebar = ["ProfilesViewer", "TdlViewer", "CaSnooper", "Casw", "LogViewer", "TextEditor"];
// this widget reports a PV that is not a picture
const isExpected = (state, message) => state.startsWith("Image,") && message.includes("Image data should have at least two dimensions");

/** What some widgets need in addition to their default settings, they never exist without it. */
const createExtraFields = {
    XYPlot: channelName => channelName === undefined ? {} : {
        // without x data the trace is drawn against the index
        channelNames: ["", channelName], yAxes: [structuredClone(definitions.defaultXYPlotYAxis)],
    },
    ProfilesViewer: () => ({
        text: {
            profiles: { "For All Profiles": generateForAllProfilesProfile(), Ops: generateDefaultProfile() }, "selected-profile-name": { "Selected profile": "Ops" },
            profilesFileName: "/home/profiles.json", "log-file-name": "", "log-file-name-in-profiles": "",
            "epics-ca-env": { "TDM uses": {}, "User defined": {}, "Operating system defined": {}, "EPICS default": {} },
        },
    }),
    TdlViewer: () => ({
        text: {
            tdl: { Canvas: structuredClone(definitions.defaultCanvasTdl) }, externalMacros: [["SYS", "ring"]], tdlFileName: "/displays/pump.tdl",
            scriptFileContents: "", scriptFullFileName: "",
        },
    }),
    // it stands in for a widget that cannot be created
    ErrorBox: () => ({ originalTdl: { type: "FromTheFuture", widgetKey: "ErrorBox_1", style: { left: 30, top: 30, width: 200, height: 50 } } }),
};

/** Displays with one widget, for each type and each kind of channel */
function createDisplays() {
    const displays = [];
    for (const [name, defaults] of Object.entries(definitions)) {
        const { type } = defaults;
        if (!/^default\w+Tdl$/.test(name) || skipped.includes(type)) continue;
        for (const [kind, channelName] of Object.entries(channels)) {
            if (channelName !== undefined && withoutChannel.includes(type)) continue;
            const widgetKey = type + "_1";
            const widget = {
                ...structuredClone(defaults), widgetKey, key: widgetKey, channelNames: channelName === undefined ? [] : [channelName],
                ...createExtraFields[type]?.(channelName),
            };
            Object.assign(widget.style, { left: 30, top: 30 });
            displays.push({ name: `${type}, ${kind}`, type, widgetKey, channelName, tdl: { Canvas: structuredClone(definitions.defaultCanvasTdl), [widgetKey]: widget } });
        }
    }
    return displays;
}

async function run() {
    const shared = network(DbdReader.readAllDbdFiles());
    const id = "1-7", agents = {};
    const windows = {
        getAgent: id => agents[id], getAgents: () => agents, removeAgent: id => delete agents[id],
        getMainProcess: () => shared.main, getMainWindowAgent: () => undefined, setDockMenu() {},
    };
    Object.assign(shared.main, {
        getWindowAgentsManager: () => windows, getMainProcessMode: () => "desktop", getIpcManager: () => ipc,
        getCaSnooperServer: () => undefined, getCaswServer: () => undefined, getWsPvServer: () => ({ closeConnections() {} }), quit() {},
    });
    const ipc = new IpcManagerOnMainProcess(shared.main, 0);
    await once(ipc.getWsServer(), "listening");
    const displays = createDisplays();
    const agent = agents[id] = new DisplayWindowAgent(windows, {
        tdl: displays[0].tdl, tdlFileName: "widgets.tdl", mode: "operating", editable: true, hide: true, macros: [],
    }, id);
    const connected = new Promise(resolve => agent.getDisplayWindowLifeCycleManager().setWebsocketIpcConnectedResolve(resolve));
    // only channel requests reach the main process, so no widget can start a program or read a file
    const allowed = new Set(["websocket-ipc-connected-on-display-window"]);
    DisplayWindowChannel.register(event => allowed.add(event));
    const dispatch = ipc.handleMessage;
    let received = [];
    ipc.handleMessage = (socket, message) => {
        received.push(message);
        if (allowed.has(message.eventName)) dispatch(socket, message);
    };

    let hasValue = false;
    const send = agent.sendFromMainProcess;
    agent.sendFromMainProcess = (eventName, data) => {
        if (eventName === "new-channel-data") hasValue = true;
        send(eventName, data);
    };

    const problems = new Set();
    let state = "start";
    const win = new BrowserWindow({ show: false, width: 1100, height: 800, webPreferences: { backgroundThrottling: false, contextIsolation: true } });
    const page = win.webContents;
    page.on("console-message", ({ message, level }) => {
        if ((level === "error" || message.includes("[error]")) && !isExpected(state, message)) problems.add(`${state}: ${message}`);
    });
    page.on("render-process-gone", (_, { reason }) => problems.add(`${state}: the page is gone, ${reason}`));
    const until = async (description, ready) => {
        for (const start = performance.now(); performance.now() - start < 8000; await delay(1)) {
            const result = await ready();
            if (result) return result;
        }
        throw new Error(`${state}: timed out waiting for ${description}\n${[...problems].join("\n")}`);
    };
    const request = event => received.find(message => message.eventName === event)?.data[0];
    const command = name => agent.sendFromMainProcess("context-menu-command", { command: name });
    /** Wait until the page has handled everything that was sent to it, and has drawn it. Returns the text on the page. */
    const check = async ({ type, widgetKey }) => {
        command("duplicate-display");
        const { options: { mode, tdl } } = await until("the contents of the display", () => request("duplicate-display"));
        received = [];
        assert.equal(mode, state.endsWith("operating") ? "operating" : "editing", state);
        assert.equal(tdl[widgetKey].type, type === "ErrorBox" ? "FromTheFuture" : type, state);
        const text = await page.executeJavaScript("new Promise(resolve => requestAnimationFrame(() => setTimeout(() => resolve(document.body.innerText))))");
        if (text.includes("TDM internal error") || text.includes("Error in widget") !== (type === "ErrorBox")) problems.add(`${state}: ${text}`);
        return text;
    };

    try {
        await win.loadFile(join(dist, "mainProcess/windows/DisplayWindow/DisplayWindow.html"), {
            query: { displayWindowId: id, ipcServerPort: String(ipc.getPort()) },
        });
        await connected;
        for (const display of displays) {
            state = display.name + ", operating";
            hasValue = false;
            agent.sendFromMainProcess("new-tdl", {
                newTdl: display.tdl, tdlFileName: "widgets.tdl", initialModeStr: "operating", editable: true, externalMacros: [],
            });
            await until("the display", () => request("new-tdl-rendered"));
            if (display.channelName !== undefined) {
                await until("the value of the PV", () => {
                    // do not wait for the timer that collects the values
                    agent.getDisplayWindowChannelsManager().flushNewChannelData();
                    return hasValue;
                });
            }
            await check(display);

            state = display.name + ", editing";
            command("edit-display");
            await check(display);
            await until("the channel to be released", () => shared.agents.getChannelAgents().size === 0);

            state = display.name + ", selected";
            command("select-all-widgets");
            const hasSidebar = (await check(display)).includes("\nPosition\nX\nY\n");
            if (hasSidebar === withoutSidebar.includes(display.type)) problems.add(`${state}: ${hasSidebar ? "a" : "no"} sidebar`);
        }
        assert.deepEqual([...problems], []);
        console.log(`Widgets passed: ${displays.length} displays, each operating, being edited and with its widget selected.`);
    } finally {
        agent.getDisplayWindowLifeCycleManager().handleWindowClosed();
        win.destroy();
        for (const socket of ipc.getWsServer().clients) socket.terminate();
        ipc.getWsServer().close();
    }
}

app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
});
app.on("quit", () => removeFolder(userData));
