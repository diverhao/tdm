// The complete TDM in a process of its own, with hidden windows. See tdm-process.cjs for the other side.
const { spawn } = require("node:child_process");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { get } = require("node:http");
const { join } = require("node:path");
const { createInterface } = require("node:readline");
const { setTimeout: delay } = require("node:timers/promises");
const { Page } = require("./Page.cjs");
const { built } = require("../support/main.cjs");

/** @param limit milliseconds until the complete answer must be there */
const readJson = (url, limit = 10000) => new Promise((resolve, reject) => {
    get(url, { signal: AbortSignal.timeout(limit) }, response => {
        let text = "";
        response.on("error", reject).setEncoding("utf8").on("data", part => { text += part; }).on("end", () => {
            try {
                resolve(JSON.parse(text));
            } catch (error) {
                reject(error);
            }
        });
    }).on("error", reject);
});

class Tdm {
    /** Number of times that each kind of line was in the log, without its numbers and names */
    problems = new Map();
    isRunning = false;
    /** By window: { connecting, page }, a promise and the page when it is connected */
    _pages = new Map();
    _requests = new Map();
    _number = 0;

    /**
     * @param folder gets the home folder of TDM and the log file that it writes
     * @param onProblem gets each error of a new kind, and all that end a process
     */
    constructor(folder, onProblem) {
        this.home = join(folder, "home");
        this.logFile = join(folder, "tdm.log");
        this.onProblem = onProblem;
    }

    /** The settings of the user of this TDM: all EPICS addresses are on this computer. */
    writeProfile({ iocs, ports, displayFolder }) {
        const { generateDefaultProfile, generateForAllProfilesProfile } = built("common/ProfileCategoryGenerators");
        const profile = generateDefaultProfile();
        const settings = {
            "EPICS CA Settings": {
                EPICS_CA_AUTO_ADDR_LIST: "NO", EPICS_CA_ADDR_LIST: iocs.map(({ ca }) => `127.0.0.1:${ca}`), EPICS_CA_SERVER_PORT: String(iocs[0].ca), EPICS_CA_REPEATER_PORT: String(ports.repeater),
            },
            "EPICS PVA Settings": {
                EPICS_PVA_AUTO_ADDR_LIST: "NO", EPICS_PVA_ADDR_LIST: iocs.map(({ search }) => `127.0.0.1:${search}`), EPICS_PVA_SERVER_PORT: String(iocs[0].pva), EPICS_PVA_BROADCAST_PORT: String(ports.beacon),
            },
            "EPICS Custom Environment": { "Default Search Paths": [displayFolder], Editable: "Yes" },
        };
        for (const [category, entries] of Object.entries(settings)) {
            for (const [name, value] of Object.entries(entries)) profile[category][name].value = value;
        }
        const forAll = generateForAllProfilesProfile();
        forAll.Log["General Log File"].value = this.logFile;
        mkdirSync(join(this.home, ".tdm"), { recursive: true });
        writeFileSync(join(this.home, ".tdm/profiles.json"), JSON.stringify({ "For All Profiles": forAll, Ops: profile }));
    }

    /** @param seconds TDM ends by itself after this time, also when nobody watches it any more */
    async start({ attachPort, scriptPort, seconds }) {
        // without PATH, TDM does not find the caRepeater of an EPICS installation, which would go on after the test
        const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(EPICS|PVXS|ELECTRON)_|^PATH$/.test(name)));
        env.TDM_LONG_RUN = JSON.stringify({ home: this.home, attachPort, scriptPort, seconds });
        this.process = spawn(require("electron"), [join(__dirname, "tdm-process.cjs")], { env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
        // a message to a process that is just ending is an error of the process, too
        this.process.on("error", () => {});
        this.exited = new Promise(resolve => this.process.once("exit", (code, signal) => {
            this.isRunning = false;
            for (const { reject } of this._requests.values()) reject(new Error("TDM has ended"));
            this._requests.clear();
            resolve({ code, signal });
        }));
        // the log file of TDM has the rest
        for (const stream of [this.process.stdout, this.process.stderr]) createInterface({ input: stream }).on("line", this._handleLine);
        const ready = new Promise(resolve => this.process.on("message", ({ ready, number, result, error }) => {
            if (ready) return resolve();
            const request = this._requests.get(number);
            this._requests.delete(number);
            if (error !== undefined) request?.reject(new Error(error));
            else request?.resolve(result);
        }));
        const ended = this.exited.then(() => { throw new Error("TDM has ended at its start"); });
        ended.catch(() => {});
        await Promise.race([ready, ended]);
        this.isRunning = true;
        this._devtools = Number(readFileSync(join(this.home, "tdm/DevToolsActivePort"), "utf8").split("\n")[0]);
    }

    _handleLine = line => {
        if (!/\[(error|fatal|page-error)\]|^\(node:\d+\)|^\(Use `|Warning:/.test(line)) return;
        const kind = line.replace(/^\[[\d-]+ [\d:.]+\] /, "").replace(/https?:\/\/\S+|\/[\w./-]+/g, "<path>").replace(/"[^"]*"/g, "<text>").replace(/LR:\w+:\w+/g, "<pv>").replace(/\d+(\.\d+)?/g, "#").slice(0, 200);
        const count = (this.problems.get(kind) ?? 0) + 1;
        this.problems.set(kind, count);
        if (count === 1 || line.includes("[fatal]")) this.onProblem(line.slice(0, 1000));
    };

    /** Ask the main process, see the methods in tdm-process.cjs */
    call(method, options, limit = 60000) {
        if (!this.isRunning) return Promise.reject(new Error("TDM is not running"));
        const number = ++this._number;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this._requests.delete(number);
                reject(new Error(`TDM does not answer to ${method}`));
            }, limit);
            const settle = done => value => {
                clearTimeout(timer);
                done(value);
            };
            this._requests.set(number, { resolve: settle(resolve), reject: settle(reject) });
            this.process.send({ number, method, options });
        });
    }

    /** @returns {Promise<Page>} the page of a window, "0" is the main window */
    page(id) {
        const known = this._pages.get(id);
        if (known !== undefined && !known.page?.isClosed) return known.connecting;
        const entry = { connecting: undefined, page: undefined };
        const isWanted = () => this._pages.get(id) === entry;
        entry.connecting = this._connect(id).then(page => {
            if (isWanted()) return entry.page = page;
            page.close();
            throw new Error(`window ${id} was closed`);
        });
        entry.connecting.catch(() => { if (isWanted()) this._pages.delete(id); });
        this._pages.set(id, entry);
        return entry.connecting;
    }

    async _connect(id) {
        const targets = await readJson(`http://127.0.0.1:${this._devtools}/json/list`);
        const target = targets.find(({ type, url }) => type === "page" && (id === "0" ? url.includes("MainWindow.html") : new URL(url).searchParams.get("displayWindowId") === id));
        if (target === undefined) throw new Error(`there is no page of window ${id}`);
        return Page.connect(target.webSocketDebuggerUrl);
    }

    forget(id) {
        this._pages.get(id)?.page?.close();
        this._pages.delete(id);
    }

    /** Wait for something that becomes true. A question without an answer does not make it longer. */
    async until(description, isReady, limit = 20000) {
        let timer;
        const end = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timed out waiting for " + description)), limit); });
        try {
            for (;; await Promise.race([delay(20), end])) {
                const result = await Promise.race([isReady(), end]);
                if (result) return result;
            }
        } finally {
            clearTimeout(timer);
        }
    }

    /** @returns {Promise<{ window: any, milliseconds: number }>} the new window, as soon as its display is rendered */
    async waitForWindow(description, isIt, before, start = performance.now()) {
        const window = await this.until(description, async () => (await this.call("windows")).find(window => !window.hidden && !before.has(window.id) && window.id !== "0" && isIt(window)));
        return { window, milliseconds: performance.now() - start };
    }

    async open(file, options = {}) {
        const before = new Set((await this.call("windows")).filter(({ hidden }) => !hidden).map(({ id }) => id));
        const start = performance.now();
        await this.call("open", { file, ...options });
        // somebody else can open the same file at the same time, with other macros
        const macros = JSON.stringify(options.macros ?? []);
        return this.waitForWindow(file, window => window.file === file && window.macros === macros, before, start);
    }

    async openUtility(type, options = {}) {
        const before = new Set((await this.call("windows")).filter(({ hidden }) => !hidden).map(({ id }) => id));
        const start = performance.now();
        await this.call("openUtility", { type, options });
        return this.waitForWindow(type, window => window.utility === type, before, start);
    }

    /** Close a window. A window that has something to save asks, the user does not want to save it. */
    async close(id) {
        try {
            await this.call("close", { id });
            await this.until(`window ${id} to close`, async () => {
                if (!(await this.call("windows")).some(window => window.id === id)) return true;
                await this.answerDontSave(id);
                return false;
            });
        } finally {
            this.forget(id);
        }
    }

    /** A window asks whether it should save something before it closes. */
    async answerDontSave(id) {
        try {
            const page = await this.page(id);
            const button = await page.run(() => {
                const element = [...document.querySelectorAll("#element-prompt div")].findLast(element => element.innerText === "Don't Save");
                const { x, y, width, height } = element?.getBoundingClientRect() ?? {};
                return element && [x + width / 2, y + height / 2];
            });
            if (button) await page.click(...button);
        } catch {
            // the page has closed meanwhile
        }
    }

    /** All processes stop, as when the computer goes to sleep, and go on later. */
    async sleep(milliseconds) {
        const { processes } = await this.call("metrics");
        const signal = name => processes.forEach(({ pid }) => {
            try {
                process.kill(pid, name);
            } catch {
                // it has ended
            }
        });
        signal("SIGSTOP");
        try {
            await delay(milliseconds);
        } finally {
            signal("SIGCONT");
        }
    }

    /** @returns the exit code, the time it took, and the windows that have asked before */
    async quit() {
        const start = performance.now(), asking = [];
        await this.call("quit");
        const timer = setTimeout(() => this.process.kill("SIGKILL"), 60000);
        await delay(1000);
        while (this.isRunning) {
            const windows = await this.call("windows").catch(() => []);
            asking.push(windows.map(({ title }) => title));
            await Promise.all(windows.filter(({ hidden }) => !hidden).map(({ id }) => this.answerDontSave(id)));
            await Promise.race([delay(200), this.exited]);
        }
        clearTimeout(timer);
        return { ...await this.exited, milliseconds: Math.round(performance.now() - start), asking: asking[0] };
    }
}

module.exports = { Tdm };
