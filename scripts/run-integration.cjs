// Runs the tests in tests/integration that need Electron. They use the program in dist/, or the packaged one if
// TDM_TEST_ASAR is set. The output of a test is only shown when it fails.
//
//     node scripts/run-integration.cjs                      all tests
//     node scripts/run-integration.cjs windows renderer     only these
const { spawn } = require("node:child_process");
const { mkdtempSync, readdirSync } = require("node:fs");
const { availableParallelism, tmpdir } = require("node:os");
const { join } = require("node:path");
const { removeFolder } = require("../tests/support/remove-folder.cjs");

const folder = join(__dirname, "../tests/integration");
const numWorkers = Math.max(2, Math.min(4, availableParallelism()));
// the test of the memory takes 70 to 130 s on a computer with two processors, it repeats what it has measured
const timeLimit = 180 * 1000;

// They have no effect later than at the start of Electron.
const switches = [
    // the colors in a picture of the page are those of the widgets on every screen, also at the edges of the letters
    "--force-color-profile=srgb", "--disable-lcd-text",
    // and each point has 2 x 2 pixels
    "--force-device-scale-factor=2",
    // the plots need WebGL, also on a computer without a graphics card. TDM sets this itself, see startMainProcess.ts
    "--enable-unsafe-swiftshader",
    // Linux draws hidden windows almost never, unless the browser draws them by itself and does not wait for the screen.
    // For Windows see drawn-windows.cjs.
    ...(process.platform === "linux" ? ["--disable-gpu", "--disable-gpu-vsync", "--disable-frame-rate-limit"] : []),
];
// with Wayland hidden windows are never drawn, this is for the TDMs that a test starts, too
const display = process.platform === "linux" ? { WAYLAND_DISPLAY: "", XDG_SESSION_TYPE: "x11" } : {};

function findTests() {
    // epics.test.cjs and package.cjs run with node
    const names = readdirSync(folder)
        .filter(file => file.endsWith(".cjs") && !file.endsWith(".test.cjs") && file !== "package.cjs")
        .map(file => file.slice(0, -".cjs".length));
    // it takes much longer than the others, so it starts first
    return names.sort((a, b) => Number(b === "widgets") - Number(a === "widgets"));
}

/** It starts up to four TDMs at the same time. On a small computer the tests beside it would run out of time, and it, too. */
const runsAlone = name => name === "second-instance";

/** @returns {Promise<boolean>} true if the test has passed */
function run(name) {
    return new Promise(resolve => {
        const start = performance.now();
        const output = [];
        let problem = "";
        // Chromium still writes files when a test has already removed its folder. The name is short because the
        // path of a socket in it has a limit of about 100 characters.
        const temporaryFolder = mkdtempSync(join(tmpdir(), "tdm-"));
        const test = spawn(require("electron"), ["-r", join(folder, "../support/drawn-windows.cjs"), ...switches, join(folder, name + ".cjs")], {
            stdio: ["ignore", "pipe", "pipe"],
            env: { ...process.env, ...display, TMPDIR: temporaryFolder, TEMP: temporaryFolder, TMP: temporaryFolder },
        });
        test.stdout.on("data", data => output.push(data));
        test.stderr.on("data", data => output.push(data));
        test.on("error", error => problem = `${error}`);
        const timer = setTimeout(() => {
            problem = `stopped after ${timeLimit / 1000} s`;
            test.kill("SIGKILL");
        }, timeLimit);
        test.on("close", (code, signal) => {
            clearTimeout(timer);
            removeFolder(temporaryFolder);
            if (code !== 0) problem ||= signal === null ? `exit code ${code}` : `ended by ${signal}`;
            const seconds = ((performance.now() - start) / 1000).toFixed(1);
            console.log(problem === "" ? `passed  ${name} (${seconds} s)` : `${Buffer.concat(output)}\nFAILED  ${name} (${seconds} s): ${problem}`);
            resolve(problem === "");
        });
    });
}

async function runAll(names) {
    const waiting = names.filter(name => !runsAlone(name));
    const failed = [];
    const work = async () => {
        while (waiting.length > 0) {
            const name = waiting.shift();
            if (!await run(name)) failed.push(name);
        }
    };
    await Promise.all(Array.from({ length: numWorkers }, work));
    waiting.push(...names.filter(runsAlone));
    await work();
    if (failed.length > 0) console.log(`${failed.length} of ${names.length} integration tests failed: ${failed.join(", ")}`);
    process.exitCode = failed.length > 0 ? 1 : 0;
}

const names = process.argv.slice(2);
runAll(names.length > 0 ? names : findTests());
