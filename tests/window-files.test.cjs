const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { copyFileSync, existsSync, mkdirSync, promises, readFileSync, rmSync, writeFileSync } = fs;
const { dirname, join, parse, resolve } = require("node:path");
const { startTdm, until, electron, built } = require("./support/tdm.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { FileReader } = built("mainProcess/file/FileReader");
const { DisplayWindowFile } = built("mainProcess/windows/DisplayWindow/DisplayWindowFile");
const { DisplayWindowTextEditor } = built("mainProcess/windows/DisplayWindow/DisplayWindowTextEditor");
const { dialog } = electron;

/** An absolute path as a part of another one, on Windows without "C:" */
const withoutDisk = path => path.slice(parse(path).root.length);

/** Answer the native file dialogs like a user, and record what they show. */
function answerDialogs(t, { save, open }) {
    const shown = [];
    t.mock.method(dialog, "showSaveDialog", async options => {
        shown.push(options);
        const filePath = typeof save === "function" ? await save(options) : save;
        return { canceled: !filePath, filePath: filePath ?? "" };
    });
    t.mock.method(dialog, "showOpenDialog", async options => {
        shown.push(options);
        return { canceled: !open, filePaths: open ? [open] : [] };
    });
    return shown;
}

/** The files of a display window without the window. */
function createFiles({ mode = "desktop", profile = {} } = {}) {
    const sent = [], errors = [];
    const main = { getMainProcessMode: () => mode, getProfiles: () => ({ getSelectedProfile: () => profile }), addCommandLineMacros: macros => macros };
    const opened = [];
    const agent = {
        getId: () => "1-1",
        getWindowAgentsManager: () => ({
            getMainProcess: () => main,
            createDisplayWindows: (...args) => opened.push(args),
            getUtilityWindowFactory: () => ({ createUtilityDisplayWindow: (...args) => opened.push(args) }),
        }),
        getDisplayWindowFile: () => files,
        getDisplayWindowTextEditor: () => textEditor,
        showError: (messages, details) => errors.push([...messages, ...details ?? []].join(" ")),
        showInputBox: info => sent.push({ event: "dialog-show-input-box", data: info }),
        sendFromMainProcess: (event, data) => sent.push({ event, data }),
        tdlFileName: "", tdl: {},
        getTdlFileName: () => agent.tdlFileName,
        getTdl: () => agent.tdl,
        setTdlFileName: name => { agent.tdlFileName = name; },
        setTdl: tdl => { agent.tdl = tdl; },
    };
    const files = new DisplayWindowFile(agent), textEditor = new DisplayWindowTextEditor(agent);
    const events = name => sent.filter(({ event }) => event === name).map(({ data }) => data);
    return { files, textEditor, agent, errors, events, opened };
}

const temporaryFolder = t => {
    const { mkdtempSync } = require("node:fs");
    const folder = mkdtempSync(join(require("node:os").tmpdir(), "tdm-files-"));
    t.after(() => removeFolder(folder));
    return folder;
};

const bobFile = resolve(__dirname, "../src/mainProcess/file/bobs/3dViewer.bob");

test("a converted Phoebus display never replaces its original file", async t => {
    const folder = temporaryFolder(t);
    const original = join(folder, "pump.bob"), converted = join(folder, "pump.tdl");
    copyFileSync(bobFile, original);
    const before = readFileSync(original);
    const { tdl, fullTdlFileName } = await FileReader.readTdlFile(original);
    const request = { windowId: "1-1", tdl, tdlFileName1: fullTdlFileName, saveId: 7 };

    const answers = [undefined, original, converted];
    const shown = answerDialogs(t, { save: () => answers.shift() });
    const { files, agent, errors, events } = createFiles();
    await files.saveTdlFile(request); // cancelled
    assert.deepEqual(errors, []);
    await files.saveTdlFile(request); // the user insists on the .bob file
    assert.equal(errors.length, 1);
    assert.deepEqual(events("tdl-file-saved"), []);
    await files.saveTdlFile(request);
    assert.deepEqual(shown.map(({ defaultPath }) => defaultPath), [converted, converted, converted]);
    assert.deepEqual(events("tdl-file-saved"), [{ newTdlFileName: converted, saveId: 7 }]);
    assert.equal(agent.tdlFileName, converted);
    assert.deepEqual((await FileReader.readTdlFile(converted)).tdl, JSON.parse(JSON.stringify(tdl)));

    const web = createFiles({ mode: "web" });
    await web.files.saveTdlFile(request);
    assert.equal(web.errors.length, 1);
    assert.equal(shown.length, 3);
    assert.deepEqual(readFileSync(original), before);

    // the Text Editor can still write such a file
    assert.equal((await files.saveFile(original, "<display/>", "text")).status, true);
    assert.equal(readFileSync(original, "utf-8"), "<display/>");
});

test("a display is saved with one property on each line, other names than .tdl are kept", async t => {
    const folder = temporaryFolder(t);
    const { files, errors } = createFiles();
    const tdl = FileReader.getBlankWhiteTdl();
    for (const name of ["a.tdl", "a.json", "b.TDL"]) {
        await files.saveTdlFile({ windowId: "1-1", tdl, tdlFileName1: join(folder, name) });
        assert.equal(readFileSync(join(folder, name), "utf-8"), JSON.stringify(tdl, null, 4));
    }
    await files.saveTdlFile({ windowId: "1-1", tdl, tdlFileName1: join(folder, "no/such/folder/a.tdl") });
    assert.equal(errors.length, 1);
});

test("a display is not saved under a name that TDM could not open", async t => {
    const folder = temporaryFolder(t);
    const tdl = FileReader.getBlankWhiteTdl();
    for (const mode of ["desktop", "web"]) {
        const { files, errors, events } = createFiles({ mode });
        // on Linux the dialog does not add the extension
        answerDialogs(t, { save: join(folder, "pump") });
        for (const name of ["pump", "pump.txt"]) await files.saveTdlFile({ windowId: "1-1", tdl, tdlFileName1: join(folder, name) });
        assert.deepEqual([fs.readdirSync(folder), events("tdl-file-saved"), errors.length], [[], [], 2]);
        assert.match(errors[0], /pump: TDM can only save it as a \.tdl file/);
        // the name of any other file is free
        assert.equal((await files.saveFile(join(folder, "log"), "x", "text")).status, true);
        rmSync(join(folder, "log"));
        t.mock.restoreAll();
    }
});

test("a display file with contents that this window does not know is not overwritten without a question", async t => {
    const folder = temporaryFolder(t);
    const file = join(folder, "a.tdl"), other = join(folder, "b.tdl");
    const [opened, edited, foreign] = ["opened", "edited", "foreign"].map(windowName => {
        const tdl = FileReader.getBlankWhiteTdl();
        tdl.Canvas.windowName = windowName;
        return tdl;
    });
    const contents = name => JSON.parse(readFileSync(name, "utf-8")).Canvas.windowName;
    for (const mode of ["desktop", "web"]) {
        const { files, agent, errors, events } = createFiles({ mode });
        const save = (tdl, tdlFileName1 = file, overwrite) => files.saveTdlFile({ windowId: "1-1", tdl, tdlFileName1, saveId: 3, overwrite });
        const questions = () => events("ask-before-overwriting");
        writeFileSync(file, JSON.stringify(opened));
        agent.tdlFileName = file;
        agent.tdl = (await FileReader.readTdlFile(file)).tdl;

        // somebody has only touched the file or changed its white space
        writeFileSync(file, JSON.stringify(opened, null, 2));
        await save(edited);
        await save(opened);
        await save(edited);
        assert.deepEqual([contents(file), questions()], ["edited", []]);

        writeFileSync(file, JSON.stringify(foreign));
        await save(opened);
        assert.equal(contents(file), "foreign");
        assert.deepEqual(questions().map(({ tdlFileName, saveId }) => [tdlFileName, saveId]), [[file, 3]]);
        assert.match(questions()[0].messages[0], /was changed after it was opened/);
        assert.equal(events("tdl-file-saved").length, 3, "it does not count as saved");
        await save(opened, file, true);
        assert.equal(contents(file), "opened");
        await save(edited);
        assert.equal(contents(file), "edited", "the question is not repeated");
        writeFileSync(file, "not a display any more");
        await save(edited);
        assert.equal(readFileSync(file, "utf-8"), "not a display any more");
        assert.equal(questions().length, 2);

        // the second request arrives before the window knows that the first one is done
        await save(edited, file, true);
        await Promise.all([save(opened), save(edited)]);
        assert.deepEqual([contents(file), questions().length], ["edited", 2]);
        await new Promise(setImmediate);
        writeFileSync(file, JSON.stringify(foreign));
        await save(opened);
        assert.deepEqual([contents(file), questions().length], ["foreign", 3]);

        // somebody has removed it
        require("node:fs").rmSync(file);
        await save(edited);
        assert.equal(contents(file), "edited");

        // another file that exists, its name was typed in a web page
        writeFileSync(other, JSON.stringify(foreign));
        await save(edited, other);
        assert.equal(contents(other), "foreign");
        assert.match(questions()[3].messages[0], /already exists/);
        await save(edited, other, true);
        assert.equal(contents(other), "edited");
        assert.equal(agent.tdlFileName, other);
        assert.deepEqual(errors, []);
    }

    // the native dialog has already asked
    writeFileSync(other, JSON.stringify(foreign));
    const shown = answerDialogs(t, { save: other });
    const { files, events } = createFiles();
    await files.saveTdlFile({ windowId: "1-1", tdl: edited, tdlFileName1: "", saveId: 1 });
    assert.equal(contents(other), "edited");
    assert.deepEqual(events("ask-before-overwriting"), []);
    assert.deepEqual(shown[0].properties, ["showOverwriteConfirmation"], "on Linux it only asks if it is told to");
});

test("a display that another TDM saves at the same moment is not replaced, the next save asks", async t => {
    const file = join(temporaryFolder(t), "a.tdl");
    const write = windowName => {
        const tdl = FileReader.getBlankWhiteTdl();
        tdl.Canvas.windowName = windowName;
        writeFileSync(file, JSON.stringify(tdl));
        return tdl;
    };
    const { files, agent, errors, events } = createFiles();
    Object.assign(agent, { tdlFileName: file, tdl: JSON.parse(JSON.stringify(write("opened"))) });
    // the new contents are in a temporary file, which does not have the name yet
    const { fsyncSync } = fs;
    const sync = t.mock.method(fs, "fsyncSync", descriptor => {
        fsyncSync(descriptor);
        write("of the other TDM");
    });
    const save = () => files.saveTdlFile({ windowId: "1-1", tdl: { ...agent.tdl }, tdlFileName1: file, saveId: 1 });
    await save();
    sync.mock.restore();
    assert.match(readFileSync(file, "utf-8"), /of the other TDM/);
    assert.match(errors.join(), /^Failed to save file .*a\.tdl/);
    assert.deepEqual([events("tdl-file-saved"), fs.readdirSync(dirname(file))], [[], ["a.tdl"]]);
    await save();
    assert.match(events("ask-before-overwriting")[0].messages[0], /was changed after it was opened/);
});

test("a cancelled dialog is not an error", async t => {
    for (const save of [undefined, ""]) {
        answerDialogs(t, { save });
        const { files, textEditor, errors, events } = createFiles();
        assert.deepEqual(await files.saveFile("", "x", "tdl"), { status: false, fileName: "", reason: "" });
        await files.saveDataToFile({ displayWindowId: "1-1", fileName: "", data: {} });
        assert.equal(await textEditor.handleSaveTextFile({ displayWindowId: "1-1", widgetKey: "TextEditor_1", fileName: "", fileContents: "x" }), false);
        await files.selectAFile({ options: { filterType: "media" } });
        await files.saveTdlFile({ windowId: "1-1", tdl: {}, tdlFileName1: "", saveId: 7 });
        // the page learns that nothing comes any more
        assert.deepEqual([errors, events("select-a-file-reply")], [[], [{ options: { filterType: "media" }, fileName: undefined }]]);
        assert.deepEqual([events("tdl-file-saved"), events("tdl-file-not-saved")], [[], [{ saveId: 7 }]]);
        t.mock.restoreAll();
    }
});

test("a window shows one file dialog at a time", async t => {
    const folder = temporaryFolder(t);
    let answer;
    const shown = answerDialogs(t, { save: () => new Promise(resolve => { answer = resolve; }) });
    const { files, errors, events } = createFiles();
    const file = join(folder, "a.json");
    const first = files.saveFile("", "first", "data-viewer");
    assert.equal((await files.saveFile("", "second", "data-viewer")).status, false);
    await until("the dialog", () => shown.length === 1);
    answer(file);
    assert.equal((await first).status, true);
    assert.equal(readFileSync(file, "utf-8"), "first");

    // the user edits the display and saves it again while the dialog is open: the file gets the newer contents
    const older = files.saveTdlFile({ windowId: "1-1", tdl: { Canvas: 1 }, tdlFileName1: "" });
    const newer = files.saveTdlFile({ windowId: "1-1", tdl: { Canvas: 2 }, tdlFileName1: "" });
    assert.equal((await files.saveFile("", "data", "data-viewer")).status, false);
    await until("the second dialog", () => shown.length === 2);
    answer(file);
    await Promise.all([older, newer]);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf-8")), { Canvas: 2 });
    assert.deepEqual([errors.length, events("tdl-file-saved").length], [0, 1]);
});

test("two text editors in a window do not share a file dialog", async t => {
    const folder = temporaryFolder(t);
    let answer;
    const shown = answerDialogs(t, { save: () => new Promise(resolve => { answer = resolve; }) });
    const { textEditor, events } = createFiles();
    const save = (widgetKey, fileContents) => textEditor.handleSaveTextFile({ displayWindowId: "1-1", widgetKey, fileName: "", fileContents });
    const file = join(folder, "a.txt");
    const first = save("TextEditor_1", "one");
    assert.equal(await save("TextEditor_2", "two"), false);
    const newer = save("TextEditor_1", "one, edited");
    await until("the dialog", () => answer);
    answer(file);
    assert.deepEqual([await first, await newer, shown.length], [false, true, 1]);
    assert.equal(readFileSync(file, "utf-8"), "one, edited");
    assert.deepEqual(events("update-text-editor-file-name").map(({ widgetKey }) => widgetKey), ["TextEditor_1"]);
});

test("a file name can end with a space", { skip: process.platform === "win32" }, async t => {
    const folder = temporaryFolder(t);
    const file = join(folder, "a.txt"), other = file + " ";
    writeFileSync(file, "one");
    writeFileSync(other, "two");
    const { files } = createFiles();
    assert.deepEqual(await files.saveFile(other, "changed", "text"), { status: true, fileName: other, reason: "" });
    assert.deepEqual([readFileSync(file, "utf-8"), readFileSync(other, "utf-8")], ["one", "changed"]);
    // it is as good as no name
    const shown = answerDialogs(t, { save: undefined });
    assert.equal((await files.saveFile(" ", "x", "text")).status, false);
    assert.equal(shown.length, 1);
});

test("in web mode an unanswered question for a file name ends as cancelled", async () => {
    const { files, events } = createFiles({ mode: "web" });
    const access = files.getFileAccess();
    const first = access.selectFileToOpen("tdl"), second = access.selectFileToOpen("tdl");
    assert.equal(await first, undefined);
    const [firstId, secondId] = events("dialog-show-input-box").map(({ questionId }) => questionId);
    // the page answers the first question while the second one is on its way
    access.answerPrompt("/ops/first.tdl", firstId);
    access.answerPrompt("/ops/a.tdl", secondId);
    assert.equal(await second, "/ops/a.tdl");
    for (const noAnswer of [undefined, ""]) {
        const question = access.selectFileToOpen("tdl");
        access.answerPrompt(noAnswer);
        assert.equal(await question, undefined);
    }
    access.answerPrompt("/too/late.tdl");
    assert.equal(events("dialog-show-input-box").length, 4);
});

test("the Text Editor does not change the bytes of a file that is not UTF-8", async t => {
    const folder = temporaryFolder(t);
    const latin1 = join(folder, "latin1.db"), utf8 = join(folder, "utf8.db"), copy = join(folder, "copy.db");
    const bytes = Buffer.from([0x45, 0x47, 0x55, 0x20, 0xb0, 0x43, 0x0d, 0x0a]);
    writeFileSync(latin1, bytes);
    writeFileSync(utf8, "EGU \u00b0C\r\n");
    const shown = answerDialogs(t, { save: copy });
    const { textEditor, events } = createFiles();
    const open = async (widgetKey, fileName) => {
        await textEditor.handleOpenTextFile({ displayWindowId: "1-1", widgetKey, openNewWindow: false, fileName, fileContent: "", manualOpen: false });
        return events("text-file-contents").at(-1);
    };
    const save = (widgetKey, fileName, fileContents, encoding) =>
        textEditor.handleSaveTextFile({ displayWindowId: "1-1", widgetKey, fileName, fileContents, encoding });

    // the page sends the encoding back with the text
    const { fileContent, encoding } = await open("TextEditor_1", latin1);
    assert.deepEqual([fileContent, encoding], ["EGU \u00b0C\r\n", "latin1"]);
    const other = await open("TextEditor_2", utf8);
    assert.deepEqual([other.fileContent, other.encoding], ["EGU \u00b0C\r\n", "utf-8"]);
    await save("TextEditor_1", latin1, "A" + fileContent, encoding);
    await save("TextEditor_2", utf8, "A" + fileContent, other.encoding);
    assert.deepEqual(readFileSync(latin1), Buffer.concat([Buffer.from("A"), bytes]));
    assert.equal(readFileSync(utf8, "utf-8"), "AEGU \u00b0C\r\n");

    // Save As
    await save("TextEditor_1", "", fileContent, encoding);
    assert.equal(shown.length, 1);
    assert.deepEqual(readFileSync(copy), bytes);
    assert.equal(events("update-text-editor-file-name").at(-1).fileName, copy);
});

test("a change made while the Text Editor is writing its temporary file survives the save", async t => {
    const folder = temporaryFolder(t);
    const fileName = join(folder, "notes.txt");
    writeFileSync(fileName, "original");
    const { textEditor, errors, events } = createFiles();
    const ids = { displayWindowId: "1-1", widgetKey: "TextEditor_1", fileName };
    await textEditor.handleOpenTextFile({ ...ids, openNewWindow: false, fileContent: "", manualOpen: false });
    const save = saveId => textEditor.handleSaveTextFile({ ...ids, fileContents: "my draft", encoding: "utf-8", saveId });
    const { fsyncSync } = fs;
    const sync = t.mock.method(fs, "fsyncSync", descriptor => {
        fsyncSync(descriptor);
        writeFileSync(fileName, "concurrent change");
    });
    assert.equal(await save(1), false);
    sync.mock.restore();
    assert.equal(readFileSync(fileName, "utf-8"), "concurrent change");
    assert.deepEqual(fs.readdirSync(folder), ["notes.txt"]);
    assert.match(errors.join(), /changed by another program/);
    assert.deepEqual(events("update-text-editor-modified-status"), []);
    assert.equal(await save(2), false);
    assert.equal(events("ask-before-overwriting")[0].tdlFileName, fileName);
});

test("the Text Editor catches a concurrent write of the same length and timestamp, including on close", async t => {
    const fileName = join(temporaryFolder(t), "notes.txt");
    const { files, textEditor } = createFiles();
    const widgetKey = "TextEditor_1";
    const replace = text => {
        writeFileSync(fileName, text);
        fs.utimesSync(fileName, 1234567890, 1234567890);
    };
    const { fsyncSync } = fs;
    t.mock.method(fs, "fsyncSync", descriptor => {
        fsyncSync(descriptor);
        replace("external");
    });
    for (const closing of [false, true]) {
        replace("original");
        textEditor.rememberContents(widgetKey, fileName, "original");
        const saved = closing
            ? (await files.saveFile(fileName, "my draft", "text", "utf-8", false, widgetKey)).status
            : await textEditor.handleSaveTextFile({ displayWindowId: "1-1", widgetKey, fileName, fileContents: "my draft" });
        assert.equal(saved, false);
        assert.equal(readFileSync(fileName, "utf-8"), "external");
    }
});

test("a text file that somebody else has changed is not overwritten without a question", async t => {
    const folder = temporaryFolder(t);
    const file = join(folder, "a.db"), created = join(folder, "new.db");
    writeFileSync(file, "\ufeffone");
    const { textEditor, files, events } = createFiles();
    const ids = { displayWindowId: "1-1", widgetKey: "TextEditor_1" };
    const open = fileName => textEditor.handleOpenTextFile({ ...ids, openNewWindow: false, fileName, fileContent: "", manualOpen: false });
    let saveId = 0;
    const save = (fileName, fileContents, more) => textEditor.handleSaveTextFile({ ...ids, fileName, fileContents, encoding: "utf-8", saveId: ++saveId, ...more });
    await open(file);
    await open(created);
    assert.equal(await save(file, "two"), true);
    assert.equal(await save(file, "two, edited"), true, "it is the text of this editor");
    assert.deepEqual(events("update-text-editor-modified-status").map(({ saveId }) => saveId), [1, 2]);
    assert.deepEqual(events("ask-before-overwriting"), []);

    writeFileSync(file, "of another window");
    writeFileSync(created, "of another program");
    assert.deepEqual([await save(file, "three"), await save(created, "three")], [false, false]);
    assert.deepEqual([file, created].map(name => readFileSync(name, "utf-8")), ["of another window", "of another program"]);
    assert.deepEqual(events("ask-before-overwriting").map(({ tdlFileName, widgetKey, messages }) => [tdlFileName, widgetKey, /was changed|already exists/.exec(messages[0])[0]]),
        [[file, "TextEditor_1", "was changed"], [created, "TextEditor_1", "already exists"]]);
    // the same when the window is closed
    const { status, question } = await files.saveFile(file, "three", "text", "utf-8", false, "TextEditor_1");
    assert.deepEqual([status, question?.length], [false, 2]);

    assert.equal(await save(file, "three", { overwrite: true }), true);
    assert.equal(await save(file, "four"), true);
    assert.equal(readFileSync(file, "utf-8"), "four");
    assert.equal((await files.saveFile(file, "five", "text", "utf-8", false, "TextEditor_1")).status, true);
    assert.equal(await save(file, "six"), true);
});

for (const order of [[0, 1], [1, 0]]) {
    test(`a Text Editor that is made anew gets the present text of its file, the ${order[0] === 0 ? "older" : "newer"} read ends first`, async t => {
        const file = join(temporaryFolder(t), "a.db");
        const { textEditor, events } = createFiles();
        const ids = { displayWindowId: "1-1", widgetKey: "TextEditor_1" };
        const { readFile } = promises;
        const finishReading = [];
        t.mock.method(promises, "readFile", async name => {
            const contents = await readFile(name);
            await new Promise(resolve => finishReading.push(resolve));
            return contents;
        });
        const reads = [];
        for (const contents of ["old", "of another program"]) {
            writeFileSync(file, contents);
            reads.push(textEditor.handleOpenTextFile({ ...ids, openNewWindow: false, fileName: file, fileContent: "", manualOpen: false }));
            await until("the read", () => finishReading.length === reads.length);
        }
        for (const index of order) {
            finishReading[index]();
            await reads[index];
        }
        // the editor takes the first answer, and only a text that is older than the file needs a question
        const [{ fileContent }] = events("text-file-contents");
        assert.equal(fileContent, "of another program");
        assert.equal(await textEditor.handleSaveTextFile({ ...ids, fileName: file, fileContents: `${fileContent}, edited`, encoding: "utf-8", saveId: 1 }), true);
    });
}

test("a text file that cannot be read is reported to the editor, a new one can be written", async t => {
    const folder = temporaryFolder(t);
    const large = join(folder, "large.db"), missing = join(folder, "new.db");
    writeFileSync(large, Buffer.alloc(20 * 1024 * 1024));
    const { textEditor, errors, events } = createFiles();
    for (const [fileName, readable] of [[large, false], ["relative.py", false], [missing, true]]) {
        await textEditor.handleOpenTextFile({
            displayWindowId: "1-1", widgetKey: "TextEditor_1", openNewWindow: false, fileName, fileContent: "", manualOpen: false,
        });
        const { fileContent, encoding, ...reply } = events("text-file-contents").at(-1);
        assert.deepEqual(reply, { displayWindowId: "1-1", widgetKey: "TextEditor_1", fileName, readable, writable: readable });
    }
    assert.equal(errors.length, 3);
});

test("a file chosen in the open dialog follows the setting for manually opened displays", async t => {
    answerDialogs(t, { open: "/ops/a.tdl" });
    for (const [manuallyEditable, mode, expected] of [[true, "operating", true], [false, "operating", false], [false, "editing", true]]) {
        const profile = {
            getEditable: () => !manuallyEditable, getManuallyOpenedTdlEditable: () => manuallyEditable, getManuallyOpenedTdlMode: () => mode,
        };
        const { files, opened } = createFiles({ profile });
        await files.openTdlFiles({ windowId: "1-1", mode: "operating", editable: false, macros: [] });
        assert.deepEqual(opened[0].slice(0, 3), [["/ops/a.tdl"], mode, expected]);
    }
});

test("a media file that cannot be read clears the previous picture, the replies keep the order", async t => {
    const folder = temporaryFolder(t);
    const picture = join(folder, "a.png");
    writeFileSync(picture, "png");
    const { files, events } = createFiles({ mode: "web" });
    await Promise.all([picture, join(folder, "missing.png"), "", join(folder, "a.exe"), picture].map(fullFileName =>
        files.getMediaContent({ fullFileName, widgetKey: "Media_1", displayWindowId: "1-1" })));
    const content = "data:image/png;base64," + Buffer.from("png").toString("base64");
    assert.deepEqual(events("get-media-content-reply").map(reply => reply.content), [content, "", "", "", content]);
});

test("a disk that does not answer holds up only the picture that is on it", async t => {
    const folder = temporaryFolder(t);
    const picture = join(folder, "a.png"), slow = join(folder, "slow.png");
    writeFileSync(picture, "png");
    writeFileSync(slow, "png");
    const { stat } = promises;
    let answer;
    t.mock.method(promises, "stat", async name => {
        if (name === slow) await new Promise(resolve => { answer = resolve; });
        return stat(name);
    });
    const { files, events } = createFiles({ mode: "web" });
    const request = (fullFileName, widgetKey) => files.getMediaContent({ fullFileName, widgetKey, displayWindowId: "1-1" });
    const waiting = [request(slow, "Media_1"), request(picture, "Media_1")];
    await request(picture, "Media_2");
    const replies = () => events("get-media-content-reply").map(({ widgetKey, fullFileName }) => [widgetKey, fullFileName]);
    assert.deepEqual(replies(), [["Media_2", picture]]);
    answer();
    await Promise.all(waiting);
    assert.deepEqual(replies().slice(1), [["Media_1", slow], ["Media_1", picture]]);
});

test("a display of a web server is saved in a file that the user chooses", async t => {
    const folder = temporaryFolder(t);
    const file = join(folder, "remote.tdl");
    const shown = answerDialogs(t, { save: file });
    const { files, agent, errors } = createFiles();
    await files.saveTdlFile({ windowId: "1-1", tdl: { Canvas: {} }, tdlFileName1: "https://a.org/displays/remote.tdl?view=1", saveId: 1 });
    assert.deepEqual([shown.map(({ defaultPath }) => defaultPath), errors, agent.tdlFileName], [["remote.tdl"], [], file]);
    assert.equal(existsSync(file), true);
});

test("a failed reload is shown and leaves the display as it is", async t => {
    const tdm = await startTdm(t);
    const file = join(tdm.folder, "a.tdl");
    const tdl = FileReader.getBlankWhiteTdl();
    writeFileSync(file, JSON.stringify(tdl));
    const display = await tdm.open(file, tdl);
    const page = display.getBrowserWindow().page;
    const reload = () => page.send("reload-tdl-file", {
        displayWindowId: display.getId(), tdlFileName: file, mode: "operating", editable: true, externalMacros: [],
    });
    const updates = page.events("new-tdl").length;

    writeFileSync(file, "{ not a display");
    reload();
    await until("the message", () => page.events("dialog-show-message-box").length === 1);
    assert.equal(page.events("dialog-show-message-box")[0].info.messageType, "error");
    assert.equal(page.events("new-tdl").length, updates);
    assert.deepEqual(display.getTdl(), tdl);

    writeFileSync(file, JSON.stringify(tdl));
    reload();
    await until("the display", () => page.events("new-tdl").length === updates + 1);
});

test("a display whose file is gone is not reloaded from a folder tree with the same path below a search path", async t => {
    const tdm = await startTdm(t);
    const original = join(tdm.folder, "ops", "pump.tdl"), copies = join(tdm.folder, "training");
    for (const [fileName, windowName] of [[original, "Pump"], [join(copies, withoutDisk(original)), "Training"]]) {
        const tdl = FileReader.getBlankWhiteTdl();
        tdl.Canvas.windowName = windowName;
        mkdirSync(dirname(fileName), { recursive: true });
        writeFileSync(fileName, JSON.stringify(tdl));
    }
    t.mock.method(tdm.main.getProfiles().getSelectedProfile(), "getSearchPaths", () => [copies]);
    const display = await tdm.open(original);
    const { page } = display.getBrowserWindow();
    const reload = () => page.send("reload-tdl-file", {
        displayWindowId: display.getId(), tdlFileName: original, mode: "operating", editable: true, externalMacros: [],
    });
    const state = () => [display.getTdlFileName(), display.getTdl().Canvas.windowName, page.events("new-tdl").length];
    reload();
    await until("the display", () => page.events("new-tdl").length === 2);
    assert.deepEqual(state(), [original, "Pump", 2]);
    rmSync(original);
    reload();
    await until("the message", () => page.events("dialog-show-message-box").length === 1);
    assert.deepEqual(page.events("dialog-show-message-box")[0].info.humanReadableMessages, [`Failed to reload ${original}`]);
    assert.deepEqual(state(), [original, "Pump", 2]);
});

test("the main window learns the name of the saved profiles file", async t => {
    const tdm = await startTdm(t);
    const page = tdm.mainWindow().page;
    const file = join(tdm.folder, "new.json");
    const shown = answerDialogs(t, { save: file });
    page.send("save-profiles-as", { modifiedProfiles: { "For All Profiles": {}, Ops: {}, Physics: {} } });
    await until("the reply", () => page.events("log-file-name").length === 1);
    assert.equal(page.events("log-file-name")[0].profilesFileName, file);
    assert.equal(tdm.main.getProfiles().getFilePath(), file);
    assert.ok("Physics" in JSON.parse(readFileSync(file, "utf-8")));

    // the user goes on editing the profiles while the dialog is open: the file gets the newest ones
    let answer;
    t.mock.method(dialog, "showSaveDialog", () => new Promise(resolve => { answer = resolve; }));
    const files = tdm.windows.getMainWindowAgent().getMainWindowFile();
    const older = files.saveProfilesAs({ modifiedProfiles: { "For All Profiles": {}, Ops: {} } });
    const newer = files.saveProfilesAs({ modifiedProfiles: { "For All Profiles": {}, Ops: {}, Linac: {} } });
    await until("the dialog", () => answer);
    answer({ canceled: false, filePath: file });
    assert.deepEqual(await Promise.all([older, newer]), [false, true]);
    assert.ok("Linac" in JSON.parse(readFileSync(file, "utf-8")));

    // the next save goes to the new file without a question
    page.send("save-profiles", { modifiedProfiles: { "For All Profiles": {}, Ops: {} } });
    await until("the last reply", () => page.events("log-file-name").length === 3);
    assert.equal(shown.length, 1);
    assert.ok(!("Physics" in JSON.parse(readFileSync(file, "utf-8"))));
    assert.ok(existsSync(tdm.settings));
});
