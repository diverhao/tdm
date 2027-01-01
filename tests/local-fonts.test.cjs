const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { built } = require("./support/main.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { LocalFontsReader } = built("mainProcess/file/LocalFontsReader");

const MAC = 1, WINDOWS = 3, ENGLISH = 0x0409, CHINESE = 0x0804;

/**
 * Build a font file that has only a table directory and the name table. The text of a name may be its bytes, `size` is
 * its length in the table if that is not the real one.
 */
function font(names, tables = ["OS/2", "name", "post"]) {
    const texts = names.map(({ platform, text }) => Buffer.isBuffer(text) ? text
        : platform === MAC ? Buffer.from(text, "latin1") : Buffer.from(text, "utf16le").swap16());
    const nameTable = Buffer.alloc(6 + names.length * 12);
    nameTable.writeUInt16BE(names.length, 2);
    nameTable.writeUInt16BE(nameTable.length, 4);
    let textOffset = 0;
    for (const [ii, { platform, encoding = platform === MAC ? 0 : 1, language = 0, id, size = texts[ii].length }] of names.entries()) {
        for (const [jj, value] of [platform, encoding, language, id, size, textOffset].entries()) {
            nameTable.writeUInt16BE(value, 6 + ii * 12 + jj * 2);
        }
        textOffset += texts[ii].length;
    }
    const contents = Buffer.concat([nameTable, ...texts]);
    const header = Buffer.alloc(12 + tables.length * 16);
    header.writeUInt16BE(tables.length, 4);
    for (const [ii, tag] of tables.entries()) {
        header.write(tag, 12 + ii * 16, "latin1");
        header.writeUInt32BE(header.length, 12 + ii * 16 + 8);
        header.writeUInt32BE(contents.length, 12 + ii * 16 + 12);
    }
    return Buffer.concat([header, contents]);
}

test("the family names of local fonts are read, damaged fonts are skipped", async t => {
    const path = mkdtempSync(join(tmpdir(), "tdm-fonts-"));
    t.after(() => removeFolder(path));
    const add = (name, contents) => writeFileSync(join(path, name), contents);
    mkdirSync(join(path, "folder"));

    // 0x8e is this letter on a Macintosh
    add("a.ttf", font([{ platform: MAC, id: 1, text: "Caf\u008e Sans" }, { platform: WINDOWS, language: ENGLISH, id: 1, text: "Other" }]));
    add("folder/b.OTF", font([{ platform: WINDOWS, id: 1, text: "Narrow Light" }, { platform: WINDOWS, id: 16, text: "Narrow" }]));
    add("c.ttf", font([{ platform: WINDOWS, language: CHINESE, id: 1, text: "\u5b8b\u4f53" }, { platform: WINDOWS, language: ENGLISH, id: 1, text: "SimSun" }]));
    add("d.ttf", font([{ platform: WINDOWS, language: CHINESE, id: 1, text: "\u9ed1\u4f53" }]));
    // no family name, no complete font, not a font, cut in the middle, a collection
    add("e.ttf", font([{ platform: WINDOWS, id: 4, text: "Full name" }]));
    add("f.ttf", font([{ platform: MAC, id: 1, text: "Web font" }], ["name", "post"]));
    add("g.ttf", "text");
    add("h.ttf", font([{ platform: MAC, id: 1, text: "Cut" }]).subarray(0, 70));
    add("i.ttc", font([{ platform: MAC, id: 1, text: "Collection" }]));
    if (process.platform !== "win32") symlinkSync(join(path, "a.ttf"), join(path, "link.ttf"));

    t.mock.method(LocalFontsReader, "getFontFolders", () => [path, join(path, "missing")]);
    const families = await LocalFontsReader.readLocalFontFamilies();
    assert.deepEqual(families.sort(), ["Caf\u00e9 Sans", "Narrow", "SimSun", "\u9ed1\u4f53"]);
});

test("a damaged name, or one in an unknown encoding, does not become a font family", async t => {
    const path = mkdtempSync(join(tmpdir(), "tdm-fonts-"));
    t.after(() => removeFolder(path));
    const read = (...names) => {
        writeFileSync(join(path, "a.ttf"), font(names));
        return LocalFontsReader.readFamily(join(path, "a.ttf"));
    };
    const good = { platform: WINDOWS, language: ENGLISH, id: 1, text: "Good Sans" };
    const JAPANESE = 1;
    assert.equal(await read({ platform: MAC, encoding: JAPANESE, id: 1, text: Buffer.from([0x82, 0x6c]) }, good), "Good Sans");
    assert.equal(await read({ platform: MAC, encoding: JAPANESE, id: 1, text: "Osaka" }, good), "Osaka");
    // longer than the table, and half a letter
    for (const damaged of [{ platform: WINDOWS, id: 1, text: "Cafe", size: 200 }, { platform: WINDOWS, id: 1, text: "Cafe", size: 5 }]) {
        assert.equal(await read(damaged, good), "Good Sans");
        assert.equal(await read(damaged), undefined);
    }
});

test("a real font file has its family name", async () => {
    const file = join(require.resolve("katex/package.json"), "../dist/fonts/KaTeX_Main-Regular.ttf");
    assert.equal(await LocalFontsReader.readFamily(file), "KaTeX_Main");
});
