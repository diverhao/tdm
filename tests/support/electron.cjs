// A small stand-in for the electron module, so that the window classes of the
// main process run in plain Node. Windows close like the real ones: "close" can
// be prevented, a hanging page never finishes closing, destroy() always works.
const { EventEmitter } = require("node:events");
const { mkdtempSync } = require("node:fs");
const Module = require("node:module");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { removeFolder } = require("./remove-folder.cjs");

// TDM stores the folder of the last file dialog there
const userData = mkdtempSync(join(tmpdir(), "tdm-user-data-"));
process.on("exit", () => removeFolder(userData));

const image = {
    getSize: () => ({ width: 80, height: 60 }), crop: () => image, resize: () => image,
    toPNG: () => Buffer.from("png"), isEmpty: () => false,
};

class WebContents extends EventEmitter {
    crashed = false;
    hanging = false;
    constructor(window) {
        super();
        this.window = window;
    }
    isCrashed = () => this.crashed;
    isDestroyed = () => this.window.destroyed;
    getOSProcessId = () => 100000 + this.window.id;
    // the one of the web contents itself leaks a listener when the window closes too early, TDM must not use it
    mainFrame = { executeJavaScript: () => this.hanging ? new Promise(() => {}) : Promise.resolve(true) };
    capturePage = async () => image;
    close = () => { if (!this.hanging) this.window.destroy(); };
    setWindowOpenHandler() {}
    setZoomFactor() {}
    getZoomFactor() { return 1; }
}

class BrowserWindow extends EventEmitter {
    static windows = [];
    static getAllWindows = () => BrowserWindow.windows.filter(window => !window.destroyed);
    /** Called when a window loads a page. The test connects a page here, or throws like a failed load. */
    static load = async () => {};

    destroyed = false;
    focused = 0;
    constructor(options) {
        super();
        this.options = options;
        this.visible = options.show !== false;
        this.title = options.title;
        this.id = BrowserWindow.windows.push(this);
        this.webContents = new WebContents(this);
    }
    loadURL = url => BrowserWindow.load(this, url);
    show() { this.visible = true; }
    isVisible() { return this.visible && !this.destroyed; }
    isMinimized() { return false; }
    restore() {}
    focus() { this.focused++; }
    setMenu() {}
    setTitle(title) { this.title = title; }
    getTitle() { return this.title; }
    getBounds() { return { x: 0, y: 0, width: 800, height: 500 }; }
    isDestroyed() { return this.destroyed; }
    close() {
        if (this.destroyed) throw new TypeError("Object has been destroyed");
        let prevented = false;
        this.emit("close", { preventDefault: () => { prevented = true; } });
        if (!prevented && !this.webContents.hanging) this.destroy();
    }
    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        this.emit("closed");
    }
    /** The renderer process dies. */
    crash() {
        this.webContents.crashed = true;
        this.webContents.emit("render-process-gone", {}, { reason: "crashed", exitCode: 5 });
    }
}

const app = Object.assign(new EventEmitter(), {
    // the servers of the main process are listening by then
    whenReady: () => new Promise(resolve => setTimeout(resolve, 10)),
    getVersion: () => "0.0.0",
    getAppPath: () => process.cwd(),
    getPath: name => name === "userData" ? userData : process.cwd(),
    commandLine: { appendSwitch() {} },
    dock: { setMenu(menu) { app.dockMenu = menu; } },
    dockMenu: undefined,
    focusCount: 0,
    focus() { app.focusCount++; },
    isHidden: () => false,
    exitCodes: [],
    exit(code) { app.exitCodes.push(code); },
    quit() {},
    requestSingleInstanceLock: () => true,
});

class MenuItem {
    constructor(options) { Object.assign(this, options); }
}

class Menu {
    static buildFromTemplate(template) {
        const menu = new Menu();
        menu.items = template;
        return menu;
    }
    static setApplicationMenu() {}
    items = [];
    append(item) { this.items.push(item); }
    popup() {}
}

const dialog = {
    questions: [],
    /** The answer of the user to the native message box, a number or a promise. */
    answer: 1,
    async showMessageBox(window, options) {
        dialog.questions.push({ window, options });
        return { response: await dialog.answer };
    },
    showSaveDialogSync: () => undefined,
    async showSaveDialog() { return { canceled: true, filePath: "" }; },
    showOpenDialogSync: () => undefined,
    async showOpenDialog() { return { canceled: true, filePaths: [] }; },
    showErrorBox() {},
};

/** The listeners for the requests of the pages by event. The real one also keeps only the last listener of an event. */
const requestListeners = {};
const webRequest = Object.fromEntries(["onHeadersReceived", "onBeforeRedirect", "onCompleted", "onErrorOccurred"]
    .map(event => [event, (filter, listener) => { requestListeners[event] = listener; }]));

class ClipboardItem {
    constructor(items) { this.items = items; }
}

const electron = {
    app, BrowserWindow, ClipboardItem, Menu, MenuItem, dialog, requestListeners,
    session: { defaultSession: { webRequest } },
    BrowserView: class {},
    clipboard: {}, desktopCapturer: {}, nativeImage: {},
    systemPreferences: { setUserDefault() {} },
    screen: { getDisplayMatching: () => ({ scaleFactor: 1 }), getPrimaryDisplay: () => ({ scaleFactor: 1 }) },
};

const load = Module._load;
Module._load = function (request, ...rest) {
    return request === "electron" ? electron : load.call(this, request, ...rest);
};

module.exports = electron;
