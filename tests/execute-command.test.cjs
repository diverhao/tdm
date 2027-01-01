const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { startTdm, until, built } = require("./support/tdm.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { splitCommand } = built("mainProcess/mainProcess/splitCommand");

test("a command is split at spaces, quoted parts stay together", () => {
    const cases = {
        "ls -l /tmp": ["ls", "-l", "/tmp"],
        "  ls   -l ": ["ls", "-l"],
        '"/opt/my tools/plot" -x': ["/opt/my tools/plot", "-x"],
        '"/opt/my tools/plot"': ["/opt/my tools/plot"],
        "plot --title='Beam current' \"a b.txt\"": ["plot", "--title=Beam current", "a b.txt"],
        'plot "" x': ["plot", "", "x"],
        "C:\\tools\\plot.exe C:\\data\\a.txt": ["C:\\tools\\plot.exe", "C:\\data\\a.txt"],
        "echo it's": ["echo", "it's"],
        "": [],
        "   ": [],
    };
    for (const [command, expected] of Object.entries(cases)) {
        assert.deepEqual(splitCommand(command), expected, command);
    }
});

test("a display starts a program with its arguments and without an endless input", async t => {
    const folder = mkdtempSync(join(tmpdir(), "tdm command "));
    t.after(() => removeFolder(folder));
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const page = display.getBrowserWindow().page;

    // the program writes its arguments after it has read its input to the end
    const script = "process.stdin.resume().on('end', () => fs.writeFileSync(process.argv[1], JSON.stringify(process.argv.slice(2))))";
    const result = join(folder, "out.json");
    page.send("execute-command", { displayWindowId: page.id, command: `"${process.execPath}" -e "${script}" "${result}"  a "b c"` });
    await until("the program to end", () => existsSync(result) && readFileSync(result, "utf8") !== "");
    assert.deepEqual(JSON.parse(readFileSync(result, "utf8")), ["a", "b c"]);

    page.send("execute-command", { displayWindowId: page.id, command: join(folder, "missing") });
    await until("the error message", () => page.events("dialog-show-message-box").length === 1);
    page.send("execute-command", { displayWindowId: page.id, command: " " });
    await until("the second error message", () => page.events("dialog-show-message-box").length === 2);
});
