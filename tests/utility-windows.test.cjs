const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
require("./support/electron.cjs");
const { built } = require("./support/main.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { UtilityWindowFactory } = built("mainProcess/windows/UtilityWindow/UtilityWindowFactory");

test("the TDL Viewer gets the script beside the display", async t => {
    const folder = mkdtempSync(join(tmpdir(), "tdm-viewer-"));
    t.after(() => removeFolder(folder));
    const script = join(folder, "motor.py"), tdlFileName = join(folder, "motor.tdl");
    writeFileSync(script, "print(1)");
    let options;
    const factory = new UtilityWindowFactory({ createDisplayWindow: async created => { options = created.utilityOptions; } });
    const show = async (script, tdlFileName) => {
        await factory.createUtilityDisplayWindow("TdlViewer", { tdl: { Canvas: { script } }, tdlFileName }, "1-1");
        return [options.scriptFullFileName, options.scriptFileContents];
    };
    assert.deepEqual(await show("motor.py", tdlFileName), [script, "print(1)"]);
    assert.deepEqual(await show(script, ""), [script, "print(1)"]);
    assert.deepEqual(await show("missing.py", tdlFileName), [join(folder, "missing.py"), ""]);
    assert.deepEqual(await show("", tdlFileName), ["", ""]);
    assert.equal((await show("motor.sh", tdlFileName))[0], "motor.sh");

    // a duplicate has only the folder of the original, a new display has none. TDM itself was started in another one.
    const viewer = tdlFolder => factory.createUtilityDisplayWindow("TdlViewer", { tdl: { Canvas: { script: "motor.py" } }, tdlFileName: "", tdlFolder }, "1-1");
    await viewer(folder);
    assert.deepEqual([options.scriptFullFileName, options.scriptFileContents], [script, "print(1)"]);
    const present = process.cwd();
    t.after(() => process.chdir(present));
    process.chdir(folder);
    await viewer(".");
    // Windows does not remove the folder in which a program is
    process.chdir(present);
    assert.equal(options.scriptFileContents, "");
});

test("each utility window has its own title", () => {
    const types = ["Probe", "PvTable", "DataViewer", "ProfilesViewer", "LogViewer", "TdlViewer", "TextEditor", "Terminal", "Calculator",
        "ChannelGraph", "CaSnooper", "Casw", "PvMonitor", "Help", "FileConverter", "FileBrowser", "SeqGraph"];
    const titles = types.map(type => UtilityWindowFactory.creatUtilityBlankTdl(type).Canvas.windowName);
    assert.equal(new Set(titles).size, types.length);
});
