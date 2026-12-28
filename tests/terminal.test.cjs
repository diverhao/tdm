const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");

const { openDisplay, widgetTdl, fire, listenerCount, editing, operating } = require("./support/renderer.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
// xterm asks for the browser while it is loaded, but its buffer needs none
globalThis.self ??= globalThis;
const { Terminal: Xterm } = require("@xterm/xterm");
const { g_setWidgets1 } = require("../dist/rendererProcess/global/GlobalVariables");
const { TerminalCommands } = require("../dist/rendererProcess/widgets/Terminal/TerminalCommands");
const { TerminalFiles } = require("../dist/rendererProcess/widgets/Terminal/TerminalFiles");
const { TerminalIos } = require("../dist/rendererProcess/widgets/Terminal/TerminalIos");
const { TerminalLineEditor } = require("../dist/rendererProcess/widgets/Terminal/TerminalLineEditor");

const keys = {
    enter: "\r", tab: "\t", backspace: "\x7f", ctrlA: "\x01", ctrlC: "\x03", ctrlE: "\x05",
    up: "\x1B[A", down: "\x1B[B", right: "\x1B[C", left: "\x1B[D",
};

/** The text on the screen, one string per line: a line that is continued in the next rows is one string. */
async function readScreen(xterm) {
    await new Promise(resolve => xterm.write("", resolve));
    const { active } = xterm.buffer;
    const lines = [];
    for (let row = 0; row <= active.baseY + active.cursorY; row++) {
        const line = active.getLine(row);
        if (line.isWrapped) lines[lines.length - 1] += line.translateToString();
        else lines.push(line.translateToString());
    }
    return lines.map(line => line.trimEnd());
}

test("a line that is longer than the window can be edited like a short one", async () => {
    const xterm = new Xterm({ cols: 20, rows: 8, allowProposedApi: true });
    const editor = new TerminalLineEditor(xterm, () => "$ ");
    const press = (...pressed) => pressed.forEach(key => editor.handleKey(key));
    const text = "tcaput SYS:LONG:NAME.DESC this is a rather long description";

    editor.draw();
    press(...text);
    assert.equal(editor.getLine(), text);
    assert.deepEqual(await readScreen(xterm), ["$ " + text]);

    press(keys.ctrlA, "x", keys.right, "y", keys.backspace, keys.ctrlE, keys.left, "z", keys.backspace, keys.backspace);
    const edited = "x" + text.slice(0, -2) + text.at(-1);
    assert.equal(editor.getLine(), edited);
    assert.deepEqual(await readScreen(xterm), ["$ " + edited]);
    const end = 2 + edited.length - 1;
    assert.deepEqual([xterm.buffer.active.cursorY, xterm.buffer.active.cursorX], [Math.floor(end / 20), end % 20]);

    // nothing of the long line is left behind a short one
    press(keys.ctrlE);
    assert.equal(editor.takeLine(), edited);
    editor.addHistory("ls");
    press(keys.up);
    assert.equal(editor.getLine(), "ls");
    press(keys.up);
    assert.equal(editor.getLine(), edited);
    press(keys.down);
    assert.deepEqual(await readScreen(xterm), ["$ " + edited, "$ ls"]);
    press(keys.down, keys.down);
    assert.equal(editor.getLine(), "");
    xterm.dispose();
});

test("the cursor goes to the next row when the text ends at the last column", async () => {
    const xterm = new Xterm({ cols: 10, rows: 8, allowProposedApi: true });
    const editor = new TerminalLineEditor(xterm, () => "$ ");
    editor.draw();
    for (const key of "12345678") editor.handleKey(key);
    await readScreen(xterm);
    assert.deepEqual([xterm.buffer.active.cursorY, xterm.buffer.active.cursorX], [1, 0]);
    for (const key of ["9", keys.backspace, keys.backspace, "x"]) editor.handleKey(key);
    assert.equal(editor.getLine(), "1234567x");
    assert.deepEqual(await readScreen(xterm), ["$ 1234567x"]);
    xterm.dispose();
});

const folder = 0o040755, file = 0o100644;
const stats = (mode, more) => ({ mode, uid: 501, gid: 20, size: 2048, mtimeMs: new Date(2026, 11, 25, 11, 40, 7).getTime(), ...more });

/** Commands on a real terminal buffer. The main process, the channels and the widget tree are substitutes. */
function createTerminal(t, { mode = "desktop", tdlFileName = "/d/main.tdl", tree = {}, channels = {} } = {}) {
    const xterm = new Xterm({ cols: 120, rows: 60, allowProposedApi: true });
    const ios = new TerminalIos();
    const sent = [], editors = [], games = [], channelNames = [];
    const childrenOf = name => Object.keys(tree).filter(path => path !== name && path.slice(0, path.lastIndexOf("/")) === name).map(path => path.split("/").pop());
    const answers = {
        "os.homedir": () => "/home/me",
        "os.userInfo": () => ({ uid: 501, username: "me" }),
        "fs.readdir": name => tree[name] && childrenOf(name),
        "fs.stat": name => tree[name],
        "fs.isDirectory": name => tree[name] && (tree[name].mode & 0o170000) === 0o040000,
    };
    const client = {
        getMainProcessMode: () => mode,
        getTdlFileName: () => tdlFileName,
        getWindowId: () => "1-1",
        getIpcManager: () => ({
            sendFromRendererProcess(event, data) {
                sent.push({ event, ...data });
                if (event !== "terminal-command") return;
                const answer = answers[data.command](data.args[0]?.replace(/(?<=.)\/$/, ""));
                setImmediate(() => ios.resolveIo(data.ioId, answer === undefined ? [] : [answer]));
            },
        }),
    };
    g_setWidgets1({
        getRoot: () => ({ getDisplayWindowClient: () => client }),
        getChannelsManager: () => channels,
        getUtilityWindows: () => ({ openTextEditorWindow: options => editors.push(options.fileName) }),
    });
    const terminal = {
        getTerminal: () => xterm, getIos: () => ios, getWidgetKey: () => "Terminal_1",
        getChannelNamesLevel0: () => channelNames, setMineSweeperVisible: visible => games.push(visible),
    };
    const files = new TerminalFiles(terminal);
    const commands = new TerminalCommands(terminal, files);
    void files.initCurrentDir();
    commands.showPrompt();
    t.after(() => {
        commands.cancel();
        ios.rejectAllIos();
        xterm.dispose();
        g_setWidgets1(undefined);
    });
    const type = async (...input) => {
        for (const part of input) {
            for (const key of Object.values(keys).includes(part) ? [part] : part) commands.handleKey(key);
        }
        for (let turn = 0; turn < 30; turn++) await nextTurn();
    };
    const screen = async () => (await readScreen(xterm)).filter(line => line !== "");
    const requests = command => sent.filter(({ event, command: name }) => event === "terminal-command" && name === command);
    return { commands, files, sent, editors, games, type, screen, requests, xterm, answers, ios };
}

const prompt = "TDM Terminal $";

test("each command ends with a prompt and unknown words are reported", async t => {
    const { type, screen, editors, games, sent } = createTerminal(t);
    await type("openfoo", keys.enter, "edit a b.txt", keys.enter, "edit", keys.enter, "pwd", keys.enter, "pwd x", keys.enter,
        "constructor", keys.enter, "bossisaway", keys.enter, keys.enter);
    assert.deepEqual(await screen(), [
        `${prompt} openfoo`, "Unknown command openfoo",
        `${prompt} edit a b.txt`,
        `${prompt} edit`, "Syntax error for command edit",
        `${prompt} pwd`, "/d",
        `${prompt} pwd x`, "Unknown command pwd x",
        `${prompt} constructor`, "Unknown command constructor",
        `${prompt} bossisaway`, prompt, prompt,
    ]);
    assert.deepEqual(editors, ["/d/a b.txt"]);
    assert.deepEqual(games, [true]);
    assert.deepEqual(sent, []);
});

test("keys that are pressed while a write is waiting are handled after its answer", async t => {
    const puts = [];
    const channels = {
        writeAndReadChannel: (...args) => new Promise(resolve => puts.push({ args, resolve })),
        destroyWidgetChannels: () => { },
    };
    const { type, screen } = createTerminal(t, { channels });
    await type("tcaput SYS:X a  b", keys.enter, keys.enter, "pwd", keys.enter);
    assert.deepEqual(puts.map(({ args }) => args.slice(0, 3)), [["SYS:X", "a  b", "Terminal_1"]]);
    assert.deepEqual(await screen(), [`${prompt} tcaput SYS:X a  b`]);

    puts[0].resolve({ index: 1, choices: ["Off", "On"] });
    await type();
    assert.deepEqual(await screen(), [
        `${prompt} tcaput SYS:X a  b`, 'SYS:X     {"index":1,"choices":["Off","On"]}',
        prompt, `${prompt} pwd`, "/d", prompt,
    ]);

    // Ctrl-c gives the prompt back at once, and the late answer is not printed into the next input
    await type("tcaput SYS:X 2", keys.enter, "abc", keys.ctrlC, "ls");
    puts[1].resolve(2);
    await type();
    assert.deepEqual((await screen()).slice(-2), [`${prompt} tcaput SYS:X 2`, `${prompt} ls`]);
    assert.deepEqual(puts.map(({ args }) => args[3]()), [false, true], "whether the write is cancelled");

    // letters and signs that are not in ASCII belong to the text
    await type(keys.ctrlC, "tcaput SYS:X 20 °Cé", keys.left, keys.backspace, "µ", keys.enter);
    assert.deepEqual(puts[2].args.slice(0, 2), ["SYS:X", "20 °µé"]);
    assert.deepEqual((await screen()).slice(-1), [`${prompt} tcaput SYS:X 20 °µé`]);
});

test("tcaput takes the value as it was typed, without the blanks around it", async t => {
    const { writes, get } = await openLiveDisplay(t, {
        "ca://TEXT": { type: "STRING", value: "" }, "ca://A": { value: 5, units: "mm" },
        "ca://RAMP": { type: "ENUM", value: 2, labels: ["Ramp  A", "Ramp A", "Off"] },
    }, [widgetTdl("Terminal", "Terminal_1", { channelNames: [] })]);
    for (const [line, expected] of [
        ["tcaput ca://RAMP Ramp  A", [["ca://RAMP", 0]]], ["tcaput ca://RAMP Ramp A", [["ca://RAMP", 1]]],
        ["  tcaput   ca://TEXT   a   b  ", [["ca://TEXT", "a   b"]]], ["tcaput ca://A 7.5  mm", [["ca://A", 7.5]]],
        ["tcaput ca://A  ", []], ["tcaput", []],
    ]) {
        get("Terminal_1")._commands.executeLine(line);
        assert.deepEqual(await writes(), expected, line);
    }
});

test("commands that are waiting when editing begins are given up", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { writes, get, setMode } = await openLiveDisplay(t, { "ca://A": { value: 5 }, "ca://AWAY": { online: false } },
        [widgetTdl("Terminal", "Terminal_1", { channelNames: [] })]);
    const { _commands: commands } = get("Terminal_1");
    for (const key of "tcaget ca://AWAY\rtcaput ca://A 7\r") commands.handleKey(key);
    await writes();
    for (const mode of [editing, operating, editing]) await setMode(mode);
    t.mock.timers.tick(5000);
    assert.deepEqual(await writes(), []);
    t.mock.timers.reset();
    const lines = await readScreen(get("Terminal_1").getTerminal());
    assert.deepEqual(lines.filter(line => line.startsWith(prompt)), [`${prompt} tcaget ca://AWAY`, prompt]);
});

test("tcamonitor runs until the next command or Ctrl-c", async t => {
    const released = [];
    const values = {};
    const channels = {
        connectChannel: name => ({ name }), destroyWidgetChannels: key => released.push(key),
        keyFor: name => name && "ca://" + name, getWidgetValue: name => values["ca://" + name],
        getWidgetSeverity: () => 0, getTimeStamp: () => "now",
    };
    const { type, screen, commands } = createTerminal(t, { channels });
    await type("tcamonitor A", keys.enter);
    values["ca://A"] = 1;
    commands.printNewData(["ca://A"]);
    commands.printNewData(["ca://B"]);
    assert.deepEqual(await screen(), [`${prompt} tcamonitor A`, "A  now   1  NO_ALARM"]);
    await type("pwd", keys.enter);
    assert.deepEqual(released, ["Terminal_1"]);
    commands.printNewData(["ca://A"]);
    assert.deepEqual((await screen()).slice(-3), [`${prompt} pwd`, "/d", prompt]);
});

test("bc has its own prompt until Ctrl-d, also when the cursor is inside the line", async t => {
    const { type, screen } = createTerminal(t);
    await type("bc", keys.enter, "1=2=3", keys.enter, "12", keys.left);
    await type(keys.ctrlC, "pwd", keys.enter);
    assert.deepEqual((await screen()).slice(-6), ["bc >> 1=2=3", "Error: Syntax error", "bc >> 12", `${prompt} pwd`, "/d", prompt]);
});

test("folder and file names may contain blanks, and open uses the folder of cd", async t => {
    const tree = { "/d": stats(folder), "/d/My Displays": stats(folder), "/d/My Displays/a b.tdl": stats(file) };
    const { type, files, sent, commands } = createTerminal(t, { tree });
    await type("cd  My Displays", keys.enter, "open  a b.tdl", keys.enter);
    assert.equal(files.getCurrentDir(), "/d/My Displays");
    const { tdlFileNames, currentTdlFolder } = sent.find(({ event }) => event === "open-tdl-file");
    assert.deepEqual({ tdlFileNames, currentTdlFolder }, { tdlFileNames: ["a b.tdl"], currentTdlFolder: "/d/My Displays" });
    await type("cd /nowhere", keys.enter);
    assert.equal(files.getCurrentDir(), "/d/My Displays");
    // a click on a folder in a listing
    commands.executeLine("cd /d");
    await type();
    assert.equal(files.getCurrentDir(), "/d");
    await type("cd", keys.enter);
    assert.equal(files.getCurrentDir(), "/d", "the home folder does not exist here");
});

test("ls and l show the folder with the time of each file and clickable names", async t => {
    const tree = { "/d": stats(folder), "/d/sub": stats(folder), "/d/b.tdl": stats(file), "/d/c.txt": stats(file, { uid: 0, size: 12 }) };
    const { type, screen, xterm, requests } = createTerminal(t, { tree });
    const written = [];
    const write = xterm.write.bind(xterm);
    xterm.write = (text, callback) => { written.push(text); write(text, callback); };

    await type("ls", keys.enter);
    assert.deepEqual(await screen(), [`${prompt} ls`, "[.]", "[..]", "sub", "b.tdl", "c.txt", prompt]);
    assert.ok(written.join("").includes("\x1b]8;;[dir]/d/sub\x07"));
    await type("l", keys.enter);
    assert.deepEqual((await screen()).slice(-6, -1), [
        "[.]", "[..]",
        "rwxr-xr-x  me  20     2K  Dec 25 2026 11:40:07  sub",
        "rw-r--r--  me  20     2K  Dec 25 2026 11:40:07  b.tdl",
        "rw-r--r--  0  20    12B  Dec 25 2026 11:40:07  c.txt",
    ]);
    assert.equal(requests("os.userInfo").length, 1);

    written.length = 0;
    await type("l b.tdl", keys.enter);
    assert.ok(written.join("").includes("\x1b]8;;[tdl]/d/b.tdl\x07\x1b[1;31mb.tdl\x1b[0;37m\x1b]8;;\x07"));
    await type("l none", keys.enter);
    assert.deepEqual((await screen()).slice(-2), ["File or folder read error: cannot read file stats", prompt]);
});

test("a folder that cannot be read does not look like an empty one", async t => {
    const { type, screen, answers } = createTerminal(t, { tree: { "/d": stats(folder), "/d/empty": stats(folder) } });
    await type("ls empty", keys.enter);
    assert.deepEqual((await screen()).slice(-3), ["[.]", "[..]", prompt]);
    answers["fs.readdir"] = () => undefined;
    await type("ls empty", keys.enter, "l", keys.enter);
    assert.deepEqual((await screen()).slice(-5), [`${prompt} ls empty`, "File or folder read error.", `${prompt} l`, "File or folder read error.", prompt]);
    await type("ls e", keys.tab);
    assert.deepEqual((await screen()).at(-1), `${prompt} ls e`);
});

test("a command that is given up sends no more requests", async t => {
    const { type, commands, sent, answers, ios } = createTerminal(t, { tree: { "/d": stats(folder), "/home/me": stats(folder) } });
    const names = () => sent.splice(0).map(({ command }) => command);
    for (const [input, last] of [[["l", keys.enter], "fs.stat"], [["l", keys.enter], "os.userInfo"], [["ls ", keys.tab], "fs.stat"], [["cd", keys.enter], "os.homedir"]]) {
        const answer = answers[last];
        // the terminal is removed while it waits for this answer
        answers[last] = () => { commands.cancel(); ios.rejectAllIos(); return answer("/d"); };
        names();
        await type(keys.ctrlC, ...input);
        assert.equal(names().at(-1), last, input[0]);
        answers[last] = answer;
    }
});

test("TAB completes names and shows the folder without losing the input", async t => {
    const tree = {
        "/d": stats(folder), "/d/My Displays": stats(folder), "/d/My Displays/x.tdl": stats(file),
        "/d/motor1.tdl": stats(file), "/d/motor2.tdl": stats(file),
    };
    const { type, screen, requests, files } = createTerminal(t, { tree });
    await type("cd My", keys.tab);
    assert.deepEqual((await screen()).slice(-1), [`${prompt} cd My Displays/`]);
    await type(keys.tab);
    assert.deepEqual((await screen()).slice(-4), ["[.]", "[..]", "x.tdl", `${prompt} cd My Displays/`]);
    await type(keys.enter, "pwd", keys.enter);
    assert.equal(files.getCurrentDir(), "/d/My Displays/");
    await type("edit /d/m", keys.tab, "1", keys.tab, "x");
    assert.deepEqual((await screen()).slice(-3), ["motor1.tdl", "motor2.tdl", `${prompt} edit /d/motor1.tdl x`]);
    assert.equal(requests("fs.stat").length, 2);
});

test("the files of the server are not shown in the web mode", async t => {
    const { type, screen, sent, editors } = createTerminal(t, { mode: "web" });
    await type("ls", keys.enter, "ls ", keys.tab);
    assert.deepEqual(await screen(), [`${prompt} ls`, "Unknown command ls", `${prompt} ls`]);
    assert.deepEqual(sent, []);
    // the editor needs the whole name of a file on the server
    await type(keys.ctrlC, "edit sample.txt", keys.enter);
    assert.deepEqual(editors, ["/d/sample.txt"]);
});

test("a display on a Windows computer starts the terminal in its folder", async t => {
    const tree = { "C:\\tdl": stats(folder), "C:\\tdl\\sub": stats(folder) };
    const { type, files, sent } = createTerminal(t, { tdlFileName: "C:\\tdl\\main.tdl", tree });
    assert.equal(files.getCurrentDir(), "C:\\tdl");
    await type("cd sub", keys.enter, "cd ..", keys.enter, "open C:\\other\\a.tdl", keys.enter);
    assert.equal(files.getCurrentDir(), "C:\\tdl");
    assert.deepEqual(sent.at(-1).tdlFileNames, ["C:\\other\\a.tdl"]);
});

test("the text of a Terminal follows the width of the window in both modes", t => {
    const display = openDisplay([widgetTdl("Terminal", "Terminal_1")]);
    const fits = t.mock.method(display.get("Terminal_1")._fitAddon, "fit", () => {}).mock;
    for (const mode of [editing, operating]) {
        display.setMode(mode);
        // the window gets its new width after the switch
        const count = fits.callCount();
        fire("resize");
        assert.equal(fits.callCount(), count + 1);
    }
    display.root.dispose();
});

test("a Terminal that is replaced releases its listener, its requests and its screen", () => {
    const terminal = openDisplay([widgetTdl("Terminal", "Terminal_1")]).get("Terminal_1");
    const listeners = listenerCount("resize");
    let disposed = 0;
    const { dispose } = terminal.getTerminal();
    terminal.getTerminal().dispose = function () { disposed++; dispose.call(this); };
    const ioId = terminal.getIos().addIo("fs.stat");

    const { root, get } = openDisplay([widgetTdl("Terminal", "Terminal_1")]);
    assert.equal(disposed, 1);
    assert.deepEqual(terminal.getIos().getAllIos(), {});
    // the late answer to the old one goes to the widget with the same key
    const ios = get("Terminal_1").getIos();
    const newId = ios.addIo("os.homedir");
    ios.resolveIo(ioId, [{ mode: 0 }]);
    assert.notEqual(ios.getIo(newId), undefined);
    ios.resolveIo(newId, ["/home/me"]);
    assert.equal(ios.getIo(newId), undefined);
    assert.equal(listenerCount("resize"), listeners);
    fire("resize");
    root.dispose();
});
