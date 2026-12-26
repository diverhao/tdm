const test = require("node:test");
const assert = require("node:assert/strict");
const { homedir } = require("node:os");
const { join } = require("node:path");
require("./support/electron.cjs");
const { built } = require("./support/main.cjs");
const { ArgParser } = built("mainProcess/arg/ArgParser");
const { Log, type_log_levels } = built("common/Log");
const { isShellProcessName, processArgsAttach } = built("mainProcess/global/tdmInstances");

const settings = join(homedir(), ".tdm/profiles.json");
const defaults = {
    macros: [], settings, profile: "", alsoOpenDefaults: false, fileNames: [], attach: -1, flexibleAttach: true,
    cwd: process.cwd(), mainProcessMode: "desktop", httpServerPort: 3000, httpServerBasePath: "/", site: "lab",
};
const parse = (...options) => ArgParser.parseArgs(["/opt/tdm", ...options], "lab");

test("each command line option is parsed on its own, a wrong one does not discard the others", t => {
    t.mock.method(console, "log", () => {});
    const cases = [
        [[], {}],
        [[".", "a.tdl", "/b/c.tdl"], { fileNames: ["a.tdl", "/b/c.tdl"] }],
        [["--settings", "site.json", "--profile", "Control Room", "--also-open-defaults", "a.tdl"],
            { settings: "site.json", profile: "Control Room", alsoOpenDefaults: true, fileNames: ["a.tdl"] }],
        [["--main-process-mode", "web", "--http-server-base-path", "/tdm", "--http-server-port", "8080"],
            { mainProcessMode: "web", httpServerBasePath: "/tdm", httpServerPort: 8080 }],
        [["--main-process-mode", "web", "--web-full-access", "a.tdl"], { mainProcessMode: "web", webFullAccess: true, fileNames: ["a.tdl"] }],

        // attach
        [["--attach", "9527", "a.tdl"], { attach: 9527, flexibleAttach: false, fileNames: ["a.tdl"] }],
        [["--attach", "-1", "a.tdl"], { attach: -1, fileNames: ["a.tdl"] }],
        [["--attach", "a.tdl"], { attach: -2, fileNames: ["a.tdl"] }],
        [["--attach", "records.db"], { attach: -2, fileNames: ["records.db"] }],
        [["--attach", "12ID.db"], { attach: -2, fileNames: ["12ID.db"] }],
        [["--attach", "--profile", "Ring", "a.tdl"], { attach: -2, profile: "Ring", fileNames: ["a.tdl"] }],
        [["--settings", "site.json", "--profile", "Ring", "a.tdl", "--attach"],
            { settings: "site.json", profile: "Ring", attach: -2, fileNames: ["a.tdl"] }],

        // missing and wrong values
        [["a.tdl", "--macros"], { fileNames: ["a.tdl"] }],
        [["a.tdl", "--settings"], { fileNames: ["a.tdl"] }],
        [["--profile", "--also-open-defaults", "a.tdl"], { alsoOpenDefaults: true, fileNames: ["a.tdl"] }],
        [["--main-process-mode", "wbe", "a.tdl"], { fileNames: ["a.tdl"] }],
        [["--http-server-port", "abc", "--main-process-mode", "web"], { mainProcessMode: "web" }],
        [["--http-server-port", "70000", "a.tdl"], { fileNames: ["a.tdl"] }],

        // switches of Chromium
        [["--no-sandbox", "a.tdl", "-x"], { fileNames: ["a.tdl"] }],
    ];
    for (const [options, expected] of cases) {
        assert.deepEqual(parse(...options), { ...defaults, ...expected }, options.join(" "));
    }
});

test("an --attach port that is out of range quits TDM", t => {
    t.mock.method(console, "log", () => {});
    const exit = t.mock.method(process, "exit", () => {});
    parse("--attach", "99999");
    parse("--attach", "0");
    assert.equal(exit.mock.callCount(), 2);
});

test("macro values may be empty and may contain spaces, commas and equal signs", t => {
    t.mock.method(console, "log", () => {});
    const cases = {
        "SYS=ring, SUB_SYS=bpm": [["SYS", "ring"], ["SUB_SYS", "bpm"]],
        "SYS=ring SUB_SYS=bpm": [["SYS", "ring"], ["SUB_SYS", "bpm"]],
        "A = 1, B = 2": [["A", "1"], ["B", "2"]],
        "A=1 B=2, C=3,": [["A", "1"], ["B", "2"], ["C", "3"]],
        "A=, B=2": [["A", ""], ["B", "2"]],
        "P=,R=bpm": [["P", ""], ["R", "bpm"]],
        "DESC=Main ring, SYS=x": [["DESC", "Main ring"], ["SYS", "x"]],
        'DESC="Main ring" SYS=x': [["DESC", "Main ring"], ["SYS", "x"]],
        "A=1,B=x=y": [["A", "1"], ["B", "x=y"]],
        "LIST=1,2,3, B=4": [["LIST", "1,2,3"], ["B", "4"]],
        "nothing": [],
        "": [],
    };
    for (const [text, expected] of Object.entries(cases)) {
        assert.deepEqual(ArgParser.parseMacros(text), expected, text);
    }
});

test("only the name of a log level changes the log level", t => {
    t.mock.method(console, "log", () => {});
    const level = Log.getLogLevel();
    t.after(() => Log.setLogLevel(level));
    parse("--log-level", "2");
    assert.equal(Log.getLogLevel(), level);
    parse("--log-level", "warn");
    assert.equal(Log.getLogLevel(), type_log_levels.warn);
});

test("a shell is recognized by the name of the program, not by its folder", () => {
    for (const name of ["bash", "-bash", "rbash", "/usr/bin/zsh", "/bin/sh", "/bin/ash", "tcsh", "sshd: operator@notty"]) {
        assert.equal(isShellProcessName(name), true, name);
    }
    for (const name of ["/usr/bin/gnome-shell", "/usr/share/code/code", "/home/josh/bin/launcher", "nautilus", ""]) {
        assert.equal(isShellProcessName(name), false, name);
    }
});

test("a start from the file manager attaches to the running TDM, unless the user or the web mode says otherwise", t => {
    t.mock.method(console, "log", () => {});
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    t.after(() => Object.defineProperty(process, "platform", platform));
    // on this platform the parent process cannot be found in /proc, so it is not a shell
    Object.defineProperty(process, "platform", { ...platform, value: "linux" });
    t.mock.method(require("node:fs"), "readFileSync", () => "/usr/bin/nautilus\0--gapplication-service");
    const isTTY = process.stdin.isTTY;
    process.stdin.isTTY = false;
    t.after(() => { process.stdin.isTTY = isTTY; });

    const attach = (args, ...options) => {
        const result = { ...defaults, ...args };
        processArgsAttach(result, ["/opt/tdm", ...options]);
        return result.attach;
    };
    assert.equal(attach({}, "/a.tdl"), -2);
    assert.equal(attach({ attach: -1 }, "--attach", "-1", "/a.tdl"), -1);
    assert.equal(attach({ attach: 9527 }, "--attach", "9527", "/a.tdl"), 9527);
    assert.equal(attach({ mainProcessMode: "web" }, "--main-process-mode", "web"), -1);
});
