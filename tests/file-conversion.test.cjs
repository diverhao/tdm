// The File Converter in the main process: real files in a temporary folder and its real thread
const assert = require("node:assert/strict");
const { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { basename, join, relative, sep } = require("node:path");
const { test } = require("node:test");
const { removeFolder } = require("./support/remove-folder.cjs");
const { startTdm, until, electron } = require("./support/tdm.cjs");

const bob = text => `<display version="2.0.0"><name>${text}</name><widget type="label" version="2.0.0"><text>${text}</text></widget></display>`;
const stp = "StripConfig 1.2\nStrip.Curve.0.Name val1\n";

/** @param files contents by name, a folder has an object */
function write(folder, files) {
    mkdirSync(folder, { recursive: true });
    for (const [name, contents] of Object.entries(files)) {
        if (typeof contents === "string") writeFileSync(join(folder, name), contents);
        else write(join(folder, name), contents);
    }
    return folder;
}

/** As on the other systems */
const withSlashes = fileName => fileName.replaceAll(sep, "/");
const list = folder => readdirSync(folder, { recursive: true }).map(withSlashes).sort();
const labelIn = fileName => Object.values(JSON.parse(readFileSync(fileName, "utf8"))).find(({ type }) => type === "Label").text.text;

/** A File Converter window, whose page is a stand-in */
async function openConverter(t) {
    const tdm = await startTdm(t);
    const root = realpathSync(mkdtempSync(join(tmpdir(), "tdm-convert-")));
    t.after(() => removeFolder(root));
    const { page } = (await tdm.open("")).getBrowserWindow();
    const ids = { displayWindowId: page.id, widgetKey: "FileConverter_1" };
    const replies = () => page.events("file-converter-command-reply");
    const boxes = () => page.events("dialog-show-message-box").map(({ info }) => info);
    const convert = async (src, dest, depth = 9) => {
        page.received = [];
        page.send("file-converter-command", { ...ids, command: "start", src, dest, depth });
        await until("the end", () => replies().some(({ type }) => type === "all-file-conversion-finished") && boxes().length > 0);
        const results = replies().filter(({ type }) => type === "one-file-conversion-finished");
        assert.equal(replies().filter(({ type }) => type === "one-file-conversion-started").length, results.length);
        return {
            status: replies().at(-1).status, box: boxes()[0],
            results: results.map(({ srcFileName, destFileName, status }) => [withSlashes(relative(root, srcFileName)), withSlashes(relative(root, destFileName)), status]),
        };
    };
    return { ...tdm, page, ids, root, convert, replies, boxes };
}

test("a folder is converted with its folders, and the other files are copied", async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "src"), { "a.bob": bob("A"), "b.stp": stp, "picture.png": "png", sub: { "c.bob": bob("C"), deep: { "d.bob": bob("D") } } });
    const dest = write(join(root, "dest"), {});
    const { status, box, results } = await convert(src, dest);
    assert.deepEqual(results.sort(), [
        ["src/a.bob", "dest/a.tdl", "success"], ["src/b.stp", "dest/b.tdl", "success"],
        ["src/sub/c.bob", "dest/sub/c.tdl", "success"], ["src/sub/deep/d.bob", "dest/sub/deep/d.tdl", "success"],
    ]);
    assert.deepEqual([status, box.messageType, box.humanReadableMessages], ["success", "info", ["All files successfully converted."]]);
    assert.deepEqual(list(dest), ["a.tdl", "b.tdl", "picture.png", "sub", "sub/c.tdl", "sub/deep", "sub/deep/d.tdl"]);
    assert.equal(labelIn(join(dest, "sub/deep/d.tdl")), "D");

    // depth 1 is the folder itself
    const flat = write(join(root, "flat"), {});
    assert.equal((await convert(src, flat, 1)).results.length, 2);
    assert.deepEqual(list(flat), ["a.tdl", "b.tdl", "picture.png"]);
});

test("the extension of a file in a folder can have capital letters", async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "src"), {
        "a.STP": stp, "b.sTp": stp, "c.PLT": "<databrowser><pvlist><pv><name>Y</name></pv></pvlist></databrowser>", "d.BOB": bob("D"), "e.TXT": "x",
    });
    const dest = write(join(root, "dest"), {});
    assert.deepEqual((await convert(src, dest)).results.map(([, name, status]) => [name, status]).sort(), ["a", "b", "c", "d"].map(name => [`dest/${name}.tdl`, "success"]));
    assert.deepEqual(list(dest), ["a.tdl", "b.tdl", "c.tdl", "d.tdl", "e.TXT"]);
});

test("a file with a problem does not stop the others, and the user learns about it", { skip: process.platform === "win32" ? "it has no permissions of this kind" : process.getuid() === 0 }, async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "src"), { "a.bob": bob("A"), "broken.bob": "<display><widget>", "locked.bob": bob("L"), "secret.txt": "x", "z.bob": bob("Z"), locked: { "e.bob": bob("E") } });
    const dest = write(join(root, "dest"), {});
    for (const name of ["locked.bob", "secret.txt", "locked"]) chmodSync(join(src, name), 0);
    const { status, box, results } = await convert(src, dest);
    chmodSync(join(src, "locked"), 0o755);
    const failed = results.filter(([, , status]) => status === "failed").map(([name]) => basename(name));
    assert.deepEqual(failed.sort(), ["broken.bob", "locked", "locked.bob", "secret.txt"]);
    assert.deepEqual(list(dest), ["a.tdl", "locked", "z.tdl"]);
    assert.deepEqual([status, box.messageType, box.humanReadableMessages], ["failed", "error", ["4 of 6 files failed."]]);
    assert.ok(box.rawMessages.some(text => text.startsWith(join(src, "broken.bob"))), box.rawMessages.join("\n"));
    assert.ok(box.rawMessages.some(text => text.includes("EACCES")));

    // a folder whose names can be listed, but nothing in it can be opened
    const closed = write(join(root, "closed"), { "a.bob": bob("A"), listed: { "e.bob": bob("E"), sub: { "f.bob": bob("F") } }, "z.bob": bob("Z") });
    chmodSync(join(closed, "listed"), 0o444);
    const { results: others } = await convert(closed, write(join(root, "others"), {}));
    chmodSync(join(closed, "listed"), 0o755);
    assert.deepEqual(others.map(([name, , status]) => [relative("closed", name), status]), [["a.bob", "success"], ["listed/e.bob", "failed"], ["listed/sub", "failed"], ["z.bob", "success"]]);

    // the box has room for ten lines
    const many = write(join(root, "many"), Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`${i}.bob`, "no display"])));
    const { box: longBox } = await convert(many, dest);
    assert.deepEqual([longBox.humanReadableMessages, longBox.rawMessages.length], [["15 of 15 files failed."], 10]);
});

test("the reason tells what is wrong with a file", async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "src"), { "empty.bob": "", "other.bob": "<databrowser></databrowser>", "other.plt": bob("A"), "x.bob": bob("X"), folder: {} });
    symlinkSync(join(src, "folder"), join(src, "link"));
    symlinkSync(join(src, "missing"), join(src, "lost"));
    const { box, results } = await convert(src, write(join(root, "dest"), {}));
    assert.deepEqual(results.filter(([, , status]) => status === "success").map(([name]) => name), ["src/x.bob"]);
    const reasons = Object.fromEntries(box.rawMessages.map(text => text.slice(src.length + 1).split(": Error: ")));
    assert.deepEqual([reasons["empty.bob"], reasons["other.bob"], reasons["other.plt"], reasons.link], [
        "There is no <display> in this file.", "There is no <display> in this file.", "There is no <databrowser> in this file.",
        "It is a link to a folder, the files in it are not converted.",
    ]);
    assert.match(reasons.lost, /ENOENT/);
});

test("the user learns what TDM does not have in the converted files", async t => {
    const { root, convert } = await openConverter(t);
    const widget = (type, name, content = "") => `<widget type="${type}" version="2.0.0"><name>${name}</name>${content}</widget>`;
    const display = content => `<display version="2.0.0">${content}</display>`;
    const src = write(join(root, "src"), {
        "a.bob": bob("A"),
        "b.bob": display(widget("table", "T") + widget("label", "L") + widget("group", "G", widget("knob", "K"))),
        "c.bob": display(widget("embedded", "E", "<file>a.bob</file><group_name>Readouts</group_name>")),
        "d.plt": "<databrowser><pvlist><pv><name>Y</name></pv><formula><name>Scaled</name></formula></pvlist></databrowser>",
    });
    const { status, box, results } = await convert(src, write(join(root, "dest"), {}));
    assert.deepEqual([status, box.messageType, results.map(([, , status]) => status)], ["success", "info", Array(4).fill("success")]);
    assert.deepEqual(box.humanReadableMessages.map(text => text.replace(src + sep, "")), [
        "All files converted, but TDM does not have everything in 3 of 4 files:",
        'b.bob: widget table "T"; widget knob "K"',
        'c.bob: group_name "Readouts" of widget embedded "E", it shows the whole file',
        'd.plt: trace "Scaled" with a formula in a data browser',
    ]);
});

test("only the end of a file name is changed, whatever the folders are called", async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "x.bob.old"), { "a.bob.bob": bob("A"), "group.bob": { "b.bob": bob("B") } });
    const dest = write(join(root, "y.edl.new"), {});
    const { results } = await convert(src, dest);
    assert.deepEqual(results.map(([, name]) => name).sort(), ["y.edl.new/a.bob.tdl", "y.edl.new/group.bob/b.tdl"]);
    assert.deepEqual(list(dest), ["a.bob.tdl", "group.bob", "group.bob/b.tdl"]);
});

test("the links in a converted folder lead to the converted files, also through macros", async t => {
    const { root, convert } = await openConverter(t);
    const files = { "a.bob.bob": bob("A"), "group.bob": { "b.bob": bob("B") }, "old.bob": bob("O") };
    const macros = '<macros><FILE>group.bob/b.bob</FILE><OLD>old.opi</OLD><P>x.bobbin</P></macros>';
    const embedded = (file, more = "") => `<widget type="embedded" version="2.0.0"><file>${file}</file>${more}</widget>`;
    const button = `<widget type="action_button" version="3.0.0"><actions><action type="open_display"><file>$(FILE)</file>${macros}</action></actions></widget>`;
    const src = write(join(root, "src"), {
        ...files, "main.bob": `<display version="2.0.0">${macros}${embedded("a.bob.bob", macros)}${embedded("$(FILE)")}${embedded("$(OLD)")}${button}</display>`,
    });
    const dest = write(join(root, "dest"), {});
    assert.equal((await convert(src, dest)).status, "success");

    const { Canvas, ...widgets } = JSON.parse(readFileSync(join(dest, "main.tdl"), "utf8"));
    const [first, second, third, { actions: [action] }] = Object.values(widgets);
    const converted = [["FILE", "group.bob/b.tdl"], ["OLD", "old.tdl"], ["P", "x.bobbin"]];
    assert.deepEqual([Canvas.macros, first.displays[0].macros, action.externalMacros], [converted, converted, converted]);
    const names = [first, second, third].map(({ displays }) => displays[0].tdlFileName.replace(/\$\((\w+)\)/, (_, name) => Object.fromEntries(converted)[name]));
    assert.deepEqual(names, ["a.bob.tdl", "group.bob/b.tdl", "old.tdl"]);
    for (const name of names) assert.ok(existsSync(join(dest, name)), name);
});

test("the results are not converted again when they are saved in the source folder", async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "src"), { "a.bob": bob("A"), "notes.txt": "x", sub: { "b.bob": bob("B") }, out: {} });
    symlinkSync(join(src, "out"), join(root, "link"));
    for (const dest of [join(src, "out"), join(root, "link")]) {
        assert.equal((await convert(src, dest)).results.length, 2);
        assert.deepEqual(list(join(src, "out")), ["a.tdl", "notes.txt", "sub", "sub/b.tdl"]);
    }
    // the disks of macOS and Windows do not care about capital letters
    if (existsSync(join(src, "OUT"))) {
        assert.equal((await convert(src, join(src, "OUT"))).results.length, 2);
        assert.equal((await convert(join(root, "SRC"), join(src, "out"))).results.length, 2);
        assert.deepEqual(list(join(src, "out")), ["a.tdl", "notes.txt", "sub", "sub/b.tdl"]);
    }
    // into the same folder, also with another spelling of its name
    assert.equal((await convert(src + "/", join(src, "sub", ".."), 1)).status, "success");
    assert.deepEqual([labelIn(join(src, "a.tdl")), readFileSync(join(src, "notes.txt"), "utf8")], ["A", "x"]);
});

test("a converted file is not replaced by a file of the source folder with the same name", async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "src"), { "a.bob": bob("new"), "a.tdl": "old", "b.bob": "broken", "b.tdl": "old" });
    const dest = write(join(root, "dest"), {});
    await convert(src, dest);
    assert.equal(labelIn(join(dest, "a.tdl")), "new");
    assert.equal(readFileSync(join(dest, "b.tdl"), "utf8"), "old");
});

test("where the disk does not care about capital letters, a converted file is not replaced either", async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "src"), { "UNIT.bob": bob("new"), "unit.TDL": "old" });
    const dest = write(join(root, "dest"), {});
    assert.equal((await convert(src, dest)).status, "success");
    assert.equal(labelIn(join(dest, "UNIT.tdl")), "new");
});

test("a folder that is converted again replaces everything that is in the destination already", async t => {
    const { root, convert } = await openConverter(t);
    const src = write(join(root, "src"), { "a.bob": bob("A"), "notes.txt": "old", "panel.tdl": "old", sub: { "b.txt": "old" } });
    const dest = write(join(root, "dest"), { "a.tdl": "new", "notes.txt": "new", "panel.tdl": "new", "own.txt": "own", sub: { "b.txt": "new" } });
    assert.equal((await convert(src, dest)).status, "success");
    assert.deepEqual(["notes.txt", "panel.tdl", "sub/b.txt", "own.txt"].map(name => readFileSync(join(dest, name), "utf8")), ["old", "old", "old", "own"]);
    assert.equal(labelIn(join(dest, "a.tdl")), "A");
});

test("a single file is converted, also with a relative name, and other files are refused", async t => {
    const { root, convert } = await openConverter(t);
    write(root, { "a.bob": bob("A"), "notes.txt": "x", "ready.tdl": "{}", dest: {}, empty: {} });
    const folder = process.cwd();
    process.chdir(root);
    t.after(() => process.chdir(folder));
    const { results } = await convert("a.bob", "dest");
    // Windows does not remove the folder in which a program is
    process.chdir(folder);
    assert.deepEqual(results, [["a.bob", "dest/a.tdl", "success"]]);
    for (const name of ["notes.txt", "ready.tdl"]) {
        const { status, box } = await convert(join(root, name), join(root, "dest"));
        assert.equal(status, "failed");
        assert.match(box.rawMessages[0], /not a display file/);
    }
    assert.deepEqual(list(join(root, "dest")), ["a.tdl"]);
    const { box } = await convert(join(root, "empty"), join(root, "dest"));
    assert.match(box.humanReadableMessages[0], /There is no .* file to convert/);
});

test("wrong folders and depths are reported, and the window is ready again", async t => {
    const { root, convert } = await openConverter(t);
    write(root, { src: {}, dest: {} });
    const [src, dest, missing] = ["src", "dest", "missing"].map(name => join(root, name));
    for (const [args, message] of [
        [[missing, dest], "Source folder/file does not exist."], [["", dest], "Source folder/file does not exist."],
        [[src, missing], "Destination folder/file does not exist."], [[src, dest, 0], /between 1 and 50/], [[src, dest, 51], /between 1 and 50/],
    ]) {
        const { status, results, box } = await convert(...args);
        assert.deepEqual([status, results], ["failed", []]);
        assert.match(box.humanReadableMessages[0], message instanceof RegExp ? message : new RegExp(message));
    }
    assert.equal(existsSync(missing), false);
});

test("only one conversion runs at a time, its window can stop it and start another one at once", async t => {
    const { main, root, page, ids, open, replies, boxes } = await openConverter(t);
    const src = write(join(root, "src"), Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`${i}.bob`, bob(i)])));
    const small = write(join(root, "small"), { "a.bob": bob("A") });
    const dest = write(join(root, "dest"), {});
    const thread = main.getEdlFileConverterThread();
    const finished = (from = page) => from.events("file-converter-command-reply").filter(({ type }) => type === "all-file-conversion-finished");
    page.send("file-converter-command", { ...ids, command: "start", src, dest, depth: 1 });
    await until("the first file", () => replies().length > 0);

    const { page: other } = (await open("")).getBrowserWindow();
    const otherIds = { displayWindowId: other.id, widgetKey: "FileConverter_2" };
    other.send("file-converter-command", { ...otherIds, command: "start", src: small, dest, depth: 1 });
    await until("the refusal", () => finished(other).length === 1);
    assert.match(other.events("dialog-show-message-box")[0].info.humanReadableMessages[0], /already a file converter session running/);
    other.send("file-converter-command", { ...otherIds, command: "stop" });
    await until("the answer", () => finished(other).length === 2);
    assert.notEqual(thread.getThread(), undefined, "another window cannot stop it");

    page.send("file-converter-command", { ...ids, command: "stop" });
    page.send("file-converter-command", { ...ids, command: "start", src: small, dest, depth: 1 });
    await until("the end of the second conversion", () => finished().length === 2);
    assert.deepEqual(finished().map(({ status }) => status), ["failed", "success"]);
    const lastStart = replies().findLastIndex(({ type }) => type === "one-file-conversion-started");
    assert.equal(basename(replies()[lastStart].srcFileName), "a.bob");
    assert.deepEqual(replies().slice(lastStart).map(({ type }) => type), ["one-file-conversion-started", "one-file-conversion-finished", "all-file-conversion-finished"]);
    assert.deepEqual(boxes().map(({ humanReadableMessages: [text] }) => text), ["All files successfully converted."]);
    assert.ok(list(dest).length < 3001, "the first conversion was stopped");
});

test("the thread ends when its window is closed, and a crash is shown", async t => {
    const { main, root, page, ids, open, replies, boxes, windows } = await openConverter(t);
    const src = write(join(root, "src"), Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`${i}.bob`, bob(i)])));
    const dest = write(join(root, "dest"), {});
    const thread = main.getEdlFileConverterThread();
    page.send("file-converter-command", { ...ids, command: "start", src, dest, depth: 1 });
    await until("the first file", () => replies().length > 0);
    const worker = thread.getThread();
    worker.emit("error", new Error("out of memory"));
    // what is still on its way when the thread is stopped is not shown
    worker.emit("message", { type: "all-files-conversion-finished" });
    worker.emit("error", new Error("too late"));
    await until("the message", () => boxes().length > 0);
    assert.deepEqual([boxes()[0].humanReadableMessages, boxes()[0].rawMessages], [["File converter tool quits unexpectedly."], ["Error: out of memory"]]);
    assert.deepEqual([replies().at(-1).status, thread.getThread()], ["failed", undefined]);

    const { page: other } = (await open("")).getBrowserWindow();
    other.send("file-converter-command", { ...ids, displayWindowId: other.id, command: "start", src, dest, depth: 1 });
    await until("the first file", () => other.events("file-converter-command-reply").length > 0);
    windows.getAgent(other.id).getBrowserWindow().destroy();
    await until("the end of the thread", () => thread.getThread() === undefined);
    assert.equal(boxes().length, 1);
});

test("the dialogs offer files, or folders, as the File Converter asks", async t => {
    const { page, ids } = await openConverter(t);
    const dialogs = [];
    t.mock.method(electron.dialog, "showOpenDialog", async options => { dialogs.push(options); return { canceled: false, filePaths: ["/displays"] }; });
    for (const properties of [["openFile", "openDirectory"], ["openDirectory"], undefined]) {
        const count = page.events("select-a-file-reply").length;
        page.send("select-a-file", { options: { ...ids, filterType: "file-converter", properties, inputType: "src" } });
        await until("the answer", () => page.events("select-a-file-reply").length > count);
    }
    assert.deepEqual(dialogs.map(({ properties }) => properties), [["openFile", "openDirectory"], ["openDirectory"], undefined]);
    assert.deepEqual(dialogs[0].filters[0].extensions, ["edl", "bob", "plt", "stp"]);
    assert.equal(page.events("select-a-file-reply")[0].fileName, "/displays");
});
