// The folder for the browser data of a TDM that is not the first one of its user. With real processes: second-instance.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const { hostname, tmpdir } = require("node:os");
const { join } = require("node:path");
const { until, electron, built } = require("./support/tdm.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { isAnotherInstanceRunning, useOwnSessionData } = built("mainProcess/global/tdmInstances");
const { app } = electron;

/** The process has ended, so nobody has this number now. */
const endedPid = spawnSync(process.execPath, ["-e", ""]).pid;

function createDataFolder(t) {
    const folder = fs.mkdtempSync(join(tmpdir(), "tdm-data-"));
    t.after(() => removeFolder(folder));
    const paths = { userData: folder };
    const replaced = { getPath: name => paths[name], setPath: (name, path) => { paths[name] = path; } };
    for (const [name, method] of Object.entries(replaced)) {
        const original = app[name];
        app[name] = method;
        t.after(() => { app[name] = original; });
    }
    return { folder, paths, others: join(folder, "Other Instances") };
}

test("the lock of Electron tells whether another TDM is running", { skip: process.platform === "win32" }, t => {
    const { folder } = createDataFolder(t);
    const lock = join(folder, "SingletonLock");
    assert.equal(isAnotherInstanceRunning(), false);
    for (const [owner, isRunning] of [
        [`${hostname()}-${process.pid}`, true], [`${hostname()}-${endedPid}`, false],
        // the home folder is on a server, the process on the other computer is not known here
        [`other-computer-${endedPid}`, true],
    ]) {
        fs.symlinkSync(owner, lock);
        assert.equal(isAnotherInstanceRunning(), isRunning, owner);
        fs.unlinkSync(lock);
    }
    fs.writeFileSync(lock, "not a link");
    assert.equal(isAnotherInstanceRunning(), false);
});

test("a second TDM gets a folder of its own for the browser data, and removes only those of ended TDMs", async t => {
    const { folder, paths, others } = createDataFolder(t);
    const own = join(others, `${hostname()}-${process.pid}`), ended = join(others, `${hostname()}-${endedPid}`);
    const running = [process.ppid];
    // the first process of the computer belongs to somebody else
    if (process.platform !== "win32") running.push(1);
    const kept = [...running.map(pid => `${hostname()}-${pid}`), `${hostname()}-2-${endedPid}`, `other-computer-${endedPid}`, `${hostname()}-notes`, "notes"].map(name => join(others, name));
    const outside = join(folder, "Cookies"), linked = join(folder, "linked");
    for (const name of [own, ended, ...kept, linked]) {
        fs.mkdirSync(name, { recursive: true });
        fs.writeFileSync(join(name, "file"), "old");
    }
    fs.writeFileSync(outside, "of the first TDM");
    const [longAgo, recent] = [`other-computer-7`, `other-computer-8`].map(name => join(others, name));
    for (const [name, days] of [[longAgo, 31], [recent, 29]]) {
        fs.mkdirSync(name);
        const time = new Date(Date.now() - days * 24 * 3600 * 1000);
        fs.utimesSync(name, time, time);
    }
    fs.symlinkSync(linked, join(ended, "link"), "junction");

    useOwnSessionData();
    assert.equal(paths.sessionData, own);
    assert.equal(paths.userData, folder);
    assert.deepEqual(fs.readdirSync(own), ["Cookies"], "an earlier process with the same number has left the other file");
    assert.equal(fs.readFileSync(join(own, "Cookies"), "utf-8"), "of the first TDM");
    await until("the old folders to disappear", () => !fs.existsSync(ended) && !fs.existsSync(longAgo));
    assert.ok(fs.existsSync(recent));
    for (const name of [...kept, linked]) assert.equal(fs.readFileSync(join(name, "file"), "utf-8"), "old", name);
    assert.equal(fs.readFileSync(outside, "utf-8"), "of the first TDM");
});

test("without a folder of its own the second TDM starts all the same", t => {
    const { paths, others } = createDataFolder(t);
    fs.writeFileSync(others, "a file");
    useOwnSessionData();
    assert.equal(paths.sessionData, undefined);
    assert.equal(fs.readFileSync(others, "utf-8"), "a file");
});
