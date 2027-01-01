// Run with Electron against the production HTML and webpack bundle, like renderer.cjs. A PV table with many
// local channels is scrolled, edited and used to save and restore values.
const assert = require("node:assert/strict");
const { app, BrowserWindow } = require("electron");
const { once } = require("node:events");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { dist, built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { network } = require("../support/network.cjs");
const { IpcManagerOnMainProcess } = built("mainProcess/mainProcess/IpcManagerOnMainProcess");
const { DisplayWindowAgent } = built("mainProcess/windows/DisplayWindow/DisplayWindowAgent");
const { DisplayWindowChannel } = built("mainProcess/windows/DisplayWindow/DisplayWindowChannel");
const { defaultCanvasTdl, defaultPvTableTdl } = built("common/types/type_widget_tdl");

const userData = mkdtempSync(join(tmpdir(), "tdm-pv-table-"));
app.setPath("userData", userData);
app.dock?.hide();
app.on("window-all-closed", () => {});

function display() {
    const table = structuredClone(defaultPvTableTdl);
    table.widgetKey = table.key = "PvTable_1";
    Object.assign(table.style, { left: 20, top: 40, width: 900, height: 400 });
    table.channelNames = Array.from({ length: 200 }, (_, i) => `loc://pv${i} = ${1000 + i}`);
    table.channelSelects = table.channelNames.map(() => true);
    return { Canvas: structuredClone(defaultCanvasTdl), PvTable_1: table };
}

/** Runs in the page: finds and operates the parts of the table. */
function pageHelpers() {
    const area = () => [...document.querySelectorAll("#root div")].find(element => element.style.overflow === "scroll");
    const lines = () => [...document.querySelectorAll("input[type=checkbox]")].map(box => box.parentElement.parentElement);
    const inView = line => {
        const top = line.getBoundingClientRect().top - area().getBoundingClientRect().top;
        return top >= 0 && top < area().clientHeight;
    };
    const read = line => {
        const cells = [...line.children].slice(1);
        return {
            name: cells[1].innerText.split(" ")[0], input: cells[2].querySelector("input").value, selected: cells[0].querySelector("input").checked,
            snapshot: cells[3].innerText, value: cells[4].innerText,
        };
    };
    const change = (element, value) => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
        element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    };
    const find = name => lines().find(line => inView(line) && read(line).name === name);
    window.table = {
        area,
        rows: () => lines().filter(inView).map(read),
        write: (name, value) => {
            const input = find(name).querySelector("input[type=text]");
            input.focus();
            change(input, value);
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        },
        toggle: name => find(name).querySelector("input[type=checkbox]").click(),
        choose: (name, action) => change(find(name).querySelector("select"), action),
        press: text => [...document.querySelectorAll("div")].findLast(element => element.innerText === text).click(),
        observe: () => {
            window.changes = 0;
            new MutationObserver(list => { window.changes += list.length; })
                .observe(document.querySelector("#root"), { subtree: true, childList: true, attributes: true, characterData: true });
        },
    };
}

async function run() {
    const shared = network();
    const id = "1-7";
    const agents = {};
    const windows = {
        getAgent: id => agents[id], getAgents: () => agents, removeAgent: id => delete agents[id],
        getMainProcess: () => shared.main, getMainWindowAgent: () => undefined, setDockMenu() {},
    };
    Object.assign(shared.main, {
        getWindowAgentsManager: () => windows, getMainProcessMode: () => "desktop", getIpcManager: () => ipc,
        getCaSnooperServer: () => undefined, getCaswServer: () => undefined, getWsPvServer: () => ({ closeConnections() {} }), quit() {},
    });
    const ipc = new IpcManagerOnMainProcess(shared.main, 0);
    await once(ipc.getWsServer(), "listening");
    const agent = agents[id] = new DisplayWindowAgent(windows, {
        tdl: display(), tdlFileName: "table.tdl", mode: "operating", editable: true, hide: true, macros: [],
    }, id);
    const connected = new Promise(resolve => agent.getDisplayWindowLifeCycleManager().setWebsocketIpcConnectedResolve(resolve));
    // only channel requests reach the main process
    const allowed = new Set(["websocket-ipc-connected-on-display-window"]);
    DisplayWindowChannel.register(event => allowed.add(event));
    const dispatch = ipc.handleMessage;
    const events = [];
    ipc.handleMessage = (socket, message) => {
        events.push(message.eventName);
        if (allowed.has(message.eventName)) dispatch(socket, message);
    };
    const win = new BrowserWindow({ show: false, width: 1000, height: 700, webPreferences: { backgroundThrottling: false, contextIsolation: true } });
    const page = win.webContents;
    const run = code => page.executeJavaScript(code);
    const until = async (description, ready) => {
        for (const start = Date.now(); Date.now() - start < 8000; await delay(20)) {
            if (await ready()) return;
        }
        assert.fail(`Timed out waiting for ${description}: ${JSON.stringify(await run("table.rows().slice(0, 4)"))}`);
    };
    const rows = () => run("table.rows()");
    const row = async name => (await rows()).find(row => row.name === name);
    try {
        await win.loadFile(join(dist, "mainProcess/windows/DisplayWindow/DisplayWindow.html"), {
            query: { displayWindowId: id, ipcServerPort: String(ipc.getPort()) },
        });
        await connected;
        // a hidden window gets no focus events
        page.debugger.attach("1.3");
        await page.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
        await run(`(${pageHelpers})()`);
        const open = async mode => {
            events.length = 0;
            agent.sendFromMainProcess("new-tdl", {
                newTdl: display(), tdlFileName: "table.tdl", initialModeStr: mode, editable: true, externalMacros: [],
            });
            await until("the first render", () => events.includes("new-tdl-rendered"));
        };
        // a display that is opened for editing shows which PVs the table has, also further down
        await open("editing");
        await until("the names of the PVs", async () => (await rows())[0]?.value === "loc://pv0.value");
        await run("table.area().scrollTop = 1050");
        await until("the names further down", async () => {
            const present = await rows();
            return present.length >= 17 && present.every(row => row.value === `${row.name}.value`);
        });

        await open("operating");
        await until("the first rows", async () => (await rows())[0]?.value === "1000");

        // every line in view has content after scrolling, and also the first ones follow their PV
        await run("table.area().scrollTop = 1050");
        await until("the rows further down", async () => {
            const present = await rows();
            return present.length >= 17 && present.every((row, i) => row.value === `${1000 + Number(present[0].name.slice(8)) + i}`);
        });
        const [{ name: first }, { name: second }] = await rows();
        await run(`table.write("${first}", "77")`);
        await until("the new value in the first line", async () => (await row(first)).value === "77" && (await row(first)).input === "77");

        // a check mark changes with one click, and a saved value moves with its row
        await run(`table.press("Take value snapshot")`);
        await until("the snapshot", async () => (await row(first)).snapshot === "77");
        await run(`table.choose("${first}", "Move down")`);
        await until("the exchanged rows", async () => (await rows())[0].name === second);
        assert.equal((await row(first)).snapshot, "77");
        await run(`table.toggle("${second}")`);
        await until("the check mark", async () => !(await row(second)).selected && (await row(first)).selected);
        for (const name of [first, second]) await run(`table.write("${name}", "5")`);
        await until("both writes", async () => (await row(first)).value === "5" && (await row(second)).value === "5");
        await run(`table.press("Restore value snapshot")`);
        await until("the restored value", async () => (await row(first)).value === "77");
        assert.equal((await row(second)).value, "5");

        // nothing is drawn while nothing changes
        await run("document.activeElement.blur()");
        await delay(100);
        await run("table.observe()");
        await delay(400);
        assert.equal(await run("window.changes"), 0);
        console.log("PV table passed with scrolling, writing, moving, saving and restoring.");
    } finally {
        win.destroy();
        ipc.getWsServer().close();
        shared.agents.destroyAll?.();
    }
}

app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
});
app.on("quit", () => removeFolder(userData));
