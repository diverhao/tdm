// Run with Electron against the production HTML and webpack bundle. No user
// profile, external display files or network channel searches are involved.
const assert = require("node:assert/strict");
const { app, BrowserWindow } = require("electron");
const { once } = require("node:events");
const { mkdtempSync, readdirSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { dist, built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { network } = require("../support/network.cjs");
const { DbdReader } = built("mainProcess/file/DbdReader");
const { IpcManagerOnMainProcess } = built("mainProcess/mainProcess/IpcManagerOnMainProcess");
const { DisplayWindowAgent } = built("mainProcess/windows/DisplayWindow/DisplayWindowAgent");
const { DisplayWindowChannel } = built("mainProcess/windows/DisplayWindow/DisplayWindowChannel");
const { WsPvClient } = built("mainProcess/mainProcess/WsPvClient");
const { WsPvServer } = built("mainProcess/mainProcess/WsPvServer");
const { defaultCanvasTdl, defaultTextUpdateTdl, defaultTextEntryTdl, defaultRepeaterTdl } = built("common/types/type_widget_tdl");
const { verifyIpcMainProcToDispWinEvent, verifyIpcDispWinToMainProcEvent } = built("common/types/IpcEventArgType");

const userData = mkdtempSync(join(tmpdir(), "tdm-renderer-"));
app.setPath("userData", userData);
app.dock?.hide();
app.on("window-all-closed", () => {});

function fixture() {
    const Canvas = structuredClone(defaultCanvasTdl);
    Canvas.windowName = "Channel regression";
    Canvas.macros = [["SYS", "unit"]];
    const tdl = { Canvas };
    for (const [i, name] of ["loc://$(SYS) = 37", "loc://$(SYS)", 'glb://g:["inactive","active"] = 1'].entries()) {
        const widget = structuredClone(i === 1 ? defaultTextEntryTdl : defaultTextUpdateTdl);
        widget.widgetKey = widget.key = widget.type + "_" + i;
        Object.assign(widget.style, { left: 10, top: i * 50 + 10, width: 250, height: 40 });
        widget.channelNames = [name];
        tdl[widget.widgetKey] = widget;
    }
    return tdl;
}

function repeatedRows() {
    const Canvas = structuredClone(defaultCanvasTdl);
    const row = structuredClone(defaultTextUpdateTdl);
    row.widgetKey = row.key = "TextUpdate_row";
    row.channelNames = ["loc://row:$(ID) = $(ID)"];
    Object.assign(row.style, { left: 20, top: 20, width: 100, height: 20 });
    const repeater = structuredClone(defaultRepeaterTdl);
    repeater.widgetKey = repeater.key = "Repeater_rows";
    Object.assign(repeater.style, { left: 5, top: 5, width: 160, height: 120 });
    repeater.widgetKeys = [row.widgetKey];
    repeater.widgetsMacros = [[["ID", "157"]], [["ID", "248"]]];
    return { Canvas, [repeater.widgetKey]: repeater, [row.widgetKey]: row };
}

function grid() {
    const display = { Canvas: structuredClone(defaultCanvasTdl) };
    Object.assign(display.Canvas.style, { width: 1000, height: 550 });
    for (let i = 0; i < 500; i++) {
        const widget = structuredClone(defaultTextUpdateTdl);
        widget.widgetKey = widget.key = "TextUpdate_" + i;
        widget.channelNames = ["loc://cell" + i + " = " + (1000 + i)];
        Object.assign(widget.style, { left: (i % 20) * 50, top: Math.floor(i / 20) * 22, width: 49, height: 21 });
        display[widget.widgetKey] = widget;
    }
    return display;
}

function fourProtocols() {
    const display = { Canvas: structuredClone(defaultCanvasTdl) };
    const names = ["ca://STATE", "pva://STATE", "loc://STATE = 1570", "glb://STATE = 2480"];
    for (const [i, name] of names.entries()) {
        const widget = structuredClone(defaultTextUpdateTdl);
        widget.widgetKey = widget.key = "TextUpdate_" + i;
        widget.channelNames = [name];
        Object.assign(widget.style, { left: 10, top: 10 + i * 40, width: 140, height: 30 });
        display[widget.widgetKey] = widget;
    }
    return display;
}

async function run() {
    if (process.env.TDM_TEST_ASAR) {
        assert.deepEqual(readdirSync(process.env.TDM_TEST_ASAR).sort(), ["dist", "node_modules", "package.json"]);
        assert.ok(!readdirSync(dist).includes("rendererProcess"), "unbundled renderer in app archive");
        assert.ok(!readdirSync(join(dist, "webpack")).some(name => name.includes(".hot-update.")));
    }
    const shared = network(DbdReader.readAllDbdFiles());
    assert.equal(shared.agents.getDbd().getFieldType("ai", "VAL"), "DBF_DOUBLE");
    assert.ok(shared.agents.getDbd().getFieldMenu("ai", "SCAN").includes("Passive"));
    const requests = [], errors = [], logs = [];
    const rendererErrors = new Set();
    const id = "1-7";
    const tdl = fixture();
    // Script launch is intercepted below. Verify that replacing the display
    // stops the old script even if the next display has no script.
    tdl.Canvas.script = "regression.js";
    const agents = {};
    const windows = {
        getAgent: id => agents[id], getAgents: () => agents, removeAgent: id => delete agents[id],
        getMainProcess: () => shared.main, getMainWindowAgent: () => undefined, setDockMenu() {},
    };
    Object.assign(shared.main, {
        getWindowAgentsManager: () => windows, getMainProcessMode: () => "desktop",
        getIpcManager: () => ipc, getCaSnooperServer: () => undefined, getCaswServer: () => undefined, getWsPvServer: () => scripts, quit() {},
    });
    const ipc = new IpcManagerOnMainProcess(shared.main, 0);
    const wss = ipc.getWsServer();
    const scripts = new WsPvServer(shared.main, 0);
    await Promise.all([once(wss, "listening"), once(scripts.server, "listening")]);
    const agent = agents[id] = new DisplayWindowAgent(windows, {
        tdl, tdlFileName: "regression.tdl", mode: "operating", editable: true, hide: true, macros: [],
    }, id);
    const lifecycle = agent.getDisplayWindowLifeCycleManager();
    const send = agent.sendFromMainProcess;
    agent.sendFromMainProcess = (eventName, data) => {
        verifyIpcMainProcToDispWinEvent(eventName, data);
        send(eventName, data);
    };
    const load = (newTdl, initialModeStr = "operating", tdlFileName = "regression.tdl") => agent.sendFromMainProcess("new-tdl", {
        newTdl, tdlFileName, initialModeStr,
        editable: true, externalMacros: [],
    });
    lifecycle.setWebsocketIpcConnectedResolve(() => {
        lifecycle.setWebsocketIpcConnectedResolve(undefined);
        load(tdl);
    });
    // Exercise the actual IPC handshake and channel handlers. Observe other
    // requests without starting programs or opening additional windows.
    const allowed = new Set(["websocket-ipc-connected-on-display-window"]);
    DisplayWindowChannel.register(event => allowed.add(event));
    const dispatch = ipc.handleMessage;
    ipc.handleMessage = (socket, message) => {
        try {
            const { eventName, data: [data], windowId } = message;
            assert.equal(windowId, id);
            verifyIpcDispWinToMainProcEvent(eventName, data);
            requests.push({ name: eventName, data });
            if (allowed.has(eventName)) dispatch(socket, message);
        } catch (error) {
            errors.push(error);
        }
    };
    const win = new BrowserWindow({
        show: false, width: 850, height: 650,
        webPreferences: { backgroundThrottling: false, nodeIntegration: false, contextIsolation: true },
    });
    const page = win.webContents;
    page.on("console-message", ({ message, level }) => {
        logs.push(message);
        if (level === "error" || message.includes("[error]")) rendererErrors.add(message);
    });
    page.on("render-process-gone", (_, reason) => errors.push(new Error(JSON.stringify(reason))));
    const domText = () => page.executeJavaScript("document.querySelector('#root').innerText");
    const until = async (description, ready) => {
        const start = Date.now();
        while (Date.now() - start < 8000) {
            if (errors.length) throw errors[0];
            if (await ready()) return;
            await delay(25);
        }
        assert.fail("Timed out waiting for " + description);
    };
    const command = (command, subcommand) => agent.sendFromMainProcess("context-menu-command", { command, subcommand });
    const snapshot = async () => {
        const from = requests.length;
        command("duplicate-display");
        const response = () => requests.slice(from).find(event => event.name === "duplicate-display");
        await until("serialized TDL", response);
        return response().data.options;
    };
    try {
        await win.loadFile(join(dist, "mainProcess/windows/DisplayWindow/DisplayWindow.html"), {
            query: { displayWindowId: id, ipcServerPort: String(ipc.getPort()) },
        });
        await until("first render", () => requests.some(event => event.name === "new-tdl-rendered"));
        await until("local scalar and global enum", async () => {
            const text = await domText();
            return text.includes("37") && text.includes("active") && !text.includes("inactive");
        });
        assert.equal(shared.agents.getChannelAgents().size, 2);
        await page.executeJavaScript('(() => { const input = document.querySelector("#root input"); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "91"); input.dispatchEvent(new Event("input", { bubbles: true })); })()');
        await page.executeJavaScript('document.querySelector("#root input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))');
        await until("TextEntry write reflected in TextUpdate", async () => (await domText()).includes("91"));
        assert.equal(requests.filter(event => event.name === "local-channel-put").length, 1);

        const script = new WsPvClient({ displayWindowId: id, port: scripts.server.address().port });
        const observed = [];
        const reads = [];
        script.monitor("loc://unit", data => observed.push(data.value));
        script.get("loc://unit", 1, data => reads.push(data));
        await until("both initial script reads", () => observed.includes(91) && reads.length === 1);
        assert.equal(reads[0].channelName, "loc://unit");
        assert.equal(reads[0].value, 91);
        assert.deepEqual(script.getChannels, {});
        script.put("loc://unit", 92);
        script.put("loc://unit", 93);
        await until("all script monitor updates", () => observed.includes(93));
        assert.deepEqual(observed.slice(-2), [92, 93]);
        await until("the widget to reflect a script write", async () => (await domText()).includes("93"));
        script.ws.close();
        await until("script unsubscription", () => agent.getDisplayWindowChannelsManager().getScriptMonitors().connections.size === 0);
        assert.equal(shared.agents.getChannelAgents().size, 2);

        command("edit-display");
        await until("the last subscription to be released", () => shared.agents.getChannelAgents().size === 0);
        command("select-all-widgets");
        const selected = await snapshot();
        assert.equal(selected.mode, "editing");
        assert.deepEqual(Object.keys(selected.tdl), Object.keys(tdl));
        for (const key of Object.keys(tdl).slice(1)) assert.deepEqual(selected.tdl[key].channelNames, tdl[key].channelNames);
        command("execute-display");
        await until("operating mode", () => shared.agents.getChannelAgents().size === 2);
        await until("the new local value", async () => (await domText()).includes("37"));

        const second = fixture();
        second.TextUpdate_0.channelNames = ["loc://$(SYS) = 63"];
        load(second);
        await until("reloaded TDL", async () => (await domText()).includes("63"));
        assert.equal(requests.filter(event => event.name === "local-channel-monitor").length, 3);
        assert.deepEqual(requests.filter(event => event.name === "window-attached-script").map(event => event.data.action),
            ["run", "terminate", "run", "terminate"]);
        command("edit-display");
        await until("second release", () => shared.agents.getChannelAgents().size === 0);
        await until("first widget in edit mode", async () => (await domText()).includes("loc://"));
        await page.executeJavaScript(`(() => {
            const target = document.elementFromPoint(35, 25);
            const options = { bubbles: true, button: 0, clientX: 35, clientY: 25 };
            target.dispatchEvent(new MouseEvent("mousedown", options));
            window.dispatchEvent(new MouseEvent("mouseup", options));
        })()`);
        command("bring-widgets-to", "front");
        const front = ["Canvas", "TextEntry_1", "TextUpdate_2", "TextUpdate_0"];
        assert.deepEqual(Object.keys((await snapshot()).tdl), front);
        command("undo");
        assert.deepEqual(Object.keys((await snapshot()).tdl), Object.keys(second));
        command("redo");
        assert.deepEqual(Object.keys((await snapshot()).tdl), front);
        command("undo");
        command("select-all-widgets");
        command("bring-widgets-to", "forward");
        assert.deepEqual(Object.keys((await snapshot()).tdl), Object.keys(second));
        command("delete-widgets");
        assert.deepEqual(Object.keys((await snapshot()).tdl), ["Canvas"]);
        command("undo");
        assert.deepEqual(Object.keys((await snapshot()).tdl), Object.keys(second));
        command("redo");
        assert.deepEqual(Object.keys((await snapshot()).tdl), ["Canvas"]);
        load(fourProtocols());
        await until("all four channel types with the same bare name", async () => {
            const text = await domText();
            return ["Open", "Closed", "1570", "2480"].every(value => text.includes(value));
        });
        assert.equal(shared.agents.getChannelAgents().size, 4);
        const ca = shared.connections.get("ca://STATE");
        ca.dbr.value = 0;
        ca.monitors.get("")();
        await until("CA enum update", async () => (await domText()).match(/Closed/g)?.length === 2);
        const pva = shared.connections.get("pva://STATE");
        pva.pva.value.index = 1;
        pva.monitors.get("")();
        await until("PVA enum update", async () => (await domText()).includes("Open"));
        const rows = repeatedRows();
        load(rows);
        for (let run = 0; run < 2; run++) {
            if (run) command("execute-display");
            await until("both repeated rows to subscribe", async () => {
                const text = await domText();
                return text.includes("157") && text.includes("248") && shared.agents.getChannelAgents().size === 2;
            });
            const operating = await snapshot();
            assert.equal(shared.connections.size, 0);
            assert.deepEqual(Object.keys(operating.tdl), Object.keys(rows));
            assert.deepEqual(operating.tdl.TextUpdate_row.channelNames, rows.TextUpdate_row.channelNames);
            command("edit-display");
            await until("repeated rows to release", () => shared.agents.getChannelAgents().size === 0);
            assert.deepEqual(Object.keys((await snapshot()).tdl), Object.keys(rows));
        }
        load(grid());
        await until("500 distinct values in the rendered grid", async () => {
            if (shared.agents.getChannelAgents().size !== 500) return false;
            const text = await domText();
            return !text.includes("loc://") && new Set(text.match(/1[0-4][0-9]{2}/g)).size === 500;
        });
        command("edit-display");
        await until("grid subscriptions to be released", () => shared.agents.getChannelAgents().size === 0);

        // Inspect the shipped displays in edit mode. Their scripts and PV
        // searches must remain inactive. A fallback ErrorBox logs an error.
        const examples = join(dist, "test/tdmDemo");
        for (const file of readdirSync(examples).filter(file => file.endsWith(".tdl"))) {
            const path = join(examples, file);
            const demo = JSON.parse(readFileSync(path, "utf8"));
            const from = requests.length;
            load(demo, "editing", path);
            await until(file, () => requests.slice(from).some(event => event.name === "new-tdl-rendered"));
            const saved = await snapshot();
            assert.equal(saved.mode, "editing");
            assert.deepEqual(Object.keys(saved.tdl), Object.keys(demo), file);
            for (const key of Object.keys(demo)) {
                // the Repeater had the name Table when some of these displays were made
                const { type, widgetKeys } = demo[key];
                assert.equal(saved.tdl[key].type, type === "Table" && widgetKeys ? "Repeater" : type, key);
            }
            assert.equal(shared.agents.getChannelAgents().size, 0);
            assert.ok(!requests.slice(from).some(event => event.name === "window-attached-script" && event.data.action === "run"));
        }
        assert.deepEqual(errors, []);
        assert.deepEqual([...rendererErrors], []);
        console.log("Renderer passed with all four protocols, IPC, script monitoring, editing, undo/redo, repeaters, reload, 500 channels and shipped displays.");
    } catch (error) {
        console.error("Renderer output", logs.slice(-12), requests.slice(-15).map(x => x.name), (await domText()).slice(0, 450));
        for (const message of rendererErrors) console.error("Renderer error", message.replaceAll("\n", " "));
        throw error;
    } finally {
        lifecycle.handleWindowClosed();
        win.destroy();
        for (const socket of scripts.server.clients) socket.terminate();
        scripts.quit();
        for (const socket of wss.clients) socket.terminate();
        wss.close();
    }
}

app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
});
app.on("quit", () => removeFolder(userData));
