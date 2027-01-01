// Runs with Electron: the complete TDM, with hidden windows and a temporary home folder. The program that started it
// uses the pages through the DevTools port, as a user would. It asks this process only for what no page can tell.
// an error must not open a dialog on the screen
const print = (kind, ...texts) => console.log(`[${kind}]`, ...texts);
const fail = error => print("fatal", "uncaught", error?.stack ?? error);
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);

const { closeSync, openSync, readdirSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
const v8 = require("node:v8");
const { runInNewContext } = require("node:vm");
const WebSocket = require("ws");

const { home, attachPort, scriptPort, seconds } = JSON.parse(process.env.TDM_LONG_RUN);
process.env.HOME = process.env.USERPROFILE = home;
if (homedir() !== home) throw new Error("TDM must not use the files of the user");
process.chdir(home);
const { app, BrowserWindow } = require("../support/hidden-electron.cjs");
const { keepOnThisComputer } = require("../support/loopback.cjs");
const { capture } = require("../support/capture.cjs");
const { built, dist } = require("../support/main.cjs");
const { comparePictures } = require("./comparePictures.cjs");

app.setPath("userData", join(home, "tdm"));
app.getAppPath = () => join(dist, "..");
app.commandLine.appendSwitch("remote-debugging-port", "0");
app.commandLine.appendSwitch("force-color-profile", "srgb");
// a page or a display of somebody else must not reach the network
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND , EXCLUDE 127.0.0.1");
app.commandLine.appendSwitch("disable-background-networking");

// whatever happens to the program that watches, this one ends
process.on("disconnect", () => app.exit(3));
setTimeout(() => app.exit(4), seconds * 1000).unref();

// nobody but this computer is asked for a PV
keepOnThisComputer(address => print("fatal", `UDP message to ${address}`));

app.on("web-contents-created", (_, page) => {
    page.on("console-message", ({ level, message }) => {
        if (level === "error" || message.includes("[error]")) print("page-error", message.slice(0, 500));
    });
    page.on("render-process-gone", (_, { reason }) => {
        if (reason !== "clean-exit") print("fatal", `a page is gone: ${reason}`);
    });
});
app.on("child-process-gone", (_, { type, reason }) => {
    if (reason !== "clean-exit") print("fatal", `the process ${type} is gone: ${reason}`);
});

// the numbers of the ports in the program may be in use by the TDM of the user
Object.assign(built("mainProcess/global/GlobalVariables"), { defaultWebsocketOpenerServerPort: attachPort, websocketPvServerPort: scriptPort });
/** @type {import("../../dist/mainProcess/mainProcess/MainProcess").MainProcess} */
let main;
const mainModule = built("mainProcess/mainProcess/MainProcess");
const { MainProcess } = mainModule;
mainModule.MainProcess = function (...args) { return main = new MainProcess(...args); };
Object.assign(mainModule.MainProcess, MainProcess);
mainModule.MainProcess.prototype = MainProcess.prototype;

v8.setFlagsFromString("--expose-gc");
const collectGarbage = runInNewContext("gc");

const windows = () => Object.values(main.getWindowAgentsManager().getAgents());
const find = id => {
    const agent = windows().find(agent => agent.getId() === id);
    if (agent === undefined) throw new Error("no window " + id);
    return agent;
};
/** What a map or a list in the program holds, to see which one grows */
const sizeOf = value => value instanceof Map || value instanceof Set ? value.size : Array.isArray(value) ? value.length : value !== null && typeof value === "object" ? Object.keys(value).length : 0;

const methods = {
    windows: () => windows().map(agent => ({
        id: agent.getId(), title: agent.getBrowserWindow()?.getTitle(), file: agent.getTdlFileName?.() ?? "", macros: JSON.stringify(agent.getMacros?.() ?? []), hidden: agent.hiddenWindow === true,
        utility: agent.getUtilityType?.(), pid: agent.getBrowserWindow()?.webContents.getOSProcessId(), page: agent.getBrowserWindow()?.webContents.getURL(),
    })),

    metrics({ gc = false } = {}) {
        if (gc) collectGarbage();
        const { heapUsed, external, arrayBuffers, rss } = process.memoryUsage();
        const resources = {};
        for (const type of process.getActiveResourcesInfo()) resources[type] = (resources[type] ?? 0) + 1;
        const context = main.getChannelAgentsManager().getContext();
        const sizes = {};
        const measure = (name, object) => {
            for (const [key, value] of Object.entries(object ?? {})) {
                const size = sizeOf(value);
                if (typeof value !== "function" && size > 50) sizes[`${name}.${key}`] = size;
            }
        };
        measure("agents", main.getChannelAgentsManager());
        measure("context", context);
        measure("udp", context?.getUdpTransport());
        return {
            processes: app.getAppMetrics().map(({ pid, type, creationTime, cpu, memory }) => ({ pid, type, created: creationTime, cpu: cpu.cumulativeCPUUsage ?? 0, memory: memory.workingSetSize * 1024 })),
            heapUsed, external, arrayBuffers, rss, resources, sizes, gc,
            windows: windows().length, pages: BrowserWindow.getAllWindows().length,
            files: process.platform === "win32" ? 0 : readdirSync("/dev/fd").length,
            channels: main.getChannelAgentsManager().getChannelAgents().size,
        };
    },

    /** As the link in a display does it, or a second TDM */
    open: ({ file, macros = [], mode = "operating" }) => void main.getWindowAgentsManager().createDisplayWindows([file], mode, true, macros, undefined, "0"),
    openUtility: ({ type, options }) => void main.getWindowAgentsManager().getUtilityWindowFactory().createUtilityDisplayWindow(type, options, "0"),
    /** An entry of the context menu */
    command: ({ id, command, subcommand }) => find(id).sendFromMainProcess("context-menu-command", { command, ...(subcommand === undefined ? {} : { subcommand }) }),
    close: ({ id }) => find(id).close(),
    /** The connection between a page and the main process breaks. */
    disconnect: ({ id }) => main.getIpcManager().getClients()[id]?.terminate(),
    isConnected: ({ id }) => main.getIpcManager().getClients()[id]?.readyState === WebSocket.OPEN,
    title: ({ id }) => find(id).getBrowserWindow().getTitle(),

    /** Compare what two windows show. The pictures are only written if they differ. */
    async compare({ ids, file, ignore = [] }) {
        const pictures = await Promise.all(ids.map(async id => capture(find(id).getBrowserWindow().webContents))).catch(error => error);
        // it is compared again, as for an empty picture
        if (pictures instanceof Error) return { different: -1, reason: pictures.message };
        const [a, b] = pictures;
        const [pageWidth, pageHeight] = find(ids[0]).getBrowserWindow().getContentSize();
        const result = comparePictures(a, b, { pageWidth, pageHeight, ignore });
        if (result.different !== 0 && file !== undefined) {
            writeFileSync(file + "-old.png", a.toPNG());
            writeFileSync(file + "-new.png", b.toPNG());
        }
        return result;
    },

    /** Everything that is in the memory, for the DevTools of Chrome */
    async snapshot({ id, file }) {
        // it must be possible to write there
        closeSync(openSync(file, "w"));
        if (id === undefined) v8.writeHeapSnapshot(file);
        else await find(id).getBrowserWindow().webContents.takeHeapSnapshot(file);
    },

    quit: () => app.quit(),
};

process.on("message", async ({ number, method, options }) => {
    try {
        process.send({ number, result: await methods[method](options ?? {}) });
    } catch (error) {
        process.send({ number, error: error?.stack ?? String(error) });
    }
});
app.whenReady().then(() => process.send({ ready: true }));
app.on("quit", (_, code) => print("end", code));

process.argv = [process.argv[0], ".", "--attach", "-1"];
built("mainProcess/startMainProcess");
