// The long run (tests/long-run) watches TDM for hours. A mistake in it hides a mistake in TDM, or stops everything.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const { execFileSync, spawn } = childProcess;
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { WebSocketServer } = require("ws");
const timers = require("node:timers/promises");

const folder = mkdtempSync(join(tmpdir(), "tdm-long-run-"));
process.on("exit", () => removeFolder(folder));
process.argv = [...process.argv.slice(0, 2), "--out", folder];
// the pauses of the program are 20 times shorter
const pause = timers.setTimeout;
timers.setTimeout = (time, ...more) => pause(time / 20, ...more);
// tdm.cjs in the folder takes the place of TDM
childProcess.spawn = (program, files, ...more) => files[0]?.endsWith("tdm-process.cjs") ? spawn(process.execPath, [join(folder, "tdm.cjs")], ...more) : spawn(program, files, ...more);
const { LongRun, isShown } = require("./long-run/start.cjs");
const { Ioc } = require("./long-run/Ioc.cjs");
const { Tdm } = require("./long-run/Tdm.cjs");
const { Camera } = require("./long-run/Camera.cjs");
const { comparePictures } = require("./long-run/comparePictures.cjs");
const { expectedText } = require("./long-run/records.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
timers.setTimeout = pause;
childProcess.spawn = spawn;

const logFile = join(folder, "log.jsonl");
/** The faults since the last call */
const takeFaults = () => {
    const lines = existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").map(line => JSON.parse(line)) : [];
    rmSync(logFile, { force: true });
    return lines.filter(({ kind }) => kind === "fault").map(({ what }) => what);
};

/** A run with stand-ins: the IOCs count while RUN is 1, and every window shows what `texts` returns. */
function createRun(t, { windows = ["a", "b"], texts } = {}) {
    t.mock.method(console, "log", () => {});
    takeFaults();
    const run = new LongRun(), actions = [];
    run.iocs = ["A", "B", "C"].map(name => ({
        name, generation: 0, values: { RUN: 1, SEQ: 1 }, hasEnded: false, upSince: 0,
        async write(field, value) {
            actions.push(`${name}.${field}=${value}`);
            this.values[field] = value;
        },
        async read(field) { return String(field === "SEQ" && this.values.RUN === 1 ? ++this.values.SEQ : this.values[field]); },
        async kill() { actions.push(`${name} is killed`); this.hasEnded = true; },
        async restore() { actions.push(`${name} is restored`); this.hasEnded = false; },
    }));
    const checks = [{ place: "0,0", ioc: "A", record: "N0" }];
    run.windows = windows.map(name => ({ name, id: name, display: { name, checks } }));
    run.steady = [];
    run.compareWithNewWindow = async () => {};
    const right = () => ({ "0,0": expectedText("N0", run.iocs[0].values.SEQ, 0) });
    const page = id => ({ texts: async () => (texts ?? right)(id, right) });
    run.tdm = { isRunning: true, page: async id => page(id), until: Tdm.prototype.until };
    return { run, actions, right, isCounting: () => run.iocs.map(({ values }) => values.RUN) };
}

test("the counters run again after every check, and no page is compared after that", async t => {
    let isFailing = false;
    const compared = [];
    const { run, isCounting } = createRun(t, {
        texts: async (id, right) => {
            if (id === "a" && isFailing) throw new Error("the page is gone");
            await pause(20);
            compared.push(isCounting().join(""));
            return right();
        },
    });
    await run.checkValues();
    assert.deepEqual([compared, isCounting(), takeFaults()], [["000", "000"], [1, 1, 1], []]);
    // one page fails while the other one is still being read
    isFailing = true;
    await assert.rejects(run.checkValues(), /the page is gone/);
    assert.deepEqual([compared.slice(2), isCounting(), takeFaults()], [["000"], [1, 1, 1], []]);
    // the counters of two IOCs have stopped already
    isFailing = false;
    const [, , ioc] = run.iocs;
    for (const [method, error] of [["write", /no write/], ["read", /no read/]]) {
        const mock = t.mock.method(ioc, method, async () => { mock.mock.restore(); throw new Error("no " + method); });
        await assert.rejects(run.checkValues(), error);
        assert.deepEqual([isCounting(), takeFaults()], [[1, 1, 1], []]);
    }
    await run.checkValues();
    assert.deepEqual([isCounting(), takeFaults()], [[1, 1, 1], []]);
});

test("every IOC comes back after an outage, also when something fails meanwhile", async t => {
    const { run, actions } = createRun(t);
    const [a, b, c] = run.iocs;
    const noValues = { seconds: 0, bad: [] };
    let steps = 0;
    run.waitForValues = async (_, areThere) => {
        steps++;
        if (!areThere && steps === 1) throw new Error("the page is gone");
        return noValues;
    };
    const kill = () => run.outage("restart", run.iocs, { cut: ioc => ioc.kill(), down: 1, limit: 1 });
    await assert.rejects(kill(), /the page is gone/);
    assert.deepEqual(actions.splice(0), ["A is killed", "B is killed", "C is killed", "A is restored", "B is restored", "C is restored"]);
    assert.ok([a, b, c].every(({ name }) => run.wasRunning(name, Infinity)));
    // one of them has ended by itself before
    b.hasEnded = true;
    await kill();
    assert.deepEqual([actions.splice(0).length, takeFaults()], [6, ["an IOC has ended by itself"]]);
    // nobody knows when this one is there again
    t.mock.method(c, "restore", async () => { throw new Error("it does not start"); });
    await assert.rejects(kill(), /it does not start/);
    assert.deepEqual([a, b, c].map(({ hasEnded }) => hasEnded), [false, false, true]);
    assert.equal(run.wasRunning("C", Infinity), false);
});

test("the end of an IOC is noticed at any time", { skip: process.platform === "win32" && "a script is not a program there" }, async () => {
    const ports = { ca: 1, pva: 2, search: 3, repeater: 4, beacon: 5 };
    const program = join(folder, "ioc.cjs");
    writeFileSync(program, `#!${process.execPath}\nprocess.stdin.on("data", text => {
        if (String(text).includes("exit")) process.exit(3);
        const name = String(text).match(/echo (.*)/)?.[1];
        if (name) console.log(name);
    });`, { mode: 0o755 });
    const ioc = new Ioc("A", { program, folder, ports });
    for (const endsBySelf of [true, false, false]) {
        await ioc.restore();
        assert.equal(ioc.hasEnded, false);
        if (endsBySelf) {
            await assert.rejects(ioc.command("exit"), /does not answer/);
            assert.deepEqual([ioc.hasEnded, ioc.ending], [true, { code: 3, signal: null }]);
        } else {
            ioc.freeze();
            await ioc.restore();
            assert.equal(await ioc.command("x"), "");
        }
        await ioc.kill();
        assert.equal(ioc.hasEnded, true);
    }
    assert.equal(ioc.generation, 2);
});

test("a fatal error is a fault, but not the end of the graphics process that was killed on purpose", t => {
    const { run } = createRun(t);
    const gone = "[fatal] the process GPU is gone: killed";
    run.graphicsLosses = 1;
    for (const line of ["[error] a harmless line", gone]) run.handleProblem(line);
    assert.deepEqual(takeFaults(), []);
    for (const line of [gone, "[fatal] uncaught Error: x"]) run.handleProblem(line);
    assert.deepEqual(takeFaults(), ["a fatal error", "a fatal error"]);
});

test("nobody uses a window or compares its values while it has no connection", async t => {
    const { run } = createRun(t);
    for (const [name, user] of [["setpoints", "write"], ["edited", "edit"], ["linked", "navigate"], ["panel-1", "connection"]]) {
        run.windows = [{ name, id: "1" }];
        const steps = [];
        let isConnected = false;
        run.tdm.call = async method => {
            if (method === "disconnect") steps.push("lost");
            return isConnected;
        };
        const breaking = run.breakConnection();
        const using = run.locks.use([user], async () => { steps.push("used"); });
        const checking = run.checkValues().then(() => { steps.push("checked"); });
        await pause(30);
        assert.deepEqual(steps, ["lost"], name);
        isConnected = true;
        await Promise.all([breaking, using, checking]);
        assert.deepEqual(steps, ["lost", "used", "checked"]);
    }
});

test("a window of the test is closed once, also after an error", async t => {
    const { run } = createRun(t);
    const closed = [];
    run.tdm.close = async id => { closed.push(id); };
    await run.useWindow({ window: { id: "1" } }, async () => {});
    await assert.rejects(run.useWindow({ window: { id: "2" } }, async () => { throw new Error("no page"); }), /no page/);
    assert.deepEqual([closed, takeFaults()], [["1", "2"], []]);
    run.tdm.close = async () => { throw new Error("it stays"); };
    await assert.rejects(run.useWindow({ window: { id: "3" } }, async () => { throw new Error("no page"); }), /no page/);
    assert.deepEqual(takeFaults(), ["a window does not close"]);
});

test("only a page that has done what it was told passes the check of an edit and of a reload", async t => {
    const { run } = createRun(t);
    const display = { name: "edited", checks: [{ place: "10,20", ioc: "A", record: "N0" }] };
    run.windows = [{ name: "edited", id: "1", display }];
    const until = run.tdm.until;
    run.tdm.until = (description, isReady) => until(description, isReady, 100);
    let ignored, commands, state, saved;
    const press = () => { if (ignored !== "ArrowRight") { saved = state; state = { ...state, left: 11 }; } };
    const page = {
        texts: async () => state.left === undefined ? {} : { [`${state.left},20`]: state.isEditing ? "LR:A:N0" : "1.00 mm" },
        focus: async () => {}, frameTime: async () => 0, key: async () => press(),
    };
    run.tdm.page = async () => page;
    run.tdm.call = async (_, { command }) => {
        commands.push(command);
        if (command === ignored) return;
        if (command === "edit-display") state = { ...state, isEditing: true };
        if (command === "delete-widgets") { saved = state; state = { ...state, left: undefined }; }
        if (command === "undo") state = saved;
        if (command === "execute-display") state = { ...state, isEditing: false };
    };
    const edit = async (command, timesToTry = 1) => {
        ignored = command;
        const errors = new Set();
        for (let i = 0; i < timesToTry; i++) {
            commands = [];
            state = { left: 10, isEditing: false };
            await run.edit().catch(error => errors.add(error.message.replace("timed out waiting for ", "")));
        }
        return [...errors];
    };
    // the widgets are moved or deleted at random
    assert.deepEqual(await edit(undefined, 20), []);
    assert.deepEqual(commands.at(-1), "execute-display");
    assert.deepEqual(await edit("edit-display"), ["the editing mode"]);
    assert.deepEqual(await edit("undo"), ["the widgets to come back"]);
    assert.deepEqual(await edit("ArrowRight", 12), ["the widgets to move"]);
    assert.deepEqual(await edit("delete-widgets", 12), ["the widgets to go"]);
});

test("a number that is written is never the present one, and no text is not a zero", async t => {
    for (const [text, value, expected] of [
        ["0", "0", true], ["0.00", "0", true], ["Off", "0", true], ["Off", "Off", true], ["On", "1", true], ["text 1", "text 1", true], ["-1.5", "-1.50", true],
        [undefined, "0", false], ["", "0", false], [" ", "Off", false], ["", "Off", false], ["On", "0", false], ["LR:A:BO1", "Off", false], ["text 1", "text 2", false], ["1", "2", false],
    ]) assert.equal(isShown(text, value), expected, `${text} for ${value}`);

    const { run } = createRun(t);
    const [ioc] = run.iocs, typed = [];
    run.windows = [{ name: "setpoints", id: "1" }];
    run.controls = { controls: [{ type: "Spinner", record: "AO3", left: 0, top: 0, width: 10, height: 10 }] };
    ioc.values.AO3 = 0;
    run.tdm.page = async () => ({
        focus: async () => {}, click: async () => {}, key: async () => {}, texts: async () => ({ "200,0": `${ioc.values.AO3}.00` }),
        type: async text => {
            typed.push([String(ioc.values.AO3), text]);
            ioc.values.AO3 = Number(text);
        },
    });
    for (let i = 0; i < 300; i++) await run.write();
    assert.deepEqual(typed.filter(([before, text]) => before === text), []);
    assert.deepEqual(takeFaults(), []);
});

test("the end of TDM is noticed at once, also when it is asked something while it is ending", { timeout: 20000 }, async () => {
    writeFileSync(join(folder, "tdm.cjs"), `const { mkdirSync, writeFileSync } = require("node:fs"), { home } = JSON.parse(process.env.TDM_LONG_RUN);
        mkdirSync(home + "/tdm", { recursive: true });
        writeFileSync(home + "/tdm/DevToolsActivePort", "1");
        process.on("message", ({ number, method }) => {
            process.send({ number, result: [] });
            if (method !== "quit") return;
            // a program closes its connections before it ends
            process.disconnect();
            setTimeout(() => process.exit(0), 500);
        }).send({ ready: true });`);
    const tdm = new Tdm(folder, () => {});
    await tdm.start({});
    const { code, signal, milliseconds } = await tdm.quit();
    assert.deepEqual([code, signal, tdm.isRunning], [0, null, false]);
    assert.ok(milliseconds < 10000, `${milliseconds} ms`);
});

test("a page that does not answer ends the waiting, and a window has one connection", async t => {
    const tdm = new Tdm(folder, () => {});
    await assert.rejects(tdm.until("x", () => new Promise(() => {}), 30), /timed out waiting for x/);

    // the DevTools port of Chromium
    const server = createServer((_, response) => answer(response)), sockets = new WebSocketServer({ server });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });
    const { port } = server.address();
    tdm._devtools = port;
    let numQuestions = 0;
    const list = JSON.stringify([{ type: "page", url: "file:///DisplayWindow.html?displayWindowId=7", webSocketDebuggerUrl: `ws://127.0.0.1:${port}/7` }]);
    let answer = response => {
        response.writeHead(200, { "Content-Length": 100 }).write("[");
        setTimeout(() => response.destroy(), 10);
    };
    await assert.rejects(tdm.page("7"), /aborted|socket hang up/);

    answer = response => {
        numQuestions++;
        setTimeout(() => response.end(list), 20);
    };
    const [first, second] = await Promise.all([tdm.page("7"), tdm.page("7")]);
    assert.equal(first, second);
    assert.deepEqual([numQuestions, sockets.clients.size, await tdm.page("7") === first], [1, 1, true]);
    tdm.forget("7");
    const closed = () => sockets.clients.size === 0;
    await tdm.until("the end of the connection", closed);
    // the window is closed while its page is still being connected
    const late = tdm.page("7");
    tdm.forget("7");
    await assert.rejects(late, /window 7 was closed/);
    await tdm.until("the end of the late connection", closed);
    assert.equal((await tdm.page("7")).isClosed, false);
    tdm.forget("7");
});

test("each display must get the camera again, and show it", async t => {
    const { run } = createRun(t, { windows: ["plots-1", "plots-2", "numbers"] });
    const camera = run.camera = new Camera();
    const addressOf = await camera.start();
    t.after(() => {
        camera._server.closeAllConnections();
        camera._server.close();
    });
    const { get } = require("node:http");
    const watch = name => new Promise(resolve => get(addressOf(name), response => {
        response.on("error", () => {}).resume();
        resolve();
    }).on("error", () => {}));
    let videos = ["plots-1", "plots-2"];
    run.tdm.page = async id => ({ hasVideo: async () => videos.includes(id) });
    for (const name of videos) await watch(name);
    assert.deepEqual(["plots-1", "plots-2", "short-plots"].map(camera.isWatched), [true, true, false]);
    // the half minute begins when all streams are there, and is over after some tries
    let time = 0, isWaiting = false;
    t.mock.method(performance, "now", () => isWaiting ? time : time += 3000);
    const restart = async names => {
        isWaiting = true;
        const done = run.restartCamera();
        assert.ok(!camera.isWatched("plots-1"), "the old streams do not count");
        for (const name of names) await watch(name);
        isWaiting = false;
        await done;
        return takeFaults();
    };
    assert.deepEqual(await restart(["plots-1", "plots-2"]), []);
    // a window that is only open for a short time is not one of the others
    assert.deepEqual(await restart(["plots-1", "short-plots"]), ["a camera picture does not come back"]);
    videos = ["plots-1"];
    assert.deepEqual(await restart(["plots-1", "plots-2"]), ["a camera picture does not come back"]);
});

test("pictures of different size and missing pictures are not the same", () => {
    const picture = (width, height, color = 9) => ({ isEmpty: () => width === 0, getSize: () => ({ width, height }), toBitmap: () => Buffer.alloc(width * height * 4, color) });
    const compare = (a, b, ignore) => comparePictures(a, b, { pageWidth: 8, pageHeight: 4, ignore }).different;
    assert.equal(compare(picture(8, 4), picture(8, 4)), 0);
    assert.equal(compare(picture(8, 4), picture(8, 4, 60)), 0, "a little brighter");
    assert.equal(compare(picture(8, 4), picture(8, 4, 90)), 32);
    assert.equal(compare(picture(8, 4), picture(8, 4, 90), [[0, 0, 8, 2]]), 16);
    assert.equal(compare(picture(8, 4), picture(4, 8)), -1);
    assert.equal(compare(picture(0, 0), picture(0, 0)), -1);
});

test("the report counts the processor time of processes that are replaced", t => {
    const report = mkdtempSync(join(tmpdir(), "tdm-report-"));
    t.after(() => removeFolder(report));
    const percent = processes => {
        const entries = Array.from({ length: 6 }, (_, i) => ({
            t: i * 60, kind: "minute", windows: 1, files: 1, channels: 1, external: 1, resources: {}, sizes: {}, frames: { a: 1 },
            processes: [{ pid: 1, created: 1, type: "Browser", cpu: 5, memory: 1, names: [] }, ...processes(i)],
        }));
        writeFileSync(join(report, "log.jsonl"), entries.map(entry => JSON.stringify(entry)).join("\n"));
        const text = execFileSync(process.execPath, [join(__dirname, "long-run/report.cjs"), report, "--from", "0"], { encoding: "utf8" });
        return [Number(text.split("Processor")[1].match(/^ALL +([\d.]+)/m)[1]), text.match(/(\d+) processes ended/)?.[1]];
    };
    const tab = (pid, created, cpu) => [{ pid, created, type: "Tab", cpu, memory: 1, names: ["other"] }];
    assert.deepEqual(percent(i => tab(2, 1, 12 * i)), [20, undefined]);
    assert.deepEqual(percent(i => tab(10 + i, i, 12)), [20, "5"]);
    // the same number, another process
    assert.deepEqual(percent(i => tab(2, i, 12)), [20, "5"]);
});

test("a second run does not mix its log with the first one", t => {
    writeFileSync(logFile, "first");
    t.after(() => rmSync(logFile));
    assert.throws(() => execFileSync(process.execPath, [join(__dirname, "long-run/start.cjs"), "--out", folder], { stdio: "pipe" }), ({ status, stderr }) => status === 1 && /another run/.test(stderr));
    assert.equal(readFileSync(logFile, "utf8"), "first");
});
