const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const { verifyIpcDispWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");

globalThis.MouseEvent ??= class {};

test("the process list is asked for once a second, but only one request is open at a time", t => {
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"] });
    const { get, requests, root } = openDisplay([widgetTdl("ProfilesViewer", "ProfilesViewer_1")]);
    const viewer = get("ProfilesViewer_1");
    const count = () => requests.filter(({ event }) => event === "processes-info").length;
    t.mock.timers.tick(3000);
    assert.equal(count(), 0, "the list is not shown");
    viewer.showProcessInfo = true;
    t.mock.timers.tick(1000);
    assert.equal(count(), 1);
    verifyIpcDispWinToMainProcEvent("processes-info", requests.at(-1).data);
    t.mock.timers.tick(4000);
    assert.equal(count(), 1, "no answer yet");
    t.mock.timers.tick(1000);
    assert.equal(count(), 2, "the answer was lost");
    viewer.updateProcessesInfo([]);
    t.mock.timers.tick(1000);
    assert.equal(count(), 3);
    root.dispose();
    t.mock.timers.tick(10000);
    assert.equal(count(), 3);
});

test("the plot takes the size of its area at once", t => {
    const { get, root } = openDisplay([
        widgetTdl("ProfilesViewer", "ProfilesViewer_1"),
        widgetTdl("DataViewer", "DataViewer_1", { style: { width: 666, height: 333 }, channelNames: ["loc://lastSecondCount"] }),
    ]);
    t.after(() => root.dispose());
    const client = root.getDisplayWindowClient();
    client.getIsUtilityWindow = () => true;
    const plot = get("DataViewer_1").getPlot();
    const area = { offsetWidth: 0, offsetHeight: 0 };
    t.mock.method(document, "getElementById", id => id === "DataViewerWrapper" ? area : null);
    get("ProfilesViewer_1").resizeDataViewer();
    const [width, height] = [plot.getPlotWidth(), plot.getPlotHeight()];
    Object.assign(area, { offsetWidth: 1666, offsetHeight: 450 });
    get("ProfilesViewer_1").resizeDataViewer();
    assert.deepEqual([plot.getPlotWidth() - width, plot.getPlotHeight() - height], [1000, 117]);
    assert.equal(plot.yAxes[0].ticksInfo.xLength, plot.getPlotWidth());

    // the plots of an ordinary display do not belong to the Profiles Viewer beside them
    client.getIsUtilityWindow = () => false;
    Object.assign(area, { offsetWidth: 800, offsetHeight: 400 });
    get("ProfilesViewer_1").resizeDataViewer();
    assert.deepEqual([get("DataViewer_1").getTdlCopy().style.width, get("DataViewer_1").getTdlCopy().style.height], [1666, 450]);
});

test("a Profiles Viewer in a display file shows its pages without the information of TDM", t => {
    const { page, load } = openWindow(t);
    load([widgetTdl("ProfilesViewer", "ProfilesViewer_1")]);
    assert.ok(page.has("Log file is not set in setting file."));
    page.click("EPICS Network Statistics");
    assert.ok(page.has("Filter TCP hosts:"));
});

/** The window with the profiles and the runtime information of TDM */
function openViewer(t) {
    const window = openWindow(t);
    window.load([
        widgetTdl("ProfilesViewer", "ProfilesViewer_1", { text: {
            profiles: { Ops: {} }, profilesFileName: "/profiles.json", "epics-ca-env": {}, "selected-profile-name": { "Selected profile": "Ops" },
            "log-file-name": "", "log-file-name-in-profiles": "",
        } }),
        widgetTdl("DataViewer", "DataViewer_1", { channelNames: ["loc://lastSecondCount=0"] }),
    ]);
    return window;
}

const processInfo = (id, more) => ({
    Type: "Display Window", "Window ID": id, Visible: "Yes", "TDL file name": `/${id}.tdl`, "Window name": "", Editable: "Yes", "Uptime [second]": 1,
    "Process ID": 1, "CPU usage [%]": 1, "Memory usage [MB]": 1, Thumbnail: `data:${id}`, Script: "", "Script PID": "", ...more,
});

test("a click on the picture of a window brings it to the front, the middle button closes it", t => {
    const { page, receive, take, tick } = openViewer(t);
    page.click("Processes");
    assert.equal(take("processes-info").length, 1, "at once");
    receive("processes-info-reply", { widgetKey: "ProfilesViewer_1", processesInfo: [
        processInfo("0", { Type: "Main Window" }), processInfo("1-1"), processInfo("1-2"), processInfo("1-3", { Visible: "No" }),
    ] });
    const picture = id => page.all("img").find(({ attributes }) => attributes.src === `data:${id}`);
    page.click(picture("1-1"));
    page.click(picture("0"));
    // the hidden window is kept for the next display
    page.click(picture("1-3"));
    page.click(picture("1-3"), { button: 1 });
    assert.deepEqual(take(), [{ event: "focus-window", data: { displayWindowId: "1-1" } }, { event: "bring-up-main-window", data: {} }]);
    page.click(picture("1-2"), { button: 1 });
    assert.deepEqual(take(), [{ event: "close-window", data: { displayWindowId: "1-2" } }]);
    assert.deepEqual([page.has("/1-1.tdl"), page.has("/1-2.tdl")], [true, false]);
    page.click("Profiles");
    tick(3000);
    assert.deepEqual(take("processes-info"), []);
});

test("the channels of the EPICS statistics can be filtered, and they open in a Probe or together in a PV Table", t => {
    const { page, receive, take, tick, widgets } = openViewer(t);
    const puts = [];
    widgets().getChannelsManager().put = async (name, value) => { puts.push(value); };
    page.click("EPICS Network Statistics");
    tick(1000);
    assert.equal(take("epics-stats").length, 1);
    receive("epics-stats-reply", { widgetKey: "ProfilesViewer_1", epicsStats: {
        udp: { bytesReceivedInLastSecond: 5, lastReadTime: 77777 },
        tcp: {
            "10.0.0.1:5064:CA": { bytesReceivedInLastSecond: 10, channels: ["volt1", "temp", "VOLT2"] },
            unresolved_channel_names: { channels: ["nobody"] },
        },
    } });
    assert.deepEqual(puts, [15]);
    assert.ok(page.has("10.0.0.1:5064") && page.has("Unresolved channels") && !page.has("77777"));
    const names = () => ["volt1", "temp", "VOLT2", "nobody"].filter(name => page.has(name)).join(" ");
    page.type(page.inputOf("Filter channel names:"), "volt  x");
    assert.equal(names(), "volt1 VOLT2");
    page.type(page.inputOf("Filter channel names:"), "temp");
    assert.equal(names(), "temp");
    // the table gets all channels of the host, not only those that are shown
    page.click("channels");
    page.click("temp");
    assert.deepEqual(take("create-utility-display-window").map(({ utilityType, utilityOptions }) => [utilityType, utilityOptions.channelNames]), [
        ["PvTable", ["volt1", "temp", "VOLT2"]], ["Probe", ["temp"]],
    ]);
    page.type(page.inputOf("Filter channel names:"), "");
    page.click(page.all("img", page.around("channels", "tr"))[0]);
    assert.equal(names(), "nobody", "the list of the host is closed");
    page.click(page.all("img", page.around("channels", "tr"))[0]);
    page.type(page.inputOf("Filter TCP hosts:"), "10.0");
    assert.equal(names(), "volt1 temp VOLT2");
    assert.ok(page.has("10.0.0.1:5064") && !page.has("Unresolved channels"));

    // the list is drawn again only when it is shown, with the present channels
    const reply = channels => receive("epics-stats-reply", { widgetKey: "ProfilesViewer_1", epicsStats: { udp: {}, tcp: { "10.0.0.1:5064:CA": { channels } } } });
    page.click("Profiles");
    reply(["nobody"]);
    assert.ok(page.all("td").some(({ textContent }) => textContent === "volt1"));
    page.click("EPICS Network Statistics");
    assert.equal(names(), "nobody");
});
