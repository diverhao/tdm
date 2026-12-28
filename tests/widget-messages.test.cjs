// The messages of the main process reach the widget that they are meant for, and are harmless when it is gone
const assert = require("node:assert/strict");
const { test } = require("node:test");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { widgetTdl } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const { Log } = require("../dist/common/Log");
const { presetColors } = require("../dist/common/GlobalVariables");
const { findSelectedFileOptions, selectSidebarFile } = require("../dist/rendererProcess/helperWidgets/SidebarComponents/selectSidebarFile");

const folder = (widgetKey, folderPath, ...names) => ({
    widgetKey, folderPath, folderContent: names.map(name => ({ name, type: "file", size: 1, timeModified: 1 })),
});

test("two File Browsers in a display get their own folders and pictures", t => {
    const { page, load, receive } = openWindow(t);
    load(["1", "2"].map(number => widgetTdl("FileBrowser", `FileBrowser_${number}`, { text: { path: "/a" } })));
    receive("fetch-folder-content-reply", folder("FileBrowser_2", "/a", "two.tdl"));
    assert.equal(page.has("one.tdl"), false);
    receive("fetch-folder-content-reply", folder("FileBrowser_1", "/a", "one.tdl"));
    assert.ok(page.has("one.tdl") && page.has("two.tdl"));
    page.click("two.tdl");
    receive("fetch-thumbnail-reply", { widgetKey: "FileBrowser_1", tdlFileName: "/a/two.tdl", image: "data:wrong" });
    receive("fetch-thumbnail-reply", { widgetKey: "FileBrowser_2", tdlFileName: "/a/two.tdl", image: "data:right" });
    const pictures = page.all("img").map(({ attributes }) => attributes.src).filter(src => src.startsWith("data:"));
    assert.deepEqual(pictures, ["data:right"]);
    receive("file-browser-command-reply", { displayWindowId: "1-1", widgetKey: "FileBrowser_2", command: "change-item-name", folder: "/a", oldName: "two.tdl", newName: "new.tdl", success: true });
    assert.ok(page.has("new.tdl"));
});

test("a message for a widget that was removed is ignored", t => {
    const { page, load, receive, take } = openWindow(t);
    load([widgetTdl("Label", "Label_1")]);
    const errors = t.mock.method(Log, "error", () => {});
    const messages = {
        "fetch-folder-content-reply": folder("FileBrowser_1", "/a", "x.tdl"),
        "file-browser-command-reply": { displayWindowId: "1-1", widgetKey: "FileBrowser_1", command: "create-folder", success: true },
        "fetch-thumbnail-reply": { widgetKey: "FileBrowser_1", tdlFileName: "/a/x.tdl", image: "" },
        "text-file-contents": { displayWindowId: "1-1", widgetKey: "TextEditor_1", fileName: "/a", fileContent: "x", readable: true, writable: true },
        "update-text-editor-file-name": { displayWindowId: "1-1", widgetKey: "TextEditor_1", fileName: "/a" },
        "update-text-editor-modified-status": { displayWindowId: "1-1", widgetKey: "TextEditor_1" },
        "new-log": { widgetKey: "LogViewer_1", data: [] },
        "processes-info-reply": { widgetKey: "ProfilesViewer_1", processesInfo: [] },
        "epics-stats-reply": { widgetKey: "ProfilesViewer_1", epicsStats: { udp: {}, tcp: {} } },
        "ca-snooper-data": { data: [] },
        "ca-sw-data": { data: [] },
        "terminal-command-result": { widgetKey: "Terminal_1", ioId: 1, command: "fs.stat", result: [] },
        "file-converter-command-reply": { type: "all-file-conversion-finished", widgetKey: "FileConverter_1", status: "success" },
        "request-epics-dbd-reply": { widgetKey: "Probe_1", menus: {}, recordTypes: {} },
        "load-db-file-contents-reply": { displayWindowId: "1-1", widgetKey: "ChannelGraph_1", dbFileName: "/a.db", dbFileContents: [] },
        "get-media-content-reply": { displayWindowId: "1-1", widgetKey: "Media_1", fullFileName: "/a.png", content: "" },
        "read-embedded-display-tdl-reply": { displayWindowId: "1-1", widgetKey: "EmbeddedDisplay_1", requestNumber: 1, macros: [], tdlFileName: "/a.tdl" },
        "select-a-file-reply": { options: { widgetKey: "Media_1" }, fileName: "/a.png" },
        "new-archive-data": { displayWindowId: "1-1", widgetKey: "DataViewer_1", channelName: "a", startTime: 0, endTime: 1, archiveData: [[1], [1]] },
    };
    for (const [eventName, data] of Object.entries(messages)) receive(eventName, data);
    for (const widgetKey of ["ScaledSlider_1", "Spinner_1", "Terminal_1", "ChannelGraph_1", "PvMonitor_1", "Table_1"]) {
        receive("widget-specific-action", { widgetKey, actionName: "open-settings" });
    }
    assert.deepEqual(take(), []);
    assert.equal(page.text(), "Label text");
    // a wrong message would be an error, too
    for (const { arguments: [message] } of errors.mock.calls) assert.doesNotMatch(`${message}`, /verification failed/);
});

test("a cancelled file dialog leaves the field of the sidebar as it is, and its request is over", t => {
    const { load, receive, take, get } = openWindow(t);
    load([widgetTdl("Media", "Media_1", { text: { fileName: "/a/old.png" } })], { mode: "editing" });
    const media = get("Media_1");
    media.createSidebar();
    const ask = () => {
        selectSidebarFile(media.getSidebar().getSidebarMediaOpenFile(), "media");
        return take("select-a-file")[0].options;
    };
    const cancelled = ask();
    receive("select-a-file-reply", { options: cancelled });
    receive("select-a-file-reply", { options: cancelled, fileName: "/a/late.png" });
    assert.equal(media.getText().fileName, "/a/old.png");
    assert.ok(findSelectedFileOptions(ask()), "the field can ask again");
});

test("the menu entries of a widget work on the widget that was clicked", t => {
    const { page, load, receive, take } = openWindow(t);
    load(["1", "2"].map(number => widgetTdl("PvMonitor", `PvMonitor_${number}`, { channelNames: [`pv${number}`] })));
    receive("widget-specific-action", { widgetKey: "PvMonitor_2", actionName: "Set buffer limit" });
    assert.equal(page.withText("Max number of lines:").length, 1);
    page.click("OK");
    receive("widget-specific-action", { widgetKey: "PvMonitor_1", actionName: "Save all data" });
    receive("widget-specific-action", { widgetKey: "PvMonitor_1", actionName: "no such entry" });
    assert.equal(take("save-data-to-file").length, 1);

    load([widgetTdl("Spinner", "Spinner_1", { channelNames: ["pv1"] }), widgetTdl("ChannelGraph", "ChannelGraph_1")]);
    receive("widget-specific-action", { widgetKey: "ChannelGraph_1", actionName: "show-settings" });
    assert.ok(page.has("EPICS database files"));
    receive("load-db-file-contents-reply", { displayWindowId: "1-1", widgetKey: "ChannelGraph_1", dbFileName: "/ioc/a.db", dbFileContents: [] });
    assert.ok(page.has("/ioc/a.db"));

    // a key can be any text, also the name of another type
    load([widgetTdl("Spinner", "setpoint", { channelNames: ["pv1"] }), widgetTdl("TextUpdate", "SpinnerStatus", { channelNames: ["pv1"] })]);
    const errors = t.mock.method(Log, "error");
    receive("widget-specific-action", { widgetKey: "SpinnerStatus", actionName: "open-settings" });
    assert.equal(page.has("Cancel"), false);
    receive("widget-specific-action", { widgetKey: "setpoint", actionName: "open-settings" });
    assert.ok(page.has("Cancel"), "the settings are open");
    assert.equal(errors.mock.callCount(), 0);
});

test("archived data is not shown in a display that is being edited", t => {
    const { load, receive, get, client } = openWindow(t);
    const plot = widgetTdl("DataViewer", "DataViewer_1", { channelNames: ["a"] });
    const data = { displayWindowId: "1-1", widgetKey: "DataViewer_1", channelName: "a", startTime: 0, endTime: 1, archiveData: [[1], [1]] };
    for (const [mode, archiveData, count] of [["editing", [[1], [1]], 0], ["operating", [[], []], 0], ["operating", [[1], [1]], 1]]) {
        load([structuredClone(plot)], { mode });
        const calls = t.mock.method(get("DataViewer_1"), "mapDbrDataWitNewArchiveData", () => {});
        receive("new-archive-data", { ...data, archiveData });
        assert.equal(calls.mock.callCount(), count, mode);
    }
    assert.equal(client.getActionHistory().getModified(), false);
});

test("the colors, the fonts and the permission to write come with the profile", t => {
    const { load, receive, client } = openWindow(t);
    load([]);
    t.after(() => { for (const name of ["lab", "bad"]) delete presetColors[name]; });
    assert.equal(client.allowPut(), true);
    receive("selected-profile-contents", { contents: {
        "Preset Colors": { lab: { value: ["1", "2", "3", "100"] }, bad: { value: ["1", "2", "300", "100"] }, short: { value: ["1"] }, text: { value: "red" } },
        "EPICS Custom Environment": { "Disable PUT": { value: "Yes " } },
    } });
    assert.deepEqual([presetColors.lab, "bad" in presetColors, "short" in presetColors, "text" in presetColors], [[1, 2, 3, 100], false, false, false]);
    assert.equal(client.allowPut(), false);
    receive("selected-profile-contents", { contents: {} });
    assert.equal(client.allowPut(), true);
});

test("a message box and an input box answer the main process", t => {
    const { page, load, receive, take } = openWindow(t);
    load([]);
    receive("dialog-show-message-box", { info: {
        command: "quit-tdm-process-confirm", messageType: "warning", humanReadableMessages: ["Quit TDM?"], rawMessages: [], buttons: [{ text: "Yes" }, { text: "No" }],
    } });
    page.click("No");
    assert.deepEqual(take(), []);
    assert.equal(page.text().includes("Quit TDM?"), false);
    receive("dialog-show-message-box", { info: {
        command: "quit-tdm-process-confirm", messageType: "warning", humanReadableMessages: ["Quit TDM?"], rawMessages: [], buttons: [{ text: "Yes" }, { text: "No" }],
    } });
    page.click("Yes");
    assert.deepEqual(take("quit-tdm-process"), [{ confirmToQuit: true }]);

    receive("dialog-show-input-box", { info: { command: "open-tdl-file", humanReadableMessages: ["Which file?"], buttons: [{ text: "OK" }, { text: "Cancel" }], defaultInputText: "/a.tdl", attachment: undefined } });
    assert.ok(page.text().includes("Which file?"));
});

test("a request that comes back from the main process is sent as it is, others are not", t => {
    const { load, receive, take } = openWindow(t);
    load([]);
    receive("bounce-back", { eventName: "bring-up-main-window", data: {} });
    receive("bounce-back", { eventName: "no-such-request", data: {} });
    assert.deepEqual(take(), [{ event: "bring-up-main-window", data: {} }]);
});
