const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
require("./support/electron.cjs");
const { built } = require("./support/main.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { SymbolGallery, scanSymbolGallery } = built("mainProcess/mainProcess/SymbolGallery");

function folders(t) {
    const root = mkdtempSync(join(tmpdir(), "tdm-gallery-"));
    t.after(() => removeFolder(root));
    const write = (file, contents = "x") => {
        mkdirSync(join(root, file, ".."), { recursive: true });
        writeFileSync(join(root, file), contents);
    };
    return { root, write };
}

test("broken links, large files and other files do not hide the symbols", async t => {
    const { root, write } = folders(t);
    write("mine/z.svg", "<svg/>");
    write("mine/pump.PNG", "png");
    write("mine/notes.txt");
    write("mine/large.png", Buffer.alloc(51 * 1024));
    mkdirSync(join(root, "mine/folder.svg"));
    symlinkSync(join(root, "missing.svg"), join(root, "mine/a-dead-link.svg"));
    write("built-in/shapes/box.svg", "<box/>");
    symlinkSync(join(root, "missing"), join(root, "built-in/a-dead-link"));
    write("built-in/readme.txt");

    const gallery = await scanSymbolGallery([join(root, "mine"), join(root, "missing"), ""], join(root, "built-in"));
    assert.deepEqual(gallery, {
        mine: {
            "pump.PNG": "data:image/png;base64," + Buffer.from("png").toString("base64"),
            "z.svg": "data:image/svg+xml;base64," + Buffer.from("<svg/>").toString("base64"),
        },
        shapes: { "box.svg": "data:image/svg+xml;base64," + Buffer.from("<box/>").toString("base64") },
    });
});

test("folders with the same name share one page, and only images count for the limit", async t => {
    const { root, write } = folders(t);
    for (let i = 0; i < 310; i++) write(`a/valves/${String(i).padStart(3, "0")}.txt`);
    for (let i = 0; i < 305; i++) write(`a/valves/valve-${String(i).padStart(3, "0")}.svg`);
    // a picture that is too large does not count either
    write("a/valves/valve-000.svg", Buffer.alloc(51 * 1024));
    write("b/valves/other.svg");
    const gallery = await scanSymbolGallery([join(root, "a/valves"), join(root, "b/valves")], join(root, "missing"));
    assert.deepEqual(Object.keys(gallery), ["valves"]);
    assert.equal(Object.keys(gallery.valves).length, 301);
    assert.ok("other.svg" in gallery.valves && "valve-300.svg" in gallery.valves && !("valve-301.svg" in gallery.valves));
});

test("windows that ask at the same time share one scan", async t => {
    const { root, write } = folders(t);
    write("mine/a.svg");
    let profileReads = 0;
    const gallery = new SymbolGallery({
        getProfiles: () => ({ getSelectedProfile: () => { profileReads++; return { getEntry: () => [join(root, "mine")] }; } }),
    });
    const [first, second] = await Promise.all([gallery.getDataWithRefresh(), gallery.getDataWithRefresh()]);
    assert.equal(first, second);
    assert.ok("a.svg" in first.mine);
    await gallery.getDataWithRefresh();
    assert.equal(profileReads, 1);
    write("mine/b.svg");
    assert.ok("b.svg" in (await gallery.getDataWithRefresh(true)).mine);
    assert.equal(profileReads, 2);
});
