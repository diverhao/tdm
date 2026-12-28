const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openWindow } = require("./support/browser-window.cjs");
const { widgetTdl } = require("./support/renderer.cjs");

/** The window that shows the contents of a display file */
function openViewer(t) {
    const window = openWindow(t);
    window.loadTool("TdlViewer", {
        tdl: { Canvas: { type: "Canvas" } }, externalMacros: [["P", "psu1:"], ["Q", ""]], tdlFileName: "/displays/a.tdl",
        scriptFileContents: "print(1)", scriptFullFileName: "/displays/a.py",
    });
    window.take();
    return window;
}

test("each page of the viewer shows one part of the display", t => {
    const { page } = openViewer(t);
    const shown = () => ["/displays/a.tdl", "psu1:", "print(1)"].filter(text => page.has(text));
    assert.deepEqual(shown(), ["/displays/a.tdl"]);
    page.click("Copy");
    page.click("Macros");
    assert.deepEqual(shown(), ["psu1:"]);
    page.click("Script");
    assert.deepEqual(shown(), ["print(1)"]);
    page.click("Copy");
    page.click("TDL File");
    assert.deepEqual(shown(), ["/displays/a.tdl"]);
    assert.deepEqual(page.copied, [JSON.stringify({ Canvas: { type: "Canvas" } }, null, 4), "print(1)"]);
});

test("the display opens with the macros that it was shown with, and the script in a text editor", t => {
    const { page, take, loadTool } = openViewer(t);
    page.click("Open");
    const [{ tdlFileNames, macros, mode, windowId }] = take("open-tdl-file");
    assert.deepEqual({ tdlFileNames, macros, mode, windowId }, {
        tdlFileNames: ["/displays/a.tdl"], macros: [["P", "psu1:"], ["Q", ""]], mode: "operating", windowId: "1-1",
    });
    // a display that is in no file, for example a duplicate
    const tdl = { Canvas: { type: "Canvas" } };
    loadTool("TdlViewer", { tdl, externalMacros: [], tdlFileName: "", tdlFolder: "/displays", scriptFileContents: "", scriptFullFileName: "/displays/a.py" });
    page.click("Open");
    const [copy] = take("open-tdl-file");
    assert.deepEqual([copy.tdl, copy.tdlFileNames, copy.currentTdlFolder], [tdl, [""], "/displays"]);
    page.click("Script");
    page.click("Open in Text Editor");
    const [{ utilityType, utilityOptions }] = take("create-utility-display-window");
    assert.deepEqual([utilityType, utilityOptions.fileName, utilityOptions.openNewWindow], ["TextEditor", "/displays/a.py", true]);
});

test("a viewer in a display file has no macros, it is shown and opens its display", t => {
    const window = openWindow(t);
    window.load([widgetTdl("TdlViewer", "TdlViewer_1", { text: { tdlFileName: "/displays/a.tdl" } })]);
    window.page.click("Macros");
    assert.ok(window.page.has("Value"));
    window.page.click("TDL File");
    window.page.click("Open");
    assert.deepEqual(window.take("open-tdl-file").map(({ macros }) => macros), [[]]);
});
