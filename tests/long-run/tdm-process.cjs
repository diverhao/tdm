// Runs with Electron: the complete TDM, with hidden windows and a temporary home folder. The program that started it
// uses the pages through the DevTools port, as a user would. It asks this process only for what no page can tell.
// an error must not open a dialog on the screen
const print = (kind, ...texts) => console.log(`[${kind}]`, ...texts);
const fail = error => print("fatal", "uncaught", error?.stack ?? error);
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);

const { Socket } = require("node:dgram");
const { closeSync, openSync, readdirSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
const v8 = require("node:v8");
const { runInNewContext } = require("node:vm");

const { home, attachPort, scriptPort, seconds } = JSON.parse(process.env.TDM_LONG_RUN);
process.env.HOME = process.env.USERPROFILE = home;
if (homedir() !== home) throw new Error("TDM must not use the files of the user");
process.chdir(home);
const { app, BrowserWindow } = require("../support/hidden-electron.cjs");
const { built, dist } = require("../support/main.cjs");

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
const send = Socket.prototype.send;
Socket.prototype.send = function (...args) {
    const address = args.find(arg => typeof arg === "string");
    if (!address.startsWith("127.")) print("fatal", `UDP message to ${address}`);
    return send.apply(this, args);
};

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
/** The same edge can be a little brighter in another window. */
const isSameColor = (a, b, i) => Math.abs(a[i] - b[i]) < 60 && Math.abs(a[i + 1] - b[i + 1]) < 60 && Math.abs(a[i + 2] - b[i + 2]) < 60;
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
            processes: app.getAppMetrics().map(({ pid, type, cpu, memory }) => ({ pid, type, cpu: cpu.cumulativeCPUUsage ?? 0, memory: memory.workingSetSize * 1024 })),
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
    title: ({ id }) => find(id).getBrowserWindow().getTitle(),

    /** Compare what two windows show. The pictures are only written if they differ. */
    async compare({ ids, file, ignore = [] }) {
        const [a, b] = await Promise.all(ids.map(async id => find(id).getBrowserWindow().webContents.capturePage()));
        const [first, second] = [a.toBitmap(), b.toBitmap()];
        const { width, height } = a.getSize();
        if (first.length !== second.length) return { different: -1, width, height, other: b.getSize() };
        if (first.equals(second)) return { different: 0, width, height };
        // the arrays have the pixels of the screen, everything else is in those of the page
        const [pageWidth, pageHeight] = find(ids[0]).getBrowserWindow().getContentSize();
        const scale = Math.sqrt(first.length / 4 / (pageWidth * pageHeight)), columns = Math.round(pageWidth * scale);
        const isIgnored = (x, y) => ignore.some(([left, top, w, h]) => x >= left * scale && x < (left + w) * scale && y >= top * scale && y < (top + h) * scale);
        let different = 0;
        const box = [Infinity, Infinity, -1, -1];
        for (let i = 0; i < first.length; i += 4) {
            if (isSameColor(first, second, i)) continue;
            const x = i / 4 % columns, y = Math.floor(i / 4 / columns);
            if (isIgnored(x, y)) continue;
            different++;
            box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
        }
        if (different > 0 && file !== undefined) {
            writeFileSync(file + "-old.png", a.toPNG());
            writeFileSync(file + "-new.png", b.toPNG());
        }
        return { different, width, height, box: box.map(value => Math.round(value / scale)) };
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
