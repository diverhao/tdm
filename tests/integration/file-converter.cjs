// Run with Electron: the File Converter window with real mouse and keyboard, its real thread, and files in a temporary
// folder. Only the dialog of the operating system is replaced.
const assert = require("node:assert/strict");
const { dialog } = require("electron");
const { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, sep } = require("node:path");
const { HiddenDisplay, runWithElectron } = require("../support/hidden-display.cjs");
const { built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { EdlFileConverterThread } = built("mainProcess/file/EdlFileConverterThread");
const { UtilityWindowFactory } = built("mainProcess/windows/UtilityWindow/UtilityWindowFactory");

const bob = text => `<display version="2.0.0"><name>${text}</name><widget type="label" version="2.0.0"><text>${text}</text></widget></display>`;
const highlighted = "rgb(188, 215, 251)";
/** The name of a file without the folder of the test, also on Windows with "/" */
const withoutRoot = (root, fileName) => fileName.replace(root + sep, "").replaceAll(sep, "/");
const manyFiles = 4000;

async function openWindow(root) {
    const display = await HiddenDisplay.open({}, { width: 1050, height: 800 });
    const thread = new EdlFileConverterThread(display.ioc.main);
    display.ioc.main.getEdlFileConverterThread = () => thread;
    for (const event of ["file-converter-command", "select-a-file"]) display.allowed.add(event);
    await display.load({ Canvas: UtilityWindowFactory.creatUtilityBlankTdl("FileConverter").Canvas }, { utilityType: "FileConverter", fileName: "" });
    // the clipboard of the user is not touched
    await display.run(() => { window.copied = []; navigator.clipboard.writeText = async text => { copied.push(text); }; });

    const center = async (text, selector = "#root *, #element-prompt *") => {
        const { x, y, width, height } = await display.until(`"${text}"`, async () => (await display.find(selector)).findLast(element => element.text?.trim() === text));
        return [x + width / 2, y + height / 2];
    };
    const user = {
        center,
        click: async (text, options) => display.click(...await center(text), options),
        /** Click at the start of a cell, long names are cut */
        clickCell: async (text, options) => {
            const cell = (await display.find("#root div")).findLast(element => element.text?.trim() === text);
            await display.click(cell.x + 20, cell.y + cell.height / 2, options);
        },
        /** Replace the text of an input box: source, destination, depth or filter */
        async type(index, text) {
            const { x, y, height } = (await display.find("input"))[index];
            await display.click(x + 15, y + height / 2);
            await display.devtools("Input.dispatchKeyEvent", { type: "keyDown", key: "a", commands: ["selectAll"] });
            await display.key("Backspace");
            for (const character of text) await display.devtools("Input.insertText", { text: character });
            await display.key("Enter");
        },
        inputs: async () => (await display.find("input")).map(({ value }) => value),
        /** The lines that are drawn: cells without the folder of the test, and whether the line is selected */
        async lines() {
            const lines = await display.run(() => [...document.querySelectorAll("#root div")]
                .filter(({ style, children }) => style.minHeight === "21px" && children.length === 5)
                .map(line => ({ cells: [...line.children].map(cell => cell.innerText.trim()), color: line.style.backgroundColor })));
            return lines.slice(1).map(({ cells, color }) => ({ cells: cells.map(cell => withoutRoot(root, cell)), isSelected: color === highlighted }));
        },
        selected: async () => (await user.lines()).filter(({ isSelected }) => isSelected).map(({ cells: [index] }) => index),
        prompt: () => display.run(() => document.getElementById("element-prompt")?.innerText ?? ""),
        /** Press Start and wait for the message at the end */
        async convert() {
            await user.click("Start");
            // a busy computer needs long for all files
            const message = await display.until("the message", user.prompt, 60000);
            await user.click("OK");
            return message;
        },
        menu: actionName => {
            const { widgetKey } = display.requests.findLast(({ event }) => event === "file-converter-command").data;
            display.agent.sendFromMainProcess("widget-specific-action", { widgetKey, actionName });
            return display.settle();
        },
        requests: event => display.requests.filter(request => request.event === event).map(({ data }) => data),
    };
    return { display, thread, user };
}

async function run(root) {
    const folder = name => join(root, name);
    for (const name of ["src/sub", "dest", "many", "all"]) mkdirSync(folder(name), { recursive: true });
    for (const name of ["a", "b", "c"]) writeFileSync(folder(`src/${name}.bob`), bob(name));
    writeFileSync(folder("src/broken.bob"), "<display>");
    writeFileSync(folder("src/sub/d.bob"), bob("d"));
    for (let i = 0; i < manyFiles; i++) writeFileSync(folder(`many/${String(i).padStart(4, "0")}.bob`), bob(i));
    const { display, thread, user } = await openWindow(root);

    const isTooWide = () => display.run(() => [...document.querySelectorAll("#root div")].some(({ style, scrollWidth, clientWidth }) => style.overflowY === "scroll" && scrollWidth > clientWidth));
    assert.equal(await isTooWide(), false, "all columns are in view");

    // ----------------- source, destination and depth -----------------
    if (process.platform === "linux") {
        // a dialog of Linux does not offer both files and folders, so TDM has no buttons for them
        assert.doesNotMatch(await display.text(), /Select a f/);
        await user.type(0, folder("src"));
        await user.type(1, folder("dest"));
    } else {
        const dialogs = [];
        dialog.showOpenDialog = async options => {
            dialogs.push(options.properties);
            return dialogs.length === 3 ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [folder(dialogs.length === 1 ? "src" : "dest")] };
        };
        await user.click("Select a file or folder");
        await user.click("Select a folder");
        await display.until("the answers", async () => (await user.inputs())[1] !== "");
        await user.click("Select a folder");
        assert.ok(dialogs[1].includes("openDirectory") && !dialogs[1].includes("openFile"), "the destination is a folder");
        if (process.platform === "darwin") assert.deepEqual(dialogs[0], ["openFile", "openDirectory"]);
    }
    // the last dialog was cancelled, that changes nothing
    assert.deepEqual(await user.inputs(), [folder("src"), folder("dest"), "1", ""]);
    await user.type(2, "x-2");
    assert.equal((await user.inputs())[2], "2");

    // -------------------- a run with a broken file --------------------
    const message = await user.convert();
    assert.match(message, /1 of 5 files failed\./);
    assert.match(message, /broken\.bob: Error: Unclosed root tag/);
    const lines = (await user.lines()).map(({ cells }) => cells);
    assert.deepEqual(lines.map(cells => cells.slice(0, 4)), [
        ["0", "src/a.bob", "dest/a.tdl", "success"], ["1", "src/b.bob", "dest/b.tdl", "success"], ["2", "src/broken.bob", "dest/broken.tdl", "failed"],
        ["3", "src/c.bob", "dest/c.tdl", "success"], ["4", "src/sub/d.bob", "dest/sub/d.tdl", "success"],
    ]);
    for (const cells of lines) assert.match(cells[4], /^\d+ ms$/);
    assert.equal(existsSync(folder("dest/broken.tdl")), false);

    // ------------------------ open a result ------------------------
    await user.clickCell(folder("dest/b.tdl"));
    assert.deepEqual(user.requests("open-tdl-file").map(({ tdlFileNames }) => tdlFileNames), [[folder("dest/b.tdl")]]);
    await user.clickCell(folder("dest/b.tdl"), { button: "right" });
    assert.deepEqual(user.requests("show-context-menu")[0].options.contextMenuTexts, ["Copy selected data", "Copy all data", "Save selected data", "Save all data", "Unselect data"]);
    await user.clickCell(folder("dest/b.tdl"), { button: "middle" });
    await user.clickCell(folder("dest/broken.tdl"));
    await user.clickCell(folder("dest/b.tdl"), { modifiers: ["ctrl"] });
    assert.equal(user.requests("open-tdl-file").length, 1, "only a click on a finished file opens it");
    const place = async (text, dx = 20) => {
        const { x, y } = (await display.find("#root div")).findLast(element => element.text?.trim() === text);
        return [x + dx, y + 8];
    };
    assert.equal(await display.cursor(...await place(folder("dest/b.tdl"))), "pointer");
    assert.notEqual(await display.cursor(...await place(folder("dest/broken.tdl"))), "pointer");

    // ----------------- select, copy, save, and the filter -----------------
    const copied = async action => {
        await user.menu(action);
        return JSON.parse(await display.run("copied.at(-1)")).map(({ destFileName }) => withoutRoot(root, destFileName));
    };
    await user.clickCell(folder("src/a.bob"));
    assert.deepEqual(await user.selected(), ["0"]);
    await user.clickCell(folder("dest/c.tdl"), { modifiers: ["shift"] });
    assert.deepEqual(await user.selected(), ["0", "1", "2", "3"]);
    assert.equal(user.requests("open-tdl-file").length, 1);
    await user.type(3, "B.");
    assert.deepEqual((await user.lines()).map(({ cells: [index] }) => index), ["1"]);
    assert.deepEqual(await copied("Copy selected data"), ["dest/b.tdl"], "what is hidden is not copied");
    await user.menu("Save selected data");
    assert.equal((await copied("Copy all data")).length, 5);
    await user.menu("Save all data");
    assert.deepEqual(user.requests("save-data-to-file").map(({ data }) => data.length), [1, 5]);
    assert.deepEqual(Object.keys(user.requests("save-data-to-file")[0].data[0]), ["srcFileName", "destFileName", "status", "timeDurationMs"]);
    await user.menu("Unselect data");
    await user.menu("Save selected data");
    assert.equal(user.requests("save-data-to-file").length, 2, "nothing is selected");
    assert.deepEqual(await user.selected(), []);

    // the filter also works for the next run, and the source is what was typed. The old selection has no meaning any more.
    await user.type(3, "");
    await user.clickCell(folder("src/a.bob"));
    await user.type(3, "B.");
    await user.type(0, folder("src/b.bob"));
    assert.match(await user.convert(), /All files successfully converted\./);
    assert.deepEqual((await user.lines()).map(({ cells, isSelected }) => [...cells.slice(1, 4), isSelected]), [["src/b.bob", "dest/b.tdl", "success", false]]);
    await user.type(3, "nothing has this name");
    assert.deepEqual(await user.lines(), []);
    await user.type(3, "");
    assert.equal((await user.lines()).length, 1);

    // -------------------------- column width --------------------------
    const edgeOf = async () => (await place("Destination File", -2))[0];
    const [edge, y] = [await edgeOf(), (await place("Destination File"))[1]];
    await display.drag([[edge, y], [edge - 100, y]]);
    assert.equal(await edgeOf(), edge - 100);

    // ------------- many files: stop, start again, follow the end -------------
    await user.type(0, folder("many"));
    await user.type(1, folder("all"));
    await display.run(() => {
        window.redraws = 0;
        new MutationObserver(() => redraws++).observe(document.getElementById("root"), { childList: true, subtree: true });
        // the timer that counts the seconds
        window.timers = new Set();
        const { setInterval, clearInterval } = window;
        window.setInterval = (...args) => { const timer = setInterval(...args); timers.add(timer); return timer; };
        window.clearInterval = timer => { timers.delete(timer); clearInterval(timer); };
    });
    // a busy computer may have converted all files before the click on Stop arrives, then it has to be tried again
    const button = await user.center("Start");
    for (let attempt = 1; attempt <= 10; attempt++) {
        await display.click(...button);
        await display.until("some files", () => readdirSync(folder("all")).length > 20);
        await display.click(...button);
        await display.until("the end", async () => (await display.text()).includes("Start"));
        if (await user.prompt() === "") break;
        assert.match(await user.prompt(), /All files successfully converted\./);
        assert.equal(readdirSync(folder("all")).length, manyFiles);
        await user.click("OK");
        rmSync(folder("all"), { recursive: true });
        mkdirSync(folder("all"));
    }
    const stopped = await user.lines();
    assert.deepEqual([...new Set(stopped.map(({ cells }) => cells[3]))].filter(status => status !== "success" && status !== "failed"), [], "no line is still converting");
    assert.equal(await user.prompt(), "", "the user knows who has stopped it");
    assert.deepEqual([thread.getThread(), await display.run("timers.size")], [undefined, 0]);

    await display.run("redraws = 0");
    const startTime = performance.now();
    assert.match(await user.convert(), /All files successfully converted\./);
    const redrawsPerSecond = await display.run("redraws") / (performance.now() - startTime) * 1000;
    assert.equal(readdirSync(folder("all")).length, manyFiles);
    const last = (await user.lines()).at(-1).cells;
    assert.deepEqual([last[0], last[3]], [String(manyFiles - 1), "success"]);
    assert.ok((await user.lines()).length < 200, "only the lines in view are drawn");
    const { y: lastTop } = (await display.find("#root div")).findLast(({ text }) => text?.trim() === last[0]);
    assert.ok(lastTop > 400 && lastTop < 800, "the table follows the newest line");
    assert.ok(redrawsPerSecond < 30, `the table is not drawn for each file, but ${redrawsPerSecond.toFixed()} times per second`);
    assert.deepEqual(display.problems, []);
    display.close();
}

runWithElectron("File Converter", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "tdm-converter-")));
    try {
        await run(root);
    } finally {
        // when the test has failed, the thread can still write files
        removeFolder(root);
    }
});
