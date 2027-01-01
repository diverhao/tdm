// A complete main process with stand-ins for Electron, the pages of the windows
// and the EPICS network. The pages use real WebSocket connections on loopback.
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const WebSocket = require("ws");
const electron = require("./electron.cjs");
const { built, epicsTca } = require("./main.cjs");
const { removeFolder } = require("./remove-folder.cjs");
// the script server has a fixed port in the application, take any free one here
built("mainProcess/global/GlobalVariables").websocketPvServerPort = 0;
const { LocalFontsReader } = built("mainProcess/file/LocalFontsReader");
const { MainProcess } = built("mainProcess/mainProcess/MainProcess");
const { FileReader } = built("mainProcess/file/FileReader");
const { parseChannelData } = built("common/Epics");
const { verifyIpcMainProcToDispWinEvent, verifyIpcDispWinToMainProcEvent, isIpcMainProcToDispWinEventName } = built("common/types/IpcEventArgType");
const { BrowserWindow } = electron;

// The real context opens the default EPICS ports of this computer and searches on its network. In web mode TDM
// creates it while the main process is being constructed, so it must be replaced before that.
let contexts = [];
class OfflineContext {
    destroyed = 0;
    constructor() {
        contexts.push(this);
    }
    initialize = async () => {};
    destroyHard() {
        this.destroyed++;
    }
    getEnv = () => 0;
    getChannel = () => undefined;
    getUdpTransport = () => ({
        getCaBroadcastAddresses: () => [], getPvaBroadcastAddresses: () => [],
        setCaBroadcastAddresses() {}, setPvaBroadcastAddresses() {},
    });
}
epicsTca("Context/Context").Context = OfflineContext;

const until = async (description, ready) => {
    const start = Date.now();
    for (;;) {
        const result = await ready();
        if (result) return result;
        if (Date.now() - start > 4000) throw new Error("Timed out waiting for " + description);
        await delay(2);
    }
};

/** The page in a window: it renders displays and asks the user whether to save the changes. */
class Page {
    received = [];
    /** The question on the screen */
    isAsking = false;
    hasChanges = false;
    /** false: the page has got a display, but it does not say that it is rendered */
    rendersAtOnce = true;

    constructor(window, port, id) {
        Object.assign(this, { window, port, id });
        window.page = this;
        this.isMainWindow = id === "0";
    }
    connect = reconnect => new Promise(resolve => {
        this.socket = new WebSocket(`ws://127.0.0.1:${this.port}`, { origin: "file://" });
        this.socket.on("error", () => {});
        this.socket.on("message", text => this.handle(parseChannelData(text.toString())));
        this.socket.on("open", () => {
            this.send(this.isMainWindow ? "websocket-ipc-connected-on-main-window" : "websocket-ipc-connected-on-display-window",
                { processId: "0", windowId: this.id, reconnect });
            resolve();
        });
    });
    send(eventName, data) {
        if (!this.isMainWindow) verifyIpcDispWinToMainProcEvent(eventName, data);
        this.socket.send(JSON.stringify({ processId: "0", windowId: this.id, eventName, data: [data] }));
    }
    handle({ eventName, data }) {
        if (this.window.webContents.hanging) return;
        if (!this.isMainWindow) {
            if (!isIpcMainProcToDispWinEventName(eventName)) throw new Error("Unknown event " + eventName);
            verifyIpcMainProcToDispWinEvent(eventName, data);
        }
        this.received.push({ eventName, data: this.isMainWindow ? data[0] : data });
        if (eventName === "new-tdl" && this.rendersAtOnce) this.render(data);
        // the profiles are saved
        if (eventName === "log-file-name") this.hasChanges = false;
        if (eventName === "window-will-be-closed") {
            if (this.hasChanges) this.isAsking = true;
            else this.answer("don't save");
        }
    }
    render({ tdlFileName, newTdl, updateId }) {
        this.send("new-tdl-rendered", {
            displayWindowId: this.id, windowName: newTdl.Canvas.windowName, tdlFileName, mode: "operating", updateId,
        });
    }
    answer(select, fileName = "", fields = {}) {
        this.isAsking = false;
        if (this.isMainWindow) {
            this.send("main-window-will-be-closed-user-select", { select, modifiedProfiles: this.modifiedProfiles });
            return;
        }
        this.send("window-will-be-closed-user-select", {
            displayWindowId: this.id, widgetKey: "", select, fileName, fileContent: "{}", dataType: "tdl", ...fields,
        });
    }
    edit() {
        this.hasChanges = true;
        this.send("set-window-title", { windowId: this.id, newTitle: "x", modified: " [Modified]" });
    }
    events = name => this.received.filter(({ eventName }) => eventName === name).map(({ data }) => data);
}

const profilesJson = (...names) => Object.fromEntries(["For All Profiles", ...names].map(name => [name, {}]));

/**
 * Start TDM with a temporary profiles file.
 *
 * @param options profiles: contents of the profiles file; args: command line arguments;
 * profile: the profile that is selected in the main window, or null; loads: false if the main window is still
 * loading until it is closed
 */
async function startTdm(t, { profiles = profilesJson("Ops"), args = {}, profile = "Ops", page = {}, loads = true } = {}) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-main-"));
    const settings = join(folder, "profiles.json");
    writeFileSync(settings, typeof profiles === "string" ? profiles : JSON.stringify(profiles));
    LocalFontsReader.readLocalFontFamilies = async () => ["Zeta", ".hidden", "Alpha", "Zeta"];
    BrowserWindow.windows.length = 0;
    electron.app.exitCodes.length = 0;
    electron.dialog.questions.length = 0;
    electron.dialog.answer = 1;
    BrowserWindow.load = async (window, url) => {
        const query = new URL(url).searchParams;
        if (!loads && query.has("mainWindowId")) {
            await new Promise((_, reject) => window.once("closed", () => reject(new Error("ERR_FAILED"))));
        }
        const newPage = Object.assign(new Page(window, query.get("ipcServerPort"), query.get("displayWindowId") ?? query.get("mainWindowId")), page);
        window.once("closed", () => newPage.socket.terminate());
        await newPage.connect(false);
    };

    const ownContexts = contexts = [];
    // the IPC server takes a random port between 4000 and 4999, which may be in use: 4000 - 4 * 1000 lets the system choose
    const random = Math.random;
    Math.random = () => -4;
    let main;
    try {
        main = new MainProcess({
            macros: [], settings, profile: "", alsoOpenDefaults: false, fileNames: [], attach: 0, flexibleAttach: true, cwd: folder,
            mainProcessMode: "desktop", httpServerPort: 0, httpServerBasePath: "/", site: "", ...args,
        });
    } finally {
        Math.random = random;
    }
    const windows = main.getWindowAgentsManager();
    t.after(() => {
        BrowserWindow.getAllWindows().forEach(window => window.destroy());
        // in web mode the displays have no window that could be destroyed
        for (const agent of Object.values(windows.getAgents())) agent.getDisplayWindowLifeCycleManager?.().handleWindowClosed();
        main.quit();
        main.getIpcManager().getWsServer().close();
        main.getWebServer()?.getHttpServer().close();
        removeFolder(folder);
    });
    const tdm = {
        main, windows, contexts: ownContexts, folder, settings,
        isStopped: () => ownContexts[0].destroyed > 0,
        mainWindow: () => windows.getMainWindowAgent()?.getBrowserWindow(),
        /** Open a display in the way the user does, and wait until it is on the screen. */
        async open(tdlFileName, tdl = FileReader.getBlankWhiteTdl(), options = {}) {
            const agent = await windows.createDisplayWindow({
                tdl, tdlFileName, mode: "operating", editable: true, macros: [], hide: false, windowId: "0", ...options,
            });
            await agent?.getDisplayWindowLifeCycleManager().shownPromise;
            return agent;
        },
        preloaded: () => until("the preloaded window", () => windows.preloadedDisplayWindowAgent?.getBrowserWindow()?.page?.events("new-tdl").length > 0),
    };
    if (!loads) {
        await until("the main window", () => tdm.mainWindow());
    } else if (args.mainProcessMode !== "web") {
        await until("the main window", () => tdm.mainWindow()?.page?.events("after-main-window-gui-created").length > 0);
        if (profile !== null) {
            tdm.mainWindow().page.send("profile-selected", { selectedProfileName: profile });
            await until("the profile", () => tdm.mainWindow().page.events("after-profile-selected").length > 0);
        }
    }
    return tdm;
}

module.exports = { startTdm, until, profilesJson, electron, built, epicsTca };
