// A display in a hidden window: the real page and bundle in dist/, the real main process behind it, and a simulated IOC
// (see ioc.cjs) in place of the network. The mouse and the keyboard are real input of the browser, and what the page
// draws can be read from its picture. Only for tests that run with Electron.
const assert = require("node:assert/strict");
const { app, BrowserWindow } = require("electron");
const { once } = require("node:events");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { dist, built } = require("./main.cjs");
const { createIoc } = require("./ioc.cjs");
const { capture } = require("./capture.cjs");
const { nextFrame } = require("./next-frame.cjs");
const { removeFolder } = require("./remove-folder.cjs");
const { IpcManagerOnMainProcess } = built("mainProcess/mainProcess/IpcManagerOnMainProcess");
const { DisplayWindowAgent } = built("mainProcess/windows/DisplayWindow/DisplayWindowAgent");
const { DisplayWindowChannel } = built("mainProcess/windows/DisplayWindow/DisplayWindowChannel");
const definitions = built("common/types/type_widget_tdl");

const modifierBits = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const buttonBits = { none: 0, left: 1, right: 2, middle: 4 };

/** What the page shows, as an array of colors. Positions are CSS pixels of the window. */
class Picture {
    constructor(image, pageWidth) {
        this.image = image;
        this.data = image.toBitmap();
        // the array has the physical pixels, whatever the image says about its size
        const { width, height } = image.getSize();
        const factor = Math.sqrt(this.data.length / 4 / (width * height));
        this.width = Math.round(width * factor);
        this.height = Math.round(height * factor);
        this.scale = this.width / pageWidth;
    }

    /** @returns {[number, number, number]} red, green and blue */
    color(x, y) {
        const index = (Math.floor(y * this.scale) * this.width + Math.floor(x * this.scale)) * 4;
        return [this.data[index + 2], this.data[index + 1], this.data[index]];
    }

    /** The centers of all physical pixels in a rectangle whose color matches */
    find({ x, y, width, height }, matches) {
        const found = [];
        for (let row = Math.ceil(y * this.scale); row < Math.min(this.height, (y + height) * this.scale); row++) {
            for (let column = Math.ceil(x * this.scale); column < Math.min(this.width, (x + width) * this.scale); column++) {
                const index = (row * this.width + column) * 4;
                if (matches(this.data[index + 2], this.data[index + 1], this.data[index])) found.push([(column + 0.5) / this.scale, (row + 0.5) / this.scale]);
            }
        }
        return found;
    }

    save(fileName) {
        writeFileSync(fileName, this.image.toPNG());
    }
}

/** Runs in the page. The clipboard of the computer belongs to its user, so that the page gets one of its own. */
function useOwnClipboard() {
    let items = [];
    const readText = async () => {
        const item = items.find(({ types }) => types.includes("text/plain"));
        return item === undefined ? "" : (await item.getType("text/plain")).text();
    };
    const clipboard = {
        readText, read: async () => items, write: async newItems => { items = newItems; },
        writeText: async text => { items = [new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }) })]; },
    };
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
}

/** Runs in the page before TDM: count the messages to and from the main process. */
function countMessages() {
    window.WebSocket = class extends WebSocket {
        constructor(...options) {
            super(...options);
            window.messages = { sent: 0, received: 0 };
            this.addEventListener("message", () => { messages.received++; });
        }
        send(data) {
            messages.sent++;
            super.send(data);
        }
    };
}

class HiddenDisplay {
    static all = [];
    /** Error messages of the page. The test fails at its end if there is one, see runWithElectron(). */
    problems = [];
    /** Error messages that this test causes, they are not in the problems: a list of RegExp */
    expected = [];
    /** What the page has sent to the main process since the last load(): { event, data } */
    requests = [];
    /** The addresses for which the page wanted a new window. None is opened, it would be on the screen. */
    opened = [];
    agents = {};

    /**
     * @param pvs the PVs of the simulated IOC, see ioc.cjs. Local PVs work without it.
     * @param webPreferences more settings for the page, for example the preload script of TDM
     */
    static async open(pvs = {}, { width = 1100, height = 800, webPreferences = {} } = {}) {
        const display = new HiddenDisplay();
        HiddenDisplay.all.push(display);
        await display.start(pvs, width, height, webPreferences);
        return display;
    }

    async start(pvs, width, height, webPreferences) {
        const id = "1-7";
        const ioc = this.ioc = createIoc(pvs);
        const windows = {
            getAgent: id => this.agents[id], getAgents: () => this.agents, removeAgent: id => delete this.agents[id],
            getMainProcess: () => ioc.main, getMainWindowAgent: () => undefined, setDockMenu() {},
        };
        Object.assign(ioc.main, {
            getWindowAgentsManager: () => windows, getMainProcessMode: () => "desktop", getIpcManager: () => this.ipc,
            getCaSnooperServer: () => undefined, getCaswServer: () => undefined, getWsPvServer: () => ({ closeConnections() {} }), quit() {},
        });
        this.ipc = new IpcManagerOnMainProcess(ioc.main, 0);
        await once(this.ipc.getWsServer(), "listening");
        this.ipc.getWsServer().prependListener("connection", socket => {
            const connection = this.connection = { socket, sent: 0, received: 0 };
            const { send } = socket;
            socket.send = (...options) => {
                connection.sent++;
                return send.apply(socket, options);
            };
            socket.on("message", () => { connection.received++; });
        });
        const agent = this.agent = this.agents[id] = new DisplayWindowAgent(windows, {
            tdl: { Canvas: structuredClone(definitions.defaultCanvasTdl) }, tdlFileName: "test.tdl", mode: "operating", editable: true, hide: true, macros: [],
        }, id);
        const connected = new Promise(resolve => agent.getDisplayWindowLifeCycleManager().setWebsocketIpcConnectedResolve(resolve));
        // only channel requests reach the main process, so no widget can start a program or read a file
        this.allowed = new Set(["websocket-ipc-connected-on-display-window"]);
        DisplayWindowChannel.register(event => this.allowed.add(event));
        const dispatch = this.ipc.handleMessage;
        this.ipc.handleMessage = (socket, message) => {
            this.requests.push({ event: message.eventName, data: message.data[0] });
            if (this.allowed.has(message.eventName)) dispatch(socket, message);
        };

        this.window = new BrowserWindow({ show: false, width, height, useContentSize: true, webPreferences: { backgroundThrottling: false, contextIsolation: true, ...webPreferences } });
        this.page = this.window.webContents;
        this.page.setWindowOpenHandler(({ url }) => {
            this.opened.push(url);
            return { action: "deny" };
        });
        this.page.on("console-message", ({ message, level }) => {
            const isError = level === "error" || message.includes("[error]");
            if (isError && !this.expected.some(text => text.test(message))) this.problems.push(message);
        });
        this.page.on("render-process-gone", (_, { reason }) => this.problems.push(`the page is gone, ${reason}`));
        // the commands need a page that exists
        await this.window.loadURL("about:blank");
        this.page.debugger.attach("1.3");
        await this.devtools("Page.enable");
        await this.devtools("Page.addScriptToEvaluateOnNewDocument", { source: `(${countMessages})()` });
        await this.window.loadFile(join(dist, "mainProcess/windows/DisplayWindow/DisplayWindow.html"), {
            query: { displayWindowId: id, ipcServerPort: String(this.ipc.getPort()) },
        });
        await connected;
        // from now on a page that connects again is a reconnection, as in createBrowserWindow()
        agent.getDisplayWindowLifeCycleManager().setWebsocketIpcConnectedResolve(undefined);
        // a hidden window gets no focus events
        await this.devtools("Emulation.setFocusEmulationEnabled", { enabled: true });
        await this.devtools("Performance.enable");
        await this.run(useOwnClipboard);
    }

    /** Send a command of the Chrome DevTools Protocol. */
    devtools(method, parameters = {}) {
        return this.page.debugger.sendCommand(method, parameters);
    }

    /** Run code in the page. A function gets the arguments as JSON. */
    run(code, ...args) {
        return this.page.executeJavaScript(typeof code === "function" ? `(${code})(...${JSON.stringify(args)})` : code);
    }

    async until(description, isReady, timeout = 8000) {
        for (const start = performance.now(); performance.now() - start < timeout; await delay(2)) {
            const result = await isReady();
            if (result) return result;
        }
        throw new Error(`timed out waiting for ${description}\n${this.problems.join("\n")}`);
    }

    // ------------------------- display -------------------------

    /**
     * Show a display with these widgets.
     *
     * @param widgets made with widget(), or a complete tdl with its Canvas
     * @param utilityType the display is a utility window, for example "FileConverter". It gets its widget in the page.
     */
    async load(widgets, { mode = "operating", macros = [], canvas = {}, fileName = "test.tdl", utilityType, utilityOptions = {} } = {}) {
        const tdl = Array.isArray(widgets) ? { Canvas: structuredClone(definitions.defaultCanvasTdl), ...Object.fromEntries(widgets.map(widget => [widget.widgetKey, widget])) } : widgets;
        Object.assign(tdl.Canvas.style, canvas);
        if (utilityType !== undefined) tdl.Canvas.isUtilityWindow = true;
        this.requests.length = 0;
        this.agent.sendFromMainProcess("new-tdl", {
            newTdl: tdl, tdlFileName: fileName, initialModeStr: mode, editable: true, externalMacros: macros,
            ...(utilityType === undefined ? {} : { utilityType, utilityOptions }),
        });
        await this.until("the display", () => this.requests.some(({ event }) => event === "new-tdl-rendered"));
        await this.settle();
    }

    /** Wait until the messages that were sent before have arrived, in both directions. A lost connection ends this, too. */
    async exchangeMessages() {
        const { connection } = this, isOpen = () => connection.socket.readyState === 1;
        const start = performance.now(), isLate = () => performance.now() - start > 8000;
        const { sent } = connection;
        while (isOpen() && !isLate() && await this.run("messages.received") < sent) await delay(1);
        const sentByPage = await this.run("messages.sent");
        while (isOpen() && !isLate() && connection.received < sentByPage) await delay(1);
    }

    /** Send the waiting PV values to the page, and wait until the page has drawn them and the main process has its answers. */
    async settle(times = 3) {
        for (let i = 0; i < times; i++) {
            await delay(5);
            this.agent.getDisplayWindowChannelsManager().flushNewChannelData();
            await this.exchangeMessages();
            await nextFrame(this.page);
        }
        await this.exchangeMessages();
    }

    /** A command of the context menu, for example "edit-display", "execute-display" or "undo" */
    async command(command, subcommand) {
        this.agent.sendFromMainProcess("context-menu-command", { command, ...(subcommand === undefined ? {} : { subcommand }) });
        await this.settle();
    }

    edit = () => this.command("edit-display");
    operate = () => this.command("execute-display");

    /** The display as it would be saved now */
    async tdl() {
        const count = this.requests.length;
        this.agent.sendFromMainProcess("context-menu-command", { command: "duplicate-display" });
        const { data } = await this.until("the contents of the display", () => this.requests.slice(count).find(({ event }) => event === "duplicate-display"));
        return data.options.tdl;
    }

    // ------------------------- mouse and keyboard -------------------------

    async sendMouse(type, x, y, { button = "none", buttons = 0, count = 0, modifiers = [], deltaX = 0, deltaY = 0 } = {}) {
        this.position = [x, y];
        await this.devtools("Input.dispatchMouseEvent", {
            type, x, y, button, buttons, clickCount: count, deltaX, deltaY, modifiers: modifiers.reduce((bits, name) => bits | modifierBits[name], 0),
        });
    }

    move = (x, y, options) => this.sendMouse("mouseMoved", x, y, options);

    press = (x, y, { button = "left", count = 1, ...options } = {}) =>
        this.sendMouse("mousePressed", x, y, { button, buttons: buttonBits[button], count, ...options });

    release = (x, y, { button = "left", count = 1, ...options } = {}) => this.sendMouse("mouseReleased", x, y, { button, count, ...options });

    async click(x, y, options) {
        await this.move(x, y);
        await this.press(x, y, options);
        await this.release(x, y, options);
        await this.settle(1);
    }

    async doubleClick(x, y, options) {
        await this.click(x, y, options);
        await this.click(x, y, { ...options, count: 2 });
    }

    /** Press at the first point, move over the others in small steps, and release at the last one. */
    async drag(points, { steps = 8, button = "left", modifiers = [], beforeRelease } = {}) {
        const [[x, y], ...others] = points;
        await this.move(x, y);
        await this.press(x, y, { button, modifiers });
        let from = points[0];
        for (const to of others) {
            for (let i = 1; i <= steps; i++) {
                await this.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps, { button, buttons: buttonBits[button], modifiers });
            }
            from = to;
        }
        await beforeRelease?.();
        await this.release(...from, { button, modifiers });
        await this.settle(1);
    }

    wheel = (x, y, deltaY, options) => this.sendMouse("mouseWheel", x, y, { deltaY, ...options });

    /** Press and release a key, for example "ArrowUp", "Enter" or "a" */
    async key(key, { modifiers = [], times = 1 } = {}) {
        const codes = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, PageUp: 33, PageDown: 34, Home: 36, End: 35, " ": 32 };
        const text = key === "Enter" ? "\r" : key.length === 1 && !modifiers.some(name => name !== "shift") ? key : undefined;
        const event = {
            key, code: key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key === " " ? "Space" : key,
            windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0), modifiers: modifiers.reduce((bits, name) => bits | modifierBits[name], 0),
        };
        for (let i = 0; i < times; i++) await this.devtools("Input.dispatchKeyEvent", { type: text === undefined ? "rawKeyDown" : "keyDown", ...event, text });
        await this.devtools("Input.dispatchKeyEvent", { type: "keyUp", ...event });
        await this.settle(1);
    }

    /** Type a text in the element that has the focus. */
    async type(text) {
        await this.devtools("Input.insertText", { text });
        await this.settle(1);
    }

    // ------------------------- what the page shows -------------------------

    /** @returns {Promise<Picture>} */
    async picture() {
        const image = await capture(this.page);
        return new Picture(image, await this.run("innerWidth"));
    }

    /**
     * The numbers that a picture has for these CSS colors: [red, green, blue] for each. They depend on the color
     * profile of the screen.
     */
    async shownColors(colors) {
        await this.run(colors => colors.forEach((color, index) => {
            const element = document.body.appendChild(document.createElement("div"));
            element.className = "shown-color";
            element.style = `position: fixed; z-index: 2147483647; left: ${20 * index}px; top: 0; width: 20px; height: 20px; background: linear-gradient(${color}, ${color}), white`;
        }), [...colors, "black"]);
        const picture = await this.until("the colors", async () => {
            await this.settle(1);
            const picture = await this.picture();
            // while something scrolls, a picture can be older than the page
            return Math.max(...picture.color(20 * colors.length + 10, 10)) < 30 && picture;
        });
        await this.run(() => document.querySelectorAll(".shown-color").forEach(element => element.remove()));
        await this.settle();
        return colors.map((_, index) => picture.color(20 * index + 10, 10));
    }

    /** The places of all elements that match a CSS selector, with their text */
    find(selector) {
        return this.run(selector => [...document.querySelectorAll(selector)].map(element => {
            const { left, top, width, height } = element.getBoundingClientRect();
            return { x: left, y: top, width, height, text: element.innerText ?? element.textContent, value: element.value };
        }), selector);
    }

    text = () => this.run("document.body.innerText");
    cursor = (x, y) => this.run((x, y) => getComputedStyle(document.elementFromPoint(x, y)).cursor, x, y);

    // ------------------------- memory and processor time -------------------------

    /** What the page still holds after a garbage collection: bytes, and the numbers of DOM nodes and event listeners */
    async memory() {
        await this.settle();
        for (let i = 0; i < 3; i++) await this.devtools("HeapProfiler.collectGarbage");
        const { usedSize } = await this.devtools("Runtime.getHeapUsage");
        const { nodes, jsEventListeners } = await this.devtools("Memory.getDOMCounters");
        return { heap: usedSize, nodes, listeners: jsEventListeners };
    }

    /** Seconds that were spent since the page was opened: in total, in scripts, for styles and for the layout, and its process */
    async times() {
        const { metrics } = await this.devtools("Performance.getMetrics");
        const get = name => metrics.find(metric => metric.name === name).value;
        const processId = this.page.getOSProcessId();
        const usage = type => app.getAppMetrics().filter(({ pid, type: other }) => type === undefined ? pid === processId : other === type)
            .reduce((sum, { cpu }) => sum + (cpu.cumulativeCPUUsage ?? 0), 0);
        return {
            task: get("TaskDuration"), script: get("ScriptDuration"), style: get("RecalcStyleDuration"), layout: get("LayoutDuration"),
            renderer: usage(), gpu: usage("GPU"), main: usage("Browser"),
        };
    }

    close() {
        this.agent.getDisplayWindowLifeCycleManager().handleWindowClosed();
        this.window.destroy();
        for (const socket of this.ipc.getWsServer().clients) socket.terminate();
        this.ipc.getWsServer().close();
    }
}

/**
 * The definition of a widget.
 *
 * @param type for example "TextUpdate"
 * @param fields place [x, y, width, height], pvs, style, text, and any other field
 */
function widget(type, widgetKey, { place, pvs, style, text, ...fields } = {}) {
    const defaults = Object.values(definitions).find(value => value?.type === type && value.style !== undefined);
    if (defaults === undefined) throw new Error("no widget " + type);
    const tdl = { ...structuredClone(defaults), widgetKey, key: widgetKey, ...fields };
    if (place !== undefined) Object.assign(tdl.style, { left: place[0], top: place[1], width: place[2], height: place[3] });
    if (pvs !== undefined) tdl.channelNames = pvs;
    Object.assign(tdl.style, style);
    Object.assign(tdl.text, text);
    return tdl;
}

/** Run a test that needs Electron, and end the program with the result. An error in one of its pages is a failure, too. */
function runWithElectron(name, test) {
    const userData = mkdtempSync(join(tmpdir(), "tdm-"));
    app.setPath("userData", userData);
    app.dock?.hide();
    app.on("window-all-closed", () => {});
    app.on("quit", () => removeFolder(userData));
    app.whenReady().then(test).then(() => {
        assert.deepEqual(HiddenDisplay.all.flatMap(({ problems }) => problems), [], "errors of the page");
    }).then(async () => {
        console.log(`${name} passed`);
        // Electron can crash when the program ends less than about 0.1 s after a picture was taken
        await delay(200);
        app.exit(0);
    }, error => {
        console.error(error);
        app.exit(1);
    });
}

module.exports = { HiddenDisplay, Picture, widget, runWithElectron, definitions, delay };
