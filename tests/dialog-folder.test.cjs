// The folder where the native file dialogs begin. Only the dialogs themselves are replaced.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { until, electron } = require("./support/tdm.cjs");
const { dist } = require("./support/main.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { app, dialog } = electron;

const modules = ["mainProcess/windows/WindowFileAccess", "mainProcess/file/lastDialogFolder"].map(name => join(dist, `${name}.js`));

/** TDM after a start: nothing is known but what is stored. Returns a function that creates the file access of one window. */
function startAgain() {
    for (const name of modules) delete require.cache[name];
    const { WindowFileAccess } = require(modules[0]);
    return () => new WindowFileAccess({ getWindowAgentsManager: () => ({ getMainProcess: () => ({ getMainProcessMode: () => "desktop" }) }) });
}

function createFolders(t) {
    const root = fs.mkdtempSync(join(tmpdir(), "tdm-dialogs-"));
    t.after(() => removeFolder(root));
    const userData = join(root, "user data");
    t.mock.method(app, "getPath", () => userData);
    const [ops, notes] = ["ops", "notes"].map(name => join(root, name));
    for (const folder of [userData, ops, notes]) fs.mkdirSync(folder);
    return { root, userData, ops, notes };
}

/** The user chooses this file, or cancels. Returns where the dialogs began. */
function answerDialogs(t) {
    const user = { choice: undefined, begins: [] };
    const answer = async ({ defaultPath }) => {
        user.begins.push(defaultPath);
        return { canceled: user.choice === undefined, filePath: user.choice ?? "", filePaths: user.choice === undefined ? [] : [user.choice] };
    };
    t.mock.method(dialog, "showOpenDialog", answer);
    t.mock.method(dialog, "showSaveDialog", answer);
    return user;
}

test("a file dialog begins where the user has chosen a file last, in any window and after a restart", async t => {
    const { ops, notes } = createFolders(t);
    const user = answerDialogs(t);
    const openWindow = startAgain();
    const first = openWindow(), second = openWindow();

    user.choice = join(ops, "a.tdl");
    await first.selectFileToOpen("tdl");
    user.choice = undefined; // a cancelled dialog changes nothing
    await second.selectFileToSave({ title: "save image" });
    await second.selectFileToSave({ defaultPath: "data.json" });
    // the folder of a converted display
    await second.selectFileToSave({ defaultPath: join(notes, "pump.tdl") });
    assert.deepEqual(user.begins, ["", ops, join(ops, "data.json"), join(notes, "pump.tdl")]);

    user.choice = join(notes, "a.pdf");
    await second.selectFileToSave({});
    await first.selectFileToOpen("db");
    await startAgain()().selectFileToOpen("tdl");
    assert.deepEqual(user.begins.slice(4), [ops, notes, notes]);

    // a chosen folder is selected in the folder that the user saw
    user.choice = join(ops, "sub");
    await first.selectFileToOpen("file-converter", ["openDirectory"]);
    await first.selectFileToOpen("file-converter", ["openDirectory"]);
    assert.equal(user.begins.at(-1), ops);
});

test("the last folder is not used when it is gone, and a folder that cannot be stored is used until TDM ends", async t => {
    const { userData, ops } = createFolders(t);
    const user = answerDialogs(t);
    const files = startAgain()();
    fs.rmSync(userData, { recursive: true });
    user.choice = join(ops, "a.tdl");
    assert.equal(await files.selectFileToOpen("tdl"), user.choice);
    await files.selectFileToOpen("tdl");
    fs.rmSync(ops, { recursive: true });
    // the name without a folder, not a file in the folder above with the name of the missing folder
    await files.selectFileToSave({ defaultPath: "data.json" });
    await files.selectFileToOpen("tdl");
    fs.writeFileSync(ops, "a file");
    await files.selectFileToOpen("tdl");
    assert.deepEqual(user.begins, ["", ops, "data.json", "", ""]);
});

test("the last one of two file dialogs that are open together counts", async t => {
    const { ops, notes } = createFolders(t);
    const answers = [], begins = [];
    t.mock.method(dialog, "showOpenDialog", ({ defaultPath }) => {
        begins.push(defaultPath);
        return new Promise(resolve => answers.push(name => resolve({ canceled: false, filePaths: [name] })));
    });
    const openWindow = startAgain();
    const first = openWindow(), second = openWindow();
    const a = first.selectFileToOpen("tdl");
    await until("the first dialog", () => answers.length === 1);
    const b = second.selectFileToOpen("tdl");
    await until("the second dialog", () => answers.length === 2);
    answers[1](join(ops, "b.tdl"));
    assert.equal(await b, join(ops, "b.tdl"));
    answers[0](join(notes, "a.tdl"));
    assert.equal(await a, join(notes, "a.tdl"));
    const c = second.selectFileToOpen("tdl");
    await until("the third dialog", () => answers.length === 3);
    answers[2](join(notes, "c.tdl"));
    await c;
    assert.deepEqual(begins, ["", "", notes]);
});

test("a disk that does not answer does not keep the file dialogs away, and is asked only once", async t => {
    const { ops } = createFolders(t);
    const user = answerDialogs(t);
    const openWindow = startAgain();
    user.choice = join(ops, "a.tdl");
    await openWindow().selectFileToOpen("tdl");
    user.choice = undefined;
    const lookup = Promise.withResolvers();
    const { mock: stat } = t.mock.method(fs.promises, "stat", () => lookup.promise);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // each unanswered question would keep one of the four threads that read all files
    for (let i = 1; i <= 5; i++) {
        const opened = openWindow().selectFileToOpen("tdl");
        await new Promise(setImmediate);
        assert.equal(user.begins.length, i);
        t.mock.timers.tick(2000);
        await opened;
        assert.deepEqual([user.begins.at(-1), stat.callCount()], ["", 1]);
    }
    // the disk is back
    lookup.resolve({ isDirectory: () => true });
    await new Promise(setImmediate);
    await openWindow().selectFileToOpen("tdl");
    assert.deepEqual([user.begins.at(-1), stat.callCount()], [ops, 2]);
});

test("a dialog opens when the stored folder cannot be read", async t => {
    createFolders(t);
    const user = answerDialogs(t);
    t.mock.method(fs.promises, "readFile", () => new Promise(() => {}));
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const opened = startAgain()().selectFileToOpen("tdl");
    await new Promise(setImmediate);
    t.mock.timers.tick(2000);
    await opened;
    assert.deepEqual(user.begins, [""]);
});
