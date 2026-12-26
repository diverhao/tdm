const test = require("node:test");
const assert = require("node:assert/strict");
const { startTdm, until, built } = require("./support/tdm.cjs");
const { FileReader } = built("mainProcess/file/FileReader");

const newDisplays = page => page.events("new-tdl");

async function duplicate(tdm, page, options = {}) {
    const before = new Set(Object.keys(tdm.windows.getAgents()));
    const hidden = tdm.windows.preloadedDisplayWindowAgent;
    page.send("duplicate-display", { options: { tdl: FileReader.getBlankWhiteTdl(), mode: "editing", externalMacros: [], windowId: page.id, ...options } });
    let copy;
    await until("the copy", () => {
        // the copy is shown in the preloaded window, or in a new one if there is none
        copy = Object.values(tdm.windows.getAgents()).find(agent => agent !== tdm.windows.preloadedDisplayWindowAgent
            && (agent === hidden || !before.has(agent.getId())) && agent.getInitialMode?.() === "editing");
        return copy?.getBrowserWindow()?.isVisible() && newDisplays(copy.getBrowserWindow().page).at(-1)?.initialModeStr === "editing";
    });
    return copy;
}

test("a duplicated display looks for relative file names in the folder of the original", async t => {
    const tdm = await startTdm(t);
    const original = await tdm.open("/ics/displays/main.tdl");
    const copy = await duplicate(tdm, original.getBrowserWindow().page);
    const sent = newDisplays(copy.getBrowserWindow().page).at(-1);
    assert.equal(sent.tdlFileName, "");
    assert.equal(sent.baseFolder, "/ics/displays");

    // a copy of the copy
    const second = await duplicate(tdm, copy.getBrowserWindow().page);
    assert.notEqual(second, copy);
    assert.equal(newDisplays(second.getBrowserWindow().page).at(-1).baseFolder, "/ics/displays");

    // after Save As the folder of the new file counts, and the window for the next display knows nothing about it
    copy.setTdlFileName("/home/ops/copy.tdl");
    assert.equal(copy.getTdlFolder(), "/home/ops");
    const blank = await tdm.open("");
    assert.equal(newDisplays(blank.getBrowserWindow().page).at(-1).baseFolder, undefined);
});

test("a duplicated display gets the macros of the original", async t => {
    const tdm = await startTdm(t);
    const original = await tdm.open("/ics/main.tdl");
    const copy = await duplicate(tdm, original.getBrowserWindow().page, { externalMacros: [["SYS", "EXT"]] });
    assert.deepEqual(newDisplays(copy.getBrowserWindow().page).at(-1).externalMacros, [["SYS", "EXT"]]);
});
