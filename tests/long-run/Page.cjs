// One page of TDM, seen and used from another program through the DevTools protocol of Chromium.
const WebSocket = require("ws");

const modifierBits = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const codes = { Enter: 13, Escape: 27, Backspace: 8, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };

/** Runs in the page: the text of each Text Update by its place, "left,top". */
function readTexts() {
    const texts = {};
    for (const element of document.querySelectorAll('#root div[style*="inline-flex"]')) {
        const { left, top } = element.style;
        if (left.endsWith("px") && top.endsWith("px")) texts[`${parseFloat(left)},${parseFloat(top)}`] ??= element.textContent;
    }
    return texts;
}

class Page {
    _waiting = new Map();
    _number = 0;
    isClosed = false;

    /** @param url webSocketDebuggerUrl of the page */
    static async connect(url) {
        const page = new Page();
        const socket = page._socket = new WebSocket(url, { perMessageDeflate: false, maxPayload: 1 << 30, handshakeTimeout: 10000 });
        socket.on("message", text => {
            const { id, result, error } = JSON.parse(text);
            const request = page._waiting.get(id);
            page._waiting.delete(id);
            if (error) request?.reject(new Error(error.message));
            else request?.resolve(result);
        });
        socket.on("close", () => {
            page.isClosed = true;
            for (const { reject } of page._waiting.values()) reject(new Error("the page is closed"));
            page._waiting.clear();
        });
        await new Promise((resolve, reject) => socket.once("open", resolve).once("error", reject));
        socket.on("error", () => {});
        return page;
    }

    /** A command of the protocol. A page that does not answer is an error, too. */
    send(method, params = {}, limit = 30000) {
        if (this.isClosed) return Promise.reject(new Error("the page is closed"));
        const id = ++this._number;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this._waiting.delete(id);
                reject(new Error(`the page does not answer to ${method}`));
            }, limit);
            const settle = done => value => {
                clearTimeout(timer);
                done(value);
            };
            this._waiting.set(id, { resolve: settle(resolve), reject: settle(reject) });
            this._socket.send(JSON.stringify({ id, method, params }));
        });
    }

    /** Run a function in the page, with arguments that JSON can hold. */
    async run(code, ...args) {
        const { result, exceptionDetails } = await this.send("Runtime.evaluate", {
            expression: `(${code})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true,
        });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
    }

    texts = () => this.run(readTexts);

    /** Does the page show a picture of the camera? It has no size before the first one has arrived. */
    hasVideo = () => this.run(() => document.querySelector('#root img[alt="Video camera"]')?.naturalWidth > 0);

    /** Mark the widgets that are there now, see isRenewed() */
    mark = () => this.run(() => { for (const element of document.querySelectorAll('#root div[style*="inline-flex"]')) element.isMarked = true; });

    /** Does the page show a new display since mark()? */
    isRenewed = () => this.run(() => {
        const elements = [...document.querySelectorAll('#root div[style*="inline-flex"]')];
        return elements.length > 0 && !elements.some(({ isMarked }) => isMarked);
    });

    /** Milliseconds until the page has drawn its next picture and has nothing else to do */
    frameTime = () => this.run(() => new Promise(resolve => {
        const start = performance.now();
        requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - start)));
    }));

    /** What the page holds after a garbage collection */
    async memory() {
        for (let i = 0; i < 2; i++) await this.send("HeapProfiler.collectGarbage", {}, 60000);
        const { usedSize, embedderHeapUsedSize = 0, backingStorageSize = 0 } = await this.send("Runtime.getHeapUsage");
        const { nodes, jsEventListeners } = await this.send("Memory.getDOMCounters");
        return { heap: usedSize, blink: embedderHeapUsedSize, buffers: backingStorageSize, nodes, listeners: jsEventListeners };
    }

    // ------------------------- mouse and keyboard -------------------------

    _mouse(type, x, y, { buttons = 0, count = 1 } = {}) {
        return this.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && buttons === 0 ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : count });
    }

    /** Hidden windows get no focus from the system. */
    focus = () => this.send("Emulation.setFocusEmulationEnabled", { enabled: true });

    async click(x, y, { count = 1 } = {}) {
        await this._mouse("mouseMoved", x, y);
        for (let i = 1; i <= count; i++) {
            await this._mouse("mousePressed", x, y, { buttons: 1, count: i });
            await this._mouse("mouseReleased", x, y, { count: i });
        }
    }

    async key(key, { modifiers = [] } = {}) {
        const text = key === "Enter" ? "\r" : undefined;
        const event = {
            key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: codes[key] ?? key.toUpperCase().charCodeAt(0),
            modifiers: modifiers.reduce((bits, name) => bits | modifierBits[name], 0),
        };
        await this.send("Input.dispatchKeyEvent", { type: text === undefined ? "rawKeyDown" : "keyDown", ...event, text });
        await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    }

    type = text => this.send("Input.insertText", { text });

    close() {
        this._socket.close();
    }
}

module.exports = { Page };
