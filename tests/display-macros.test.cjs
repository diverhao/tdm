// Which macro wins, and that everything in a display that reads or writes a PV agrees on it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { openDisplay, widgetTdl, definitions, editing, operating } = require("./support/renderer.cjs");
const { Macros } = require("../dist/common/Macros");
const { ChannelSeverity } = require("../dist/common/Epics");
const globals = require("../dist/rendererProcess/global/GlobalVariables");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
const { verifyIpcDispWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");

globalThis.resizeTo ??= () => {};

const action = {
    write: (channelName, channelValue = "1") => ({ type: "WritePV", label: "", channelName, channelValue, confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" }),
    command: command => ({ type: "ExecuteCommand", label: "", command, confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" }),
    web: url => ({ type: "OpenWebPage", label: "", url }),
    open: (fileName, externalMacros = [], useParentMacros = false) => ({ type: "OpenDisplay", label: "", fileName, externalMacros, useParentMacros, openInSameWindow: false }),
};
const button = (key, actions, fields = {}) => widgetTdl("ActionButton", `ActionButton_${key}`, { actions, ...fields });
const entry = (key, channelName, fields = {}) => widgetTdl("TextEntry", `TextEntry_${key}`, { channelNames: [channelName], ...fields });
const inside = { style: { left: 10, top: 10, width: 10, height: 10 } };
const repeater = (widgetKeys, widgetsMacros) => widgetTdl("Repeater", "Repeater_r", { style: { left: 0, top: 0, width: 100, height: 100 }, widgetKeys, widgetsMacros });
const embedded = displays => widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_e", { displays });
const tab = (tdlFileName, macros = [], isWebpage = false) => ({ name: "", tdlFileName, macros, isWebpage });

/** A display in operating mode. What it writes, connects and sends is recorded. */
async function open(widgets, options) {
    const display = openDisplay(widgets, { ...options, mode: editing });
    const client = display.root.getDisplayWindowClient();
    client.getTdlFolder = () => "/a";
    const manager = display.root.getWidgetsManager(), channels = display.root.getChannelsManager();
    const writes = [];
    // These tests have no IOC. Only the channels registered by the display are available.
    channels.getWidgetSeverity = name => channels.findChannel(name) ? ChannelSeverity.NO_ALARM : ChannelSeverity.NOT_CONNECTED;
    channels.writeOnce = async (name, value) => { writes.push([channels.keyFor(name), value]); };
    await display.root.getWindowModeController().setMode(operating, false, true);
    const all = type => [...manager.getBaseWidgets().values()].filter(widget => widget?.getType() === type);
    const sent = event => display.requests.filter(request => request.event === event).map(({ data }) => {
        verifyIpcDispWinToMainProcEvent(event, data);
        return data;
    });
    /** Answer the request of the embedded display for its file. */
    const load = tdl => {
        const { currentTdlFolder, ...request } = sent("read-embedded-display-tdl").at(-1);
        display.get("EmbeddedDisplay_e").loadDisplayFromTdl({ ...request, fullTdlFileName: `/a/${request.tdlFileName}`, tdl });
    };
    /** All widgets of a type, as they are after they were drawn */
    const drawn = type => all(type).map(widget => { widget.updateAllStyleAndText(); return widget; });
    const click = (index = 0) => all("ActionButton").forEach(widget => widget.executeAction(index));
    return { ...display, manager, channels, writes, all, drawn, sent, load, click, connected: () => [...channels.getChannels().keys()] };
}

const file = (widgets, canvas = {}) => Object.fromEntries([
    ["Canvas", { ...structuredClone(definitions.defaultCanvasTdl), ...canvas }], ...widgets.map(widget => [widget.widgetKey, widget]),
]);

/** All widgets that use a PV must use one of these PVs, and the buttons must write to them. */
function assertOnlyPvs(display, expected) {
    assert.deepEqual([...new Set(display.connected())].sort(), expected);
    for (const widget of display.all("TextEntry")) {
        const [name] = widget.getChannelNames();
        assert.ok(expected.includes(display.channels.keyFor(name)), name);
    }
    display.writes.length = 0;
    display.click();
    assert.equal(display.writes.length, display.all("ActionButton").length);
    for (const [key] of display.writes) assert.ok(expected.includes(key), key);
}

/** The display has macros of its own, and the caller gives it another value for P. */
const called = { canvas: { macros: [["P", "FILE"], ["Q", "FILE"]] }, externalMacros: [["P", "CALLER"]] };

test("the caller's macros win for reading and writing", async () => {
    const rules = [{ id: "1", boolExpression: "[$(P):x] > 0", propertyName: "X", propertyValue: "[$(P):x]" }];
    const display = await open([entry("1", "$(P):x"), button("1", [action.write("$(P):x")]), widgetTdl("Label", "Label_1", { rules })], called);
    assertOnlyPvs(display, ["ca://CALLER:x"]);
    // a name that a program or the title of the window expands without a widget
    assert.equal(display.channels.keyFor("$(P):x"), "ca://CALLER:x");
    assert.equal(display.channels.keyFor("$(Q):x"), "ca://FILE:x");
    assert.equal(display.get("Label_1").getRules().getRules()[0]._expandedChannelNamesInPropertyValue[0], "CALLER:x");
});

test("an embedded display and the rows of a Repeater read and write the same PV", async () => {
    const content = () => [entry("1", "$(P):x", inside), button("1", [action.write("$(P):x")], inside)];
    const inner = file(content(), { macros: [["P", "INNER"]] });

    for (const [macros, device] of [[[], "CALLER"], [[["P", "TAB"]], "TAB"], [[["P", "$(Q)2"]], "FILE2"]]) {
        const display = await open([embedded([tab("inner.tdl", macros)])], called);
        display.load(structuredClone(inner));
        assertOnlyPvs(display, [`ca://${device}:x`]);
    }

    const rows = await open([repeater(["TextEntry_1", "ActionButton_1"], [[["ID", "1"]], [["P", "ROW"], ["ID", "2"]]]), ...content()], called);
    assertOnlyPvs(rows, ["ca://CALLER:x", "ca://ROW:x"]);

    // a Repeater in an embedded display
    const nested = await open([embedded([tab("inner.tdl", [["P", "TAB"]])])], called);
    nested.load(file([repeater(["TextEntry_1", "ActionButton_1"], [[["ID", "1"]], [["P", "ROW"]]]), ...content()], { macros: [["P", "INNER"]] }));
    assertOnlyPvs(nested, ["ca://ROW:x", "ca://TAB:x"]);
});

test("a new window reads and writes the PVs that the button means", async () => {
    for (const [macros, useParentMacros, device] of [
        [[["P", "ACTION"]], false, "ACTION"], [[["P", "$(P)2"]], false, "CALLER2"], [[["P", "$(P)2"]], true, "CALLER2"],
        [[], true, "CALLER"], [[], false, "NEW"], [[["P", "$(R)"], ["R", "$(Q)3"]], false, "FILE3"],
    ]) {
        const display = await open([button("1", [action.open("new.tdl", macros, useParentMacros)])], called);
        display.click();
        const [request] = display.sent("open-tdl-file");
        const next = await open([entry("1", "$(P):x"), button("1", [action.write("$(P):x")])],
            { canvas: { macros: [["P", "NEW"]] }, externalMacros: request.macros });
        assertOnlyPvs(next, [`ca://${device}:x`]);
    }
});

test("the value, the command and the web address of an action are filled in, unknown macros stay", async () => {
    const display = await open([button("1", [
        action.write("x", "$(P) ${Q} $(UNKNOWN)"), action.command("caput $(P):x 1 $(date) ${HOME}"), action.web("http://host/${P}?q=$(UNKNOWN)"),
        action.web("file://${tdm_root}/a.html"),
    ])], { externalMacros: [["P", "A"], ["Q", "$(P)B"]] });
    [0, 1, 2, 3].forEach(index => display.click(index));
    assert.deepEqual(display.writes, [["ca://x", "A AB $(UNKNOWN)"]]);
    assert.deepEqual(display.sent("execute-command").map(({ command }) => command), ["caput A:x 1 $(date) ${HOME}"]);
    assert.deepEqual(display.sent("open-webpage").map(({ url }) => url), ["http://host/A?q=$(UNKNOWN)", "file://${tdm_root}/a.html"]);
});

test("the question before a write or a command shows what will really happen", async () => {
    const display = await open([button("1", [{ ...action.write("$(P):x", "$(V)"), confirmOnWrite: true }, { ...action.command("run $(P)"), confirmOnWrite: true }])],
        { externalMacros: [["P", "A"], ["V", "7"]] });
    const questions = [];
    display.root.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox = ({ info }) => questions.push(info.humanReadableMessages[0]);
    [0, 1].forEach(display.click);
    assert.deepEqual(questions, ["You are about to change A:x to 7", "You are about to execute command run A"]);
});

test("the file name and the macro values of a linked display are always filled in, only the action's macros are passed on", async () => {
    const linked = async (actions, options) => {
        const display = await open([button("1", actions)], options);
        actions.forEach((_, index) => display.click(index));
        return display.sent("open-tdl-file").map(({ tdlFileNames, macros }) => [tdlFileNames[0], macros]);
    };
    const options = { externalMacros: [["DIR", "vac"], ["S", "1"]] };
    assert.deepEqual(await linked([
        action.open("$(DIR)/$(N).tdl", [["N", "pump$(S)"], ["KEEP", "$(LATER)"]]),
        action.open("$(DIR).tdl"),
        action.open("$(S).tdl", [["S", "$(S)a"]]),
    ], options), [
        ["vac/pump1.tdl", [["N", "pump1"], ["KEEP", "$(LATER)"]]],
        ["vac.tdl", []],
        ["1a.tdl", [["S", "1a"]]],
    ]);
    assert.deepEqual(await linked([action.open("$(N).tdl", [["N", "pump$(S)"]], true)], options),
        [["pump1.tdl", [["N", "pump1"], ["DIR", "vac"], ["S", "1"]]]]);
});

test("in a Repeater the macros of the action win over the row, their values are filled in with the row", async () => {
    const display = await open([
        repeater(["ActionButton_1"], [[["ID", "1"], ["S", "row"]], [["ID", "2"], ["S", "row"]]]),
        button("1", [action.open("$(S)-$(ID).tdl", [["S", "own$(ID)"], ["T", "$(P)"]])], inside),
    ], { externalMacros: [["P", "A"]] });
    display.click();
    assert.deepEqual(display.sent("open-tdl-file").map(({ tdlFileNames, macros }) => [tdlFileNames[0], macros]), [
        ["own1-1.tdl", [["S", "own1"], ["T", "A"], ["ID", "1"], ["S", "row"]]],
        ["own2-2.tdl", [["S", "own2"], ["T", "A"], ["ID", "2"], ["S", "row"]]],
    ]);
    // the template itself is saved as it was typed
    await display.root.getWindowModeController().setMode(editing, false, true);
    assert.deepEqual(display.get("ActionButton_1").getTdlCopy(false).actions[0].externalMacros, [["S", "own$(ID)"], ["T", "$(P)"]]);
});

test("the address of a web tab is filled in", async () => {
    const display = await open([embedded([tab("http://$(HOST)/$(UNKNOWN)", [], true)])], { externalMacros: [["HOST", "archive"]] });
    const widget = display.get("EmbeddedDisplay_e");
    assert.equal(widget._ElementWebpage().props.src, "http://archive/$(UNKNOWN)");
    assert.equal(widget.getTdlCopy(false).displays[0].tdlFileName, "http://$(HOST)/$(UNKNOWN)");
});

test("a table and a program keep their own macros in an embedded display, and the program uses the PV that it is connected to", async () => {
    const display = await open([embedded([tab("inner.tdl", [["P", "TAB"]])])], { externalMacros: [["P", "WINDOW"]] });
    display.load(file([
        widgetTdl("PvTable", "PvTable_1", { channelNames: ["$(P):$(OWN)"], macros: [["OWN", "table"], ["P", "own"]] }),
        widgetTdl("SeqGraph", "SeqGraph_1", { macros: [["OWN", "seq"]] }),
    ]));
    assert.deepEqual(display.all("PvTable")[0].getMacros().apply("$(P):$(OWN)"), "TAB:table");
    const [program] = display.all("SeqGraph");
    assert.equal(program.getAllMacros().apply("$(P):$(OWN)"), "TAB:seq");
    const asked = [];
    for (const name of ["getWidgetValue", "getWidgetSeverity", "getStatus"]) display.channels[name] = pvName => { asked.push(pvName); };
    program.value_of("$(P):x");
    program.severity_of("$(P):x");
    program.alarm_of("$(P):x");
    program.value_of("plain");
    assert.deepEqual(asked, ["TAB:x", "TAB:x", "TAB:x", "plain"]);
});

test("a program notices, reads and writes the PVs of its own macros, of the embedded display and of the window", async t => {
    const seqContent = `connect("$(P):x");
        ss a { state s { when (value_is_changed("$(P):x") && value_of("$(P):x") > 1) { caput("$(P):y", value_of("$(P):x")); } state s } }`;
    const program = macros => widgetTdl("SeqGraph", "SeqGraph_1", { text: { seqContent }, macros });
    const settled = () => new Promise(resolve => setTimeout(resolve, 5));
    for (const [widget, content, externalMacros] of [
        [program([]), undefined, [["P", "TAB"]]],
        [program([["P", "TAB"]]), undefined, [["P", "WINDOW"]]],
        [embedded([tab("inner.tdl", [["P", "TAB"]])]), [program([])], [["P", "WINDOW"]]],
    ]) {
        const values = { "TAB:x": 1, "WINDOW:x": 100 }, puts = [];
        const display = await open([widget], { externalMacros, values });
        display.channels.put = async (name, value) => { puts.push([name, value]); return true; };
        if (content !== undefined) display.load(file(content));
        const [graph] = display.all("SeqGraph");
        t.after(graph.stopSeqProgram);
        await settled();
        await graph.startSeqProgram();
        assert.deepEqual(display.connected(), ["ca://TAB:x"]);

        values["TAB:x"] = 5;
        graph.mapDbrDataWitNewData(["ca://TAB:x"]);
        await settled();
        assert.deepEqual(puts, [["TAB:y", 5]]);
    }
});

test("the widgets for setpoints and tables write to the PV that they read", async () => {
    const types = ["TextEntry", "Spinner", "ScaledSlider", "ChoiceButton", "RadioButton", "ComboBox", "BooleanButton", "CheckBox", "SlideButton"];
    const content = () => [
        ...types.map(type => widgetTdl(type, `${type}_1`, { channelNames: ["$(P):x"], ...inside })),
        widgetTdl("PvTable", "PvTable_1", { channelNames: ["$(P):x"], channelValues: [3], channelSelects: [true], fieldNames: [], ...inside }),
    ];
    const externalMacros = [["P", "CALLER"]], canvas = { macros: [["P", "FILE"]] };
    const keys = content().map(({ widgetKey }) => widgetKey);
    for (const [widgets, device] of [
        [content(), "CALLER"],
        [[repeater(keys, [[["P", "ROW"]]]), ...content()], "ROW"],
        [[embedded([tab("inner.tdl", [["P", "TAB"]])])], "TAB"],
    ]) {
        const display = await open(widgets, { externalMacros, canvas });
        if (device === "TAB") display.load(file(content(), canvas));
        const puts = [];
        display.channels.put = async (name, value) => { puts.push(display.channels.keyFor(name)); return true; };
        for (const type of types) {
            const [widget] = display.all(type);
            widget.putChannelValue(widget.getChannelNames()[0], 1);
        }
        display.all("PvTable")[0].restoreSnapshot();
        assert.deepEqual(display.connected(), [`ca://${device}:x`]);
        assert.deepEqual(puts, Array(types.length + 1).fill(`ca://${device}:x`));
    }
});

test("a display that is loaded again or duplicated gets the caller's macros", async () => {
    const { root, sent } = await open([entry("1", "$(P):x")], called);
    const client = root.getDisplayWindowClient(), creator = root.getWidgetsManager().getWidgetCreator();
    Object.assign(client, { getTdlFileName: () => "/a/b.tdl", getDisplayWindowFile: () => new DisplayWindowFile(client) });
    creator.reloadTdlFile();
    creator.duplicateDisplay();
    assert.deepEqual(sent("reload-tdl-file").map(({ externalMacros }) => externalMacros), [called.externalMacros]);
    const [{ options }] = sent("duplicate-display");
    assert.deepEqual([options.externalMacros, options.tdl.Canvas.macros], [called.externalMacros, called.canvas.macros]);
});

test("undo and redo keep the caller's macros", () => {
    const { root, get, history } = openDisplay([entry("1", "$(P):x")], { ...called, mode: editing });
    const client = root.getDisplayWindowClient(), file = new DisplayWindowFile(client);
    Object.assign(client, { getRoot: () => ({ render() {} }), updateWindowTitle() {} });
    const { left } = get("TextEntry_1").getStyle();
    get("TextEntry_1").getStyle().left += 10;
    history.registerAction();
    for (const [step, expected] of [[file.undo, left], [file.redo, left + 10]]) {
        step();
        const present = globals.g_widgets1.getRoot();
        assert.equal(present.getWidgetsManager().getBaseWidget("TextEntry_1").getStyle().left, expected);
        assert.equal(present.getChannelsManager().keyFor("$(P):x"), "ca://CALLER:x");
    }
});

test("the setting for external macros stays in old files and changes nothing", async () => {
    for (const useExternalMacros of [true, false]) {
        const old = embedded([tab("inner.tdl", [["P", "TAB"]])]);
        old.text.useExternalMacros = useExternalMacros;
        const display = await open([old], called);
        assert.equal(display.get("EmbeddedDisplay_e").getTdlCopy(false).text.useExternalMacros, useExternalMacros);
        display.load(file([entry("1", "$(P):x", inside), button("1", [action.write("$(P):x")], inside)], { macros: [["P", "INNER"]] }));
        assertOnlyPvs(display, ["ca://TAB:x"]);
    }
});

test("macro values are filled in with the other macros first and never with themselves", () => {
    const expand = (inner, outer) => new Macros(inner).expandValues(new Macros(outer)).getArr();
    assert.deepEqual(expand([["A", "$(B)"], ["B", "${C}"]], [["B", "outer"], ["C", "c"]]), [["A", "c"], ["B", "c"]]);
    assert.deepEqual(expand([["S", "$(S)1"]], [["S", "A"]]), [["S", "A1"]]);
    assert.deepEqual(expand([["S", "$(S)1"]], []), [["S", "$(S)1"]]);
    assert.deepEqual(expand([["A", "$(B)"], ["B", "$(A)"]], []).map(([name]) => name), ["A", "B"]);
    const original = new Macros([["A", "$(B)"]]);
    original.expandValues(new Macros([["B", "b"]]));
    assert.deepEqual(original.getArr(), [["A", "$(B)"]]);
});

test("a macro of the caller also wins inside of the caller's other macros", async () => {
    const widgets = () => [entry("1", "$(P):x"), button("1", [action.write("${P}:x")])];
    for (const order of [macros => macros, macros => macros.toReversed()]) {
        const caller = order([["Q", "X"], ["P", "$(Q)1"]]), own = [["Q", "QUARK"]];
        assertOnlyPvs(await open(widgets(), { canvas: { macros: own }, externalMacros: caller }), ["ca://X1:x"]);
        const display = await open([embedded([tab("inner.tdl", caller)])], { canvas: { macros: own } });
        display.load(file(widgets(), { macros: own }));
        assertOnlyPvs(display, ["ca://X1:x"]);
        const inRow = [entry("1", "$(P):x", inside), button("1", [action.write("${P}:x")], inside)];
        assertOnlyPvs(await open([repeater(["TextEntry_1", "ActionButton_1"], [caller]), ...inRow], { canvas: { macros: own } }), ["ca://X1:x"]);
    }
});

test("both notations of a macro that extends the outer one mean the same PV", async () => {
    const inner = [["P", "$(P)1"]], outer = { externalMacros: [["P", "SYS"]] };
    for (const [read, write] of [["$(P):x", "${P}:x"], ["${P}:x", "$(P):x"]]) {
        const widgets = [entry("1", read, inside), button("1", [action.write(write)], inside)];
        const display = await open([embedded([tab("inner.tdl", inner)])], outer);
        display.load(file(widgets));
        assertOnlyPvs(display, ["ca://SYS1:x"]);
        assertOnlyPvs(await open([repeater(["TextEntry_1", "ActionButton_1"], [inner]), ...widgets], outer), ["ca://SYS1:x"]);
    }
});

test("a display that a row opens gets the macros of the row, and nothing is added twice", async () => {
    for (const useParentMacros of [false, true]) {
        for (const [macros, device] of [[[], "CALLER1"], [[["P", "$(P)2"]], "CALLER12"]]) {
            const display = await open([repeater(["TextEntry_1", "ActionButton_1"], [[["P", "$(P)1"]]]),
                entry("1", "$(P):x", inside), button("1", [action.open("$(P).tdl", macros, useParentMacros)], inside)], called);
            assert.deepEqual(display.connected(), ["ca://CALLER1:x"]);
            display.click();
            const [request] = display.sent("open-tdl-file");
            assert.deepEqual(request.tdlFileNames, [`${device}.tdl`]);
            assertOnlyPvs(await open([entry("1", "$(P):x"), button("1", [action.write("$(P):x")])], { externalMacros: request.macros }), [`ca://${device}:x`]);
        }
    }
});

test("the rows of a Repeater inside of another one have their own macros", async () => {
    const box = (key, top, height, widgetKeys, widgetsMacros) => widgetTdl("Repeater", `Repeater_${key}`, { style: { left: 0, top, width: 100, height }, widgetKeys, widgetsMacros });
    const style = { left: 10, top: 20, width: 10, height: 10 };
    const text = widgetTdl("Label", "Label_1", { style, text: { text: "$(S)-$(ID)" } });
    const inner = [entry("1", "$(ID):SP", { style, rules: [{ id: "1", boolExpression: "[$(ID):STATE] == 1", propertyName: "X", propertyValue: "5" }] }),
        button("1", [action.write("$(ID):SP")], { style, text: { text: "$(ID)" } }), text];
    const innerKeys = ["TextEntry_1", "ActionButton_1", "Label_1"];
    const outer = box("o", 0, 100, ["Repeater_i", ...innerKeys], [[["ID", "OUTER"], ["S", "A"]], [["ID", "OUTER"], ["S", "B"]]]);
    const inside = box("i", 10, 50, innerKeys, [[["ID", "INNER1"]], [["ID", "INNER2"]]]);
    for (const widgets of [[outer, inside, ...inner], [...inner, inside, outer]]) {
        const display = await open(widgets);
        const names = ["INNER1", "INNER2"];
        assert.deepEqual(display.connected().sort(), names.flatMap(name => [`ca://${name}:SP`, `ca://${name}:STATE`]).sort());
        display.click();
        assert.deepEqual(display.writes.map(([name]) => name).sort(), ["ca://INNER1:SP", "ca://INNER1:SP", "ca://INNER2:SP", "ca://INNER2:SP"]);
        assert.deepEqual(display.drawn("Label").map(widget => widget.getTextText()).sort(), ["A-INNER1", "A-INNER2", "B-INNER1", "B-INNER2"]);
        await display.root.getWindowModeController().setMode(editing, false, true);
        assert.equal(display.get("Label_1").getTdlCopy(false).text.text, "$(S)-$(ID)");
    }
});

test("the name of a picture has the macros of its display and its row", async () => {
    const media = widgetTdl("Media", "Media_1", { ...inside, text: { fileName: "image-$(P).$(EXT)" } });
    const symbol = widgetTdl("Symbol", "Symbol_1", { ...inside, itemNames: ["$(P)-0.png"], itemValues: [0], text: { fileName: "$(P).png" } });
    const outer = { externalMacros: [["EXT", "png"], ["P", "9"]] };
    const display = await open([repeater(["Media_1", "Symbol_1"], [[["P", "1"]], [["P", "2"]]]), media, symbol], outer);
    assert.deepEqual(display.drawn("Media").map(widget => widget.getFileName()), ["image-1.png", "image-2.png"]);
    assert.deepEqual(display.all("Symbol").map(widget => widget.resolveFileName("$(P)-0.png")), ["/a/1-0.png", "/a/2-0.png"]);
    assert.equal(display.all("Media")[0].getTdlCopy(false).text.fileName, "image-$(P).$(EXT)");
});
