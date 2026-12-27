// Whole windows: the real client with its page. The test is the main process at the other end of the connection, and the
// user in front of the page.
const { createPage, act } = require("./browser-page.cjs");
const { definitions } = require("./renderer.cjs");
const { parseChannelData, stringifyChannelData } = require("../../dist/common/Epics");
const ipcEvents = require("../../dist/common/types/IpcEventArgType");
const { Log, type_log_levels } = require("../../dist/common/Log");
const { DisplayWindowClient } = require("../../dist/rendererProcess/windows/DisplayWindow/DisplayWindowClient");
const { MainWindowClient } = require("../../dist/rendererProcess/windows/MainWindow/MainWindowClient");
const globals = require("../../dist/rendererProcess/global/GlobalVariables");

class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = Socket.OPEN;
    /** What the window has sent to the main process */
    sent = [];
    constructor() { Socket.last = this; }
    send(text) {
        const { eventName, data: [data] } = JSON.parse(text);
        this.verify(eventName, data);
        this.sent.push({ event: eventName, data });
    }
    close() { this.readyState = Socket.CLOSED; }
}

/** Open a window whose timers belong to the clock of the test. */
function connect(t, isDesktop, verify, createClient) {
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
    const page = createPage(t, isDesktop);
    const { WebSocket } = globalThis;
    globalThis.WebSocket = Socket;
    t.after(() => { globalThis.WebSocket = WebSocket; });
    globalThis.history ??= { replaceState() {} };
    for (const name of ["resizeTo", "focus", "dispatchEvent"]) globalThis[name] ??= () => {};
    for (const name of ["ResizeObserver", "MutationObserver"]) globalThis[name] ??= class { observe() {} disconnect() {} };
    const client = createClient();
    Log.setLogLevel(type_log_levels.fatal);
    const socket = Object.assign(Socket.last, { verify });
    act(() => socket.onopen());
    return {
        page, client, socket,
        /** The messages to the main process since the last call: all of them, or the data of those with this name */
        take(eventName) {
            const sent = socket.sent.splice(0);
            return eventName === undefined ? sent : sent.filter(({ event }) => event === eventName).map(({ data }) => data);
        },
        tick: ms => act(() => t.mock.timers.tick(ms)),
    };
}

/**
 * Open a window for displays. It shows nothing yet.
 *
 * @param t the test context
 * @param isDesktop whether TDM runs in desktop mode, otherwise in web mode
 */
function openWindow(t, { isDesktop = true } = {}) {
    globals.g_setWidgets1(undefined);
    const window = connect(t, isDesktop, ipcEvents.verifyIpcDispWinToMainProcEvent, () => new DisplayWindowClient("1-1", 4000));
    t.after(() => globals.g_widgets1?.getRoot().dispose());
    /** A message from the main process */
    const receive = (eventName, data) => {
        ipcEvents.verifyIpcMainProcToDispWinEvent(eventName, data);
        const message = { processId: 1, windowId: "1-1", eventName, data: parseChannelData(stringifyChannelData(data)) };
        act(() => window.socket.onmessage({ data: stringifyChannelData(message) }));
    };
    let updateId = 0;
    return {
        ...window, receive,
        /** The main process shows a display in this window */
        load(widgets, { mode = "operating", canvas = {} } = {}) {
            const newTdl = { Canvas: { ...structuredClone(definitions.defaultCanvasTdl), ...canvas } };
            for (const widget of widgets) newTdl[widget.widgetKey] = widget;
            receive("new-tdl", { newTdl, tdlFileName: "/displays/a.tdl", initialModeStr: mode, editable: true, externalMacros: [], updateId: ++updateId });
            window.take();
        },
        /**
         * The main process shows a tool in this window, for example a Probe
         *
         * @returns the key of its widget
         */
        loadTool(utilityType, utilityOptions, windowName = `TDM ${utilityType}`) {
            const newTdl = { Canvas: { ...structuredClone(definitions.defaultCanvasTdl), windowName, isUtilityWindow: true } };
            receive("new-tdl", {
                newTdl, tdlFileName: "", initialModeStr: "operating", editable: true, externalMacros: [], updateId: ++updateId, utilityType, utilityOptions,
            });
            return globals.g_widgets1.getBaseWidgets().keys().next().value;
        },
        get: widgetKey => globals.g_widgets1.getBaseWidget(widgetKey),
        widgets: () => globals.g_widgets1,
    };
}

/**
 * Open the main window, which shows these profiles.
 *
 * @param t the test context
 * @param more other fields of the message with the profiles
 */
function openMainWindow(t, profiles, { isDesktop = true, ...more } = {}) {
    const window = connect(t, isDesktop, ipcEvents.verifyIpcMainWinToMainProcEvent, () => new MainWindowClient("0", 4000));
    const receive = (eventName, data) => {
        ipcEvents.verifyIpcMainProcToMainWinEvent(eventName, data);
        act(() => window.socket.onmessage({ data: JSON.stringify({ processId: 0, windowId: "0", eventName, data: [data] }) }));
    };
    receive("after-main-window-gui-created", { profiles, profilesFileName: "/profiles.json", envDefault: {}, envOs: {}, logFileName: "", site: "", ...more });
    window.take();
    return { ...window, receive };
}

module.exports = { openWindow, openMainWindow };
