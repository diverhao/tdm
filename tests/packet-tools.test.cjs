const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, listenerCount } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { openPage } = require("./support/browser-page.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const { lastSecondCountChannelName } = require("../dist/rendererProcess/global/GlobalVariables");

// the plot of the tools looks for this class when it is closed
globalThis.MouseEvent ??= class {};

// CA Snooper and Casw show the packets in the same way, only the names of the data differ
const tools = {
    CaSnooper: tool => tool.getCaProtoSearchData(),
    Casw: tool => tool.getCaProtoRsrvIsUpData(),
};

function openTool(t, type) {
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e12 });
    const plot = widgetTdl("DataViewer", "DataViewer_1", { channelNames: [`${lastSecondCountChannelName}=0`] });
    const display = openDisplay([widgetTdl(type, `${type}_1`), plot]);
    display.root.getDisplayWindowClient().getIsUtilityWindow = () => true;
    // the timers belong to the clock of this test
    t.after(() => display.root.dispose());
    const tool = display.get(`${type}_1`);
    const puts = [], redraws = [], copied = [];
    display.root.getChannelsManager().put = (name, value) => { puts.push([name, value]); return Promise.resolve(true); };
    tool.getTable().updateForceUpdateTableFunc(() => redraws.push("table"));
    t.mock.method(tool, "redraw", () => redraws.push("tool"));
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async text => { copied.push(text); } } } });
    let count = 0;
    /** One packet per name; the source address changes with the name in Casw, where a beacon has no channel name. */
    const receive = (...names) => tool.handleNewData(names.map(name => ({
        msSinceEpoch: Date.now(), channelName: type === "Casw" ? "" : name, ip: type === "Casw" ? name : "10.0.0.1", port: 5000 + count++ % 2,
    })));
    const nameOf = packet => type === "Casw" ? packet.ip : packet.channelName;
    const names = () => tools[type](tool).map(nameOf);
    const shown = () => {
        const buffer = tool.getPackets();
        return Array.from({ length: buffer.getShownCount() }, (_, line) => names()[buffer.getShownIndex(line)]);
    };
    const act = action => tool.mouseRightButtonDownContextMenuActions[action]();
    const saves = () => display.requests.filter(request => request.event === "save-data-to-file").map(request => request.data.data.map(nameOf));
    return { ...display, tool, puts, redraws, copied, receive, names, shown, act, saves, nameOf, tick: ms => t.mock.timers.tick(ms) };
}

/** The tool on a page */
function showTool(t, type) {
    const window = openTool(t, type);
    window.tool.redraw.mock.restore();
    const page = openPage(t, window.root.getElement());
    /** The third column of the packets: the channel name, or the address in Casw. The first one is a number. */
    const rows = () => page.all().filter(({ childNodes: cells }) => cells.length >= 4 && /^\d+$/.test(page.text(cells[0])))
        .map(({ childNodes: cells }) => page.text(cells[2]));
    return {
        ...window, page, rows,
        receive: (...names) => page.act(() => { window.receive(...names); window.tick(100); }),
        /** The table of a counts view */
        counts: () => page.all("tr").slice(1).map(row => row.childNodes.map(cell => page.text(cell))),
        titles: () => page.all("th").map(title => page.text(title)),
    };
}

for (const type of Object.keys(tools)) {
    test(`${type} shows many packets with one redraw, and none while another view is shown`, t => {
        const { tool, redraws, receive, names, tick } = openTool(t, type);
        for (let i = 0; i < 50; i++) receive(`p${i}`);
        receive();
        tick(99);
        assert.equal(redraws.length, 0);
        tick(1);
        assert.equal(redraws.length, 1);
        assert.equal(names().length, 50);
        tick(500);
        assert.equal(redraws.length, 1);
        tool.bottomView = "stats";
        receive("later");
        tick(100);
        assert.equal(redraws.length, 1);
        assert.equal(names().at(-1), "later");
    });

    test(`${type} moves the selection with the data when the buffer is full, and clears it with the data`, t => {
        const { tool, receive, act, saves, copied, nameOf, tick } = openTool(t, type);
        tool.bufferSize = 4;
        receive("a", "b", "c", "d");
        tick(100);
        tool.getTable().selectedLines.push(0, 1, 3);
        receive("e");
        tick(100);
        act("Save selected data");
        act("Copy selected data");
        assert.deepEqual(saves(), [["b", "d"]]);
        assert.deepEqual(JSON.parse(copied[0]).map(nameOf), ["b", "d"]);
        receive("not shown yet");
        act("Clear data");
        act("Save selected data");
        assert.equal(saves().length, 1);
        tick(100);
        assert.deepEqual(tool.getTable().selectedLines, []);
        assert.equal(tool.getPackets().getPackets().length, 0);
    });

    test(`${type} writes the packet rate only to its own local channel, also when the plot shows another PV first`, t => {
        let now = 0;
        t.mock.method(performance, "now", () => now);
        const { puts, receive, get, tick } = openTool(t, type);
        get("DataViewer_1").getChannelNamesLevel0()[0] = "ca://SR:C03:SETPOINT";
        get("DataViewer_1").getChannelNames = () => ["ca://SR:C03:SETPOINT"];
        receive("a", "b");
        receive("c");
        now += 1000;
        tick(1000);
        now += 1000;
        tick(1000);
        receive("d", "e", "f");
        now += 1500;
        tick(1500);
        assert.deepEqual(puts, [[lastSecondCountChannelName, 3], [lastSecondCountChannelName, 0], [lastSecondCountChannelName, 2]]);
    });

    test(`${type} keeps the counts of the last seconds up to date without new packets`, t => {
        const { tool, redraws, receive, tick } = openTool(t, type);
        tool.statsNsec = 2;
        receive("a", "constructor", "__proto__", "a");
        tick(1000);
        assert.deepEqual(redraws, ["table"]);
        tool.bottomView = type === "Casw" ? "counts-src-ip" : "counts-channel-name";
        assert.deepEqual([...tool.getCounts()], [["a", 2], ["constructor", 1], ["__proto__", 1]]);
        tick(1000);
        assert.deepEqual(redraws, ["table", "tool"]);
        assert.deepEqual([...tool.getCounts()], []);
    });

    test(`${type} gives the plot the size of the table, or of the area of the plot when the table is hidden`, t => {
        const { tool, get, root } = openTool(t, type);
        const style = get("DataViewer_1").getStyle();
        const table = { offsetWidth: 1012, offsetHeight: 421 };
        const plot = { style: { display: "inline-flex" } };
        // the old plot is larger than the window, so the page has scroll bars while it is shown
        const area = {
            shown: false,
            get offsetWidth() { return !this.shown ? 0 : plot.style.display === "none" ? 960 : 945; },
            get offsetHeight() { return !this.shown ? 0 : plot.style.display === "none" ? 289 : 274; },
        };
        t.mock.method(document, "getElementById", id => ({ DataViewer: plot, DataViewerWrapper: area })[id] ?? null);
        tool.tableRef = { current: table };
        tool.resizeDataViewer();
        assert.deepEqual([style.width, style.height], [1012, 421]);

        // a counts view shows neither of them
        Object.assign(table, { offsetWidth: 0, offsetHeight: 0 });
        tool.resizeDataViewer();
        assert.deepEqual([style.width, style.height], [1012, 421]);
        area.shown = true;
        tool.resizeDataViewer();
        assert.deepEqual([style.width, style.height], [962, 289]);
        assert.equal(plot.style.display, "inline-flex");

        // a tool in an ordinary display is beside plots that do not belong to it
        root.getDisplayWindowClient().getIsUtilityWindow = () => false;
        Object.assign(table, { offsetWidth: 500, offsetHeight: 300 });
        tool.resizeDataViewer();
        assert.deepEqual([style.width, style.height], [962, 289]);
    });

    test(`${type} accepts the maximum buffer size and releases its timers and the resize listener`, t => {
        const { tool, puts, receive, root, tick } = openTool(t, type);
        const settings = mount(t, tool._ElementSettings);
        const isBufferSize = props => props.value === "10000" || props.value === "100000" || props.value === "100001";
        settings.type("100000", isBufferSize);
        settings.enter(isBufferSize);
        assert.equal(tool.bufferSize, 100000);
        settings.type("100001", isBufferSize);
        settings.enter(isBufferSize);
        assert.equal(tool.bufferSize, 100000);

        const before = listenerCount("resize");
        const cleanUps = [];
        const React = require("react");
        t.mock.method(React, "useEffect", run => cleanUps.push(run()));
        tool[`_Element${type}`]();
        assert.equal(listenerCount("resize"), before + 1);
        receive("a");
        for (const cleanUp of cleanUps) cleanUp?.();
        assert.equal(listenerCount("resize"), before);
        root.dispose();
        const numPuts = puts.length;
        tick(3000);
        assert.equal(puts.length, numPuts);
        assert.equal(tool.getPackets().getPackets().length, 0);
    });

    test(`${type} accepts the displayed maximum without dropping packets and rejects partial numbers`, t => {
        const { tool, receive, names, tick } = openTool(t, type);
        const page = openPage(t, require("react").createElement(tool._ElementSettings));
        const packets = Array.from({ length: 250 }, (_, i) => `p${i}`);
        receive(...packets);
        tick(100);
        page.enter(page.inputOf("Number of entries:"), "100,000");
        assert.equal(tool.bufferSize, 100000);
        for (const invalid of ["20x", "12.5", "100,00", "20e2"]) {
            page.enter(page.inputOf("Number of entries:"), invalid);
            page.enter(page.inputOf("Count last N seconds:"), invalid);
            assert.equal(page.inputOf("Number of entries:").value, "100000", invalid);
            assert.equal(page.inputOf("Count last N seconds:").value, "10", invalid);
        }
        assert.deepEqual(names(), packets);
    });

    test(`${type} keeps only the newest packets as soon as their number is reduced`, t => {
        const { page, tool, receive, names, act, saves } = showTool(t, type);
        receive(...Array.from({ length: 80 }, (_, i) => `p${i}`));
        tool.getTable().selectedLines.push(0, 79);
        page.enter(page.inputOf("Number of entries:"), "12");
        assert.deepEqual([names().length, names()[0]], [12, "p68"]);
        act("Save selected data");
        assert.deepEqual(saves(), [["p79"]]);
    });

    test(`${type} counts the packets of the last seconds also in a browser whose clock is wrong`, t => {
        const { tool, act, tick } = openTool(t, type);
        tool.bottomView = "counts-src-ip";
        for (const difference of [20000, -20000]) {
            const packet = { msSinceEpoch: Date.now() + difference, channelName: "a", ip: `${difference}`, port: 1 };
            tool.handleNewData([packet]);
            tick(9000);
            assert.deepEqual([...tool.getCounts()], [[`${difference}`, 1]]);
            tick(1000);
            assert.deepEqual([...tool.getCounts()], []);
            act("Clear data");
        }
    });

    test(`${type} tells when it does not have all packets of the last seconds any more`, t => {
        // the tool uses the clock that has gone on more, so the other one must not go on by itself
        t.mock.method(performance, "now", () => Date.now());
        const { page, receive, titles, counts, tick } = showTool(t, type);
        page.click("Source IP counts");
        page.enter(page.inputOf("Number of entries:"), "11");
        receive(...Array(11).fill("a"));
        page.act(() => tick(900));
        assert.deepEqual([titles()[1], counts()[0][1]], ["Count", "11"]);
        page.act(() => tick(4000));
        receive("a");
        page.act(() => tick(900));
        assert.deepEqual([titles()[1], counts()[0][1]], ["Count (only of the last 6.0 seconds, the number of entries is too small)", "11"]);
        // now the dropped packet is too old anyway
        page.act(() => tick(4000));
        assert.deepEqual([titles()[1], counts()[0][1]], ["Count", "1"]);
    });

    test(`${type} selects the packet of the line that was clicked, also when packets are dropped before it is drawn again`, t => {
        const window = openTool(t, type);
        const { tool, tick, act, saves } = window;
        window.tool.redraw.mock.restore();
        const page = openPage(t, window.root.getElement());
        tool.bufferSize = 11;
        const names = Array.from({ length: 11 }, (_, i) => `p${i}`);
        page.act(() => { window.receive(...names); tick(100); });
        for (const [name, isKept] of [["p5", true], ["p1", false]]) {
            const line = page.find(name);
            page.act(() => {
                window.receive(`${name}-next`);
                tick(100);
                page.click(line);
            });
            assert.equal(tool.getTable().selectedLines.length, 1);
            act("Save selected data");
            assert.deepEqual(saves().at(-1), ["p5"], isKept ? "the same packet" : "a dropped packet is not selected");
        }
        const line = page.find("p6");
        page.act(() => { act("Clear data"); page.click(line); });
        page.act(() => { window.receive(...names); tick(100); });
        assert.deepEqual(tool.getTable().selectedLines, []);
    });

    test(`${type} plots the packets also when the profile forbids to write PVs`, t => {
        let now = 0;
        t.mock.method(performance, "now", () => now);
        const { load, receive, widgets, take, tick, client } = openWindow(t);
        client.setProfileContents({ "EPICS Custom Environment": { "Disable PUT": { value: "YES" } } });
        load([widgetTdl(type, `${type}_1`), widgetTdl("DataViewer", "DataViewer_1", { channelNames: [`${lastSecondCountChannelName}=0`] })]);
        const packet = { msSinceEpoch: 1, channelName: "a", ip: "10.0.0.1", port: 1 };
        receive(type === "Casw" ? "ca-sw-data" : "ca-snooper-data", { data: [packet, packet, packet] });
        now += 1000;
        tick(1000);
        assert.equal(widgets().getChannelsManager().getWidgetValue(lastSecondCountChannelName), 3);
        assert.equal(widgets().getBaseWidget("DataViewer_1").getPlot().yAxes[0].yData.at(-1), 3);
        assert.deepEqual(take("local-channel-put"), []);
        client.setProfileContents({});
        now += 1000;
        tick(1000);
        assert.deepEqual(take("local-channel-put").map(({ value }) => value), [0]);
    });

    test(`${type} downloads the selected or all packets as JSON in web mode`, async t => {
        const { client, page, loadTool, get, tick, take, receive } = openWindow(t, { isDesktop: false });
        const key = loadTool(type, { EPICS_CA_SERVER_PORT: 5064, EPICS_CA_REPEATER_PORT: 5065 });
        const download = t.mock.method(client.getDisplayWindowFile(), "downloadData", async () => true);
        const data = [1, 2].map(i => ({
            msSinceEpoch: Date.now(), channelName: type === "Casw" ? "" : `SR:${i}`, ip: `192.0.2.${i}`, port: 5064,
        }));
        receive(type === "Casw" ? "ca-sw-data" : "ca-snooper-data", { data });
        tick(100);
        page.click("192.0.2.2");
        const options = { contextMenuTexts: Object.keys(get(key).mouseRightButtonDownContextMenuActions) };
        for (const [action, expected] of [["Save selected data", [data[1]]], ["Save all data", data]]) {
            page.act(() => client.getContextMenu().show(key, [25, 40], options));
            page.click(action);
            assert.deepEqual(take("save-data-to-file"), []);
            const [blob, name] = download.mock.calls.at(-1).arguments;
            assert.match(name, /.+\.json$/);
            assert.equal(blob.type, "application/json");
            assert.deepEqual(JSON.parse(await blob.text()), expected);
        }
        assert.equal(download.mock.callCount(), 2);
    });

    test(`each ${type} of a display gets the packets, until the last one is removed`, t => {
        const { load, receive, widgets, take } = openWindow(t);
        const keys = [`${type}_1`, `${type}_2`];
        const [command, event] = type === "Casw" ? ["ca-sw-command", "ca-sw-data"] : ["ca-snooper-command", "ca-snooper-data"];
        load(keys.map(key => widgetTdl(type, key)));
        const [first, second] = keys.map(key => widgets().getBaseWidget(key));
        receive(event, { data: [{ msSinceEpoch: 1, channelName: "a", ip: "10.0.0.1", port: 1 }] });
        assert.deepEqual([first._newPackets.length, second._newPackets.length], [1, 1]);
        first.dispose();
        assert.deepEqual(take(command), []);
        // another display is opened in this window
        widgets().getRoot().dispose();
        assert.deepEqual(take(command).map(({ command: action }) => action), ["stop"]);
    });
}

test("the channel name filter ignores upper and lower case and stays right when packets are dropped or cleared", t => {
    const { tool, receive, shown, act, saves, tick } = openTool(t, "CaSnooper");
    tool.bufferSize = 5;
    receive("SR:1", "BR:2", "SR:3", "br:4", "LN:5");
    tick(100);
    tool.filteredChannelName = "BR:  ln";
    tool.applyFilter();
    assert.deepEqual(shown(), ["BR:2", "br:4", "LN:5"]);
    tool.getTable().selectedLines.push(0, 1, 2);
    act("Save selected data");
    assert.deepEqual(saves(), [["BR:2"]]);
    receive("SR:6", "SR:7", "BR:8");
    tick(100);
    assert.deepEqual(shown(), ["br:4", "LN:5", "BR:8"]);
    act("Clear data");
    receive("SR:9", "SR:10", "SR:11", "BR:12");
    tick(100);
    assert.deepEqual(shown(), ["BR:12"]);
    tool.filteredChannelName = " ";
    tool.filteredPort = "5000";
    tool.applyFilter();
    assert.deepEqual(shown(), ["SR:9", "SR:11"]);
});

test("the CA Snooper lists the packets, and the filters are used after the Enter key", t => {
    const { page, receive, rows } = showTool(t, "CaSnooper");
    receive("SR:1", "BR:2", "SR:3");
    assert.deepEqual(rows(), ["SR:1", "BR:2", "SR:3"]);
    page.type(page.inputOf("Channel Name:"), "sr");
    assert.equal(rows().length, 3);
    page.press("Enter");
    assert.deepEqual(rows(), ["SR:1", "SR:3"]);
    page.enter(page.inputOf("Port:"), "5000");
    receive("SR:4", "SR:5");
    assert.deepEqual(rows(), ["SR:1", "SR:3", "SR:5"]);
    page.enter(page.inputOf("IP:"), "10.0.0.2");
    assert.deepEqual(rows(), []);
});

for (const [type, views] of Object.entries({
    CaSnooper: [["Channel name counts", "Channel Name", [["a", "2"], ["b.VAL", "1"]]], ["Source IP counts", "Source IP", [["10.0.0.1", "3"]]],
        ["UDP client counts", "Source UDP IP and port", [["10.0.0.1:5000", "2"], ["10.0.0.1:5001", "1"]]]],
    Casw: [["Source IP counts", "Source IP", [["a", "2"], ["b.VAL", "1"]]], ["TCP server counts", "Server IP and TCP port", [["a:5000", "2"], ["b.VAL:5001", "1"]]]],
})) {
    test(`${type} counts the packets of the last seconds in several ways`, t => {
        const { page, receive, counts, titles, tick, tool } = showTool(t, type);
        receive("a", "b.VAL", "a");
        for (const [button, title, expected] of views) {
            page.click(button);
            assert.deepEqual([titles(), counts()], [[title, "Count"], expected], button);
        }
        page.enter(page.inputOf("Count last N seconds:"), "1");
        assert.equal(page.inputOf("Count last N seconds:").value, "10", "one second is not enough");
        page.enter(page.inputOf("Count last N seconds:"), "3");
        page.act(() => tick(2000));
        assert.equal(counts().length, views.at(-1)[2].length);
        page.act(() => tick(1000));
        assert.deepEqual(counts(), []);
        page.click("Data");
        assert.equal(page.has("Count"), false);
        assert.equal(tool.getPackets().getPackets().length, 3);
    });
}

test("a click on a counted channel name opens a Probe for its record", t => {
    const { page, receive, requests, root } = showTool(t, "CaSnooper");
    receive("a", "b.VAL");
    page.click("Channel name counts");
    page.click("b.VAL");
    // the packets are searches over Channel Access, whatever the profile says
    root.getDisplayWindowClient().getProfileEntry = (_category, entry) => entry === "Default Protocol" ? "PVA" : undefined;
    page.click("b.VAL");
    assert.deepEqual(requests.filter(({ event }) => event === "create-utility-display-window").map(({ data }) => data.utilityOptions.channelNames), [["b"], ["ca://b"]]);
});
