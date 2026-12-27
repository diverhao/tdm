const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { openDisplay, Log } = require("./support/renderer.cjs");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");

/** The files of a page in a web browser that has no file picker, like Firefox and Safari. */
function createPage(t, mode = "web") {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    openDisplay([]);
    const errors = [], messages = [], sent = [], inputs = [], links = [], released = [];
    document.body.appendChild = element => { element.isOnPage = true; };
    document.body.removeChild = element => { element.isOnPage = false; };
    document.createElement = name => {
        const listeners = {};
        const element = {
            style: {}, click() {}, remove() { element.isOnPage = false; },
            addEventListener: (event, listener) => { listeners[event] = listener; },
            fire: (event, files) => {
                element.files = files;
                listeners[event]({ target: element });
            },
        };
        (name === "input" ? inputs : links).push(element);
        return element;
    };
    t.mock.method(URL, "createObjectURL", () => "blob:1");
    t.mock.method(URL, "revokeObjectURL", url => released.push(url));
    t.mock.method(Log, "error", () => {});
    const file = new DisplayWindowFile({
        getMainProcessMode: () => mode, getWindowId: () => "1-1", getTdlFolder: () => "/displays",
        getIpcManager: () => ({
            sendFromRendererProcess: (event, data) => sent.push({ event, data }),
            handleDialogShowMessageBox: ({ info }) => messages.push(...info.humanReadableMessages),
            showError: messages => errors.push(...messages),
        }),
    });
    return { file, errors, messages, sent, inputs, links, released };
}

test("a local display file is opened, a wrong one is reported", async t => {
    const { file, errors, sent, inputs } = createPage(t);
    const open = async (event, files) => {
        const opened = file.openLocalTdlFileInWebMode();
        inputs.at(-1).fire(event, files);
        await opened;
        assert.equal(inputs.at(-1).isOnPage, false);
    };
    await open("cancel", []);
    assert.deepEqual([sent, errors], [[], []]);
    await open("change", [new File(['{"Canvas":{}}'], "a.tdl")]);
    assert.deepEqual(sent.map(({ event, data }) => [event, data.tdl, data.mode]), [["open-tdl-file", { Canvas: {} }, "operating"]]);
    await file.openLocalTdlFileInWebMode(new File(["<display/>"], "a.bob"));
    await file.openLocalTdlFileInWebMode({ text: () => Promise.reject(new Error("unreadable")) });
    // JSON, but not a display
    for (const contents of ['{"ordinary":"JSON"}', '{"Canvas":null}', "null", "[]"]) {
        await file.openLocalTdlFileInWebMode(new File([contents], "a.json"));
    }
    assert.equal(sent.length, 1);
    assert.equal(errors.length, 6);
});

test("the text editor gets the name and the text of a local file", async t => {
    const { file, inputs } = createPage(t);
    const updates = [];
    const widget = { getModified: () => false, updateFileContents: update => updates.push(update) };
    const selected = file.openTextFileInTextEditorInWebMode(widget);
    inputs[0].fire("change", [new File(["one"], "a.py")]);
    await selected;
    const canceled = file.openTextFileInTextEditorInWebMode(widget);
    inputs[1].fire("cancel", []);
    await canceled;
    await file.openTextFileInTextEditorInWebMode(widget, "b.py", new File(["two"], "b.py"));
    assert.deepEqual(updates.map(update => [update.fileName, update.fileContent]), [["a.py", "one"], ["b.py", "two"]]);
    assert.deepEqual(inputs.map(input => input.isOnPage), [false, false]);
});

test("downloads keep their name and release their memory", async t => {
    const { file, messages, links, released } = createPage(t);
    assert.equal(await file.downloadData(new Blob(["x"]), "/displays/pump.tdl"), false, "the page does not know whether the user cancels it");
    assert.match(messages.at(-1), /download was started/);
    await file.downloadData(new Blob(["x"]), "shot.png");
    await file.downloadData(new Blob(["x"]), "");
    await file.downloadData(new Blob(["x"]), "C:\\displays\\pump.tdl");
    // TDM writes a converted display as TDL
    file.generateTdl = () => ({});
    file.downloadTdl("/displays/pump.bob");
    assert.deepEqual(links.map(link => link.download), ["pump.tdl", "shot.png", "Untitled.tdl", "pump.tdl", "pump.tdl"]);
    assert.deepEqual(released, []);
    await nextTurn();
    t.mock.timers.tick(60000);
    assert.equal(released.length, 5);
});

test("a display that cannot be downloaded is reported", t => {
    const { file, errors, links } = createPage(t);
    file.generateTdl = () => { throw new Error("broken"); };
    file.downloadTdl("/displays/pump.tdl");
    assert.deepEqual([links, errors.length], [[], 1]);
});

test("relative names are resolved in the folder of the display, also for a file on the web server", t => {
    for (const mode of ["desktop", "web"]) {
        const { file } = createPage(t, mode);
        assert.equal(file.resolvePath("./img/logo.png"), "/displays/img/logo.png");
        assert.equal(file.resolvePath("../logo.png"), "/logo.png");
        assert.equal(file.resolvePath("logo.png", "."), "logo.png");
        assert.equal(file.resolvePath("img/logo.png", "https://a.org/page"), "https://a.org/page/img/logo.png");
        for (const name of ["/a/logo.png", "https://a.org/logo.png", "data:image/png;base64,AA=="]) {
            assert.equal(file.resolvePath(name), name);
        }
        t.mock.timers.reset();
    }
});
