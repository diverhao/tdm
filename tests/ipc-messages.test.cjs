const { test } = require("node:test");
const assert = require("node:assert/strict");
const messages = require("../dist/common/types/IpcEventArgType");
const { utilityWindowTypes } = require("../dist/common/types/type_utilityWindow");

const toWindow = messages.verifyIpcMainProcToDispWinEvent;
const fromWindow = messages.verifyIpcDispWinToMainProcEvent;

const processRow = {
    Type: "Display Window", "Window ID": "1-2", Visible: "Yes", "TDL file name": "/a.tdl", "Window name": "a", Editable: "No",
    "Uptime [second]": 1, "Process ID": 2, "CPU usage [%]": 0.5, "Memory usage [MB]": 100, Thumbnail: "", Script: "", "Script PID": "",
};

test("the replies that the main process really sends pass their check", () => {
    toWindow("processes-info-reply", { widgetKey: "ProfilesViewer_1", processesInfo: [processRow] });
    toWindow("file-browser-command-reply", {
        displayWindowId: "1-2", widgetKey: "FileBrowser_1", command: "create-folder", folder: "/a", fullFolderName: "/a/b", success: true,
    });
    toWindow("channel-access-right", { channelName: "ca://A.VAL", accessRight: 1 });
    assert.throws(() => toWindow("channel-access-right", { channelName: "A.VAL", accessRight: 1 }));
    assert.throws(() => toWindow("channel-access-right", { channelName: "ca://A.VAL" }));
});

test("a refused message names the event, the field, the expected and the received type", () => {
    const check = (data, expected) => assert.throws(() => toWindow("processes-info-reply", data), { message:
        `IPC event "processes-info-reply" verification failed at ${expected}.` });
    check(undefined, '"processes-info-reply": expected object {widgetKey, processesInfo}, got undefined');
    check({ widgetKey: 1, processesInfo: [] }, '"processes-info-reply.widgetKey": expected string, got number');
    check({ widgetKey: "a", processesInfo: [processRow, { ...processRow, Script: null }] },
        '"processes-info-reply.processesInfo[1].Script": expected string, got null');
    check({ widgetKey: "a", processesInfo: [{ ...processRow, extra: 1 }] },
        '"processes-info-reply.processesInfo[0].extra": expected no additional field, got number');
    assert.throws(() => toWindow("new-archive-data", {
        displayWindowId: "1", widgetKey: "a", channelName: "A", startTime: 0, endTime: 1, archiveData: [[1, 2], [1, null]],
    }), /"new-archive-data\.archiveData\[1\]\[1\]": expected number, got null/);
    assert.throws(() => toWindow("new-archive-data", {
        displayWindowId: "1", widgetKey: "a", channelName: "A", startTime: 0, endTime: 1, archiveData: [[1, NaN], [1, 2]],
    }), /"new-archive-data\.archiveData\[0\]\[1\]": expected finite number, got number/);
});

test("every utility window type can be requested and shown", () => {
    for (const utilityType of utilityWindowTypes) {
        fromWindow("create-utility-display-window", { utilityType, utilityOptions: {}, windowId: "1" });
        messages.verifyIpcMainWinToMainProcEvent("create-utility-display-window", { utilityType, utilityOptions: {}, windowId: "1" });
        toWindow("new-tdl", {
            newTdl: {}, tdlFileName: "", initialModeStr: "operating", editable: true, externalMacros: [["A", "B"]],
            utilityType, utilityOptions: {},
        });
    }
    assert.throws(() => fromWindow("create-utility-display-window", { utilityType: "Unknown", utilityOptions: {}, windowId: "1" }));
});

test("a message with a display must have one, whose widgets are checked later", () => {
    const newTdl = { tdlFileName: "", initialModeStr: "operating", editable: true, externalMacros: [], utilityType: undefined, utilityOptions: undefined };
    const save = { windowId: "1", tdlFileName1: "/a.tdl", saveId: 1, overwrite: false, updateId: 1 };
    const isAccepted = (verify, ...message) => { try { verify(...message); return true; } catch { return false; } };
    for (const [tdl, expected] of [[{ Canvas: {}, Label_1: 5 }, true], [undefined, false], [42, false], [null, false], [[], false]]) {
        assert.equal(isAccepted(toWindow, "new-tdl", { ...newTdl, newTdl: tdl }), expected, `new-tdl ${JSON.stringify(tdl)}`);
        assert.equal(isAccepted(fromWindow, "save-tdl-file", { ...save, tdl }), expected, `save-tdl-file ${JSON.stringify(tdl)}`);
    }
});

test("event names are known only in their own direction", () => {
    assert.ok(messages.isIpcMainProcToDispWinEventName("new-tdl") && !messages.isIpcDispWinToMainProcEventName("new-tdl"));
    assert.ok(messages.isIpcMainWinToMainProcEventName("save-profiles") && !messages.isIpcMainProcToMainWinEventName("save-profiles"));
    for (const name of ["toString", "constructor", undefined, 5]) assert.ok(!messages.isIpcMainProcToMainWinEventName(name));
});
