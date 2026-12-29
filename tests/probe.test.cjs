const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { openDisplay, widgetTdl, editing, operating } = require("./support/renderer.cjs");
const { openPage } = require("./support/browser-page.cjs");
const { mergePvaTypeAndData } = require("../dist/rendererProcess/widgets/Probe/PvaHelper");
const { createRecordDefinition } = require("../dist/rendererProcess/widgets/Probe/recordDefinition");
const { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE } = require("../dist/common/Epics");

const menu = (...choices) => ({ choices: choices.map(choiceContent => ({ choiceContent })) });
const dbd = {
    recordTypes: {
        ai: {
            fields: {
                NAME: { NAME: "NAME", TYPE: "DBF_STRING" },
                DESC: { NAME: "DESC", TYPE: "DBF_STRING" },
                SCAN: { NAME: "SCAN", TYPE: "DBF_MENU", menu: "menuScan" },
                SEVR: { NAME: "SEVR", TYPE: "DBF_MENU", menu: "menuAlarmSevr" },
                INP: { NAME: "INP", TYPE: "DBF_INLINK" },
                PREC: { NAME: "PREC", TYPE: "DBF_SHORT" },
                VAL: { NAME: "VAL", TYPE: "DBF_ENUM" },
                RSET: { NAME: "RSET", TYPE: "DBF_NOACCESS" },
            },
        },
        longout: {
            fields: {
                NAME: { NAME: "NAME", TYPE: "DBF_STRING" },
                HOPR: { NAME: "HOPR", TYPE: "DBF_LONG" },
                VAL: { NAME: "VAL", TYPE: "DBF_LONG" },
            },
        },
    },
    menus: { menuScan: menu("Passive", "Event"), menuAlarmSevr: menu("NO_ALARM", "MINOR", "MAJOR", "INVALID") },
};

/** A Probe in operating mode. The base PV connects when the test says so. */
function openProbe(channelName, { values = {}, canvas, recordType = "ai", hasFullTextFields = false } = {}) {
    const display = openDisplay([widgetTdl("Probe", "Probe_1", { channelNames: [channelName] })], { values });
    const channels = display.root.getChannelsManager();
    if (canvas) display.root.getWidgetsManager().getCanvasWidget().getMacros().getArr().push(...canvas);
    const reads = [];
    channels.readChannel = async name => {
        reads.push(name);
        if (name.endsWith(".RTYP")) return typeof recordType === "function" ? recordType() : recordType;
        return hasFullTextFields ? [97, 98, 99, 0] : undefined;
    };
    const probe = display.get("Probe_1");
    display.setMode(operating);
    channels.connectAllChannels();
    const connect = async name => {
        const request = display.requests.findLast(({ event, data }) => event === "ca-get-meta" && data.channelName === name);
        channels.getChannel("ca://" + name).handleGetMetaResult({ value: 1 }, "", 6, 1, Channel_ACCESS_RIGHTS.READ_WRITE);
        channels.finishRequest(request.data.ioId, true);
        await nextTurn();
    };
    return { ...display, channels, probe, reads, connect, connected: () => [...channels.getChannels().keys()].sort() };
}

test("the fields appear when the PV connects, also long after the window was opened", async () => {
    const { probe, reads, connect, connected, requests } = openProbe("abc.VAL");
    probe.processDbd(dbd);
    await nextTurn();
    assert.deepEqual(reads, []);
    // the PV itself was connected before, it must not be searched again
    assert.deepEqual(requests.filter(({ event }) => event === "destroy-ca-channel"), []);
    await connect("abc.VAL");
    assert.deepEqual(reads, ["ca://abc.RTYP", "ca://abc.NAME$"]);
    assert.deepEqual(connected(), ["ca://abc", "ca://abc.DESC", "ca://abc.INP", "ca://abc.NAME", "ca://abc.PREC", "ca://abc.SCAN", "ca://abc.VAL"]);
});

test("the fields appear also when the window lost its connection while it waited for the PV", async t => {
    const { probe, channels, reads, connect, connected } = openProbe("abc");
    t.mock.timers.enable({ apis: ["setTimeout"] });
    probe.processDbd(dbd);
    channels.handleIpcReconnected();
    await nextTurn();
    // the PV is still away, so there is nothing to read
    assert.deepEqual(reads, []);
    t.mock.timers.tick(5000);
    await nextTurn();
    await connect("abc");
    assert.deepEqual(reads, ["ca://abc.RTYP", "ca://abc.NAME$"]);
    assert.equal(connected().includes("ca://abc.DESC"), true);
});

test("a Probe that is removed while it waits for the PV connects no fields", async () => {
    const { root, probe, reads, connected } = openProbe("abc");
    probe.processDbd(dbd);
    root.getWidgetsManager().getWidgetCreator().removeBaseWidget("Probe_1", false);
    await nextTurn();
    assert.deepEqual(reads, []);
    assert.deepEqual(connected(), []);
});

test("after an IOC restart both the type and long-string support are checked, reusing the field channels", async () => {
    let type = "longout";
    const { probe, channels, reads, connect, connected, requests } = openProbe("abc", { recordType: () => type });
    // the messages of the main process go to the widget
    const disconnect = name => {
        const channel = channels.getChannel("ca://" + name);
        channel.handleDisconnected();
        for (const key of channel.getWidgetKeys()) if (key === "Probe_1") probe.handleChannelDisconnected();
    };
    probe.processDbd(dbd);
    await connect("abc");
    const longout = ["ca://abc", "ca://abc.HOPR", "ca://abc.NAME", "ca://abc.VAL"];
    assert.deepEqual([probe.getRtyp(), connected()], ["longout", longout]);

    // the same record again. The channels of the fields are lost, too, but the type is read only once.
    const field = channels.getChannel("ca://abc.HOPR");
    reads.length = requests.length = 0;
    for (const key of longout) disconnect(key.slice(5));
    assert.equal(requests.filter(({ event }) => event === "ca-get-meta").length, 1);
    await connect("abc");
    assert.deepEqual([reads, connected()], [["ca://abc.RTYP", "ca://abc.NAME$"], longout]);
    assert.equal(channels.getChannel("ca://abc.HOPR"), field);

    // a field alone says nothing about the record
    reads.length = 0;
    disconnect("abc.HOPR");
    await nextTurn();
    assert.deepEqual(reads, []);

    disconnect("abc");
    type = "ai";
    assert.equal(probe.getRtyp(), undefined, "the previous type cannot describe the new samples");
    await connect("abc");
    assert.equal(probe.getRtyp(), "ai");
    assert.deepEqual(connected(), ["ca://abc", "ca://abc.DESC", "ca://abc.INP", "ca://abc.NAME", "ca://abc.PREC", "ca://abc.SCAN", "ca://abc.VAL"]);
    assert.deepEqual(probe._recordFields.map(({ name }) => name), ["NAME", "DESC", "SCAN", "SEVR", "INP", "PREC", "VAL"]);
});

test("no old definition while RTYP is pending, and the same type can gain long strings", async () => {
    const link = "area:sector:long:instrument:channel:readback.VAL CP MS";
    const values = { "ca://abc.INP": link.slice(0, 39), "ca://abc.INP$": [...Buffer.from(link), 0] };
    const { probe, channels, connect, connected } = openProbe("abc", { values });
    probe.processDbd(dbd);
    await connect("abc");
    assert.ok(connected().includes("ca://abc.INP"));
    const pending = new Map();
    channels.readChannel = name => new Promise(resolve => pending.set(name, resolve));
    channels.getChannel("ca://abc").handleDisconnected();
    probe.handleChannelDisconnected();
    await connect("abc");
    assert.equal(probe.generateRecord(), undefined);
    pending.get("ca://abc.RTYP")("ai");
    await nextTurn();
    assert.equal(probe.generateRecord(), undefined, "the server's text support is still unknown");
    pending.get("ca://abc.NAME$")([97, 98, 99, 0]);
    await nextTurn();
    assert.ok(!connected().includes("ca://abc.INP"));
    assert.ok(connected().includes("ca://abc.INP$"));
    assert.ok(probe.generateRecord().includes(link));

    // Back to an older server that only supports the regular string fields.
    channels.readChannel = async name => name.endsWith(".RTYP") ? "ai" : undefined;
    channels.getChannel("ca://abc").handleDisconnected();
    probe.handleChannelDisconnected();
    await connect("abc");
    assert.ok(connected().includes("ca://abc.INP"));
    assert.ok(!connected().includes("ca://abc.INP$"));
});

test("a PV that is lost again while its type is read is waited for again", async () => {
    const types = [];
    const { probe, channels, connect } = openProbe("abc", { recordType: () => new Promise(resolve => types.push(resolve)) });
    probe.processDbd(dbd);
    await connect("abc");
    channels.getChannel("ca://abc").handleDisconnected();
    probe.handleChannelDisconnected();
    types[0]("longout");
    await nextTurn();
    assert.equal(probe.getRtyp(), undefined, "this answer is from the IOC that has gone");
    await connect("abc");
    types[1]("ai");
    await nextTurn();
    assert.equal(probe.getRtyp(), "ai");
});

test("a type that cannot be read after an IOC restart is not known, and it is read until it is", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let type = "longout";
    const { probe, channels, reads, connect } = openProbe("abc", { recordType: () => type, values: { "ca://abc.VAL": 5 } });
    const restart = async () => {
        channels.getChannel("ca://abc").handleDisconnected();
        probe.handleChannelDisconnected();
        await connect("abc");
    };
    const wait = async seconds => {
        t.mock.timers.tick(seconds * 1000);
        await nextTurn();
    };
    probe.processDbd(dbd);
    await connect("abc");
    assert.match(probe.generateRecord(), /record\(longout, "abc"\)/);
    type = undefined;
    // the second time it is still known that this was a record
    for (let i = 0; i < 2; i++) {
        await restart();
        assert.equal(probe.getRtyp(), undefined);
        assert.equal(probe.getBasicInfoData()["Type"], "");
        assert.equal(probe.generateRecord(), undefined, "no definition with the old type and the new values");
    }
    reads.length = 0;
    await wait(5);
    assert.deepEqual(reads, ["ca://abc.RTYP"]);
    type = "ai";
    await wait(5);
    assert.equal(probe.getRtyp(), "ai");
    assert.match(probe.generateRecord(), /record\(ai, "abc"\)/);
    assert.equal(channels.getChannel("ca://abc.HOPR"), undefined, "the field of the old type is released");
    reads.length = 0;
    await wait(60);
    assert.deepEqual(reads, []);
});

test("a PV that is no record is asked for its type only once", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { probe, reads, connect } = openProbe("abc", { recordType: () => undefined });
    probe.processDbd(dbd);
    await connect("abc");
    t.mock.timers.tick(60000);
    await nextTurn();
    assert.deepEqual(reads, ["ca://abc.RTYP"]);
});

test("Process writes to the record of the PV, and does nothing without a PV", async () => {
    const written = [];
    // a dot belongs to the name of an internal PV, in the other protocols it stands before a field
    for (const name of ["abc.VAL", "abc ", " pva://abc", "pva://abc/display/units", "loc://abc", "glb://abc.PROC", "loc://zone.rate", "glb://zone.rate.PROC", ""]) {
        const { probe, channels } = openProbe(name);
        channels.writeOnce = async (...args) => { written.push(args); };
        await probe.processRecord();
    }
    assert.deepEqual(written, ["ca://abc", "ca://abc", "pva://abc", "pva://abc", "loc://abc", "glb://abc", "loc://zone.rate", "glb://zone.rate"].map(name => [`${name}.PROC`, 1, "Probe_1"]));
});

test("a channel removed in the sidebar leaves no data when operation resumes", async () => {
    const { probe, connect, setMode } = openProbe("abc", { values: { abc: 123 } });
    probe.processDbd(dbd);
    await connect("abc");
    probe.extractBasicInfo();
    assert.equal(probe.getBasicInfoData().Value, "123");
    setMode(editing);
    probe.getChannelNamesLevel0()[0] = "";
    setMode(operating);
    assert.deepEqual(probe.getBasicInfoData(), {});
    assert.equal(probe.generateRecord(), undefined);
});

test("another PV replaces the channels of the old one, and a late answer for the old one is ignored", async () => {
    const { probe, connect, connected, reads } = openProbe("abc");
    probe.processDbd(dbd);
    probe.newProbe("");
    assert.deepEqual(connected(), []);
    assert.deepEqual(probe.getBasicInfoData(), {});
    probe.newProbe("def");
    await connect("def");
    assert.deepEqual(reads, ["ca://def.RTYP", "ca://def.NAME$"]);
    assert.equal(connected().includes("ca://def.DESC"), true);
    probe.newProbe("loc://x");
    assert.deepEqual(connected(), ["loc://x"]);
});

test("the display is saved with the macros in the PV name", async () => {
    const { probe, setMode } = openProbe("$(P)volt", { canvas: [["P", "psu1:"]] });
    probe.processDbd(dbd);
    assert.deepEqual(probe.getChannelNames(), ["psu1:volt"]);
    setMode(editing);
    setMode(operating);
    assert.deepEqual(probe.getTdlCopy().channelNames, ["$(P)volt"]);
});

test("menu fields show texts, and each field has its own access right", async () => {
    const values = { abc: 12, "ca://abc.SEVR": 2, "ca://abc.SCAN": "Passive", "ca://abc.PREC": 0, "ca://abc.DESC": "" };
    const { probe, connect, channels } = openProbe("abc", { values });
    probe.processDbd(dbd);
    await connect("abc");
    const field = name => probe._recordFields.find(field => field.name === name);
    assert.equal(probe.getFieldValue(field("SEVR")), "MAJOR");
    assert.equal(probe.getFieldValue(field("SCAN")), "Passive");
    assert.equal(field("RSET"), undefined);
    assert.equal(probe.isDefaultValue(field("PREC"), 0), true);
    assert.equal(probe.isDefaultValue(field("SEVR"), "MAJOR"), false);

    channels.getChannel("ca://abc.DESC").setAccessRight(Channel_ACCESS_RIGHTS.READ_ONLY);
    channels.getChannel("ca://abc.PREC").setAccessRight(Channel_ACCESS_RIGHTS.READ_WRITE);
    assert.equal(probe.getFieldAccessRight(field("DESC")), Channel_ACCESS_RIGHTS.READ_ONLY);
    assert.equal(probe.getFieldAccessRight(field("PREC")), Channel_ACCESS_RIGHTS.READ_WRITE);
    // the severity comes with the PV, which is writable
    assert.equal(probe.getFieldAccessRight(field("SEVR")), Channel_ACCESS_RIGHTS.READ_ONLY);
});

test("the state text of an enum field is compared with its default index", async () => {
    const { probe, connect, channels } = openProbe("abc");
    probe.processDbd(dbd);
    await connect("abc");
    const field = probe._recordFields.find(field => field.name === "VAL");
    channels.getWidgetValue = (_, raw) => raw ? 0 : "Off";
    assert.equal(probe.isDefaultValue(field, "Off"), true);
    channels.getWidgetValue = (_, raw) => raw ? 1 : "On";
    assert.equal(probe.isDefaultValue(field, "On"), false);
});

test("a record definition has the record name without protocol and field", async () => {
    const values = { "ca://abc.SCAN": "Event", "ca://abc.PREC": 0, "ca://abc.SEVR": 1 };
    const { probe, connect } = openProbe("ca://abc.VAL", { values });
    assert.equal(probe.generateRecord(), undefined);
    probe.processDbd(dbd);
    await connect("abc.VAL");
    const lines = probe.generateRecord(true).split("\n").slice(3);
    assert.deepEqual(lines, [
        "# These fields are missing, because no value was received: DESC, INP, VAL",
        'record(ai, "abc") {',
        '    field(SCAN, "Event")                 # default "Passive"',
        '    field(SEVR, "MINOR")                 # default "NO_ALARM"',
        "}",
    ]);
    assert.match(probe.generateRecord(false), /^ {4}# field\(PREC, "0"\)$/m);
    for (const name of ["DESC", "INP", "VAL"]) values[`ca://abc.${name}`] = "";
    assert.doesNotMatch(probe.generateRecord(false), /missing/);
});

test("a record whose type is not known to TDM has no record definition", async () => {
    const { probe, connect } = openProbe("abc", { recordType: "customADC" });
    probe.processDbd(dbd);
    await connect("abc");
    assert.equal(probe.getRtyp(), "customADC");
    assert.equal(probe.generateRecord(), undefined);
});

test("a PV that is away is asked for once, however often it is probed", async () => {
    const { probe, channels, requests, connect } = openProbe("abc");
    // another widget shows it, too
    channels.connectChannel("abc", "TextUpdate_1");
    probe.processDbd(dbd);
    for (let i = 0; i < 5; i++) probe.probePresentChannel();
    probe.newProbe("def");
    probe.newProbe("abc");
    assert.ok(requests.filter(({ event, data }) => event === "ca-get-meta" && data.channelName === "abc").length <= 2);
    await connect("abc");
    assert.equal(probe.getRtyp(), "ai");
});

test("the basic data belongs to the first PV of a formula, and to the severity for a .SEVR name", async () => {
    const values = { "ca://abc": 3, "ca://def": 5, "ca://abc.SEVR": 2 };
    const open = name => {
        const { probe, channels } = openProbe(name, { values });
        const meta = { value: [1, 2, 3], units: "mm", precision: 2, upper_alarm_limit: 9 };
        channels.getChannel("ca://abc").handleGetMetaResult(meta, "", Channel_DBR_TYPE.DBR_DOUBLE, 3, Channel_ACCESS_RIGHTS.READ_WRITE);
        probe.extractBasicInfo();
        const info = probe.getBasicInfoData();
        return ["Value", "Value count", "Access right", "Unit", "DBR type", "Precision", "Alarm upper limit"].map(name => info[name]);
    };
    assert.deepEqual(open("[ca://abc]*3+[ca://def]"), ["3", "3", "READ_WRITE", "mm", "DBR_DOUBLE", "2", "9"]);
    assert.deepEqual(open("ca://abc.SEVR"), ["2", "1", "READ_ONLY", "", "", "", ""]);
});

test("link and text fields are read and written in full if the IOC can send them as characters", async () => {
    const link = `area:sector:${"device:".repeat(5)}readback.VAL CP MS`;
    const characters = text => [...Buffer.from(text), 0];
    const values = { "ca://abc.INP$": characters(link), "ca://abc.DESC$": [...characters("5 µm"), 120, 121], "ca://abc.PREC": 0 };
    const { probe, connect, connected, channels, root } = openProbe("abc", { values, hasFullTextFields: true });
    probe.processDbd(dbd);
    await connect("abc");
    assert.deepEqual(connected(), ["ca://abc", "ca://abc.DESC$", "ca://abc.INP$", "ca://abc.NAME$", "ca://abc.PREC", "ca://abc.SCAN", "ca://abc.VAL"]);
    const field = name => probe._recordFields.find(field => field.name === name);
    assert.equal(probe.getFieldValue(field("INP")), link);
    assert.equal(probe.getFieldValue(field("DESC")), "5 µm");
    assert.equal(probe.getFieldValue(field("NAME")), undefined, "not connected yet");
    assert.match(probe.generateRecord(true), new RegExp(`field\\(INP, "${link}"\\) +# default ""`));

    channels.getChannel("ca://abc.DESC$").handleGetMetaResult({ value: [0] }, "", Channel_DBR_TYPE.DBR_CHAR, 41, Channel_ACCESS_RIGHTS.READ_WRITE);
    const writes = [], messages = [];
    channels.getChannel("ca://abc.DESC$").put = async value => writes.push(value);
    root.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox = ({ info }) => messages.push(info.humanReadableMessages);
    await probe.putText("ca://abc.DESC$", "x".repeat(40));
    await probe.putText("ca://abc.DESC$", "x".repeat(41));
    assert.deepEqual(writes, [characters("x".repeat(40))]);
    assert.deepEqual(messages, [["Failed to change ca://abc.DESC$: the text has 41 bytes, but the PV has space for 40."]]);
});

test("a PV without a record type has no record definition", async () => {
    const { probe } = openProbe("pva://abc");
    probe.processDbd(dbd);
    await nextTurn();
    assert.equal(probe.generateRecord(), undefined);
});

test("quotes and backslashes in field values are escaped", () => {
    const fields = [{ name: "DESC", value: 'Gauge 3" \\ main', defaultValue: "", isDefault: false }];
    assert.match(createRecordDefinition("ai", "abc", fields, true), /field\(DESC, "Gauge 3\\" \\\\ main"\) +# default ""/);
});

test("PVA types are merged into the names of the fields", () => {
    const double = { typeIndex: "0x43" };
    const string = { typeIndex: "0x60" };
    const merge = (fields, data) => mergePvaTypeAndData({ typeIndex: "0x80", name: "S", fields }, "top", data);
    const union = { typeIndex: "0x81", name: "U", fields: { n: double, s: string } };
    const struct = { typeIndex: "0x80", name: "T", fields: { x: double } };

    assert.deepEqual(merge({ a: double, b: union }, { a: 1.5, b: { index: 1, value: "x" } }),
        { key: "struct S top", data: { "double a": 1.5, "string b [union U.s]": { index: 1, value: "x" } } });
    // nothing is selected
    for (const empty of [{ index: -1 }, {}, null]) {
        assert.deepEqual(merge({ b: union }, { b: empty }).data, { "b [union U]": "" });
    }
    assert.deepEqual(merge({ v: { typeIndex: "0x82" }, w: { typeIndex: "0x82" } }, { v: { type: string, value: "mm" }, w: {} }).data,
        { "string any v": "mm", "any w": "" });
    assert.deepEqual(merge({ v: { typeIndex: "0x8a" } }, { v: [{ type: double, value: 2 }, {}] }).data, { "any[] v": [2, ""] });
    assert.deepEqual(merge({ t: { ...struct, typeIndex: "0x88" } }, { t: [{ x: 1 }, null, {}] }).data, { "struct[] T t": [{ "double x": 1 }, {}, {}] });
    assert.deepEqual(merge({ u: { ...union, typeIndex: "0x89" } }, { u: [{ index: 0, value: 3 }, {}] }).data, { "union[] U u": [{ index: 0, value: 3 }, ""] });
});

test("every scalar and array type of PVA has its name", () => {
    const nameOf = (typeIndex, size) => mergePvaTypeAndData({ typeIndex, size }, "x", 0).key;
    const scalars = {
        "0x0": "boolean", "0x20": "byte", "0x21": "short", "0x22": "int", "0x23": "long", "0x24": "ubyte", "0x25": "ushort",
        "0x26": "uint", "0x27": "ulong", "0x42": "float", "0x43": "double", "0x60": "string",
    };
    for (const [typeIndex, name] of Object.entries(scalars)) {
        const array = bits => "0x" + (Number(typeIndex) + bits).toString(16);
        assert.equal(nameOf(typeIndex), `${name} x`);
        assert.equal(nameOf(array(0x08)), `${name}[] x`);
        assert.equal(nameOf(array(0x10), 5), `${name}[length<=5] x`);
        assert.equal(nameOf(array(0x18), 5), `${name}[5] x`);
    }
    assert.equal(nameOf("0x83", 5), "string(length<=5) x");
});

/** A Probe on a page, connected to the record "abc". Writes are recorded and not sent. */
async function showProbe(t, values = {}, accessRights = {}) {
    const probe = openProbe("abc", { values: { abc: 12, "ca://abc.DESC": "", "ca://abc.SCAN": "Passive", ...values } });
    const { channels, root } = probe;
    const page = openPage(t, root.getElement());
    probe.probe.processDbd(dbd);
    await probe.connect("abc");
    const writes = [], messages = [];
    channels.put = async (name, value) => writes.push([name, value]);
    root.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox = ({ info }) => messages.push(info.humanReadableMessages[0]);
    for (const name of ["DESC", "SCAN", "SEVR", "INP", "PREC", "VAL"]) {
        channels.getChannel(`ca://abc.${name}`)?.setAccessRight(accessRights[name] ?? Channel_ACCESS_RIGHTS.READ_WRITE);
    }
    const redraw = () => page.act(() => root.flushWidgets(["Probe_1"]));
    redraw();
    probe.requests.length = 0;
    // the title of the column is "Value", too
    const row = name => page.withText(name).at(-1).parentNode.parentNode;
    return {
        ...probe, page, writes, messages, redraw,
        nameBox: () => page.inputOf("Probe for"),
        input: name => page.all("input", row(name))[0],
        menu: name => page.all("select", row(name))[0],
        copy: name => page.click(page.find("Copy", row(name))),
        windows: () => probe.requests.filter(({ event }) => event === "create-utility-display-window").map(({ data }) => [data.utilityType, data.utilityOptions]),
    };
}

test("another PV is probed after the Enter key, a name that was only typed is forgotten", async t => {
    const { page, nameBox, connected } = await showProbe(t);
    page.type(nameBox(), "def");
    page.leave();
    assert.equal(nameBox().value, "abc");
    assert.ok(connected().includes("ca://abc.DESC"));
    page.enter(nameBox(), "def");
    assert.equal(nameBox().value, "def");
    assert.deepEqual(connected(), ["ca://def"]);
    assert.equal(page.has("DESC"), false, "the fields of the other record");
});

test("a field is written after the Enter key, and data that arrives does not replace the typed text", async t => {
    const { page, input, writes, values, redraw } = await showProbe(t, { "ca://abc.DESC": "old" }, { PREC: Channel_ACCESS_RIGHTS.READ_ONLY });
    values["ca://abc.PREC"] = 3;
    redraw();
    page.type(input("DESC"), "new");
    values["ca://abc.DESC"] = "other";
    redraw();
    assert.equal(input("DESC").value, "new");
    page.press("Enter");
    assert.deepEqual(writes, [["ca://abc.DESC", "new"]]);
    assert.equal(input("DESC").value, "other", "the text of the record until it accepts the new one");
    page.type(input("DESC"), "dropped");
    page.leave();
    assert.equal(input("DESC").value, "other");

    assert.equal(input("PREC").readOnly, true);
    page.focus(input("PREC"));
    page.press("Enter");
    assert.equal(writes.length, 1);
});

test("an enum field keeps its index on Enter and refuses a draft when its choices change", async t => {
    const { page, input, writes, messages, redraw, channels } = await showProbe(t);
    const name = "ca://abc.VAL";
    const channel = channels.getChannel(name);
    const otherValues = channels.getWidgetValue;
    channels.getWidgetValue = (key, raw) => key === name ? channel.getValueForDisplay(raw) : otherValues(key, raw);
    const states = (value, strings) => {
        channel.handleGetMetaResult({ value, strings, number_of_string_used: strings.length }, "", Channel_DBR_TYPE.DBR_ENUM, 1, Channel_ACCESS_RIGHTS.READ_WRITE);
        redraw();
    };
    states(1, ["Busy", "Busy"]);
    page.focus(input("VAL"));
    page.press("Enter");
    assert.deepEqual(writes.splice(0), [[name, 1]]);
    states(0, ["Idle", "Stop", "Run"]);
    page.type(input("VAL"), "1");
    states(0, ["Idle", "Run", "Stop"]);
    page.press("Enter");
    assert.deepEqual(writes, []);
    assert.match(messages[0], /other states/);
    page.enter(input("VAL"), "2");
    assert.deepEqual(writes, [[name, "2"]]);
});

test("an untouched field shows the record while it cannot be written, and loses the focus", async t => {
    const { page, input, writes, values, redraw, channels } = await showProbe(t, { "ca://abc.DESC": "old" });
    const setAccess = accessRight => {
        channels.getChannel("ca://abc.DESC").setAccessRight(accessRight);
        redraw();
    };
    page.focus(input("DESC"));
    setAccess(Channel_ACCESS_RIGHTS.READ_ONLY);
    values["ca://abc.DESC"] = "other";
    redraw();
    assert.equal(input("DESC").value, "other");
    setAccess(Channel_ACCESS_RIGHTS.READ_WRITE);
    page.press("Enter");
    assert.deepEqual([writes, document.activeElement === input("DESC")], [[], false]);
});

test("the choice of a menu field is written, and a value without a choice is shown as it is", async t => {
    const { page, menu, writes, values, redraw } = await showProbe(t, {}, { SEVR: Channel_ACCESS_RIGHTS.READ_WRITE });
    values["ca://abc.SEVR"] = 1;
    redraw();
    page.choose(menu("SCAN"), "Event");
    assert.deepEqual(writes, [["ca://abc.SCAN", "Event"]]);
    assert.equal(menu("SCAN").value, "Passive");
    assert.equal(menu("SEVR").disabled, true, "nobody can write the severity");
    values["ca://abc.SCAN"] = 65535;
    redraw();
    assert.equal(menu("SCAN").value, "65535");
});

test("a menu has the choices of the IOC, and tells when one is refused", async t => {
    const { page, menu, channels, values, redraw, messages } = await showProbe(t);
    const strings = ["Passive", "Event", "Custom 2Hz", ...Array(13).fill("")];
    channels.getChannel("ca://abc.SCAN").handleGetMetaResult({ value: 0, strings, number_of_string_used: 3 }, "", Channel_DBR_TYPE.DBR_ENUM, 1, Channel_ACCESS_RIGHTS.READ_WRITE);
    values["ca://abc.SCAN"] = "Event";
    redraw();
    assert.deepEqual(menu("SCAN").options.map(({ value }) => value), ["Passive", "Event", "Custom 2Hz"]);
    channels.put = async () => false;
    page.choose(menu("SCAN"), "Custom 2Hz");
    await page.settle();
    assert.deepEqual(messages, ["Failed to change ca://abc.SCAN: the PV did not accept the value or did not answer."]);
});

test("a menu gets the new choices of a restarted IOC, also when the selected one has the same text", async t => {
    const { menu, channels, redraw } = await showProbe(t);
    const options = () => menu("SCAN").options.map(({ value }) => value);
    for (const strings of [["Passive", "1 second", "0.5 second"], ["Passive", "2 seconds", "0.2 second"], ["Passive", "2 seconds"]]) {
        const meta = { value: 0, strings: [...strings, ...Array(16 - strings.length).fill("")], number_of_string_used: strings.length };
        channels.getChannel("ca://abc.SCAN").handleGetMetaResult(meta, "", Channel_DBR_TYPE.DBR_ENUM, 1, Channel_ACCESS_RIGHTS.READ_WRITE);
        redraw();
        assert.deepEqual(options(), strings);
        assert.equal(menu("SCAN").value, "Passive");
    }
});

test("the value of the PV is written after the Enter key, and the Escape key gives it up", async t => {
    const { page, probe, writes, input, channels } = await showProbe(t);
    page.type(input("Value"), "13");
    page.press("Escape");
    assert.equal(input("Value").value, "12");
    page.enter(input("Value"), "14");
    assert.deepEqual(writes, [["abc", "14"]]);
    page.act(() => {
        channels.getChannel("ca://abc").setAccessRight(Channel_ACCESS_RIGHTS.READ_ONLY);
        probe.redraw();
    });
    assert.equal(input("Value").readOnly, true);
    page.focus(input("Value"));
    page.press("Enter");
    assert.equal(writes.length, 1);
});

test("a click on a link probes the linked PV, an empty link does nothing", async t => {
    const { page, windows, values, redraw, root, messages } = await showProbe(t, { "ca://abc.INP": "" });
    page.click("INP");
    page.click("DESC");
    values["ca://abc.INP"] = "x".repeat(39);
    redraw();
    page.click("INP");
    assert.deepEqual(windows(), []);
    assert.match(messages[0], /truncated/);
    // Even at the length limit a separator proves that the name is complete.
    values["ca://abc.INP"] = "area:pv.VAL CP MS".padEnd(39);
    redraw();
    page.click("INP");
    // constants and hardware addresses are no PVs
    for (const link of ["  1.234", "@Device 3", "#C0 S1", '{"const": 5}', "  other PP"]) {
        values["ca://abc.INP"] = link;
        redraw();
        page.click("INP");
    }
    root.getDisplayWindowClient().getProfileEntry = () => "PVA";
    page.click("INP");
    assert.deepEqual(windows(), ["area:pv.VAL", "other", "ca://other"].map(name => ["Probe", { channelNames: [name] }]));
});

test("the filter shows the fields that contain one of the words", async t => {
    const { page } = await showProbe(t, { "ca://abc.INP": "x", "ca://abc.SEVR": 0, "ca://abc.PREC": 0 });
    const names = () => ["DESC", "SCAN", "SEVR", "INP", "PREC"].filter(name => page.has(name)).join(" ");
    assert.equal(names(), "DESC SCAN SEVR INP PREC");
    page.type(page.inputOf("Filter:"), " pre  sc");
    assert.equal(names(), "DESC SCAN PREC");
    page.type(page.inputOf("Filter:"), "nothing");
    assert.equal(names(), "");
});

test("the record definition opens in a text editor, and a PV without a record type gets a message", async t => {
    const { page, windows, messages, probe } = await showProbe(t, { "ca://abc.SCAN": "Event" });
    const [full, short] = page.withText("here").slice(1);
    page.click(short);
    page.click(full);
    const contents = windows().map(([type, { fileContent, openNewWindow }]) => [type, openNewWindow, /field\(SCAN, "Event"\)/.test(fileContent), /field\(DESC, ""\)/.test(fileContent)]);
    assert.deepEqual(contents, [["TextEditor", true, true, false], ["TextEditor", true, true, true]]);
    page.act(() => void probe.newProbe("pva://abc"));
    page.click(page.withText("here")[1]);
    assert.equal(windows().length, 2);
    assert.deepEqual(messages, ["Failed to generate record for channel pva://abc"]);
});

test("one line or everything can be copied", async t => {
    const { page, copy } = await showProbe(t, { "ca://abc.DESC": "pump" });
    copy("Type");
    copy("DESC");
    page.click("Copy All");
    assert.deepEqual(page.copied.slice(0, 2), ["ai", '"pump"']);
    const all = JSON.parse(page.copied[2]);
    assert.deepEqual([all.Type, all.DESC, all.SCAN], ["ai", "pump", "Passive"]);
});
