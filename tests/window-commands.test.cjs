// What the entries of the context menu do in the window
const assert = require("node:assert/strict");
const { test } = require("node:test");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { widgetTdl } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");
require("./support/electron.cjs");
const { built } = require("./support/main.cjs");
const { ContextMenuDesktop } = built("mainProcess/windows/DisplayWindow/ContextMenuDesktop");

const box = (left, top, width = 50, height = 20) => ({ style: { left, top, width, height } });
const label = (name, ...position) => widgetTdl("Label", `Label_${name}`, box(...position));
const readback = (name, channelName, ...position) => widgetTdl("TextUpdate", `TextUpdate_${name}`, { ...box(...position), channelNames: [channelName] });

/** A window with these widgets and the menu of the desktop mode, whose commands go to the window */
function open(t, widgets = [], { mode = "editing", isDesktop } = {}) {
    const window = openWindow(t, { isDesktop });
    window.load(widgets, { mode });
    const menu = new ContextMenuDesktop({
        isEditable: () => true, isReloadable: () => true, isUtilityWindow: () => false, getZoomFactor: () => 1, getId: () => "1-1",
        sendFromMainProcess: window.receive,
    });
    const entries = widgetKey => menu.getTemplate(window.widgets().isEditing() ? "editing" : "operating", [widgetKey], {})
        .flatMap(item => [item, ...(item.submenu ?? []).map(entry => ({ ...entry, menu: item.label }))]);
    return {
        ...window, entries,
        /** Choose an entry of the menu that is shown for this widget, and wait for the clipboard */
        async choose(text, widgetKey = "Canvas") {
            const entry = entries(widgetKey).find(({ label }) => label === text);
            assert.ok(entry, `the menu has "${text}"`);
            entry.click();
            await window.page.settle();
        },
        keys: () => [...window.widgets().getWidgetsForSave().keys()].filter(key => key !== "Canvas"),
        boxOf: key => ["left", "top", "width", "height"].map(name => window.get(key).getStyle()[name]),
    };
}

const openedTools = take => take("create-utility-display-window").map(({ utilityType, utilityOptions }) => [utilityType, utilityOptions]);

test("the menu can create every widget with the mouse, and the display with all of them can be executed", async t => {
    const { page, entries, keys, get, tick, choose, widgets } = open(t);
    const mouse = (type, clientX, clientY) => page.send(document.body, type, { clientX, clientY });
    const creates = entries("Canvas").filter(({ menu, click }) => menu?.startsWith("Create ") && click);
    assert.equal(creates.length, 39);
    for (const { label, click } of creates) {
        const before = keys();
        click();
        if (label === "Polyline") {
            // one click for each point, and a double click at the end
            for (const position of [100, 200, 200]) {
                for (const type of ["mousemove", "mousedown", "mouseup", "click"]) mouse(type, position, position);
            }
            mouse("dblclick", 200, 200);
        } else {
            mouse("mousedown", 100, 100);
            mouse("mousemove", 400, 300);
            mouse("mouseup", 400, 300);
        }
        tick(1000);
        const [key] = keys().filter(key => !before.includes(key));
        const name = label.replace(/[^A-Za-z]/g, "").toLowerCase();
        assert.equal(get(key)?.getType().toLowerCase(), name, label);
        page.act(() => get(key).simpleSelect(false));
    }
    for (const [entry, isEditing] of [["Execute Display", false], ["Edit Display", true], ["Execute Display", false]]) {
        await choose(entry);
        assert.equal(widgets().isEditing(), isEditing);
        assert.equal(keys().length, creates.length);
        assert.equal(page.text().includes("TDM internal error"), false);
    }
});

test("the menu edits the selected widgets, and each command is one step of the history", async t => {
    const { choose, keys, boxOf, get, client, page } = open(t, [label("a", 0, 0), label("b", 30, 100), label("c", 200, 300, 90, 40)]);
    const history = client.getActionHistory();
    const all = ["Label_a", "Label_b", "Label_c"];
    const lefts = () => keys().map(key => boxOf(key)[0]);
    const step = history.getCurrentTdlIndex();
    await choose("Select All Widgets");
    await choose("Left", "Label_a");
    assert.deepEqual(lefts(), [0, 0, 0]);
    assert.equal(history.getCurrentTdlIndex(), step + 1);
    await choose("Undo");
    assert.deepEqual(lefts(), [0, 30, 200]);
    await choose("Redo");
    assert.deepEqual(lefts(), [0, 0, 0]);
    await choose("Undo");

    await choose("Select All Widgets");
    await choose("to Average Width", "Label_a");
    assert.equal(new Set(keys().map(key => boxOf(key)[2])).size, 1);
    await choose("according to Top", "Label_a");
    const tops = keys().map(key => boxOf(key)[1]);
    assert.equal(tops[1] - tops[0], tops[2] - tops[1]);

    await choose("Group Widgets", "Label_a");
    assert.equal(new Set(all.map(key => get(key).getGroupNames().join())).size, 1);
    assert.notDeepEqual(get("Label_a").getGroupNames(), []);
    await choose("Ungroup Widgets", "Label_a");
    assert.deepEqual(get("Label_a").getGroupNames(), []);
    await choose("Delete Widgets", "Label_a");
    assert.deepEqual(keys(), []);
    await choose("Undo");
    assert.deepEqual(keys(), all);
});

test("widgets are copied, cut, pasted and duplicated from the menu", async t => {
    const { choose, keys, get, page } = open(t, [label("a", 0, 0), label("b", 30, 100)]);
    const select = key => page.act(() => {
        get(key).simpleSelect(true);
    });
    select("Label_a");
    await choose("Copy Widgets", "Label_a");
    await choose("Paste Widgets");
    assert.equal(keys().length, 3);
    await choose("Duplicate Widgets", "Label_a");
    assert.equal(keys().length, 4);
    await choose("Cut Widgets", "Label_a");
    assert.equal(keys().length, 3);
    assert.equal(Object.keys(JSON.parse(page.copied.at(-1))).length, 1);
});

test("the tools open for the PV of the clicked widget, and for the display they are empty or show all PVs", async t => {
    const { choose, take } = open(t, [readback("a", "pv1", 0, 0), readback("b", "pv2", 0, 50)], { mode: "operating" });
    const tools = ["Probe", "PV Table", "PV Monitor", "Data Viewer", "Channel Graph"];
    for (const tool of tools) await choose(tool, "TextUpdate_b");
    assert.deepEqual(openedTools(take), tools.map(tool => [tool.replace(" ", "").replace("PV", "Pv"), { channelNames: ["pv2"] }]));
    for (const tool of tools) await choose(tool);
    assert.deepEqual(openedTools(take).map(([, { channelNames }]) => channelNames), [[], ["ca://pv1", "ca://pv2"], [], [], []]);
    for (const tool of ["Calculator", "Seq Graph", "Open Display with File Browser"]) await choose(tool);
    assert.deepEqual(openedTools(take), [
        ["Calculator", {}], ["SeqGraph", {}], ["FileBrowser", { path: "/displays", parentDisplayWindowId: "1-1", modal: true }],
    ]);
});

test("the names and values of the PVs are copied for one widget or for the display", async t => {
    const { choose, page, receive } = open(t, [readback("a", "pv1", 0, 0), readback("b", "pv2", 0, 50)], { mode: "operating" });
    receive("ca-get-meta-result", { channelName: "ca://pv1", newDbrGrData: { value: 5, status: 0, severity: 0 }, dataType: 6, dataCount: 1, serverAddr: "", accessRight: 3 });
    await choose("Copy PV Names", "TextUpdate_b");
    await choose("Copy All PV Names");
    await choose("Copy PV Values", "TextUpdate_a");
    await choose("Copy PV Values", "TextUpdate_b");
    await choose("Copy All PV Values");
    assert.deepEqual(page.copied.map(text => JSON.parse(text)), [["pv2"], ["ca://pv1", "ca://pv2"], { pv1: 5 }, {}, { "ca://pv1": 5 }]);
});

test("a display is saved, edited, executed and loaded again from the menu", async t => {
    const { choose, take, widgets, page, receive } = open(t, [label("a", 0, 0)], { mode: "operating" });
    await choose("Edit Display");
    assert.equal(widgets().isEditing(), true);
    await choose("Select All Widgets");
    await choose("Delete Widgets", "Label_a");
    take();
    await choose("Save Display");
    await choose("Save Display As");
    const saves = take("save-tdl-file");
    assert.deepEqual(saves.map(({ tdlFileName1, tdl }) => [tdlFileName1, Object.keys(tdl)]), [["/displays/a.tdl", ["Canvas"]], ["", ["Canvas"]]]);

    await choose("Reload Display");
    assert.deepEqual(take(), [], "the changes are not saved yet");
    assert.ok(page.text().includes("Save changes to this display before reloading it?"));
    page.click("Cancel");
    receive("tdl-file-saved", { newTdlFileName: "/displays/b.tdl", saveId: saves[1].saveId });
    await choose("Reload Display");
    assert.deepEqual(take("reload-tdl-file").map(({ tdlFileName, mode }) => [tdlFileName, mode]), [["/displays/b.tdl", "editing"]]);
    await choose("Execute Display");
    assert.equal(widgets().isEditing(), false);
});

test("the title, the contents and the help of a display", async t => {
    const { choose, take } = open(t, [label("a", 0, 0)], { mode: "operating" });
    const titles = [];
    for (let i = 0; i < 3; i++) {
        await choose("Toggle Title");
        titles.push(take("set-window-title").at(-1).newTitle);
    }
    assert.deepEqual(titles, ["1-1", "[Empty window name]", "/displays/a.tdl"]);
    await choose("Show Display Contents");
    const [[type, { tdl, tdlFileName }]] = openedTools(take);
    assert.deepEqual([type, Object.keys(tdl), tdlFileName], ["TdlViewer", ["Canvas", "Label_a"], "/displays/a.tdl"]);
    await choose("Help");
    assert.match(take("open-webpage")[0].url, /HelpWindow\.html$/);
    await choose("Duplicate Display");
    assert.deepEqual(take("duplicate-display").map(({ options }) => Object.keys(options.tdl)), [["Canvas", "Label_a"]]);
});
