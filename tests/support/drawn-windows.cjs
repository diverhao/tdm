// Windows draws a hidden window only about once per second. So there the windows of a test are on the screen, but nobody
// sees them: they are transparent and not in the taskbar.
//
// The browser also makes no window larger than the screen, which has only 1024 x 768 pixels when the tests are started over
// SSH. But a window without a frame can get each size afterwards. Load this before anything else that uses Electron.
const Module = require("node:module");

const RESIZE = "resize the window of the test to ";

if (process.platform === "win32") {
    const electron = require("electron");
    // Without a graphics card the background of the start page, which moves, takes a whole processor for each TDM.
    electron.app.commandLine.appendSwitch("force-prefers-reduced-motion");

    class BrowserWindow extends electron.BrowserWindow {
        constructor(options = {}) {
            super({ ...options, show: false, frame: false, thickFrame: false, opacity: 0, skipTaskbar: true });
            super.showInactive();
            const { width = 800, height = 600 } = options;
            this.setContentSize(width, height);
            // a display makes its window as large as it is itself
            this.webContents.on("dom-ready", () => {
                this.webContents.executeJavaScript(`window.resizeTo = (width, height) => console.debug(${JSON.stringify(RESIZE)} + width + " " + height); 0`).catch(() => {});
            });
            this.webContents.on("console-message", ({ message }) => {
                if (message.startsWith(RESIZE)) this.setContentSize(...message.slice(RESIZE.length).split(" ").map(Number));
            });
        }
    }

    const replaced = new Proxy(electron, { get: (target, name) => name === "BrowserWindow" ? BrowserWindow : target[name] });
    const load = Module._load;
    Module._load = function (request, ...rest) {
        return request === "electron" ? replaced : load.call(this, request, ...rest);
    };
}
