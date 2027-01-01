// Run with Electron against the production HTML and webpack bundle, like windows.cjs. A stand-in of the main
// process sends the frames of a camera, and the test looks at the pixels that the Image widget draws.
const assert = require("node:assert/strict");
const { app, BrowserWindow } = require("electron");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { WebSocketServer } = require("ws");
const { capture } = require("../support/capture.cjs");
const { dist, built } = require("../support/main.cjs");
const { defaultCanvasTdl, defaultImageTdl } = built("common/types/type_widget_tdl");
const { verifyIpcMainProcToDispWinEvent } = built("common/types/IpcEventArgType");

const userData = mkdtempSync(join(tmpdir(), "tdm-image-"));
app.setPath("userData", userData);
app.commandLine.appendSwitch("enable-unsafe-swiftshader"); // WebGL on a computer without a GPU
app.dock?.hide();
app.on("window-all-closed", () => {});

const channelName = "pva://CAM";

function display() {
    const Canvas = structuredClone(defaultCanvasTdl);
    Object.assign(Canvas.style, { width: 800, height: 700 });
    const image = structuredClone(defaultImageTdl);
    image.widgetKey = image.key = "Image_1";
    // the picture area is 500 x 500 screen pixels for 100 x 100 image pixels, its top left corner is at (66, 0)
    Object.assign(image.style, { left: 0, top: 0, width: 616, height: 596 });
    Object.assign(image.text, { colorMap: "gray", xMin: 0, xMax: 100, yMin: 0, yMax: 100 });
    image.channelNames = [channelName];
    return { Canvas, Image_1: image };
}

/** A 16-bit mono image. value(x, y) counts the rows from the top. */
const frame = (width, height, value) => ({
    dimension: [width, height].map(size => ({ size, offset: 0, fullSize: size, binning: 1, reverse: false })),
    attribute: [],
    value: { index: 6, value: Array.from({ length: width * height }, (_, i) => value(i % width, Math.floor(i / width))) },
});

async function run() {
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await once(server, "listening");
    const errors = [], received = [];
    let hasWebGl = true;
    let socket;
    const send = (eventName, data) => {
        verifyIpcMainProcToDispWinEvent(eventName, data);
        socket.send(JSON.stringify({ processId: "0", windowId: "1-7", eventName, data }));
    };
    server.on("connection", client => {
        socket = client;
        client.on("message", text => {
            const { eventName, data: [data] } = JSON.parse(text);
            received.push(eventName);
            if (eventName === "pva-get-meta") {
                send("pva-get-meta-result", {
                    channelName, ioId: data.ioId, pvaType: { name: "epics:nt/NTNDArray:1.0", fields: {} }, accessRight: 1, serverAddr: "127.0.0.1",
                });
            }
        });
    });
    const win = new BrowserWindow({
        show: false, width: 850, height: 750,
        webPreferences: { backgroundThrottling: false, nodeIntegration: false, contextIsolation: true },
    });
    const page = win.webContents;
    page.on("console-message", ({ message, level }) => {
        if (!hasWebGl && message.includes("WebGL")) return;
        if (level === "error" || message.includes("[error]") || message.includes("WebGL contexts")) errors.push(new Error(message));
    });
    const until = async (description, ready) => {
        const start = Date.now();
        while (Date.now() - start < 8000) {
            if (errors.length) throw errors[0];
            if (await ready()) return;
            await delay(10);
        }
        assert.fail("Timed out waiting for " + description);
    };
    const load = async (text = {}) => {
        const count = event => received.filter(name => name === event).length;
        const rendered = count("new-tdl-rendered"), monitored = count("pva-monitor");
        const newTdl = display();
        Object.assign(newTdl.Image_1.text, text);
        send("new-tdl", {
            newTdl, tdlFileName: "/displays/camera.tdl", initialModeStr: "operating", editable: true, externalMacros: [],
        });
        await until("the camera channel", () => count("new-tdl-rendered") > rendered && count("pva-monitor") > monitored);
    };
    const show = image => send("new-channel-data", { newDbrData: { [channelName]: [image] } });
    /** Brightness at image coordinates, Y counts from the top. */
    const level = async (x, y) => (await capture(page, { x: 66 + x * 5, y: y * 5, width: 1, height: 1 })).toBitmap()[0];
    const isAt = async (x, y, expected) => Math.abs(await level(x, y) - expected) < 4;

    try {
        await win.loadFile(join(dist, "mainProcess/windows/DisplayWindow/DisplayWindow.html"), {
            query: { displayWindowId: "1-7", ipcServerPort: String(server.address().port) },
        });
        await until("the page", () => received.includes("websocket-ipc-connected-on-display-window"));
        await load();

        // the first row is at the top
        show(frame(80, 40, (x, y) => y < 20 ? 0 : 4000));
        await until("the first image", async () => await isAt(40, 10, 0) && await isAt(40, 30, 255) && await isAt(40, 70, 255) && await isAt(90, 50, 255));
        show(frame(40, 90, x => x < 20 ? 0 : x < 30 ? 1000 : 4000));
        await until("an image with another size", async () => await isAt(10, 80, 0) && await isAt(25, 80, 64) && await isAt(10, 5, 0) && await isAt(60, 20, 255));
        show(frame(640, 480, x => x < 50 ? 0 : 4000));
        await until("a large image", async () => await isAt(20, 50, 0) && await isAt(80, 50, 255));
        assert.equal(await page.executeJavaScript("document.querySelectorAll('canvas').length"), 1);

        // zoom out around the left end, the page must not scroll
        const prevented = await page.executeJavaScript(`!document.querySelector("canvas").dispatchEvent(
            new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -1, clientX: 66, clientY: 250 }))`);
        assert.equal(prevented, true);
        await until("the zoom", async () => await isAt(52, 50, 0) && await isAt(60, 50, 255));

        // The image can be wider than a texture. Read both sides of the join, also after a new frame.
        const limit = await page.executeJavaScript(`(() => {
            const gl = document.querySelector("canvas").getContext("webgl2");
            return gl.getParameter(gl.MAX_TEXTURE_SIZE);
        })()`);
        await load({ axisMode: "pv", autoZ: false, zMin: 0, zMax: 255 });
        for (const [left, right] of [[64, 192], [192, 64]]) {
            show(frame(2 * limit, 2, x => x < limit ? left : right));
            await until("both halves of a wide frame", async () => await isAt(49, 50, left) && await isAt(51, 50, right));
        }

        // more displays than the browser allows WebGL contexts
        await page.executeJavaScript("window.otherContext = document.createElement('canvas').getContext('webgl2'); 0");
        for (let i = 0; i < 18; i++) {
            await load();
            show(frame(100, 100, x => x < 50 ? i : 4000));
            await until("the image after a reload", () => isAt(25, 50, 0));
        }
        assert.equal(await page.executeJavaScript("window.otherContext.isContextLost()"), false);

        // the graphics driver is restarted, and the camera does not send another image
        await page.executeJavaScript("window.driver = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); driver.loseContext()");
        await until("the loss of the picture", () => isAt(25, 50, 255));
        await page.executeJavaScript("driver.restoreContext()");
        await until("the picture again", () => isAt(25, 50, 0));

        // a display is opened while the browser has no WebGL, as in the seconds after a crash of the graphics process
        hasWebGl = false;
        await page.executeJavaScript(`window.getContext = HTMLCanvasElement.prototype.getContext;
            window.numRefused = 0;
            HTMLCanvasElement.prototype.getContext = function (type, ...options) {
                if (!type.startsWith("webgl")) return getContext.call(this, type, ...options);
                numRefused++;
                return null;
            }; 0`);
        await load();
        show(frame(100, 100, x => x < 50 ? 0 : 4000));
        await until("a second attempt", () => page.executeJavaScript("numRefused > 1"));
        assert.equal(await page.executeJavaScript("document.body.innerText.includes('internal error')"), false);
        await page.executeJavaScript("HTMLCanvasElement.prototype.getContext = getContext; 0");
        await until("the picture as soon as there is WebGL", async () => await isAt(25, 50, 0) && await isAt(75, 50, 255));
        hasWebGl = true;

        assert.deepEqual(errors, []);
        console.log("Image passed: orientation, new sizes, large images, zoom, release, restart and late start of the WebGL contexts.");
    } catch (error) {
        console.error("Received", received.slice(-20));
        throw error;
    } finally {
        win.destroy();
        for (const client of server.clients) client.terminate();
        server.close();
    }
}

app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
});
app.on("quit", () => rmSync(userData, { recursive: true, force: true }));
