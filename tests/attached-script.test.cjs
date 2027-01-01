const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const child_process = require("node:child_process");
const { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
require("./support/electron.cjs");
const { until } = require("./support/tdm.cjs");
const { built } = require("./support/main.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { DisplayWindowAttachedScript } = built("mainProcess/windows/DisplayWindow/DisplayWindowAttachedScript");

function createScript(t, pythonCommand) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-script-"));
    const errors = [];
    const main = {
        getProfiles: () => ({ getSelectedProfile: () => ({ getEntry: () => pythonCommand }) }),
        getWsPvServer: () => ({ closeConnections() {} }),
    };
    const script = new DisplayWindowAttachedScript({
        getId: () => "1-1",
        getWindowAgentsManager: () => ({ getMainProcess: () => main, preloadedDisplayWindowAgent: undefined }),
        showError: messages => errors.push(messages[0]),
    });
    t.after(() => {
        script.terminateWebSocketClientThread();
        removeFolder(folder);
    });
    return { script, errors, folder };
}

/** Replace the start of programs by a record of what would be started. */
function recordSpawns(t) {
    const spawns = [];
    t.mock.method(child_process, "spawn", (program, args) => {
        const child = Object.setPrototypeOf(new EventEmitter(), child_process.ChildProcess.prototype);
        Object.assign(child, { pid: 1000 + spawns.length, killed: 0, kill() { this.killed++; } });
        spawns.push({ program, args, child });
        return child;
    });
    return spawns;
}

test("the Python Command is a program, or a program with options", t => {
    const spawns = recordSpawns(t);
    createScript(t, "python3").script.createWebSocketClientThread(9527, "/ops/a.py");
    createScript(t, `"/opt/my tools/python" -u -X dev`).script.createWebSocketClientThread(9527, "/ops/a.py");

    const { folder } = createScript(t);
    const withSpace = join(folder, "my python");
    writeFileSync(withSpace, "");
    createScript(t, withSpace).script.createWebSocketClientThread(9527, "/ops/a.py");
    assert.deepEqual(spawns.map(({ program, args }) => [program, ...args]), [
        ["python3", "/ops/a.py", "9527", "1-1"],
        ["/opt/my tools/python", "-u", "-X", "dev", "/ops/a.py", "9527", "1-1"],
        [withSpace, "/ops/a.py", "9527", "1-1"],
    ]);
});

test("a script is only listed while it runs", t => {
    const spawns = recordSpawns(t);
    const { script, errors } = createScript(t, "python3");
    const listed = () => [script.getWindowAttachedScriptName(), script.getWindowAttachedScriptPid()];
    script.createWebSocketClientThread(9527, "/ops/a.py");
    assert.deepEqual(listed(), ["/ops/a.py", 1000]);
    script.createWebSocketClientThread(9527, "/ops/b.py");
    assert.equal(spawns[0].child.killed, 1);
    // the end of the old script says nothing about the new one
    spawns[0].child.emit("exit", null);
    assert.deepEqual(listed(), ["/ops/b.py", 1001]);
    spawns[1].child.emit("exit", 1);
    assert.deepEqual(listed(), ["", undefined]);

    script.createWebSocketClientThread(9527, "/ops/c.py");
    script.terminateWebSocketClientThread();
    script.terminateWebSocketClientThread();
    assert.equal(spawns[2].child.killed, 1);
    assert.deepEqual(listed(), ["", undefined]);
    assert.deepEqual(errors, []);
});

test("a script that cannot be started is reported", async t => {
    const missing = createScript(t, undefined);
    missing.script.createWebSocketClientThread(9527, "/ops/a.py");
    assert.equal(missing.errors.length, 1);

    const wrong = createScript(t, "/no/such/python");
    wrong.script.createWebSocketClientThread(9527, "/ops/a.py");
    await until("the error of the program", () => wrong.errors.length > 0);
    assert.equal(wrong.errors.length, 1);
    assert.equal(wrong.script.getWindowAttachedScriptName(), "");

    const text = createScript(t, "python3");
    text.script.createWebSocketClientThread(9527, "/ops/a.txt");
    assert.equal(text.errors[0], `Failed to execute command "/ops/a.txt" from this window.`);
});

test("real scripts get the port and the window", { skip: process.platform === "win32" }, async t => {
    const { script, errors, folder } = createScript(t);
    const jsOutput = join(folder, "js.txt"), jsScript = join(folder, "a.js");
    writeFileSync(jsScript, `const { workerData } = require("worker_threads");
        require("fs").writeFileSync(${JSON.stringify(jsOutput)}, workerData.port + " " + workerData.displayWindowId);`);
    script.createWebSocketClientThread(9527, jsScript);
    assert.equal(script.getWindowAttachedScriptPid(), process.pid);
    await until("the end of the worker", () => script.getWindowAttachedScriptName() === "");
    assert.equal(readFileSync(jsOutput, "utf-8"), "9527 1-1");

    const program = join(folder, "program"), pyOutput = join(folder, "py.txt");
    writeFileSync(program, `#!/bin/sh\necho "$@" > "${pyOutput}"\n`);
    chmodSync(program, 0o755);
    const python = createScript(t, `${program} -u`);
    python.script.createWebSocketClientThread(9527, "/ops/a.py");
    await until("the end of the program", () => python.script.getWindowAttachedScriptName() === "" && existsSync(pyOutput));
    assert.equal(readFileSync(pyOutput, "utf-8"), "-u /ops/a.py 9527 1-1\n");
    assert.deepEqual([...errors, ...python.errors], []);
});
