const assert = require("node:assert/strict");
const { test } = require("node:test");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { openDisplay, widgetTdl, Log } = require("./support/renderer.cjs");
const { stringifyChannelData } = require("../dist/common/Epics");
const { verifyIpcDispWinToMainProcEvent, verifyIpcMainWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");
const { IpcHeartbeat } = require("../dist/rendererProcess/windows/DisplayWindow/IpcHeartbeat");
const { IpcManagerOnDisplayWindow } = require("../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");
const { IpcManagerOnMainWindow } = require("../dist/rendererProcess/windows/MainWindow/IpcManagerOnMainWindow");

class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    static all = [];
    readyState = Socket.CONNECTING;
    sent = [];
    constructor(address) {
        this.address = address;
        Socket.all.push(this);
    }
    send(text) {
        assert.equal(this.readyState, Socket.OPEN);
        const { eventName, data } = JSON.parse(text);
        this.sent.push({ event: eventName, data: data[0] });
    }
    close() { this.readyState = Socket.CLOSING; }
    open() {
        this.readyState = Socket.OPEN;
        this.onopen();
    }
    lose() {
        this.readyState = Socket.CLOSED;
        this.onclose({ code: 1006, reason: "" });
    }
    receive(eventName, data) { this.onmessage({ data: stringifyChannelData({ processId: 0, windowId: "1-1", eventName, data }) }); }
}

/** One box at a time, like the real prompt. */
function createPrompt() {
    const prompt = {
        box: null,
        getId: () => "element-prompt",
        createElement(name, info) { prompt.box = { name, info }; },
        removeElement() { prompt.box = null; },
        setNext() {},
    };
    document.getElementById = id => id === "element-prompt" ? prompt.box : null;
    return prompt;
}

function setup(t) {
    t.mock.timers.enable({ apis: ["setInterval"] });
    Socket.all = [];
    const { WebSocket } = globalThis;
    globalThis.WebSocket = Socket;
    const drops = [];
    document.addEventListener = (name, listener) => { if (name === "drop") drops.push(listener); };
    t.after(() => { globalThis.WebSocket = WebSocket; });
    return {
        prompt: createPrompt(),
        tick: () => t.mock.timers.tick(10000),
        last: () => Socket.all.at(-1),
        drop: files => drops.forEach(listener => listener({
            preventDefault() {}, stopPropagation() {}, dataTransfer: { files, items: [], types: ["Files"] },
        })),
    };
}

function displayWindow(t, overrides = {}) {
    const environment = setup(t);
    const client = {
        getWindowId: () => "1-1", getProcessId: () => "1", getMainProcessMode: () => "desktop",
        getPrompt: () => environment.prompt, setBaseFolder() {}, setTdlFileName(name) { client.fileName = name; },
        updateWindowTitle() {}, ...overrides,
    };
    const ipc = new IpcManagerOnDisplayWindow(client, 4000);
    ipc.startToListen();
    ipc.connectIpcServer();
    return { ...environment, client, ipc };
}

const events = socket => socket.sent.map(message => message.event);

test("a connection is given up only after 30 seconds of silence", () => {
    const heartbeat = new IpcHeartbeat();
    const checks = (count, isOpen) => Array.from({ length: count }, () => heartbeat.check(isOpen));
    assert.deepEqual(checks(4, true), ["ping", "ping", "ping", "reconnect"]);
    heartbeat.reset();
    for (let i = 0; i < 20; i++) {
        assert.deepEqual(checks(3, true), ["ping", "ping", "ping"]);
        heartbeat.reset();
    }
    assert.deepEqual(checks(3, false), ["wait", "wait", "reconnect"]);
});

test("a late check of an answering connection does not reconnect", t => {
    const { last, tick } = displayWindow(t);
    last().open();
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    for (let i = 0; i < 6; i++) {
        now += 60000;
        tick();
        last().receive("pong", { displayWindowId: "1-1", id: "0", time: 1 });
    }
    assert.equal(Socket.all.length, 1);
    assert.equal(events(last()).filter(event => event === "ping").length, 6);
    for (let i = 0; i < 4; i++) tick();
    assert.equal(Socket.all.length, 2, "a silent connection is replaced");
});

test("after a reconnection the channels are requested again", t => {
    const order = [];
    // the main process has missed that the display was modified in the meantime
    const { last, tick, ipc } = displayWindow(t, { updateWindowTitle: () => order.push("title") });
    const { root, get } = openDisplay([widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_1", { style: { left: 0, top: 0, width: 10, height: 10 } })]);
    root.getChannelsManager().handleIpcReconnected = () => order.push(...events(last()));
    get("EmbeddedDisplay_1").handleIpcReconnected = () => order.push("embedded display");
    last().open();
    assert.deepEqual(last().sent[0].data, { processId: "1", windowId: "1-1", reconnect: false });
    assert.deepEqual(order, []);
    last().lose();
    const released = { channelName: "ca://A" };
    ipc.sendFromRendererProcess("destroy-ca-channel", released);
    ipc.sendFromRendererProcess("ca-monitor", { channelName: "ca://B" });
    tick();
    last().open();
    assert.equal(last().sent[0].data.reconnect, true);
    assert.deepEqual(last().sent[1], { event: "destroy-ca-channel", data: released });
    assert.deepEqual(order, ["websocket-ipc-connected-on-display-window", "destroy-ca-channel", "title", "embedded display"], "the window must be registered first");
});

test("a Text Editor that still waits for its file asks again after a reconnection", t => {
    const { last, tick } = displayWindow(t, { updateWindowTitle() {} });
    const editor = (key, fileName) => widgetTdl("TextEditor", key, { text: { fileName, fileContent: "" } });
    const { root, get, requests } = openDisplay([editor("TextEditor_1", "/a.db"), editor("TextEditor_2", "")]);
    Object.assign(root.getDisplayWindowClient(), { updateWindowTitle() {}, getMainProcessMode: () => "desktop" });
    const reconnect = () => {
        last().lose();
        tick();
        last().open();
        return requests.splice(0).filter(({ event }) => event === "open-text-file").map(({ data }) => [data.widgetKey, data.fileName]);
    };
    last().open();
    assert.deepEqual(reconnect(), [["TextEditor_1", "/a.db"]]);
    get("TextEditor_1").handleOpenedFile({ fileName: "/a.db", fileContent: "text", readable: true, writable: true });
    assert.equal(get("TextEditor_1").getFileContent(), "text");
    assert.deepEqual(reconnect(), [], "a text that can be edited stays");
});

test("the message about the lost connection leaves other prompts alone", t => {
    const { last, tick, prompt } = displayWindow(t);
    last().open();
    last().lose();
    assert.match(prompt.box.info.humanReadableMessages[0], /lost connection/);
    const box = prompt.box;
    tick();
    last().lose();
    assert.equal(prompt.box, box, "a failed attempt does not draw it again");
    tick();
    last().open();
    assert.equal(prompt.box, null);

    const question = prompt.box = { name: "dialog-input-box" };
    last().lose();
    assert.equal(prompt.box, question);
    tick();
    last().open();
    assert.equal(prompt.box, question);
});

test("numbers that JSON cannot express reach the window", t => {
    const { last, ipc } = displayWindow(t);
    const received = [];
    ipc.ipcRenderer.on("new-channel-data", data => received.push(data));
    last().open();
    last().receive("new-channel-data", { newDbrData: { "ca://A": [{ value: NaN, severity: 3 }, { value: [1, -Infinity] }] } });
    assert.deepEqual(received, [{ newDbrData: { "ca://A": [{ value: NaN, severity: 3 }, { value: [1, -Infinity] }] } }]);
});

test("a display that cannot be loaded is answered and reported", t => {
    const calls = [];
    const { last, prompt, client } = displayWindow(t, {
        getDisplayWindowFile: () => ({ updateTdl() { throw new Error("no widgets"); } }),
        getActionHistory: () => ({ getModified: () => true, clearHistory: () => calls.push("clear history") }),
        updateWindowTitle: () => calls.push("title"),
    });
    last().open();
    last().receive("new-tdl", {
        newTdl: {}, tdlFileName: "/a/b.tdl", initialModeStr: "operating", editable: true, externalMacros: [], updateId: 7,
    });
    const { event, data } = last().sent.at(-1);
    assert.equal(event, "new-tdl-rendered");
    verifyIpcDispWinToMainProcEvent(event, data);
    assert.equal(data.updateId, 7);
    assert.match(prompt.box.info.rawMessages[0], /no widgets/);
    assert.equal(client.fileName, "");
    assert.deepEqual(calls, ["clear history", "title"], "the changes of the previous display are gone");
});

test("the contents of a media file reach a selected widget", t => {
    const { last } = displayWindow(t);
    const { root, get } = openDisplay([widgetTdl("Media", "Media_1")], { mode: 9 });
    const widget = get("Media_1");
    root.getWidgetsManager().getWidgetEditor().selectAllWidgets(false);
    assert.equal(root.getWidgetsManager().getWidget("Media_1"), undefined, "the widget is held by the selection");
    const contents = t.mock.method(widget, "setBase64Content", () => {});
    last().open();
    last().receive("get-media-content-reply", { displayWindowId: "1-1", widgetKey: "Media_1", fullFileName: "/a.png", content: "data:image/png;base64,AA==" });
    assert.deepEqual(contents.mock.calls.map(call => call.arguments), [["data:image/png;base64,AA==", "/a.png"]]);
});

test("a db file is shown in the graph that asked for it", t => {
    const { last } = displayWindow(t);
    const { get } = openDisplay([widgetTdl("ChannelGraph", "ChannelGraph_1"), widgetTdl("ChannelGraph", "ChannelGraph_2")]);
    const loaded = [];
    for (const key of ["ChannelGraph_1", "ChannelGraph_2"]) t.mock.method(get(key), "loadDbFile", name => loaded.push([key, name]));
    last().open();
    last().receive("load-db-file-contents-reply", { displayWindowId: "1-1", widgetKey: "ChannelGraph_2", dbFileName: "/a.db", dbFileContents: [] });
    assert.deepEqual(loaded, [["ChannelGraph_2", "/a.db"]]);
});

function mainWindow(t, overrides = {}) {
    const environment = setup(t);
    const client = {
        getWindowId: () => "0", getProcessId: () => "0", getMainProcessMode: () => "desktop", getPrompt: () => environment.prompt,
        getSelectedProfileName: () => "Ops", getProfileEntry: () => undefined, getProfilesFileName: () => "/profiles.json", ...overrides,
    };
    const ipc = new IpcManagerOnMainWindow(client, 4000);
    ipc.startToListen();
    ipc.startToListenDragAndDrop();
    return { ...environment, client, ipc };
}

test("the main window has one connection and ignores the end of an older one", t => {
    const { last, tick, prompt, ipc } = mainWindow(t);
    const first = last();
    tick();
    tick();
    assert.equal(Socket.all.length, 1, "it is still connecting");
    ipc.sendFromRendererProcess("bring-up-main-window", {});
    assert.deepEqual(first.sent, []);
    first.lose();
    assert.match(prompt.box.info.humanReadableMessages[0], /lost connection/);
    tick();
    assert.equal(Socket.all.length, 2);
    last().open();
    // another profiles file may have been opened in the meantime
    const [{ event, data }] = last().sent;
    assert.deepEqual([event, data.reconnect, data.profilesFileName], ["websocket-ipc-connected-on-main-window", true, "/profiles.json"]);
    assert.equal(prompt.box, null);
    first.lose();
    assert.equal(prompt.box, null);
});

test("a wrong message does not stop the main window", t => {
    const { last, ipc } = mainWindow(t);
    const errors = t.mock.method(Log, "error", () => {});
    const received = [];
    ipc.ipcRenderer.on("update-ws-opener-port", (event, data) => received.push(data));
    last().open();
    last().receive("no-such-event", [{}]);
    last().receive("update-ws-opener-port", [{ newPort: "1" }]);
    last().receive("update-ws-opener-port", [{ newPort: 1 }]);
    assert.equal(errors.mock.callCount(), 2);
    assert.deepEqual(received, [{ newPort: 1 }]);
});

test("files dropped on the main window are opened in the mode of the profile", t => {
    let entry;
    const { last, drop } = mainWindow(t, { getProfileEntry: () => entry });
    window.electronAPI = { getFilePath: file => file.path };
    t.after(() => { delete window.electronAPI; });
    last().open();
    const opened = () => last().sent.filter(message => message.event === "open-tdl-file").map(({ event, data }) => {
        verifyIpcMainWinToMainProcEvent(event, data);
        return [data.mode, ...data.tdlFileNames];
    });
    drop([{ path: "/a.tdl" }]);
    entry = { value: "editing", DESCRIPTION: "", choices: ["editing", "operating"] };
    drop([{ path: "/b.tdl" }, { path: "" }]);
    entry = { value: "" };
    drop([{ path: "/c.tdl" }]);
    drop([{ path: "" }]);
    assert.deepEqual(opened(), [["operating", "/a.tdl"], ["editing", "/b.tdl"], ["operating", "/c.tdl"]]);
});
