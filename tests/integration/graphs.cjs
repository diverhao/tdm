// The nodes of a Channel Graph and of a Seq Graph are found in the picture, and used with the mouse.
const assert = require("node:assert/strict");
const { HiddenDisplay, runWithElectron, widget } = require("../support/hidden-display.cjs");
const { built } = require("../support/main.cjs");
const { assertNear, clickText, isColor, readTexts } = require("../support/plot-reading.cjs");
const { DbdReader } = built("mainProcess/file/DbdReader");
const { FileReader } = built("mainProcess/file/FileReader");

const dbd = DbdReader.readAllDbdFiles();
const canvas = { width: 1100, height: 800 };
const colors = { blue: [149, 204, 255], green: [0, 255, 0], selected: [215, 68, 90], red: [255, 0, 0], minorAlarm: [255, 128, 0], file: [177, 177, 61] };

/** The PVs of a record: its value and the fields that the graph reads. An IOC has all link fields, most of them are empty. */
function record(name, { RTYP, CALC = "", ...links }, value) {
    const linkFields = [...dbd.getRecordInLinkFieldNames(RTYP), ...dbd.getRecordOutLinkFieldNames(RTYP), ...dbd.getRecordFwdLinkFieldNames(RTYP)];
    const long = text => ({ type: "CHAR", count: 100, value: [...Buffer.from(text), 0] });
    return {
        ["ca://" + name]: { value }, [`ca://${name}.RTYP`]: { type: "STRING", value: RTYP }, [`ca://${name}.SCAN`]: { type: "ENUM", labels: ["Passive", "1 second"], value: 0 },
        [`ca://${name}.NAME$`]: long(name), [`ca://${name}.CALC$`]: long(CALC),
        ...Object.fromEntries(linkFields.map(field => [`ca://${name}.${field}$`, long(links[field] ?? "")])),
    };
}

/**
 * The nodes of a color, from left to right.
 *
 * @param size links and arrows of the same color are thinner than twice this size, they do not belong to a node
 */
async function findNodes(display, color, area, size = 2.5) {
    const picture = await display.picture(), matches = isColor(color);
    const isInside = ([x, y]) => [-size, size].every(dx => [-size, size].every(dy => matches(...picture.color(x + dx, y + dy))));
    const nodes = [];
    for (const [x, y] of picture.find(area, matches).filter(isInside)) {
        const node = nodes.find(({ left, right, top, bottom }) => x > left - 12 && x < right + 12 && y > top - 12 && y < bottom + 12);
        if (node === undefined) nodes.push({ left: x, right: x, top: y, bottom: y });
        else Object.assign(node, { left: Math.min(node.left, x), right: Math.max(node.right, x), top: Math.min(node.top, y), bottom: Math.max(node.bottom, y) });
    }
    return nodes.map(({ left, right, top, bottom }) => ({ x: (left + right) / 2, y: (top + bottom) / 2, width: right - left + 2 * size }))
        .filter(({ width }) => width > 15).sort((a, b) => a.x - b.x);
}

/** The messages about the type of a record, more than none if the record was read */
const countReads = (display, name) => display.requests.filter(({ data }) => data?.channelName === name + ".RTYP").length;

async function testChannelGraph(display) {
    const area = { x: 20, y: 100, width: 700, height: 480 };
    await display.load([widget("ChannelGraph", "ChannelGraph_1", { place: [20, 20, 700, 560], pvs: ["SUM"] })], { canvas });
    display.agent.sendFromMainProcess("request-epics-dbd-reply", { widgetKey: "ChannelGraph_1", menus: dbd.getMenus(), recordTypes: dbd.getRecords() });
    // the links have other colors
    const nodes = () => findNodes(display, colors.blue, area, 0);
    await display.until("the record and its link", async () => { await display.settle(1); return (await nodes()).length > 0 && (await readTexts(display)).length > 0; });
    const reads = countReads(display, "SUM");
    assert.ok(reads > 0);
    assert.equal(countReads(display, "OUT"), 0);

    // The new node can lie on the record: pull the upper one away. A click beside the nodes ends the selection, it colors the link, too.
    // Nodes that touch each other are found in one or two pieces, the middle of the largest piece is on the record.
    const largest = (await nodes()).reduce((a, b) => a.width > b.width ? a : b);
    await display.drag([[largest.x, largest.y], [600, 480]]);
    await display.settle();
    assert.equal((await findNodes(display, colors.selected, area)).length > 0, true, "the dragged node is selected");
    await display.click(60, 550);
    await display.until("two nodes", async () => (await nodes()).length === 2);

    // a node goes with the mouse, the other one stays
    const [left, right] = await nodes();
    await display.drag([[right.x, right.y], [right.x - 50, right.y - 60]]);
    await display.click(60, 550);
    await display.settle();
    const places = async () => (await nodes()).map(({ x, y }) => [x, y]);
    const assertPlaces = (actual, expected, tolerance) => expected.flat().forEach((position, index) => assertNear(actual.flat()[index], position, tolerance, "place of a node"));
    assertPlaces(await places(), [[left.x, left.y], [right.x - 50, right.y - 60]], 4);

    // a drag beside the nodes moves all, the wheel zooms around the mouse
    const [first, second] = await places();
    await display.drag([[60, 540], [100, 500]]);
    await display.settle();
    assertPlaces(await places(), [first, second].map(([x, y]) => [x + 40, y - 40]), 4);
    const [before, other] = await nodes();
    await display.wheel(before.x, before.y, 300);
    await display.settle();
    const [small, smallOther] = await nodes();
    assert.ok(small.width < before.width * 0.95, "zoomed out");
    const factor = small.width / before.width;
    assertPlaces([[small.x, small.y], [smallOther.x, smallOther.y]], [[before.x, before.y], [before.x + (other.x - before.x) * factor, before.y + (other.y - before.y) * factor]], 4);

    // a double click on a PV opens the Probe for it, the first click reads its record
    for (const [x, y] of await places()) {
        await display.doubleClick(x, y);
        await display.settle();
    }
    await display.until("the other record", () => countReads(display, "OUT") > 0);
    const probes = display.requests.filter(({ event }) => event === "create-utility-display-window").map(({ data }) => data.utilityOptions.channelNames[0]);
    assert.deepEqual(probes.sort(), ["OUT", "SUM"]);
    assert.equal(countReads(display, "SUM"), reads, "it was read already");

    // an alarm gives the node a border
    display.ioc.set("ca://SUM", { value: 9, severity: 1 });
    await display.settle();
    await display.until("the alarm", async () => (await display.picture()).find(area, isColor(colors.minorAlarm)).length > 100);
    assert.deepEqual(display.ioc.writes, []);

    // while editing the mouse moves the widget
    await display.edit();
    assert.deepEqual(await nodes(), []);
    await display.drag([[300, 300], [330, 320]]);
    const { style, channelNames } = (await display.tdl()).ChannelGraph_1;
    assert.deepEqual([style.left, style.top, channelNames], [50, 40, ["SUM"]]);
    assert.deepEqual(display.problems, []);
}

/** A manual macro and an explicit PV name belong to the same live node. */
async function testManualRecord(display) {
    const area = { x: 20, y: 100, width: 700, height: 480 };
    await display.load([widget("ChannelGraph", "ChannelGraph_1", { place: [20, 20, 700, 560], pvs: [] })],
        { canvas, macros: [["P", "OU"]] });
    const send = (event, data) => display.agent.sendFromMainProcess(event, { widgetKey: "ChannelGraph_1", ...data });
    send("request-epics-dbd-reply", { menus: dbd.getMenus(), recordTypes: dbd.getRecords() });
    const enter = async name => {
        const [input] = await display.find('input[placeholder="channel name"]');
        await display.click(input.x + 10, input.y + 8);
        await display.key("Home");
        await display.key("End", { modifiers: ["shift"] });
        await display.type(name);
        await display.key("Enter");
        await display.settle();
    };
    await enter("$(P)T");
    await display.until("expanded record", () => display.requests.some(r => r.event === "ca-monitor" && r.data.channelName === "OUT"));
    display.ioc.set("ca://OUT", { value: 15, severity: 2 });
    await display.until("alarm on the macro node", async () => (await display.picture()).find(area, isColor(colors.red)).length > 100);
    const reads = countReads(display, "OUT");
    assert.ok(reads > 0);
    await enter("OUT");
    assert.equal(countReads(display, "OUT"), reads);
    send("widget-specific-action", { actionName: "clear-graph" });
    await display.settle();
    await enter("SUM");
    await display.until("second record", () => countReads(display, "SUM") > 0);
    await display.until("only the new search is saved", async () => (await display.tdl()).ChannelGraph_1.channelNames[0] === "SUM");
    assert.deepEqual((await display.tdl()).ChannelGraph_1.channelNames, ["SUM"]);
}

/** The records of a database file are shown without an IOC. */
async function testDatabaseFile(display) {
    const area = { x: 20, y: 100, width: 700, height: 480 }, fileName = "/somewhere/plant.db";
    await display.load([widget("ChannelGraph", "ChannelGraph_1", { place: [20, 20, 700, 560], pvs: [] })], { canvas });
    display.agent.sendFromMainProcess("request-epics-dbd-reply", { widgetKey: "ChannelGraph_1", menus: dbd.getMenus(), recordTypes: dbd.getRecords() });
    display.agent.sendFromMainProcess("widget-specific-action", { widgetKey: "ChannelGraph_1", actionName: "show-settings" });
    await display.settle();
    const requests = () => display.requests.splice(0).filter(({ event }) => event === "load-db-file-contents").map(({ data }) => data.dbFileName);
    display.requests.length = 0;
    await clickText(display, "Open db file");
    assert.deepEqual(requests(), [undefined], "the main process asks for the file");
    display.agent.sendFromMainProcess("load-db-file-contents-reply", {
        displayWindowId: "1-7", widgetKey: "ChannelGraph_1", dbFileName: fileName,
        dbFileContents: FileReader.parseDb(`record(calc, "SUM") { field(CALC, "A+1") field(INPA, "OTHER CP") }\nrecord(ai, "OTHER") { }`),
    });
    await display.until("the name of the file", async () => (await display.text()).includes(fileName));
    const [, , refresh] = await display.find("td img");
    await display.click(refresh.x + 5, refresh.y + 5);
    assert.deepEqual(requests(), [fileName], "the file is read again");
    await clickText(display, "OK");

    const [input] = await display.find("input");
    await display.click(input.x + 10, input.y + 10);
    await display.type("SUM");
    await display.key("Enter");
    await display.until("the record of the file", async () => (await findNodes(display, colors.file, area)).length > 0);
    assert.deepEqual(display.problems, []);
}

async function testSeqGraph(display) {
    const area = { x: 20, y: 100, width: 700, height: 350 };
    const seqContent = `connect("LEVEL", "PUMP");
ss tank {
    state low { when (value_of("LEVEL") > 50) { caput("PUMP", 1); print("pump on"); } state high }
    state high { when (value_of("LEVEL") < 20) { caput("PUMP", 0); } state low }
}`;
    await display.load([widget("SeqGraph", "SeqGraph_1", { place: [20, 20, 700, 460], text: { seqContent } })], { canvas });
    const count = async color => (await findNodes(display, color, area)).length;
    await display.until("both states", async () => await count(colors.blue) === 2);
    await clickText(display, "Run");
    await display.until("the first state", async () => await count(colors.green) === 1 && await count(colors.blue) === 1);
    const [low] = await findNodes(display, colors.green, area);

    display.ioc.set("ca://LEVEL", { value: 60 });
    await display.settle();
    await display.until("the second state", async () => {
        const [high] = await findNodes(display, colors.green, area);
        return high !== undefined && Math.hypot(high.x - low.x, high.y - low.y) > 30;
    });
    assert.deepEqual(display.ioc.writes.splice(0), [["ca://PUMP", 1]]);

    // the node goes with the mouse while the program runs, and it keeps its state
    const [high] = await findNodes(display, colors.green, area);
    await display.drag([[high.x, high.y], [600, 400]]);
    await display.settle();
    const isThere = nodes => nodes.length === 1 && Math.hypot(nodes[0].x - 600, nodes[0].y - 400) < 2;
    assert.ok(isThere(await findNodes(display, colors.red, area)), "the selected node");
    await display.click(60, 300);
    await display.until("the state without the selection", async () => isThere(await findNodes(display, colors.green, area)));

    // a double click shows the code, a click beside it hides the code
    await display.doubleClick(600, 400);
    assert.match((await display.find("#edgePeekContent"))[0].text, /conditions in state high[^]*value_of\("LEVEL"\) < 20/);
    await display.click(650, 200);
    assert.deepEqual(await display.find("#edgePeekContent"), []);

    // a click on a state in this code opens the editor there
    await display.doubleClick(600, 400);
    const link = (await display.find("#edgePeekContent div")).find(({ text }) => text.includes("- state low -"));
    await display.click(link.x + 20, link.y + 5);
    const selected = () => display.run(() => { const { value, selectionStart, selectionEnd } = document.querySelector("textarea"); return value.slice(selectionStart, selectionEnd); });
    assert.equal(await selected(), "state low {");
    await clickText(display, "OK");
    await display.click(650, 200);

    // the log opens, and its title can be dragged
    await clickText(display, "Show Log");
    const title = (await readTexts(display)).find(({ text }) => text === "Hide Log");
    assert.ok((await readTexts(display)).some(({ text }) => text.endsWith("pump on")));
    await display.drag([[title.x - 300, title.y], [title.x - 300, title.y + 60]]);
    assertNear((await readTexts(display)).find(({ text }) => text === "Hide Log").y - title.y, 60, 1, "the log follows the mouse");
    await clickText(display, "Hide Log");

    // while editing the program stands still, and the mouse moves the widget
    await display.edit();
    display.ioc.set("ca://LEVEL", { value: 10 });
    await display.settle();
    await display.drag([[300, 300], [330, 320]]);
    const { style } = (await display.tdl()).SeqGraph_1;
    assert.deepEqual([style.left, style.top], [50, 40]);
    assert.deepEqual(display.ioc.writes, []);
    assert.deepEqual(display.problems, []);
}

/** The program is changed in the editor. The widget has its default size. */
async function testProgramEditor(display) {
    const place = [20, 20, 500, 500], area = { x: 20, y: 110, width: 500, height: 380 };
    const seqContent = `connect("LEVEL");\nss tank {\n    state low { when (value_of("LEVEL") > 50) { } state high }\n    state high { }\n}\n`;
    await display.load([widget("SeqGraph", "SeqGraph_1", { place, text: { seqContent } })], { canvas });
    const count = async () => (await findNodes(display, colors.blue, area)).length;
    await display.until("both states", async () => await count() === 2);
    for (const name of ["Edit Program Code", "Re-build Program", "Run"]) {
        const { x, y } = (await readTexts(display)).find(({ text }) => text === name);
        assert.ok(x < 500 && y < 110, `the button "${name}" is inside the widget`);
    }

    // A zero-size editor can still take Tab, Space and typing unless the controls are inert.
    const checkClosedEditor = async () => {
        for (let tab = 0; tab < 8; tab++) {
            await display.key("Tab");
            assert.equal(await display.run(() => document.activeElement.matches("input,textarea")), false);
        }
    };
    await checkClosedEditor();
    await clickText(display, "Edit Program Code");
    const [search] = await display.find("input[placeholder=Search]");
    await display.click(search.x + 10, search.y + 8);
    await display.type("STATE HIGH { }");
    await clickText(display, "Search");
    // what was found is selected, the new text replaces it
    await display.type(`state high { when (value_of("LEVEL") > 80) { } state full }\n    state full { }`);
    for (let i = 0; i < 10; i++) {
        const [add] = await display.find('img[src*="add-symbol"]');
        await display.click(add.x + add.width / 2, add.y + add.height / 2);
    }
    await clickText(display, "OK");
    await checkClosedEditor();
    assert.equal((await display.tdl()).SeqGraph_1.macros.length, 10);
    await clickText(display, "Re-build Program");
    await display.until("the third state", async () => await count() === 3);
    assert.match((await display.tdl()).SeqGraph_1.text.seqContent, /state low {[^]*state full \}\n    state full \{ \}\n\}/);
    assert.deepEqual(display.problems, []);
}

runWithElectron("Graphs", async () => {
    const display = await HiddenDisplay.open({
        ...record("SUM", { RTYP: "calc", CALC: "A+1", FLNK: "OUT" }, 7.5), ...record("OUT", { RTYP: "ao" }, 1), "ca://LEVEL": { value: 10 }, "ca://PUMP": { value: 0 },
    });
    // new nodes get random places, use the same ones each time
    await display.run("{ let state = 5; Math.random = () => (state = state * 16807 % 2147483647) / 2147483647; } 0");
    await testChannelGraph(display);
    await testManualRecord(display);
    await testDatabaseFile(display);
    await testSeqGraph(display);
    await testProgramEditor(display);
    display.close();
});
