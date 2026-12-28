const test = require("node:test");
const assert = require("node:assert/strict");
require("./support/electron.cjs");
const { built } = require("./support/main.cjs");
const { ContextMenuDesktop } = built("mainProcess/windows/DisplayWindow/ContextMenuDesktop");
const { verifyIpcMainProcToDispWinEvent, verifyIpcDispWinToMainProcEvent } = built("common/types/IpcEventArgType");

function createMenu({ isEditable = true, isReloadable = true, isUtilityWindow = false } = {}) {
    const sent = [];
    const menu = new ContextMenuDesktop({
        isEditable: () => isEditable, isReloadable: () => isReloadable, isUtilityWindow: () => isUtilityWindow,
        getZoomFactor: () => 1.25, getId: () => "1-1",
        sendFromMainProcess(event, data) {
            verifyIpcMainProcToDispWinEvent(event, data);
            sent.push({ event, data });
        },
    });
    const labels = (widgetKey, options = {}, mode = "operating") => menu.getTemplate(mode, [widgetKey], options).map(({ label }) => label);
    const shortcut = (label, widgetKey, mode) => menu.getTemplate(mode, [widgetKey], {}).find(item => item.label === label).accelerator;
    const click = (label, widgetKeys, mode) => {
        menu.getTemplate(mode, widgetKeys, {}).find(item => item.label === label).click();
        return sent.pop();
    };
    return { labels, click, shortcut };
}

test("the menus show the shortcut for duplicating where the keys do the same", () => {
    const { shortcut } = createMenu();
    assert.equal(shortcut("Duplicate Display", "Canvas", "operating"), "CmdOrCtrl+d");
    assert.equal(shortcut("Duplicate Widgets", "Label_1", "editing"), "CmdOrCtrl+d");
    assert.equal(shortcut("Duplicate Display", "Canvas", "editing"), undefined);
});

test("the menu of one widget does not change the menu of the others", () => {
    const { labels } = createMenu();
    const before = labels("TextUpdate_1");
    const forCalculator = labels("Calculator_1");
    for (const label of ["Reload Display", "Save Display As", "Duplicate Display", "Copy PV Names", "Copy PV Values"]) {
        assert.ok(before.includes(label), label);
        assert.ok(!forCalculator.includes(label), label);
    }
    assert.ok(labels("PvMonitor_1").includes("Save Display As"));
    assert.deepEqual(labels("TextUpdate_1"), before);
});

test("the menu follows the permission and the kind of the window", () => {
    assert.ok(createMenu().labels("Canvas").includes("Edit Display"));
    const fixed = createMenu({ isEditable: false, isReloadable: false });
    for (const key of ["Canvas", "TextUpdate_1"]) {
        assert.ok(!fixed.labels(key).includes("Edit Display"));
        assert.ok(!fixed.labels(key).includes("Reload Display"));
    }
    const probe = createMenu({ isUtilityWindow: true });
    assert.equal(probe.labels("Probe_1")[0], "Save Display");
    assert.ok(!probe.labels("Probe_1").includes("Edit Display"));
    assert.ok(!createMenu({ isUtilityWindow: true, isEditable: false }).labels("Probe_1").includes("Save Display"));
    // beside the widget of a tool, or on a dialog in front of it
    assert.ok(!probe.labels("Canvas").includes("Edit Display"));
    assert.ok(createMenu().labels("Canvas").includes("Zoom (125%)"));
});

test("the main window comes up from each menu", () => {
    const { click } = createMenu();
    for (const [mode, widgetKey] of [["editing", "Canvas"], ["operating", "Canvas"], ["operating", "TextUpdate_1"]]) {
        const { event, data } = click("Bring Up Main Window", [widgetKey], mode);
        assert.equal(event, "bounce-back");
        // the page sends it back to the main process
        verifyIpcDispWinToMainProcEvent(data.eventName, data.data);
    }
});

test("the PV tools get the clicked widget", () => {
    const { click } = createMenu();
    for (const label of ["Probe", "PV Table", "PV Monitor", "Data Viewer", "Channel Graph", "Copy PV Names"]) {
        assert.deepEqual(click(label, ["TextUpdate_1"], "operating").data.subcommand, ["TextUpdate_1"], label);
    }
    assert.deepEqual(click("PV Monitor", ["Canvas"], "operating").data.subcommand, [""]);
});

test("widgets add their own entries in front", () => {
    const { labels } = createMenu();
    assert.deepEqual(labels("Spinner_1").slice(0, 2), ["Settings", undefined]);
    assert.deepEqual(labels("Table_1", { contextMenuTexts: ["Copy data"] }).slice(0, 2), ["Copy data", undefined]);
    assert.deepEqual(labels("TextEntry_1", { inputElementFocused: true }).slice(0, 5), ["Copy", "Paste", "Cut", "Undo", "Redo"]);
    assert.equal(labels("Help_1", { textSelected: true, selectedText: "PV" })[0], "Copy");
});

test("the type of a widget decides on its entries, not its key", () => {
    const { labels } = createMenu();
    assert.equal(labels("setpoint", { widgetType: "Spinner" })[0], "Settings");
    assert.deepEqual(labels("SpinnerStatus", { widgetType: "TextUpdate" }), labels("TextUpdate_1"));
    assert.deepEqual(labels("Calculator_1", { widgetType: "TextUpdate" }), labels("TextUpdate_1"));
});
