// The complete TDM in real operation for hours: about 30 windows with up to 2,000 widgets, three IOCs whose values never
// stop, displays that are opened, closed, linked and edited all the time, IOCs that die, freeze and come back. Nothing
// appears on the screen. Every two minutes the counters of the IOCs stop, and every display must show the right values.
//
//     npm run build
//     node tests/long-run/start.cjs --hours 10 --out ~/long-run
//     node tests/long-run/report.cjs ~/long-run
//
// It needs softIocPVX of PVXS, as "npm run test:epics" does: set PVXS_BIN to its folder.
const { spawn } = require("node:child_process");
const { createSocket } = require("node:dgram");
const { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { delimiter, join, resolve } = require("node:path");
const { parseArgs } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const { built, dist } = require("../support/main.cjs");
const { Camera } = require("./Camera.cjs");
const { Ioc, host } = require("./Ioc.cjs");
const { Tdm } = require("./Tdm.cjs");
const { DisplayWriter } = require("./displays.cjs");
const { expectedText, slowestScan } = require("./records.cjs");
const { measureProcesses } = require("./measureProcesses.cjs");

const { values: options } = parseArgs({ options: {
    hours: { type: "string", default: "10" },
    /** The log, the pictures and the memory snapshots */
    out: { type: "string" },
    /** Text file with the names of display files of any kind, one on each line. They are opened and closed, too. */
    extra: { type: "string" },
    /** Part of the usual number of widgets and windows, for a try */
    size: { type: "string", default: "1" },
    seed: { type: "string", default: "1" },
} });
const second = 1000, minute = 60 * second, hour = 60 * minute;
const duration = Number(options.hours) * hour;
const out = resolve(options.out);
mkdirSync(out, { recursive: true });

const startTime = Date.now();
const log = (kind, data) => {
    const entry = { t: Math.round((Date.now() - startTime) / second * 10) / 10, kind, ...data };
    appendFileSync(join(out, "log.jsonl"), JSON.stringify(entry) + "\n");
    if (kind === "fault" || kind === "event") console.log(new Date().toISOString().slice(11, 19), kind, JSON.stringify(data).slice(0, 400));
};
/** Something that must not happen */
const fault = (what, details = {}) => log("fault", { what, ...details });

/** The same numbers each time */
const random = (state => () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
})(Number(options.seed));
const pick = list => list[Math.floor(random() * list.length)];

/** Work that must not happen at the same time uses the same names. */
class Locks {
    _last = new Map();

    async use(names, work) {
        const release = Promise.withResolvers();
        const before = names.map(name => this._last.get(name));
        for (const name of names) this._last.set(name, release.promise);
        await Promise.all(before);
        try {
            return await work();
        } finally {
            release.resolve();
        }
    }
}

/** A value of a PV that is connected, not the name of the PV */
const isValue = text => /^-?\d+(\.\d+)?( mm| cm)?$|^(Off|Ramping|On|Trip|Closed|Open)$/.test(text ?? "");

class LongRun {
    locks = new Locks();
    camera = new Camera();
    /** The windows that stay open: { name, id, display } */
    windows = [];
    isEnding = false;
    everything = ["iocs", "write", "edit", "navigate", "churn-1", "churn-2", "measure", "connection"];

    async start() {
        const program = this.findIocProgram();
        const folder = realpathSync(out);
        const displayFolder = join(folder, "displays");
        mkdirSync(displayFolder, { recursive: true });
        const free = await freePorts(13);
        const ports = { repeater: free[0], beacon: free[1] };
        this.iocs = ["A", "B", "C"].map((name, i) => new Ioc(name, { program, folder, ports: { ...ports, ca: free[4 + i * 3], pva: free[5 + i * 3], search: free[6 + i * 3] } }));
        await Promise.all(this.iocs.map(ioc => ioc.start()));
        this.createDisplays(displayFolder, await this.camera.start());
        this.tdm = new Tdm(folder, line => log("problem", { line }));
        this.tdm.writeProfile({ iocs: [0, 1, 2].map(i => ({ ca: free[4 + i * 3], pva: free[5 + i * 3], search: free[6 + i * 3] })), ports, displayFolder });
        await this.tdm.start({ attachPort: free[2], scriptPort: free[3], seconds: (duration + hour) / second });
        const main = await this.tdm.page("0");
        const isReady = await this.tdm.until("the profile", () => main.run(() => [...document.querySelectorAll("#root *")].some(element => element.innerText?.trim() === "Ops")));
        const point = isReady && await main.run(() => {
            const element = [...document.querySelectorAll("#root *")].findLast(element => element.innerText?.trim() === "Ops");
            const { x, y, width, height } = element.getBoundingClientRect();
            return [x + width / 2, y + height / 2];
        });
        await main.click(...point);
        await this.tdm.until("the start of the profile", () => main.run(() => document.body.innerText.includes("Create new display")));
        await this.openWindows();
    }

    findIocProgram() {
        const arch = process.env.EPICS_HOST_ARCH || { darwin: { arm64: "darwin-aarch64", x64: "darwin-x86" }, linux: { arm64: "linux-aarch64", x64: "linux-x86_64" } }[process.platform]?.[process.arch] || "";
        const folders = process.env.PVXS_BIN ? [process.env.PVXS_BIN] : [join(homedir(), "Tools/pvxs/bin", arch), ...(process.env.PATH ?? "").split(delimiter)];
        const program = folders.map(folder => resolve(folder, "softIocPVX")).find(file => existsSync(file));
        if (program === undefined) throw new Error("Set PVXS_BIN to the folder of softIocPVX.");
        return program;
    }

    createDisplays(folder, camera) {
        const size = Number(options.size), scaled = counts => counts.slice(0, Math.max(1, Math.round(counts.length * size))).map(count => Math.max(3, Math.round(count * size)));
        const names = this.iocs.map(({ name }) => name);
        const writer = new DisplayWriter(built("common/types/type_widget_tdl"), folder, names);
        writer.inner();
        this.steady = [
            ...scaled([2000, 1500, 1200, 1000, 1000, 800, 600, 400]).map((count, i) => writer.numbers(`numbers-${i + 1}`, count, i)),
            ...scaled([48, 36, 24, 24, 18, 12, 12, 9]).map((units, i) => writer.panel(`panel-${i + 1}`, units, i)),
            ...scaled([3, 3, 3]).map((_, i) => writer.plots(`plots-${i + 1}`, i, camera)),
            writer.scripted("scripted", "A", join(dist, "mainProcess/mainProcess/WsPvClient")),
        ];
        this.edited = writer.panel("edited", Math.max(3, Math.round(12 * size)), 9);
        const links = ["link-1", "link-2", "link-3", "link-4", "link-5", "link-6"];
        this.links = links.map((name, i) => writer.linked(name, links, names[i % 3], i));
        this.controls = writer.setpoints("setpoints", "A");
        this.churned = [
            ...[800, 300, 100].map((count, i) => writer.numbers(`short-numbers-${i + 1}`, count * size, 20 + i)),
            ...[12, 6, 3].map((units, i) => writer.panel(`short-panel-${i + 1}`, Math.max(3, units * size), 30 + i)),
            writer.plots("short-plots", 40, camera),
        ];
        this.extra = options.extra === undefined ? [] : readFileSync(options.extra, "utf8").split("\n").filter(file => file !== "");
    }

    async openWindows() {
        const add = async (name, open, display) => {
            const { window, milliseconds } = await open();
            this.windows.push({ name, id: window.id, display });
            log("open", { name, milliseconds: Math.round(milliseconds) });
        };
        for (const display of this.steady) await add(display.name, () => this.tdm.open(display.file), display);
        await add("edited", () => this.tdm.open(this.edited.file), this.edited);
        await add("linked", () => this.tdm.open(this.links[0].file), this.links[0]);
        await add("setpoints", () => this.tdm.open(this.controls.file), this.controls);
        const numbers = (count, prefix = "") => ({ channelNames: Array.from({ length: count }, (_, i) => `${prefix}LR:${"ABC"[i % 3]}:N${i * 7}`) });
        for (const [type, options] of [
            ["DataViewer", numbers(8)], ["PvTable", numbers(100)], ["PvMonitor", numbers(3)], ["Probe", numbers(1)], ["LogViewer", {}], ["Casw", {}], ["CaSnooper", {}], ["ProfilesViewer", {}],
        ]) await add(type, () => this.tdm.openUtility(type, options));
        log("event", { what: "all windows are open", windows: this.windows.length });
    }

    find = name => this.windows.find(window => window.name === name);

    // ------------------------- values -------------------------

    /** Was this IOC there the whole time since then? */
    wasRunning = (name, time) => this.iocs.find(ioc => ioc.name === name).upSince < time;

    /** @returns the texts of a display that are not the expected ones */
    findWrongTexts(display, texts, sequences) {
        return display.checks.flatMap(({ place, ioc, record }) => {
            const { seq, generation } = sequences[ioc];
            const expected = expectedText(record, seq, generation), shown = texts[place];
            return shown === expected ? [] : [{ pv: `${ioc}:${record}`, expected, shown: shown ?? "nothing" }];
        });
    }

    /** Stop the counters. All values are known then. */
    async stopCounters() {
        await Promise.all(this.iocs.map(ioc => ioc.write("RUN", 0)));
        await delay(slowestScan + 600);
        this.sequences = Object.fromEntries(await Promise.all(this.iocs.map(async ioc => [ioc.name, { seq: Number(await ioc.read("SEQ")), generation: ioc.generation }])));
    }

    startCounters = () => Promise.all(this.iocs.map(ioc => ioc.write("RUN", 1)));

    /** All displays must show the right values, and look like the same display in a new window. */
    checkValues = window => this.locks.use(["iocs", "write", "edit", "navigate"], async () => {
        await this.stopCounters();
        try {
            const windows = this.windows.filter(({ display }) => display?.checks.length > 0);
            const results = await Promise.all(windows.map(async ({ name, id, display }) => {
                const page = await this.tdm.page(id);
                const start = performance.now();
                let wrong = [], late = 0;
                do {
                    wrong = this.findWrongTexts(display, await page.texts(), this.sequences);
                    if (wrong.length > 0) await delay(500);
                    late = performance.now() - start;
                } while (wrong.length > 0 && late < 5000);
                if (wrong.length > 0) fault("wrong values", { window: name, display: display.name, count: wrong.length, of: display.checks.length, examples: wrong.slice(0, 5) });
                return { checked: display.checks.length, wrong: wrong.length, late };
            }));
            log("check", { windows: results.length, checked: sum(results, "checked"), wrong: sum(results, "wrong"), late: Math.round(Math.max(...results.map(({ late }) => late))) });
            await this.compareWithNewWindow(window);
        } finally {
            await this.startCounters();
        }
    });

    /** @param wanted name of a window, or the next one if there is none */
    async compareWithNewWindow(wanted) {
        const list = this.windows.filter(({ display }) => this.steady.includes(display) && display.checks.length > 0);
        const { name, id, display } = wanted === undefined ? list[this._compared = ((this._compared ?? -1) + 1) % list.length] : this.find(wanted);
        const { window } = await this.tdm.open(display.file, { macros: [["COPY", "1"]] });
        try {
            const page = await this.tdm.page(window.id);
            await this.tdm.until(`the values of a new ${name}`, async () => this.findWrongTexts(display, await page.texts(), this.sequences).length === 0, 10000);
            await delay(500);
            const file = join(out, `${name}-${Math.round((Date.now() - startTime) / second)}`);
            const result = await this.tdm.call("compare", { ids: [id, window.id], file, ignore: display.name.startsWith("plots") ? [[490, 510, 970, 200], [490, 710, 480, 130]] : [] });
            log("compare", { name, ...result });
            // another digit changes more
            if (result.different < 0 || result.different > 8) fault("a window that is open for long looks different from a new one", { name, ...result, file });
        } finally {
            await this.tdm.close(window.id);
        }
    }

    /** The displays must have values of these IOCs, or no value if it is away. */
    async waitForValues(iocs, areThere, limit) {
        const start = performance.now();
        let bad = [];
        const windows = this.windows.filter(({ name, display }) => display?.checks.length > 0 && name !== "edited" && name !== "linked");
        do {
            const lists = await Promise.all(windows.map(async ({ name, id, display }) => {
                const texts = await (await this.tdm.page(id)).texts();
                return display.checks.filter(({ place, ioc }) => iocs.some(({ name }) => name === ioc) && isValue(texts[place]) !== areThere)
                    .map(({ place, ioc, record }) => ({ window: name, pv: `${ioc}:${record}`, shown: texts[place] ?? "nothing" }));
            }));
            bad = lists.flat();
            if (bad.length > 0) await delay(250);
        } while (bad.length > 0 && performance.now() - start < limit);
        return { seconds: Math.round((performance.now() - start) / 100) / 10, bad };
    }

    // ------------------------- outages -------------------------

    async outage(name, iocs, { cut, restore, down, limit }) {
        // the user writes to the first one
        await this.locks.use(iocs.includes(this.iocs[0]) ? ["iocs", "write"] : ["iocs"], async () => {
            for (const ioc of iocs) ioc.upSince = Infinity;
            await Promise.all(iocs.map(cut));
            const gone = await this.waitForValues(iocs, false, limit);
            if (gone.bad.length > 0) fault("a display shows values of an IOC that is away", { outage: name, count: gone.bad.length, examples: gone.bad.slice(0, 5) });
            await delay(down);
            await Promise.all(iocs.map(restore));
            const back = await this.waitForValues(iocs, true, 90 * second);
            if (back.bad.length > 0) fault("PVs do not come back", { outage: name, count: back.bad.length, examples: back.bad.slice(0, 5) });
            for (const ioc of iocs) ioc.upSince = Date.now();
            log("outage", { name, iocs: iocs.map(({ name }) => name).join(""), noticed: gone.seconds, back: back.seconds });
        });
    }

    killIoc = (iocs = [this.iocs[1]]) => this.outage("restart", iocs, { cut: ioc => ioc.kill(), restore: ioc => ioc.start(), down: random() * 30 * second, limit: 5 * second });
    freezeIoc = () => this.outage("frozen", [this.iocs[2]], { cut: ioc => ioc.freeze(), restore: ioc => ioc.resume(), down: random() * 20 * second, limit: 60 * second });

    /** The page of a window loses its connection to the main process. */
    async breakConnection() {
        const { name, id } = pick(this.windows);
        await this.tdm.call("disconnect", { id });
        log("disconnect", { name });
    }

    /** All windows that show the camera must get its stream again. */
    async restartCamera() {
        const before = this.camera.viewers;
        const isClean = random() < 0.5;
        const start = performance.now();
        this.camera.restart(isClean);
        // the old connections are closed first
        await delay(second);
        const windows = this.windows.filter(({ name }) => name.startsWith("plots")).length;
        while (this.camera.viewers < windows && performance.now() - start < 30 * second) await delay(100);
        const seconds = Math.round((performance.now() - start) / 100) / 10;
        log("camera", { isClean, before, after: this.camera.viewers, seconds });
        if (this.camera.viewers < windows) fault("a camera picture does not come back", { isClean, viewers: this.camera.viewers, windows });
    }

    /** The graphics process crashes twice, then all plots must be there again. */
    async loseGraphics() {
        await this.locks.use(["measure"], async () => {
            for (const wait of [20 * second, 5 * second]) {
                const { processes } = await this.tdm.call("metrics");
                process.kill(processes.find(({ type }) => type === "GPU").pid, "SIGKILL");
                await delay(wait);
            }
        });
        log("event", { what: "the graphics process was killed twice" });
        await this.checkValues("plots-1");
    }

    /** The computer sleeps, the IOCs go on. */
    sleep = () => this.locks.use(this.everything, async () => {
        log("event", { what: "sleep" });
        await this.tdm.sleep(75 * second);
        const { seconds, bad } = await this.waitForValues(this.iocs, true, 60 * second);
        if (bad.length > 0) fault("PVs do not come back after the computer was asleep", { count: bad.length, examples: bad.slice(0, 5) });
        log("wake", { seconds });
    });

    // ------------------------- users -------------------------

    /** Open and close a window. */
    async churn(worker) {
        const start = Date.now();
        const macros = [["USER", worker]];
        const kind = random();
        if (kind < 0.2) {
            const channelNames = Array.from({ length: 5 }, () => `LR:A:N${Math.floor(random() * 1500)}`);
            // two windows of the same type cannot be told from each other
            const type = pick(worker === "churn-1" ? ["Probe", "PvTable", "DataViewer", "ChannelGraph"] : ["Calculator", "TextEditor", "FileBrowser", "Help", "SeqGraph", "PvMonitor"]);
            const { window, milliseconds } = await this.tdm.openUtility(type, { channelNames, fileName: "", path: this.tdm.home });
            log("open", { name: type, milliseconds: Math.round(milliseconds) });
            await delay(1000 * random());
            await this.tdm.close(window.id);
            return;
        }
        if (kind < 0.5 && this.extra.length > 0) {
            const file = pick(this.extra);
            const { window, milliseconds } = await this.tdm.open(file, { macros }).catch(error => {
                // TDM has its reason in its log if this is not a display
                this.extra = this.extra.filter(name => name !== file);
                log("event", { what: "a file did not open", file, error: error.message });
                return {};
            });
            if (window === undefined) return;
            log("open", { name: "extra", file, milliseconds: Math.round(milliseconds) });
            await delay(1000 * random());
            await this.tdm.close(window.id);
            return;
        }
        const display = pick(this.churned);
        const { window, milliseconds } = await this.tdm.open(display.file, { macros });
        const page = await this.tdm.page(window.id);
        const values = await this.waitForDisplay(page, display, start);
        log("open", { name: display.name, milliseconds: Math.round(milliseconds), values });
        if (random() < 0.2) {
            await this.tdm.call("command", { id: window.id, command: "edit-display" });
            await delay(300);
            await this.tdm.call("command", { id: window.id, command: "execute-display" });
            await this.waitForDisplay(page, display, start);
        } else if (random() < 0.2) {
            await this.tdm.call("command", { id: window.id, command: "reload-display" });
            await this.waitForDisplay(page, display, start);
        }
        await this.tdm.close(window.id);
    }

    /** @returns milliseconds until all PVs of the running IOCs have a value */
    async waitForDisplay(page, display, startOfWork) {
        const start = performance.now();
        let missing = [];
        do {
            const texts = await page.texts();
            missing = display.checks.filter(({ place, ioc }) => this.wasRunning(ioc, startOfWork) && !isValue(texts[place])).map(({ place, ioc, record }) => ({ pv: `${ioc}:${record}`, shown: texts[place] ?? "nothing" }));
            if (missing.length === 0) return Math.round(performance.now() - start);
            await delay(50);
        } while (performance.now() - start < 15000);
        fault("PVs of a new display do not connect", { display: display.name, count: missing.length, examples: missing.slice(0, 5) });
        return undefined;
    }

    /** The user follows a link to another display in the same window. */
    async navigate() {
        const start = Date.now();
        const window = this.find("linked");
        const page = await this.tdm.page(window.id);
        const index = Math.floor(random() * this.links.length), display = this.links[index];
        await page.click(50 + index * 105, 13);
        await this.tdm.until("the linked display", async () => (await this.tdm.call("title", { id: window.id })).startsWith(display.name), 10000);
        window.display = display;
        log("open", { name: "linked", milliseconds: await this.waitForDisplay(page, display, start) });
    }

    /** The user edits a display: all widgets move by a pixel and back, or are deleted, and it runs again. */
    async edit() {
        const start = Date.now();
        const { id, display } = this.find("edited");
        const page = await this.tdm.page(id);
        const command = async (command, wait = 200) => {
            await this.tdm.call("command", { id, command });
            await delay(wait);
        };
        await command("edit-display", 500);
        await command("select-all-widgets");
        if (random() < 0.5) {
            await page.focus();
            await page.key("ArrowRight");
            await delay(300);
        } else {
            await command("delete-widgets");
        }
        await command("undo", 500);
        await command("execute-display");
        await this.waitForDisplay(page, display, start);
    }

    /** The user writes to a PV. The IOC gets the value, and the display shows it. */
    async write() {
        const page = await this.tdm.page(this.find("setpoints").id);
        const { type, record, left, top, width, height } = pick(this.controls.controls);
        const ioc = this.iocs[0];
        const x = left + width / 2, y = top + height / 2;
        const shown = async () => (await page.texts())[`200,${top}`];
        await page.focus();
        let isRight;
        const before = await ioc.read(record);
        const start = performance.now();
        if (["TextEntry", "Spinner"].includes(type)) {
            const text = record.startsWith("SO") ? `text ${Math.floor(random() * 1e6)}` : String(Math.floor(random() * 100));
            await page.click(x - 20, y, { count: 3 });
            await page.type(text);
            await page.key("Enter");
            isRight = value => record.startsWith("SO") ? value === text : Number(value) === Number(text);
        } else {
            // the text of these two does not react to the mouse
            const start = await page.run(() => document.querySelector('#root input[type="checkbox"]').getBoundingClientRect().x);
            await page.click(type === "SlideButton" ? left + 15 : type === "CheckBox" ? start + 5 : x, y);
            isRight = value => value !== before;
        }
        const wait = async (description, get, isRight) => {
            for (let last; ; await delay(10)) {
                last = await get();
                if (isRight(last)) return Math.round(performance.now() - start);
                if (performance.now() - start > 5000) {
                    fault(description, { type, record, before, last });
                    return undefined;
                }
            }
        };
        const written = await wait("a written value does not reach the IOC", () => ioc.read(record), isRight);
        if (written === undefined) return;
        const value = await ioc.read(record);
        const states = { Off: "0", On: "1" };
        const visible = await wait("a display does not show a written value", shown, text => text === value || Number(states[text] ?? text) === Number(states[value] ?? value));
        log("write", { type, record, written, visible });
    }

    // ------------------------- measurements -------------------------

    async measure() {
        const metrics = await this.tdm.call("metrics");
        const windows = await this.tdm.call("windows");
        const sizes = await measureProcesses(metrics.processes.map(({ pid }) => pid));
        const names = pid => windows.filter(window => window.pid === pid).map(({ id }) => this.windows.find(window => window.id === id)?.name ?? (id === "0" ? "main window" : "other"));
        const frames = {};
        await Promise.all(this.windows.map(async ({ name, id }) => {
            try {
                frames[name] = Math.round(await (await this.tdm.page(id)).frameTime());
            } catch (error) {
                fault("a page does not answer", { name, error: error.message });
            }
        }));
        log("minute", { ...metrics, processes: metrics.processes.map(process => ({ ...process, memory: sizes.get(process.pid) ?? process.memory, names: names(process.pid) })), frames });
    }

    /** What is still there after a garbage collection */
    async measureMemory() {
        const pages = {};
        for (const { name, id } of this.windows) pages[name] = await (await this.tdm.page(id)).memory();
        const { heapUsed, external, arrayBuffers, sizes } = await this.tdm.call("metrics", { gc: true });
        log("memory", { pages, main: { heapUsed, external, arrayBuffers, sizes } });
    }

    snapshots = name => this.locks.use(this.everything, async () => {
        const folder = join(out, "snapshots");
        mkdirSync(folder, { recursive: true });
        await this.tdm.call("snapshot", { file: join(folder, `main-${name}.heapsnapshot`) }, 5 * minute);
        for (const window of ["numbers-1", "panel-2", "plots-1", "linked", "edited", "LogViewer", "DataViewer", "Casw", "CaSnooper", "ProfilesViewer", "PvMonitor"]) {
            const id = this.find(window)?.id;
            if (id !== undefined) await this.tdm.call("snapshot", { id, file: join(folder, `${window}-${name}.heapsnapshot`) }, 5 * minute);
        }
        log("event", { what: "snapshots", name });
    });

    // ------------------------- schedule -------------------------

    /** Do something again and again until the end. An error is a fault, and does not stop the others. */
    async repeat(name, period, work, { first = period * random() } = {}) {
        await this.pause(first);
        while (!this.isEnding) {
            const start = Date.now();
            try {
                await work();
            } catch (error) {
                if (!this.tdm.isRunning) return;
                fault(`${name} failed`, { error: error.stack });
            }
            await this.pause(Math.max(50, period - (Date.now() - start)));
        }
    }

    async pause(milliseconds) {
        for (const end = Date.now() + milliseconds; !this.isEnding && Date.now() < end;) await delay(Math.min(500, Math.max(1, end - Date.now())));
    }

    async run() {
        for (const ioc of this.iocs) ioc.upSince = Date.now();
        const rare = Math.min(hour, duration / 3);
        const work = [
            this.repeat("measurement", minute, () => this.locks.use(["measure"], () => this.measure()), { first: 5 * second }),
            this.repeat("memory", Math.min(10 * minute, duration / 8), () => this.locks.use(["measure"], () => this.measureMemory()), { first: Math.min(2 * minute, duration / 10) }),
            this.repeat("check", 2 * minute, () => this.checkValues(), { first: 20 * second }),
            this.repeat("restart", 6 * minute, () => this.killIoc(), { first: minute }),
            this.repeat("frozen IOC", 11 * minute, this.freezeIoc, { first: 3 * minute }),
            this.repeat("restart of all IOCs", rare, () => this.killIoc(this.iocs), { first: rare * 0.6 }),
            ...(duration < 6 * minute ? [] : [this.repeat("sleep", rare, this.sleep, { first: rare * 0.8 })]),
            this.repeat("camera", 7 * minute, () => this.locks.use(["connection", "iocs"], () => this.restartCamera()), { first: 4 * minute }),
            this.repeat("graphics", rare, () => this.loseGraphics(), { first: rare * 0.3 }),
            this.repeat("lost connection", 90 * second, () => this.locks.use(["connection"], () => this.breakConnection())),
            ...["churn-1", "churn-2"].map(worker => this.repeat(worker, second, () => this.locks.use([worker], () => this.churn(worker)))),
            this.repeat("link", 5 * second, () => this.locks.use(["navigate"], () => this.navigate())),
            this.repeat("edit", 30 * second, () => this.locks.use(["edit"], () => this.edit())),
            this.repeat("write", 4 * second, () => this.locks.use(["write"], () => this.write())),
        ];
        const end = Promise.race([delay(duration), this.tdm.exited]);
        await Promise.race([delay(duration / 6), this.tdm.exited]);
        if (this.tdm.isRunning) await this.snapshots("early").catch(error => fault("no snapshots", { error: error.message }));
        await end;
        this.isEnding = true;
        await Promise.all(work);
        if (!this.tdm.isRunning) {
            fault("TDM has ended", await this.tdm.exited);
            return;
        }
        // the last look: every IOC is there, nothing else happens
        await this.checkValues();
        await this.measure();
        await this.measureMemory();
        await this.snapshots("late").catch(error => fault("no snapshots", { error: error.message }));
        const { code, signal, milliseconds, asking } = await this.tdm.quit();
        log("event", { what: "TDM has quit", code, signal, milliseconds, asking });
        if (code !== 0) fault("TDM did not end well", { code, signal });
    }

    stop() {
        for (const ioc of this.iocs ?? []) ioc.process?.kill("SIGKILL");
        this.tdm?.process?.kill("SIGKILL");
    }
}

const sum = (list, key) => list.reduce((total, item) => total + item[key], 0);

/** Ports that no program uses for TCP or UDP, all different. They are below those that the system gives to other sockets. */
async function freePorts(count) {
    const ports = [];
    while (ports.length < count) {
        const port = 20000 + Math.floor(Math.random() * 12000);
        const socket = createSocket("udp4");
        const isFree = await new Promise(done => {
            socket.once("listening", () => done(true)).once("error", () => done(false));
            socket.bind(port, host);
        });
        await new Promise(done => socket.close(done));
        if (isFree && !ports.includes(port)) ports.push(port);
    }
    return ports;
}

async function startAll() {
    const run = new LongRun();
    // the computer stays awake for as long as this program runs
    if (process.platform === "darwin") spawn("/usr/bin/caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" }).unref();
    process.on("exit", () => run.stop());
    for (const name of ["SIGINT", "SIGTERM"]) process.on(name, () => process.exit(1));
    writeFileSync(join(out, "run.json"), JSON.stringify({ pid: process.pid, started: new Date().toISOString(), hours: options.hours, size: options.size, seed: options.seed }));
    await run.start();
    await run.run();
    log("problems", { kinds: Object.fromEntries([...run.tdm.problems].sort((a, b) => b[1] - a[1])) });
}

startAll().then(() => process.exit(0), error => {
    fault("the long run has failed", { error: error.stack });
    process.exit(1);
});
