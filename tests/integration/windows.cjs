// Run with Electron against the production HTML and webpack bundle, like renderer.cjs. The page is connected
// to a small stand-in of the main process that records the messages and sends the events of the menus.
const assert = require("node:assert/strict");
const { app, BrowserWindow } = require("electron");
const { once } = require("node:events");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { WebSocketServer } = require("ws");
const { dist, built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { defaultCanvasTdl, defaultLabelTdl } = built("common/types/type_widget_tdl");
const { verifyIpcMainProcToDispWinEvent, verifyIpcDispWinToMainProcEvent } = built("common/types/IpcEventArgType");

const userData = mkdtempSync(join(tmpdir(), "tdm-windows-"));
app.setPath("userData", userData);
app.dock?.hide();
app.on("window-all-closed", () => {});

function display(windowName, isUtilityWindow) {
    const label = structuredClone(defaultLabelTdl);
    label.widgetKey = label.key = "Label_1";
    return { Canvas: { ...structuredClone(defaultCanvasTdl), windowName, isUtilityWindow }, ...(isUtilityWindow ? {} : { Label_1: label }) };
}

async function run() {
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await once(server, "listening");
    const errors = [];
    let received = [];
    let socket;
    server.on("connection", client => {
        socket = client;
        client.on("message", text => {
            const { eventName, data: [data] } = JSON.parse(text);
            try {
                verifyIpcDispWinToMainProcEvent(eventName, data);
                received.push({ event: eventName, data });
            } catch (error) {
                errors.push(error);
            }
        });
    });
    const win = new BrowserWindow({
        show: false, width: 850, height: 650,
        webPreferences: { backgroundThrottling: false, nodeIntegration: false, contextIsolation: true },
    });
    const page = win.webContents;
    page.on("console-message", ({ message, level }) => {
        // the plot of a tool is drawn once before its size is known
        const isPlotSize = message.includes("<svg> attribute");
        if (!isPlotSize && (level === "error" || message.includes("[error]"))) errors.push(new Error(message));
    });

    const all = event => received.filter(message => message.event === event).map(message => message.data);
    const until = async (description, ready) => {
        const start = Date.now();
        while (Date.now() - start < 8000) {
            if (errors.length) throw errors[0];
            const result = await ready();
            if (result) return result;
            await delay(10);
        }
        assert.fail("Timed out waiting for " + description);
    };
    const answer = event => until(event, () => all(event).at(-1));
    const send = (eventName, data) => {
        verifyIpcMainProcToDispWinEvent(eventName, data);
        received = [];
        socket.send(JSON.stringify({ processId: "0", windowId: "1-7", eventName, data }));
    };
    const load = async (initialModeStr, utilityType, utilityOptions = {}, windowName = "Pump") => {
        send("new-tdl", {
            newTdl: display(windowName, utilityType !== undefined), tdlFileName: "/displays/pump.tdl", initialModeStr, editable: true, externalMacros: [],
            utilityType, utilityOptions,
        });
        await answer("new-tdl-rendered");
    };
    const command = name => send("context-menu-command", { command: name });
    const title = () => all("set-window-title").at(-1)?.modified;
    const prompt = () => page.executeJavaScript("document.getElementById('element-prompt')?.innerText ?? ''");
    const askToClose = async () => {
        send("window-will-be-closed", {});
        await until("the question about the changes", async () => (await prompt()).includes("Save changes to this display"));
    };

    try {
        await win.loadFile(join(dist, "mainProcess/windows/DisplayWindow/DisplayWindow.html"), {
            query: { displayWindowId: "1-7", ipcServerPort: String(server.address().port) },
        });
        await answer("websocket-ipc-connected-on-display-window");

        await load("editing");
        command("select-all-widgets");
        command("delete-widgets");
        await until("the modified mark", () => title() === " [Modified]");

        await askToClose();
        await page.executeJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
        assert.equal((await answer("window-will-be-closed-user-select")).select, "cancel");
        assert.equal(await prompt(), "");

        await askToClose();
        await page.executeJavaScript(`[...document.querySelectorAll("#element-prompt div")].findLast(x => x.innerText === "Save").click()`);
        const saved = await answer("window-will-be-closed-user-select");
        assert.equal(saved.select, "save");
        assert.deepEqual(Object.keys(JSON.parse(saved.fileContent)), ["Canvas"]);
        await delay(50);
        assert.equal(all("window-will-be-closed-user-select").length, 1, "one answer for one question");

        command("save-display");
        const { saveId } = await answer("save-tdl-file");
        send("tdl-file-saved", { newTdlFileName: "/displays/pump.tdl", saveId });
        await until("the saved title", () => title() === "");
        command("undo");
        await until("the modified mark after undo", () => title() === " [Modified]");
        command("redo");
        await until("the saved content", () => title() === "");
        command("undo");
        await load("editing");
        await until("the title of the display from the file", () => title() === "");

        // a window that records waits for the end of its video, the picture comes from a canvas and not from the screen
        await page.executeJavaScript(`(() => {
            const canvas = document.createElement("canvas"), context = canvas.getContext("2d");
            setInterval(() => context.fillRect(Math.random() * 300, 0, 9, 99), 20);
            navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(50);
            // the first piece comes as soon as there is a picture
            const start = MediaRecorder.prototype.start;
            MediaRecorder.prototype.start = function () { start.call(this, 100); };
        })()`);
        send("start-record-video", { sourceId: "window:1:0", folder: "/videos" });
        let part = await answer("save-video-file"), size = 0;
        send("window-will-be-closed", {});
        const reply = () => send("save-video-file-reply", { fileName: part.fileName, position: part.position, isSaved: true });
        for (; !part.isLastPart; part = await answer("save-video-file")) {
            assert.equal(part.position, size);
            size += Buffer.from(part.fileContents, "base64").length;
            await delay(50);
            assert.deepEqual(all("window-will-be-closed-user-select"), [], "the video is not in the file yet");
            reply();
        }
        assert.ok(size > 0);
        reply();
        assert.equal((await answer("window-will-be-closed-user-select")).select, "don't save");

        // the tool and its plot are in the same window, the menu belongs to the tool
        const rightClick = async () => {
            received = [];
            await page.executeJavaScript(`document.elementFromPoint(300, 300).dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 2, clientX: 300, clientY: 300 }))`);
            return answer("show-context-menu");
        };
        for (const [type, options] of [["Casw", { EPICS_CA_REPEATER_PORT: 5065 }], ["CaSnooper", { EPICS_CA_SERVER_PORT: 5064 }]]) {
            await load("operating", type, options);
            const { widgetKeys } = await rightClick();
            assert.ok(widgetKeys[0].startsWith(type + "_"), `${type}: ${widgetKeys}`);
        }

        await load("operating", "TextEditor", { fileName: "" }, "TDM Text Editor");
        const drop = async name => {
            received = [];
            await page.executeJavaScript(`(() => {
                window.electronAPI = { getFilePath: file => file.name === "" ? "" : "/scripts/" + file.name };
                const dataTransfer = new DataTransfer();
                dataTransfer.items.add(new File(["text"], ${JSON.stringify(name)}));
                document.querySelector(".cm-content").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
            })()`);
        };
        await drop("");
        await delay(50);
        assert.deepEqual(all("create-utility-display-window"), [], "a file without a path");
        await drop("pump.py");
        const editor = await answer("create-utility-display-window");
        assert.deepEqual([editor.utilityType, editor.utilityOptions.fileName], ["TextEditor", "/scripts/pump.py"]);
        assert.equal((await page.executeJavaScript("document.querySelector('.cm-content').innerText")).trim(), "", "the text is not inserted");

        assert.deepEqual(errors, []);
        console.log("Windows passed: unsaved changes, closing, reload, the end of a video, menus of the utility windows, dropped files.");
    } catch (error) {
        console.error("Received", received.map(message => message.event));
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
app.on("quit", () => removeFolder(userData));
