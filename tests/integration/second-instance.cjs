// Run with Electron: several complete TDMs of one user at the same time. They have the same data folder, so only the first
// one gets the lock of Electron. The windows are hidden, the home folder is a temporary one, and EPICS talks to this
// computer only.
//
// This program starts itself again as TDM. So it sees everything that TDM prints and how its process ends.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:net");
const { tmpdir } = require("node:os");
const { basename, dirname, join } = require("node:path");
const { createInterface } = require("node:readline");
const { setTimeout: delay } = require("node:timers/promises");
const { keepOnThisComputer } = require("../support/loopback.cjs");

/** The page of the main window is loaded and has its connection. */
const MAIN_WINDOW = "register window 0 for WebSocket IPC";
const FOCUSED = "the main window comes to the front";
const BUSY = "TDM is busy";
const timeLimit = 15 * 1000;

function startTdm(home, ...options) {
    // without PATH, TDM does not find the caRepeater of an EPICS installation, which would go on after the test
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(EPICS|PVXS)_|^PATH$/.test(name)));
    // Some of them are killed. Without this macOS would ask the user of this computer whether to open their windows again.
    const tdm = spawn(process.execPath, [__filename, "-ApplePersistenceIgnoreState", "YES"], {
        env: { ...env, TDM_TEST_HOME: home, TDM_TEST_OPTIONS: JSON.stringify(options) }, stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    const lines = [];
    let state, hasEnded = false;
    for (const stream of [tdm.stdout, tdm.stderr]) createInterface({ input: stream }).on("line", line => lines.push(line));
    tdm.on("message", message => { state = message; });
    // a message to a TDM that has just ended
    tdm.on("error", () => {});
    const ended = once(tdm, "close").then(([code]) => {
        hasEnded = true;
        return code;
    });
    const wait = async (description, isDone) => {
        for (const start = performance.now(); !await isDone(); await delay(20)) {
            assert.ok(performance.now() - start < timeLimit, `timed out waiting for ${description} of ${options.join(" ") || "TDM"}\n${lines.join("\n")}`);
        }
    };
    const count = text => lines.filter(line => line.includes(text)).length;
    const send = message => { if (tdm.connected) tdm.send(message, () => {}); };
    return {
        pid: tdm.pid, lines, ended, wait, count, send,
        hasEnded: () => hasEnded,
        prints: text => wait(text, () => count(text) > 0),
        ends: () => Promise.race([ended, delay(timeLimit).then(() => assert.fail(`TDM does not end\n${lines.join("\n")}`))]),
        /** The names of the open files, and the folder for the data of the browser. There are none if TDM has ended. */
        async ask() {
            state = undefined;
            send("ask");
            await wait("the answer", () => state !== undefined || hasEnded);
            return state ?? { files: [], sessionData: undefined };
        },
        kill: () => tdm.kill("SIGKILL"),
    };
}

const manyFiles = Array.from({ length: 10 }, (_, i) => `Pump \u6cf5 ${i}.tdl`);

async function createFiles(home) {
    const { built } = require("../support/main.cjs");
    const { FileReader } = built("mainProcess/file/FileReader");
    const { generateDefaultProfile, generateForAllProfilesProfile } = built("common/ProfileCategoryGenerators");
    for (const name of ["a.tdl", "b.tdl", "c.tdl", "d.tdl", ...manyFiles]) writeFileSync(join(home, name), JSON.stringify(FileReader.getBlankWhiteTdl()));

    // free TCP ports are also free UDP ports in practice, nobody else uses these numbers now
    const servers = Array.from({ length: 4 }, () => createServer().listen(0, "127.0.0.1"));
    await Promise.all(servers.map(server => once(server, "listening")));
    const [caServer, caRepeater, pvaServer, pvaSearch] = servers.map(server => String(server.address().port));
    await Promise.all(servers.map(server => once(server.close(), "close")));
    const profile = generateDefaultProfile();
    const settings = {
        "EPICS CA Settings": {
            EPICS_CA_AUTO_ADDR_LIST: "NO", EPICS_CA_ADDR_LIST: ["127.0.0.1"], EPICS_CA_SERVER_PORT: caServer, EPICS_CA_REPEATER_PORT: caRepeater,
        },
        "EPICS PVA Settings": {
            EPICS_PVA_AUTO_ADDR_LIST: "NO", EPICS_PVA_ADDR_LIST: ["127.0.0.1"], EPICS_PVA_SERVER_PORT: pvaServer, EPICS_PVA_BROADCAST_PORT: pvaSearch,
        },
    };
    for (const [category, entries] of Object.entries(settings)) {
        for (const [name, value] of Object.entries(entries)) profile[category][name].value = value;
    }
    mkdirSync(join(home, ".tdm"));
    writeFileSync(join(home, ".tdm/profiles.json"), JSON.stringify({ "For All Profiles": generateForAllProfilesProfile(), Ops: profile }));
}

async function useTdms(home, start, all) {
    const dataFolder = join(home, "tdm"), otherFolders = join(dataFolder, "Other Instances");
    const first = start();
    await first.prints(MAIN_WINDOW);
    assert.equal((await first.ask()).sessionData, dataFolder);

    // the browser waits one second for a database of the first one, so the second one gets its own
    const second = start();
    await second.prints(MAIN_WINDOW);
    await first.prints("second instance requests");
    assert.equal(first.count(FOCUSED), 0, "a TDM that starts by itself leaves the first one alone");
    const { sessionData } = await second.ask();
    assert.equal(dirname(sessionData), otherFolders);

    const attached = start("--attach");
    assert.equal(await attached.ends(), 0);
    assert.equal(attached.count(MAIN_WINDOW), 0);
    await first.prints(FOCUSED);
    assert.equal(second.count(FOCUSED), 0);

    // ten files with a space and a character outside of Latin-1 in their names, this failed with Electron 40
    assert.equal(await start("--attach", ...manyFiles).ends(), 0);
    await first.wait("ten files", async () => (await first.ask()).files.length === manyFiles.length);
    assert.deepEqual((await first.ask()).files.sort(), manyFiles);

    // without the first one, the next TDM gets the lock and the folder of the user
    first.send("quit");
    assert.equal(await first.ends(), 0);
    const next = start();
    await next.prints(MAIN_WINDOW);
    assert.equal((await next.ask()).sessionData, dataFolder);
    assert.equal(await start("--attach").ends(), 0);
    await next.prints(FOCUSED);

    // the folder of a TDM that has ended is removed by the next one, the others stay
    const otherComputer = join(otherFolders, `${basename(sessionData)}-1`);
    mkdirSync(otherComputer);
    const third = start();
    await third.prints(MAIN_WINDOW);
    assert.ok(existsSync(sessionData), "the second TDM is still running");
    second.kill();
    await second.ended;
    const last = start();
    await last.prints(MAIN_WINDOW);
    await last.wait("the old folder to disappear", () => !existsSync(sessionData));
    assert.ok(existsSync(otherComputer));
    assert.ok(readdirSync(otherFolders).includes(basename((await third.ask()).sessionData)));

    for (const tdm of [third, next, last]) {
        tdm.send("quit");
        assert.equal(await tdm.ends(), 0);
    }

    // nobody has the lock. Each file is opened once, whoever gets it
    const names = ["a.tdl", "b.tdl", "c.tdl"];
    const together = names.map(name => start("--attach", name));
    let opened = [];
    await together[0].wait("the files", async () => {
        opened = (await Promise.all(together.map(tdm => tdm.ask()))).flatMap(({ files }) => files);
        return opened.length >= names.length;
    });
    assert.deepEqual(opened.sort(), names);

    // The TDM that has the lock dies while the next one waits for its answer. On Linux and Windows it waits before it
    // prints its arguments.
    const running = together.filter(tdm => !tdm.hasEnded());
    for (const tdm of running) tdm.send("block");
    await Promise.all(running.map(tdm => tdm.prints(BUSY)));
    const heir = start("--attach", "d.tdl");
    await heir.prints("Welcome to use TDM");
    await delay(700);
    for (const tdm of running) tdm.kill();
    await heir.prints(MAIN_WINDOW);
    await heir.wait("the file", async () => (await heir.ask()).files.length === 1);
    assert.deepEqual((await heir.ask()).files, ["d.tdl"]);
    heir.send("quit");
    assert.equal(await heir.ends(), 0);
    assert.deepEqual(all.flatMap(({ lines }) => lines).filter(line => /\[(error|fatal)\]/.test(line)), []);
}

async function watchTdm() {
    const { app } = require("electron");
    app.dock?.hide();
    const home = realpathSync(mkdtempSync(join(tmpdir(), "tdm-second-")));
    app.setPath("userData", join(home, "observer"));
    await createFiles(home);
    const all = [];
    const start = (...options) => {
        const tdm = startTdm(home, ...options);
        all.push(tdm);
        return tdm;
    };
    try {
        await useTdms(home, start, all);
        console.log("Second instance passed: several TDMs of one user, their browser data, --attach with and without files, and a TDM that dies.");
    } finally {
        for (const tdm of all) tdm.kill();
        await Promise.all(all.map(({ ended }) => ended));
        rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
}

function runTdm() {
    const home = process.env.TDM_TEST_HOME;
    process.env.HOME = process.env.USERPROFILE = home;
    process.chdir(home);
    const { app } = require("../support/hidden-electron.cjs");
    app.setPath("userData", join(home, "tdm"));
    const { built, dist } = require("../support/main.cjs");
    app.getAppPath = () => join(dist, "..");
    keepOnThisComputer(address => console.log(`[error] UDP message to ${address}`));
    app.on("browser-window-created", (_, window) => {
        // the class of the hidden windows is not complete yet
        setImmediate(() => { window.focus = () => console.log(FOCUSED); });
    });

    let main;
    const mainProcessModule = built("mainProcess/mainProcess/MainProcess");
    const { MainProcess } = mainProcessModule;
    mainProcessModule.MainProcess = function (args) { return main = new MainProcess(args); };
    const getFiles = () => Object.values(main?.getWindowAgentsManager().getAgents() ?? {})
        .map(agent => basename(agent.getTdlFileName?.() ?? "")).filter(name => name.endsWith(".tdl"));
    const actions = {
        ask: () => process.send({ files: getFiles(), sessionData: app.getPath("sessionData") }),
        block() {
            console.log(BUSY);
            for (const start = Date.now(); Date.now() - start < timeLimit;);
        },
        quit: () => app.quit(),
    };
    process.on("message", name => actions[name]());
    // on Linux a TDM that is not started from a terminal opens its files in the first one, as from the file manager
    process.stdin.isTTY = true;
    process.argv = [process.argv[0], ".", ...JSON.parse(process.env.TDM_TEST_OPTIONS)];
    built("mainProcess/startMainProcess");
}

const fail = error => {
    console.error("Failed", error);
    require("electron").app.exit(1);
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
if (process.env.TDM_TEST_HOME !== undefined) {
    runTdm();
} else {
    const { app } = require("electron");
    app.on("window-all-closed", () => {});
    app.whenReady().then(watchTdm).then(() => app.exit(0), fail);
}
