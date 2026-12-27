// A display with real widgets on real channels: what the operator does on the page goes through the renderer, the messages
// and the channel managers of the main process to a simulated IOC, and what the IOC sends comes back to the page. Only
// the browser and the network are stand-ins.
const { setImmediate: nextTurn } = require("node:timers/promises");
const React = require("react");
const { openDisplay, widgetTdl, definitions, editing, operating, fire } = require("./renderer.cjs");
const { createServer } = require("./display.cjs");
const { createIoc } = require("./ioc.cjs");
const { openPage } = require("./browser-page.cjs");
const { IpcManagerOnDisplayWindow } = require("../../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");
const { DisplayWindowFile } = require("../../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
const globals = require("../../dist/rendererProcess/global/GlobalVariables");

globalThis.resizeTo ??= () => {};
// xterm asks for it while it is loaded
globalThis.self ??= globalThis;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

/**
 * Open a display in operating mode, unless the options say otherwise.
 *
 * @param pvs the PVs of the IOC, see ioc.cjs
 * @param widgets widget definitions. A widget is found by its position, so each one needs its own.
 * @param options for openDisplay()
 */
async function openLiveDisplay(t, pvs, widgets, options = {}) {
    const ioc = createIoc(pvs);
    const display = openDisplay(widgets, { ...options, mode: editing });
    const { root, requests } = display, client = root.getDisplayWindowClient();
    const channels = root.getChannelsManager();
    /** Another display replaces all widgets. */
    const manager = () => globals.g_widgets1;
    // openDisplay() replaces the values by those of the test
    delete channels.getWidgetValue;

    // the messages in both directions, as text
    const sent = [], failures = [], frames = [], dialogs = [];
    const { server, dispatch, commands, agent } = createServer(ioc, "1-1", (event, data) => ipc.handleMessage({ eventName: event, data }));
    t.mock.method(globalThis, "setInterval", () => 0);
    const ipc = new IpcManagerOnDisplayWindow(client, 4000);
    globalThis.setInterval.mock.restore();
    ipc.startToListen();
    const socket = {
        readyState: WebSocket.OPEN,
        send(text) {
            const { eventName, data: [data] } = JSON.parse(text);
            sent.push(eventName);
            if (!commands.has(eventName)) requests.push({ event: eventName, data });
            else dispatch(eventName, data)?.catch(error => failures.push(error));
        },
    };
    ipc.setWebSocketClient(socket);
    ipc.handleDialogShowMessageBox = ipc.handleDialogShowInputBox = ({ info }) => dialogs.push(info);
    const file = new DisplayWindowFile(client);
    Object.assign(client, {
        getDisplayWindowFile: () => file,
        getProcessId: () => "0", getIpcManager: () => ipc, allowPut: () => ioc.profile.disablePut !== "Yes", getTdlFolder: () => "/displays",
        getRoot: () => ({ render: element => show(element) }),
        setBaseFolder() {}, setTdlFileName() {}, setWindowTitleType() {}, updateWindowTitle() {},
    });
    globalThis.requestAnimationFrame = frame => frames.push(frame);

    let show;
    const Window = () => {
        const [content, setContent] = React.useState(root.getElement());
        show = setContent;
        return content;
    };
    // these draw on a canvas or measure the text
    for (const widget of manager().getBaseWidgets().values()) {
        if (widget.getType() === "Terminal") widget.getTerminal().open = () => {};
        if (widget.getType() === "SeqGraph") widget.createNetwork = () => {};
    }
    const page = openPage(t, React.createElement(Window));
    t.after(() => {
        manager().getRoot().dispose();
        server.handleWindowClosed();
    });
    /** Let all messages arrive and the page be drawn. */
    const settle = async () => {
        for (let i = 0; i < 6; i++) {
            await nextTurn();
            server.flushNewChannelData();
            page.act(() => frames.splice(0).forEach(frame => frame()));
        }
        if (failures.length) throw failures[0];
    };
    const setMode = async mode => {
        page.act(() => void manager().getRoot().getWindowModeController().setMode(mode, true, true));
        await settle();
    };
    /** The main process sends another display, or the same one again. Each one has its number. */
    let updateId = 0;
    const load = async newWidgets => {
        const newTdl = structuredClone({ Canvas: definitions.defaultCanvasTdl, ...Object.fromEntries(newWidgets.map(widget => [widget.widgetKey, widget])) });
        page.act(() => ipc.handleNewTdl({
            newTdl, tdlFileName: "/displays/a.tdl", initialModeStr: "operating", editable: true, externalMacros: [], updateId: ++updateId,
        }));
        await settle();
    };

    /** The part of the page that belongs to a widget, undefined if it is not there. */
    const findElement = key => {
        const { left, top, borderWidth = 0 } = manager().getBaseWidget(key)?.getAllStyle() ?? {};
        return page.all().find(({ style }) => style.left === `${left - borderWidth}px` && style.top === `${top - borderWidth}px`);
    };
    const element = key => findElement(key) ?? (() => { throw new Error(`${key} is not on the page`); })();
    const find = (key, type, matches = () => true) => {
        const found = page.all(type, element(key)).find(matches);
        if (!found) throw new Error(`no ${type} in ${key}: ${page.text(element(key))}`);
        return found;
    };
    /** Whether the mouse reaches an element, the nearest setting counts. */
    const isReachable = node => {
        if (node.disabled) return false;
        while (node && !node.style?.pointerEvents) node = node.parentNode;
        return node?.style.pointerEvents !== "none";
    };
    /** What a person can do with the mouse and the keyboard. */
    const operator = {
        click(node, properties) {
            if (!isReachable(node)) return;
            if (node.type === "radio") node.checked = true;
            page.click(node, properties);
        },
        /** Replace the text of an input box and press the Enter key. */
        enter(input, text) {
            if (!isReachable(input)) return;
            page.focus(input);
            if (!input.readOnly) page.type(input, text);
            page.press("Enter");
            page.leave();
        },
        choose(select, entry) {
            if (isReachable(select)) page.choose(select, entry);
        },
        /** Press and release a key while the mouse is over an element. */
        key(node, key) {
            if (!isReachable(node)) return;
            page.press(key, {}, node);
            page.send(node, "keyup", { key });
        },
    };

    await setMode(options.mode ?? operating);
    return {
        ...display, ioc, page, ipc, socket, server, agent, channels, manager: manager(), sent, dialogs, settle, setMode, load,
        get: key => manager().getBaseWidget(key),
        findElement, element, find, operator,
        text: key => page.text(element(key)),
        /** What has reached the PVs since the last call */
        writes: async () => {
            await settle();
            return ioc.writes.splice(0);
        },
    };
}

module.exports = { openLiveDisplay, widgetTdl, definitions, editing, operating };
