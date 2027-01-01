// The real Electron, but nothing of it reaches the screen: the windows stay hidden, the program has no Dock icon and
// never comes to the front, and a menu waits for the test instead of the user. Load it before any part of TDM.
require("./drawn-windows.cjs");
const electron = require("electron");
const Module = require("node:module");

const { app, dialog, Menu, systemPreferences } = electron;

class BrowserWindow extends electron.BrowserWindow {
    constructor(options) {
        super({ ...options, show: false });
        this.isShown = options.show !== false;
        this.on("show", () => console.log("[error] a window came to the screen"));
    }
    /** Would the user see this window? */
    isVisible = () => this.isShown && !this.isDestroyed();
    show = () => { this.isShown = true; };
    showInactive = this.show;
    restore = this.show;
    maximize = this.show;
    hide = () => { this.isShown = false; };
    minimize = this.hide;
    focus = () => {};
    moveTop = this.focus;
}

app.dock?.hide();
app.focus = () => {};
// these settings are stored for all programs that run with this Electron
if (systemPreferences !== undefined) systemPreferences.setUserDefault = () => {};

/** The last menu that was opened */
let menu;
Menu.prototype.popup = function () { menu = this; };

// a native dialog would wait for a user
for (const name of ["showMessageBox", "showOpenDialog", "showSaveDialog"]) {
    dialog[name] = async (...args) => { throw new Error(`${name} ${JSON.stringify(args.at(-1))}`); };
}
dialog.showErrorBox = (title, text) => { throw new Error(`${title} ${text}`); };

const replaced = new Proxy(electron, { get: (target, name) => name === "BrowserWindow" ? BrowserWindow : target[name] });
const load = Module._load;
Module._load = function (request, ...rest) {
    return request === "electron" ? replaced : load.call(this, request, ...rest);
};

module.exports = {
    app, BrowserWindow,
    /** Take the menu that was opened since the last call. */
    takeMenu() {
        const opened = menu;
        menu = undefined;
        return opened;
    },
};
