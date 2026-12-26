const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { built } = require("./support/main.cjs");
const { writeFileSafely, canWriteFile } = built("mainProcess/file/writeFileSafely");

const isRoot = process.getuid?.() === 0;

function folderFor(t) {
    const folder = fs.mkdtempSync(join(tmpdir(), "tdm-write-"));
    t.after(() => {
        fs.chmodSync(folder, 0o755);
        fs.rmSync(folder, { recursive: true, force: true });
    });
    return folder;
}

test("a new file is created and an existing one is replaced with its mode, nothing else is left behind", t => {
    const folder = folderFor(t);
    const file = join(folder, "a.tdl");
    writeFileSafely(file, "one");
    assert.equal(fs.readFileSync(file, "utf-8"), "one");
    fs.chmodSync(file, 0o664);
    writeFileSafely(file, "two");
    assert.equal(fs.readFileSync(file, "utf-8"), "two");
    assert.equal(fs.statSync(file).mode & 0o777, 0o664);
    assert.deepEqual(fs.readdirSync(folder), ["a.tdl"]);
});

test("a failing write keeps the old contents", t => {
    const folder = folderFor(t);
    const file = join(folder, "profiles.json");
    writeFileSafely(file, "all profiles");
    // the disk is full after a part of the new contents
    const write = fs.writeFileSync;
    t.mock.method(fs, "writeFileSync", (target, contents, ...rest) => {
        write(target, contents.slice(0, 3), ...rest);
        throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
    });
    assert.throws(() => writeFileSafely(file, "new profiles"), { code: "ENOSPC" });
    assert.equal(fs.readFileSync(file, "utf-8"), "all profiles");
    assert.deepEqual(fs.readdirSync(folder), ["profiles.json"]);
});

test("links stay links", t => {
    const folder = folderFor(t);
    const file = join(folder, "a.tdl"), link = join(folder, "link.tdl"), name = join(folder, "name.tdl"), dangling = join(folder, "new.tdl");
    fs.writeFileSync(file, "one");
    fs.symlinkSync("a.tdl", link);
    writeFileSafely(link, "two");
    assert.equal(fs.readFileSync(file, "utf-8"), "two");
    assert.ok(fs.lstatSync(link).isSymbolicLink());

    fs.linkSync(file, name);
    writeFileSafely(name, "three");
    assert.equal(fs.readFileSync(file, "utf-8"), "three", "both names are still the same file");

    fs.symlinkSync("target.tdl", dangling);
    writeFileSafely(dangling, "four");
    assert.equal(fs.readFileSync(join(folder, "target.tdl"), "utf-8"), "four");
    assert.ok(fs.lstatSync(dangling).isSymbolicLink());
});

test("a file in a read-only folder is written in place, a read-only file is not written", { skip: isRoot || process.platform === "win32" }, t => {
    const folder = folderFor(t);
    const file = join(folder, "a.tdl"), readOnly = join(folder, "b.tdl");
    fs.writeFileSync(file, "one");
    fs.writeFileSync(readOnly, "one", { mode: 0o444 });
    assert.equal(canWriteFile(readOnly), false);
    assert.throws(() => writeFileSafely(readOnly, "two"), { code: "EACCES" });
    assert.equal(fs.readFileSync(readOnly, "utf-8"), "one");

    fs.chmodSync(folder, 0o555);
    assert.equal(canWriteFile(file), true);
    assert.equal(canWriteFile(join(folder, "new.tdl")), false);
    writeFileSafely(file, "two");
    assert.equal(fs.readFileSync(file, "utf-8"), "two");
});
