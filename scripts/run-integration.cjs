// Runs the tests in tests/integration that need Electron. They use the program in dist/, or the packaged one if
// TDM_TEST_ASAR is set. The output of a test is only shown when it fails.
//
//     node scripts/run-integration.cjs                      all tests
//     node scripts/run-integration.cjs windows renderer     only these
const { spawn } = require("node:child_process");
const { mkdtempSync, readdirSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

const folder = join(__dirname, "../tests/integration");
const numWorkers = 4;
const timeLimit = 90 * 1000;

function findTests() {
    // epics.test.cjs and package.cjs run with node
    const names = readdirSync(folder)
        .filter(file => file.endsWith(".cjs") && !file.endsWith(".test.cjs") && file !== "package.cjs")
        .map(file => file.slice(0, -".cjs".length));
    // it takes much longer than the others, so it starts first
    return names.sort((a, b) => Number(b === "widgets") - Number(a === "widgets"));
}

/** @returns {Promise<boolean>} true if the test has passed */
function run(name) {
    return new Promise(resolve => {
        const start = performance.now();
        const output = [];
        let problem = "";
        // Chromium still writes files when a test has already removed its folder. The name is short because the
        // path of a socket in it has a limit of about 100 characters.
        const temporaryFolder = mkdtempSync(join(tmpdir(), "tdm-"));
        // The colors in a picture of the page are those of the widgets on every screen. This has no effect later than here.
        const test = spawn(require("electron"), ["--force-color-profile=srgb", join(folder, name + ".cjs")], {
            stdio: ["ignore", "pipe", "pipe"],
            env: { ...process.env, TMPDIR: temporaryFolder, TEMP: temporaryFolder, TMP: temporaryFolder },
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
            rmSync(temporaryFolder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
            if (code !== 0) problem ||= signal === null ? `exit code ${code}` : `ended by ${signal}`;
            const seconds = ((performance.now() - start) / 1000).toFixed(1);
            console.log(problem === "" ? `passed  ${name} (${seconds} s)` : `${Buffer.concat(output)}\nFAILED  ${name} (${seconds} s): ${problem}`);
            resolve(problem === "");
        });
    });
}

async function runAll(names) {
    const waiting = [...names];
    const failed = [];
    const work = async () => {
        while (waiting.length > 0) {
            const name = waiting.shift();
            if (!await run(name)) failed.push(name);
        }
    };
    await Promise.all(Array.from({ length: numWorkers }, work));
    if (failed.length > 0) console.log(`${failed.length} of ${names.length} integration tests failed: ${failed.join(", ")}`);
    process.exitCode = failed.length > 0 ? 1 : 0;
}

const names = process.argv.slice(2);
runAll(names.length > 0 ? names : findTests());
