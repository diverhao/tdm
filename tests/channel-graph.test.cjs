const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { openDisplay, widgetTdl, editing, operating } = require("./support/renderer.cjs");
const { openPage } = require("./support/browser-page.cjs");
const { ChannelSeverity } = require("../dist/common/Epics");
const { describeLink, formatNodeValue, getBaseName, isPvLink } = require("../dist/rendererProcess/widgets/ChannelGraph/channelLinks");

const links = names => Object.fromEntries(names.map(([name, type]) => [name, { NAME: name, TYPE: `DBF_${type}LINK` }]));
const recordTypes = {
    calc: { fields: links([["INPA", "IN"], ["INPB", "IN"], ["INPC", "IN"], ["FLNK", "FWD"]]) },
    ai: { fields: links([["INP", "IN"], ["FLNK", "FWD"]]) },
    ao: { fields: links([["OUT", "OUT"], ["FLNK", "FWD"]]) },
};

/** A display with one Channel Graph. fields: what the IOC answers. */
async function open(channelNames, fields, { hasDbd = true, externalMacros = [] } = {}) {
    const values = {}, severities = {}, reads = [];
    const display = openDisplay([widgetTdl("ChannelGraph", "ChannelGraph_1", { channelNames })], { values, mode: editing, externalMacros });
    const graph = display.get("ChannelGraph_1");
    const manager = display.root.getChannelsManager();
    const bare = key => key.replace(/^ca:\/\//, "");
    let hold = Promise.resolve();
    const read = async name => { reads.push(name); await hold; return fields[bare(name)]; };
    Object.assign(manager, {
        getWidgetValue: name => values[bare(name)],
        getWidgetSeverity: name => bare(name) in values ? severities[bare(name)] ?? 0 : ChannelSeverity.NOT_CONNECTED,
        getChannel: name => ({ isConnected: () => bare(name) in values }),
        connectAllChannels() {}, destroyWidgetChannels() {},
        readChannel: read,
        createChannel: name => ({
            getMeta: async () => true, get: () => read(name), getValueForDisplay: () => fields[name], destroy() {},
        }),
    });
    const settle = async () => { for (let i = 0; i < 4; i++) await nextTurn(); };
    await display.setMode(operating);
    if (hasDbd) graph.processDbd({ menus: {}, recordTypes });
    await settle();
    const { nodes, edges } = graph.networkData;
    return {
        ...display, graph, values, severities, reads, settle, nodes,
        setMode: async mode => { display.setMode(mode); await settle(); },
        labels: () => nodes.get().map(node => node.label),
        edges: () => edges.get().map(edge => edge.label).sort(),
        border: name => nodes.get().find(node => node.name === name).color.border,
        click: async name => { graph.handleClickNode({ nodes: [nodes.get().find(node => node.name === name).id] }); await settle(); },
        expand: async name => { void graph.expandNode(name); await settle(); },
        /** New data of these PVs */
        change: newValues => {
            Object.assign(values, newValues);
            graph.mapDbrDataWitNewData(Object.keys(newValues).map(name => "ca://" + name));
        },
        /** Let the IOC answer later */
        delayReads: () => { let release; hold = new Promise(resolve => { release = resolve; }); return async () => { release(); await settle(); }; },
    };
}

const ioc = {
    "B.RTYP": "calc", "B.SCAN": "Passive", "B.CALC": "A+1", "B.INPA": "A.HIHI NPP NMS", "B.INPB": "0.5", "B.INPC": "13IDA:m1 CP MS", "B.FLNK": "",
    "A.RTYP": "ai", "A.SCAN": "7 seconds", "A.INP": "@asyn(PORT,0)V.x", "A.FLNK": "",
    "13IDA:m1.RTYP": "ao", "13IDA:m1.SCAN": "Passive", "13IDA:m1.OUT": "#C0 S1 @", "13IDA:m1.FLNK": "B",
};

test("a link is a PV, a constant or an address", () => {
    for (const link of ["pv1", "13IDA:m1.VAL NPP", "5VPS:Current", "pva://x", " A CP MS"]) assert.ok(isPvLink(link), link);
    for (const link of ["", "0.5", "-1e3", "0x10", "1", "@dev3 c5 s7", "#C0 S1 @", '{pva:"x"}', "[1, 2]"]) assert.ok(!isPvLink(link), link);
    assert.equal(getBaseName("pv1.VAL3 NPP MS"), "pv1");
    assert.equal(getBaseName("pva://T/display/units"), "pva://T");
    assert.equal(getBaseName("ca://sector/T.VAL"), "ca://sector/T");
    assert.deepEqual(describeLink("INPA", "pva://T/value CP", true), { nodeName: "pva://T", isPv: true, edgeLabel: "INPA: /value CP" });
    assert.deepEqual(describeLink("INPA", "pv1.VAL3 NPP MS", true), { nodeName: "pv1", isPv: true, edgeLabel: "INPA: .VAL3 NPP MS" });
    assert.deepEqual(describeLink("INPA", "pv1 NPP", true), { nodeName: "pv1", isPv: true, edgeLabel: "INPA: .VAL NPP" });
    assert.deepEqual(describeLink("INPB", "0.5", false), { nodeName: "0.5", isPv: false, edgeLabel: "INPB: 0.5" });
});

test("a value is one short line", () => {
    assert.equal(formatNodeValue(NaN), "NaN");
    assert.equal(formatNodeValue([1, 2, 3]), "1,2,3");
    assert.equal(formatNodeValue(Array(100000).fill(7)), "7,7,7,7,7,... (100000 elements)");
    assert.equal(formatNodeValue("x".repeat(1000)).length, 203);
    assert.equal(formatNodeValue(Array(6).fill("x".repeat(1000))), "x".repeat(200) + "...,... (6 elements)");
});

test("a record is shown with its type and its links", async () => {
    const graph = await open([" ca://B.VAL "], ioc);
    assert.deepEqual(graph.labels(), ["B\n(calc) (Passive) (A+1)", "A", "0.5", "13IDA:m1"]);
    assert.deepEqual(graph.edges(), ["INPA: .HIHI NPP NMS", "INPB: 0.5", "INPC: .VAL CP MS"]);
    await graph.click("0.5");
    await graph.click("13IDA:m1");
    await graph.click("B");
    await graph.click("A");
    assert.deepEqual(graph.labels(), [
        "B\n(calc) (Passive) (A+1)", "A\n(ai) (7 seconds)", "0.5", "13IDA:m1\n(ao) (Passive)", "#C0 S1 @", "@asyn(PORT,0)V.x",
    ]);
    assert.equal(graph.edges().length, 6);
    assert.ok(!graph.reads.includes("A.CALC"), "only a calc record has this field");
    await graph.expand("nothing");
    assert.equal(graph.nodes.length, 6);
    const requests = graph.requests.length;
    graph.graph.handleDoubleClickNode({ nodes: [graph.nodes.get().find(node => node.name === "0.5").id] });
    assert.equal(graph.requests.length, requests);
    graph.graph.handleDoubleClickNode({ nodes: [graph.nodes.get().find(node => node.name === "13IDA:m1").id] });
    assert.deepEqual(graph.requests.at(-1).data.utilityOptions, { channelNames: ["13IDA:m1"] });
});

test("long links are read in full if the IOC can send them as characters, otherwise as plain strings", async () => {
    const link = `area:${"device:".repeat(8)}readback.VAL CP MS`;
    const characters = text => [...Buffer.from(text), 0];
    const plain = { "L.RTYP": "calc", "L.SCAN": "Passive", "L.CALC": "A+1", "L.INPA": link.slice(0, 39), "L.INPB": "", "L.INPC": "", "L.FLNK": "" };
    const full = { ...plain, "L.NAME$": characters("L"), "L.CALC$": characters(`A+${"0+".repeat(30)}1`), "L.INPA$": characters(link), "L.FLNK$": [0] };

    const graph = await open(["L"], full);
    assert.deepEqual(graph.edges(), ["INPA: .VAL CP MS"]);
    assert.deepEqual(graph.nodes.get().map(node => node.name), ["L", link.split(".")[0]]);
    assert.ok(graph.labels()[0].includes(`A+${"0+".repeat(30)}1`));
    assert.ok(!graph.reads.some(name => name.endsWith("L.INPA")));

    const old = await open(["L"], plain);
    assert.deepEqual(old.nodes.get().map(node => node.name), ["L", link.slice(0, 39)]);
    // a PVA server gives the link as a string
    const pva = await open(["pva://L"], Object.fromEntries(Object.entries(full).map(([name, value]) => [`pva://${name}`, value])));
    assert.equal(pva.nodes.get().length, 2);
    assert.ok(!pva.reads.some(name => name.endsWith("$")));
});

test("the label keeps name, type and value apart, and an update sends only what changes", async () => {
    const graph = await open(["A"], ioc);
    graph.change({ A: 5 });
    await graph.expand("B");
    assert.deepEqual(graph.labels().slice(0, 2), ["A\n(ai) (7 seconds)\n5", "@asyn(PORT,0)V.x"]);
    const events = [];
    graph.nodes.on("update", (_, { data }) => events.push(data));
    graph.change({ A: 5, B: 6 });
    assert.equal(events.length, 1);
    assert.equal(events[0].length, 1);
    assert.ok(!("physics" in events[0][0]) && !("x" in events[0][0]));
    graph.severities.A = ChannelSeverity.MAJOR;
    graph.change({ A: "On", B: 7 });
    assert.equal(events.length, 2);
    assert.equal(graph.labels()[0], "A\n(ai) (7 seconds)\nOn");
    assert.equal(graph.border("A"), "rgba(255,0,0,1)");
    assert.equal(graph.labels().find(label => label.startsWith("B")), "B\n(calc) (Passive) (A+1)\n7");
});

test("a prefix is not a part of the name if it stands for the default protocol", async () => {
    const graph = await open([""], { ...ioc, "pva://A.RTYP": "ai", "ca://A.RTYP": "ai" });
    await graph.expand("ca://A.VAL");
    await graph.expand("pva://A");
    assert.deepEqual(graph.nodes.get().filter(node => node.isPv).map(node => node.name), ["A", "pva://A"]);
    graph.graph.clearGraph();
    graph.root.getDisplayWindowClient().getProfileEntry = () => "PVA";
    await graph.expand("pva://A");
    await graph.expand("ca://A");
    assert.deepEqual(graph.nodes.get().filter(node => node.isPv).map(node => node.name), ["A", "ca://A"]);
});

test("a field path belongs to the request for PVA, but a slash belongs to the name for CA", async () => {
    const graph = await open([], { "T.RTYP": "ai", "S/T.RTYP": "ai" });
    graph.root.getDisplayWindowClient().getProfileEntry = () => "PVA";
    await graph.expand("T/value");
    await graph.expand("pva://T/display/units");
    await graph.expand("ca://S/T.VAL");
    assert.deepEqual(graph.nodes.get().map(node => node.name), ["T", "ca://S/T"]);
    assert.equal(graph.reads.filter(name => name === "T.RTYP").length, 1);
});

test("the entered macro and explicit PV share one node, its links and its alarm", async () => {
    const graph = await open([], ioc, { externalMacros: [["RECORD", "A"]] });
    await graph.expand("$(RECORD).VAL");
    graph.severities.A = ChannelSeverity.MAJOR;
    graph.change({ A: 52 });
    const reads = graph.reads.length;
    await graph.expand("ca://A");
    assert.equal(graph.reads.length, reads);
    assert.deepEqual(graph.labels(), ["A\n(ai) (7 seconds)\n52", "@asyn(PORT,0)V.x"]);
    assert.equal(graph.border("A"), "rgba(255,0,0,1)");
});

test("Probe follows the pointer, including empty space, in a multiple selection", async () => {
    const { graph, nodes, requests } = await open(["B"], ioc);
    const [b, a] = nodes.get();
    graph.network = { getNodeAt: ({ x }) => x === 60 ? a.id : undefined };
    const click = x => graph.handleDoubleClickNode({ nodes: [b.id, a.id], pointer: { DOM: { x, y: 20 } } });
    click(60);
    click(80);
    assert.deepEqual(requests.filter(r => r.event === "create-utility-display-window").map(r => r.data.utilityOptions.channelNames), [["A"]]);
});

test("independent roots have distinct positions and new searches follow the panned view", async () => {
    const { graph, nodes, expand } = await open([], { "A.RTYP": "ai", "B.RTYP": "ai", "C.RTYP": "ai" });
    let left = 0;
    graph.network = {
        getViewPosition: () => ({ x: left + 250, y: 250 }),
        DOMtoCanvas: ({ x, y }) => ({ x: left + x, y }),
        getPositions: () => Object.fromEntries(nodes.get().map(node => [node.id, node])),
        getBoundingBox: () => ({ left: -50, right: 50 }),
    };
    await expand("A");
    await expand("B");
    left = 900;
    await expand("C");
    const [a, b, c] = nodes.get();
    assert.ok(Math.abs(a.x - b.x) > 100 || Math.abs(a.y - b.y) > 55);
    assert.ok(c.x > left && c.x < left + 500 && c.y > 80 && c.y < 500);
});

test("clearing forgets searches but keeps an explicitly configured startup PV", async () => {
    for (const configured of [[], [""], ["A.VAL"]]) {
        const graph = await open([...configured], ioc);
        await graph.expand("B");
        graph.graph.clearGraph();
        assert.deepEqual(graph.graph.getTdlCopy().channelNames, configured);
        await graph.expand("13IDA:m1");
        assert.deepEqual(graph.graph.getTdlCopy().channelNames, [configured[0] || "13IDA:m1"]);
        assert.deepEqual(graph.graph.getChannelNamesLevel0(), configured);
    }
});

test("the links of a record that is read over CA lead to CA PVs, also if PVA is the default protocol", async () => {
    const graph = await open([""], { "S.RTYP": "ai", "S.INP": " T.VAL CP", "S.FLNK": "pva://U" });
    const names = () => graph.nodes.get().map(node => node.name);
    await graph.expand("ca://S");
    assert.deepEqual(names(), ["S", "T", "pva://U"]);
    graph.graph.clearGraph();
    graph.root.getDisplayWindowClient().getProfileEntry = () => "PVA";
    await graph.expand("ca://S");
    assert.deepEqual(names(), ["ca://S", "ca://T", "U"]);
    await graph.expand("S");
    assert.deepEqual(names().slice(3), ["S", "T"]);
});

test("a link with the prefix of the default protocol leads to the node of the record", async () => {
    const graph = await open([""], {});
    graph.graph.loadDbFile("/a.db", [{ NAME: "F", RTYP: "ai", INP: "ca://A.VAL CP" }, { NAME: "A", RTYP: "ai", INP: "pva://P CP" }]);
    await graph.expand("F");
    await graph.click("A");
    assert.deepEqual(graph.labels(), ["F\n(ai) (Passive)", "A\n(ai) (Passive)", "pva://P"]);
    assert.deepEqual(graph.edges(), ["INP: .VAL CP", "INP: .VAL CP"]);
});

test("a value that arrived before the node is shown, also for a record that is not expanded", async () => {
    const graph = await open(["A"], ioc);
    graph.graph.clearGraph();
    graph.values.A = 5;
    graph.values.B = 7;
    await graph.expand("B");
    assert.deepEqual(graph.labels().slice(0, 2), ["B\n(calc) (Passive) (A+1)\n7", "A\n5"]);
    await graph.click("A");
    assert.equal(graph.labels()[1], "A\n(ai) (7 seconds)\n5");
});

test("a PV that disconnects loses its value and gets another border", async () => {
    const graph = await open(["A"], ioc);
    graph.graph.showPresentValues();
    assert.equal(graph.border("A"), undefined);
    graph.change({ A: 5 });
    delete graph.values.A;
    graph.graph.showPresentValues();
    assert.equal(graph.labels()[0], "A\n(ai) (7 seconds)");
    assert.equal(graph.border("A"), "rgba(200,0,200,1)");
    graph.change({ A: 6 });
    assert.equal(graph.border("A"), "rgba(25, 218, 0, 0)");
});

test("the first record waits for the record definitions", async () => {
    const graph = await open(["B"], ioc, { hasDbd: false });
    assert.deepEqual(graph.labels(), []);
    assert.equal(graph.requests.at(-1).event, "request-epics-dbd");
    // so does a record that the user enters
    await graph.expand("13IDA:m1");
    assert.deepEqual([graph.labels(), graph.reads], [[], []]);
    graph.graph.processDbd({ menus: {}, recordTypes });
    await graph.settle();
    assert.equal(graph.edges().length, 5);
});

test("nothing is read for a graph that is not in the window any more", async () => {
    const graph = await open([""], ioc);
    const manager = graph.root.getChannelsManager();
    let answer;
    manager.hasFullTextFields = () => new Promise(resolve => { answer = resolve; });
    await graph.expand("B");
    const count = graph.reads.length;
    graph.graph.dispose();
    answer(true);
    await graph.settle();
    assert.deepEqual([graph.reads.length, graph.labels()], [count, []]);
});

test("clearing the graph or switching the mode forgets a record that is still being read", async () => {
    const graph = await open([""], ioc);
    for (const leave of [async () => graph.graph.clearGraph(), async () => graph.setMode(editing)]) {
        const answer = graph.delayReads();
        void graph.graph.expandNode("B");
        await leave();
        await answer();
        assert.deepEqual(graph.labels(), []);
        assert.deepEqual(graph.graph.getChannelNamesLevel0(), [""]);
    }
    await graph.setMode(operating);
    await graph.expand("B");
    assert.equal(graph.edges().length, 3);
});

test("a record of a db file is not read from the IOC, and the file can be loaded again by its name", async () => {
    const graph = await open([""], {});
    graph.graph.loadDbFile("/a.db", [{ NAME: "D", RTYP: "ai", INP: "E CP" }, { NAME: "E", RTYP: "ao", SCAN: "1 second", OUT: "$(P)x PP" }]);
    await graph.expand("D");
    await graph.click("E");
    assert.deepEqual(graph.labels(), ["D\n(ai) (Passive)", "E\n(ao) (1 second)", "$(P)x PP"]);
    assert.deepEqual(graph.reads, []);
    graph.graph.openDbFile("/a.db");
    graph.graph.openDbFile();
    assert.deepEqual(graph.requests.slice(-2).map(({ data }) => data.dbFileName), ["/a.db", undefined]);

    // the graph follows the new contents, a record that still has links keeps its node
    const idOf = name => graph.nodes.get().find(node => node.name === name)?.id;
    const id = idOf("E");
    graph.graph.loadDbFile("/a.db", [{ NAME: "D", RTYP: "ai", INP: "F PP" }, { NAME: "E", RTYP: "ao", OUT: "D CA" }]);
    await graph.settle();
    assert.deepEqual(graph.edges(), ["INP: .VAL PP", "OUT: .VAL CA"]);
    assert.deepEqual(graph.labels().sort(), ["D\n(ai) (Passive)", "E\n(ao) (Passive)", "F"]);
    assert.equal(idOf("E"), id);
    graph.graph.loadDbFile("/a.db", [{ NAME: "D", RTYP: "ai" }, { NAME: "E", RTYP: "ao" }]);
    await graph.settle();
    assert.deepEqual([graph.edges(), graph.labels().length], [[], 2]);
});

test("blanks around the links of a db file do not count, those in a calculation are shown", async () => {
    const graph = await open([""], {});
    graph.graph.loadDbFile("/a.db", [{ NAME: "D", RTYP: "calc", CALC: " A + B ", INPA: " E.VAL CP ", INPB: " 5 ", INPC: "  " }]);
    await graph.expand("D");
    assert.deepEqual(graph.labels(), ["D\n(calc) (Passive) ( A + B )", "E", "5"]);
    assert.deepEqual(graph.edges(), ["INPA: .VAL CP", "INPB: 5"]);
});

test("a record of a db file that only changes another record is looked for elsewhere", async () => {
    const graph = await open([""], {});
    graph.graph.loadDbFile("/changes.db", [{ NAME: "D", RTYP: "*", PREC: "3" }]);
    graph.graph.loadDbFile("/a.db", [{ NAME: "D", RTYP: "ai", INP: "E CP" }]);
    await graph.expand("D");
    assert.deepEqual(graph.labels(), ["D\n(ai) (Passive)", "E"]);
});

test("a later database definition supersedes a pending IOC fallback only for that record", async () => {
    const graph = await open([], ioc);
    graph.graph.loadDbFile("/a.db", [{ NAME: "A", RTYP: "ai", INP: "OLD CP" }]);
    await graph.expand("A");
    const release = graph.delayReads();
    await graph.expand("13IDA:m1");
    graph.graph.loadDbFile("/a.db", []);
    await graph.settle();
    graph.graph.loadDbFile("/a.db", [{ NAME: "A", RTYP: "ao", OUT: "NEW PP" }]);
    await graph.settle();
    assert.ok(graph.labels().includes("NEW"));
    assert.ok(!graph.labels().includes("OLD"));
    await release();
    assert.deepEqual(graph.edges(), ["FLNK: .VAL", "OUT: #C0 S1 @", "OUT: .VAL PP"]);
    assert.ok(!graph.labels().includes("OLD"));
});

test("retiring a database uses the next open definition and makes no new IOC reads", async () => {
    const graph = await open([], ioc);
    graph.graph.loadDbFile("/old.db", [{ NAME: "A", RTYP: "ai", INP: "OLD CP" }]);
    graph.graph.loadDbFile("/new.db", [{ NAME: "A", RTYP: "ao", OUT: "NEW PP" }]);
    await graph.expand("A");
    graph.graph.updateDbFile("/old.db");
    await graph.settle();
    assert.deepEqual(graph.labels(), ["A\n(ao) (Passive)", "NEW"]);
    graph.graph.updateDbFile("/new.db");
    await graph.settle();
    assert.deepEqual([graph.labels(), graph.reads], [[], []]);
});

/** The graph on a page. The drawing itself is not tested, it only records what it is told. */
async function show(t, channelNames, fields) {
    const network = {
        handlers: {}, on(name, handler) { this.handlers[name] = handler; }, destroy() { this.isDestroyed = true; }, moveTo() {},
        getViewPosition: () => ({ x: 250, y: 250 }), getPositions: () => ({}), DOMtoCanvas: position => position,
    };
    const graph = await open(channelNames, fields);
    t.mock.method(graph.graph, "createNetwork", () => { graph.graph.network = network; });
    const page = openPage(t, graph.root.getElement());
    await new Promise(resolve => setTimeout(resolve, 1));
    await page.settle();
    return { ...graph, page, nameBox: () => page.inputOf("Channel Graph for"), act: async action => { page.act(action); await graph.settle(); } };
}

test("the name box shows the first PV, and the Enter key adds another record to the graph", async t => {
    const { page, nameBox, nodes, settle } = await show(t, ["A"], ioc);
    assert.equal(nameBox().value, "A");
    page.type(nameBox(), "B");
    await settle();
    assert.ok(!nodes.get().some(node => node.name === "B"));
    page.enter(nameBox(), "B.VAL");
    await settle();
    assert.deepEqual(nodes.get().filter(node => node.isPv).map(node => node.name), ["A", "B", "13IDA:m1"]);
});

test("other state labels are shown when the widget is drawn again, and only what changes is sent to the network", async t => {
    const { nodes, labels, change, values, root, act } = await show(t, ["A"], ioc);
    const redraw = () => act(() => root.flushWidgets(["ChannelGraph_1"]));
    change({ A: "SHUT" });
    let numUpdates = 0;
    nodes.on("update", () => numUpdates++);
    values.A = "OPEN";
    await redraw();
    assert.equal(labels()[0], "A\n(ai) (7 seconds)\nOPEN");
    await redraw();
    assert.equal(numUpdates, 1);
});

test("the db files of the graph are listed, loaded again, opened and removed", async t => {
    const { page, graph, requests, act } = await show(t, [""], {});
    await act(() => graph.setShowConfigPage(true));
    assert.ok(page.text().includes("No db file opened."));
    page.click("Open db file");
    await act(() => graph.loadDbFile("/ioc/a.db", [{ NAME: "D", RTYP: "ai" }]));
    await act(() => graph.loadDbFile("/ioc/b.db", []));
    const button = (file, picture) => page.click(page.all("img", page.around(file, "tr")).find(({ attributes }) => attributes.src.includes(picture)));
    button("/ioc/b.db", "refresh");
    button("/ioc/b.db", "modify");
    const sent = requests.slice(-3).map(({ event, data }) => [event, data.dbFileName ?? data.utilityOptions?.fileName]);
    assert.deepEqual(sent, [["load-db-file-contents", undefined], ["load-db-file-contents", "/ioc/b.db"], ["create-utility-display-window", "/ioc/b.db"]]);
    button("/ioc/a.db", "delete");
    assert.deepEqual([page.has("/ioc/a.db"), page.has("/ioc/b.db")], [false, true]);
    page.click("OK");
    assert.equal(page.has("/ioc/b.db"), false);
    assert.deepEqual(Object.keys(graph.dbFiles), ["/ioc/b.db"]);
});

test("a database file does not replace the records that are shown live", async () => {
    const graph = await open(["B"], ioc);
    graph.change({ B: 10 });
    const before = [graph.labels(), graph.edges()];
    assert.match(before[0][0], /A\+1/);
    graph.graph.loadDbFile("/a.db", [{ NAME: "B", RTYP: "calc", CALC: "OLD" }, { NAME: "A", RTYP: "ai", INP: "OLD CP" }]);
    await graph.settle();
    assert.deepEqual([graph.labels(), graph.edges()], before);
    graph.graph.updateDbFile("/a.db");
    await graph.settle();
    assert.deepEqual([graph.labels(), graph.edges()], before);
});

test("a record of a template file is found if the display defines the macro in its name", async () => {
    const graph = await open([], ioc, { externalMacros: [["P", "LAB:"]] });
    graph.graph.loadDbFile("/a.template", [{ NAME: "$(P)SENSOR", RTYP: "ai", INP: "$(P)TEMP.VAL CP" }, { NAME: "$(P)TEMP", RTYP: "ao", OUT: "@dev" }]);
    await graph.expand("$(P)SENSOR");
    assert.deepEqual(graph.labels(), ["LAB:SENSOR\n(ai) (Passive)", "LAB:TEMP"]);
    await graph.click("LAB:TEMP");
    assert.deepEqual([graph.labels()[1], graph.reads], ["LAB:TEMP\n(ao) (Passive)", []]);
});

test("a graph that was opened empty shows the alarm of the first record that was entered", async () => {
    const graph = await open([], ioc);
    assert.equal(graph.graph.calcOutline(), "none");
    graph.change({ B: 10 });
    graph.severities.B = ChannelSeverity.MAJOR;
    await graph.expand("B");
    assert.match(graph.graph.calcOutline(), /red/);
});
