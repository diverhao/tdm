const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, operating } = require("./support/renderer.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { openPage } = require("./support/browser-page.cjs");
const globals = require("../dist/rendererProcess/global/GlobalVariables");
const { Macros } = require("../dist/common/Macros");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
const { splitChannelNames } = require("../dist/rendererProcess/channel/splitChannelNames");
const { calcVisibleLines } = require("../dist/rendererProcess/helperWidgets/Table/visibleLines");

/** An operating PV table. Writes to PVs are recorded instead of sent. */
function openTable(fields, options) {
    const display = openDisplay([widgetTdl("PvTable", "PvTable_1", { fieldNames: ["value"], ...fields })], options);
    const channels = display.root.getChannelsManager();
    const writes = {};
    channels.put = async (name, value) => { writes[name] = value; return true; };
    channels.connectAllChannels();
    const table = display.get("PvTable_1");
    const menu = rowIndex => table._ElementTableLineOptionsMenu({ rowIndex }).props.callbacks;
    const headerMenu = fieldIndex => table._ElementTableHeaderOptionsMenu({ fieldIndex }).props.callbacks;
    const restore = () => {
        for (const name of Object.keys(writes)) delete writes[name];
        table.restoreSnapshot();
        return { ...writes };
    };
    return { ...display, channels, table, menu, headerMenu, writes, restore, connected: () => [...channels.getChannels().keys()].sort() };
}

const abc = { channelNames: ["a", "b", "c"], channelValues: [1, 2, 3], channelSelects: [true, true, false] };

/** Serialize the table and perform the checks that run when opening a display. */
function savedFile(table) {
    const tdl = normalizeWidgetTdl(JSON.parse(JSON.stringify(table.getTdlCopy(false))));
    definitions.verifyWidgetTdl(tdl);
    return tdl;
}

test("a moved row keeps its saved value and check mark", () => {
    const { table, menu, restore } = openTable(abc);
    menu(0)["Move down"]();
    assert.deepEqual(table.getChannelNamesLevel5(), ["b", "a", "c"]);
    assert.deepEqual(restore(), { a: 1, b: 2 });
    menu(2)["Move up"]();
    menu(1)["Move up"]();
    assert.deepEqual(table.getChannelNamesLevel5(), ["c", "b", "a"]);
    assert.deepEqual(table.getTdlCopy().channelValues, [3, 2, 1]);
    assert.deepEqual(table.getTdlCopy().channelSelects, [false, true, true]);
    assert.deepEqual(restore(), { a: 1, b: 2 });
    // there is nothing above the first or below the last row
    menu(0)["Move up"]();
    menu(2)["Move down"]();
    assert.deepEqual(table.getChannelNamesLevel5(), ["c", "b", "a"]);
});

test("a renamed row loses the saved value of its old PV", () => {
    const { table, restore } = openTable(abc);
    table.renameRow(0, "a");
    assert.deepEqual(restore(), { a: 1, b: 2 });
    table.renameRow(0, "x");
    assert.deepEqual(table.getTdlCopy().channelValues, [undefined, 2, 3]);
    assert.deepEqual(restore(), { b: 2 });
});

test("a new list of PVs keeps the saved values and check marks by name", () => {
    const { table, restore } = openTable({ channelNames: ["a", "b", "b", "c"], channelValues: [1, 2, 20, 3], channelSelects: [true, true, false, false] });
    table.setChannelNames(["c", "new", "b", "b", "b"]);
    assert.deepEqual(table.getTdlCopy().channelNames, ["c", "new", "b", "b", "b"]);
    assert.deepEqual(table.getTdlCopy().channelValues, [3, undefined, 2, 20, undefined]);
    assert.deepEqual(table.getTdlCopy().channelSelects, [false, true, true, false, true]);
    assert.deepEqual(restore(), { b: 2 });
});

test("inserted and removed rows do not shift the saved values", () => {
    const { table, menu, restore } = openTable(abc);
    menu(0)["Add new channel below"]();
    menu(0)["Add new channel above"]();
    assert.deepEqual(table.getChannelNamesLevel5(), ["", "a", "", "b", "c"]);
    assert.deepEqual(restore(), { a: 1, b: 2 });
    menu(1)["Remove channel"]();
    assert.deepEqual(restore(), { b: 2 });
});

test("snapshot and restore use the macros of the table and only write numbers of checked rows", () => {
    const values = { "psu1:volt": 480, "psu1:state": 1, "psu1:name": "text", "psu1:nan": NaN };
    const { table, restore } = openTable({
        macros: [["P", "psu1:"]],
        channelNames: ["$(P)volt", "$(P)state", "$(P)name", "$(P)nan", "$(P)off", ""],
        channelSelects: [true, false, true, true, true, true],
    }, { values });
    table.takeSnapshot();
    assert.deepEqual(table.getTdlCopy().channelValues, [480, 1, undefined, NaN, undefined, undefined]);
    assert.deepEqual(table.getTdlCopy().channelNames[0], "$(P)volt");
    assert.deepEqual(restore(), { "psu1:volt": 480 });
});

test("a saved value belongs to its PV, a macro that is changed in the settings does not take it to another one", t => {
    const values = { I: 17, J: 63 };
    const { page, table, writes, column } = showTable(t, { macros: [["SLOT", "I"]], channelNames: ["J", "$(SLOT)"], channelSelects: [true, true] }, { values });
    const setMacro = (oldValue, value) => {
        page.click("Settings");
        page.enter(page.all("input").find(input => input.value === oldValue), value);
        page.click("OK");
    };
    page.click("Take value snapshot");
    assert.deepEqual(column(3), ["63", "17"]);
    values.J = 71;
    setMacro("I", "J");
    assert.deepEqual([column(3), column(4)], [["63", ""], ["71", "71"]]);
    page.click("Restore value snapshot");
    assert.deepEqual(writes, { J: 63 });
    // it does not come back with the old macro either
    setMacro("J", "I");
    assert.deepEqual(column(3), ["63", ""]);
});

test("Restore checks the macros again", () => {
    const { table, restore, setMode } = openTable({ macros: [["P", "x:"]], channelNames: ["$(P)a", "b"], channelSelects: [true, true] }, { values: { "x:a": 1, b: 2 } });
    table.takeSnapshot();
    assert.deepEqual(restore(), { "x:a": 1, b: 2 });
    table.getMacros().getArr()[0][1] = "y:";
    assert.deepEqual(restore(), { b: 2 });

    // the macros of a display that is edited count when it runs again
    table.takeSnapshot();
    table.getMacros().getArr()[0][1] = "x:";
    table.takeSnapshot();
    setMode(editing);
    table.getMacros().getArr()[0][1] = "y:";
    assert.deepEqual(table.getTdlCopy().channelValues, [1, 2]);
    setMode(operating);
    assert.deepEqual(table.getTdlCopy().channelValues, [undefined, 2]);
});

test("a file keeps the PVs of its saved values, so that it does not write them to those of other macros", () => {
    const names = { channelNames: ["$(P)a", "$(P)off", "b"], channelSelects: [true, true, true] };
    const openFile = (fields, P) => openTable({ ...names, ...fields }, { externalMacros: [["P", P]], values: { "x:a": 1, b: 2 } });

    const { table } = openFile({}, "x:");
    assert.equal("channelValueNames" in table.getTdlCopy(), false, "nothing is saved yet");
    table.takeSnapshot();
    const { channelValues, channelValueNames } = savedFile(table);
    assert.deepEqual([channelValues, channelValueNames], [[1, undefined, 2], ["ca://x:a", "", "ca://b"]]);
    assert.deepEqual(openFile({ channelValues, channelValueNames }, "x:").restore(), { "x:a": 1, b: 2 });
    assert.deepEqual(openFile({ channelValues, channelValueNames }, "y:").restore(), { b: 2 });

    // a value without its PV belongs to no line in such a file
    assert.deepEqual(openFile({ channelValues, channelValueNames: ["", "", "ca://b"] }, "x:").restore(), { b: 2 });

    // a file of an older version has only the values. They count for the macros that it is opened with, and it stays as it is.
    for (const P of ["x:", "y:"]) {
        const old = openFile({ channelValues }, P);
        assert.deepEqual(old.restore(), { [`${P}a`]: 1, b: 2 });
        const file = savedFile(old.table);
        assert.equal("channelValueNames" in file, false);
        assert.equal("channelValueTargets" in file, false);
        old.table.setMacros(new Macros([["P", "z:"]]));
        assert.deepEqual(old.restore(), { b: 2 });
    }
});

test("undo and redo do not take the values of an old file to the PVs of another macro", async t => {
    const display = await openLiveDisplay(t, { "ca://X:SET": { value: 11 }, "ca://Y:SET": { value: 57 } }, [widgetTdl("PvTable", "PvTable", {
        style: { left: 10, top: 10 }, channelNames: ["$(P):SET"], channelValues: [11], channelSelects: [true], fieldNames: [],
    })], { canvas: { macros: [["P", "X"]] } });
    const { page, setMode, history, writes, root } = display;
    const { undo, redo } = root.getDisplayWindowClient().getDisplayWindowFile();
    const macros = () => globals.g_widgets1.getWidget2("Canvas").getMacros().getArr();
    const restore = () => {
        page.click("Restore value snapshot");
        return writes();
    };
    assert.deepEqual(await restore(), [["ca://X:SET", 11]]);
    await setMode(editing);
    macros()[0][1] = "Y";
    history.registerAction();
    for (const step of [undo, redo, undo, redo]) {
        page.act(step);
        const file = savedFile(display.get("PvTable"));
        assert.deepEqual(file.channelValues, [11]);
        assert.deepEqual(macros(), [["P", step === undo ? "X" : "Y"]]);
        // A saved copy of a redirected undo step must remember the original PV without relying on the history.
        if (step === redo) assert.deepEqual(file.channelValueNames, ["ca://X:SET"]);
    }
    await setMode(operating);
    assert.deepEqual([macros(), await restore()], [[["P", "Y"]], []]);
    // the value was not dropped in the entry of the history that belongs to it
    await setMode(editing);
    page.act(undo);
    await setMode(operating);
    assert.deepEqual([macros(), await restore()], [[["P", "X"]], [["ca://X:SET", 11]]]);
});

test("saving before OK preserves the original PVs of a legacy snapshot", t => {
    const { page, table } = showTable(t, {
        macros: [["P", "X"]], channelNames: ["$(P):SET", "B"], channelValues: [12, 13], channelSelects: [true, true],
    });
    assert.equal("channelValueNames" in table.getTdlCopy(false), false);
    page.click("Settings");
    page.enter(page.all("input").find(input => input.value === "X"), "Y");
    const file = savedFile(table);
    assert.deepEqual(file.macros, [["P", "Y"]]);
    assert.deepEqual(file.channelValueNames, ["ca://X:SET", "ca://B"]);
    assert.deepEqual(openTable(file).restore(), { B: 13 });
});

test("the snapshot checks the type, state names and units after reloading a saved table", async t => {
    const pvs = {
        "ca://STATE": { type: "ENUM", value: 0, labels: ["STOP", "RUN"] },
        "pva://POWER": { type: "DOUBLE", value: 2, units: "W" },
        "ca://SPEED": { type: "DOUBLE", value: 3, units: "rpm" },
        "ca://SAME": { type: "DOUBLE", value: 4, units: "V" },
    };
    const display = await openLiveDisplay(t, pvs, [widgetTdl("PvTable", "PvTable", {
        style: { left: 10, top: 10 }, channelNames: Object.keys(pvs), channelSelects: Object.keys(pvs).map(() => true), fieldNames: ["value"],
    })]);
    const { page, ioc, dialogs, settle, writes } = display;
    page.click("Take value snapshot");
    const saved = savedFile(display.get("PvTable"));
    assert.deepEqual(saved.channelValues, [0, 2, 3, 4]);
    for (const name of Object.keys(pvs)) ioc.disconnect(name);
    await settle();
    ioc.reconnect("ca://STATE", { type: "ENUM", value: 1, labels: ["RUN", "STOP"] });
    ioc.reconnect("pva://POWER", { type: "ENUM", value: 1, labels: ["OFF", "ON", "TEST"] });
    ioc.reconnect("ca://SPEED", { type: "DOUBLE", value: 50, units: "Hz" });
    ioc.reconnect("ca://SAME", { type: "DOUBLE", value: 5, units: "V" });
    await display.load([saved]);
    page.click("Restore value snapshot");
    assert.deepEqual(await writes(), [["ca://SAME", 4]]);
    assert.deepEqual(dialogs.at(-1).humanReadableMessages, ["Failed to restore 3 of 4 values."]);
    assert.deepEqual(dialogs.at(-1).rawMessages.map(line => line.split(": ")[0]), ["ca://STATE", "pva://POWER", "ca://SPEED"]);
});

test("the last checked alias of a PVA field wins and restores it exactly once", async t => {
    const pvs = { "pva://POWER": { value: 4 }, "pva://MODE": { type: "ENUM", value: 0, labels: ["OFF", "ON"] } };
    const { page, writes } = await openLiveDisplay(t, pvs, [widgetTdl("PvTable", "PvTable", {
        style: { left: 10, top: 10 }, fieldNames: ["value"],
        channelNames: ["pva://POWER", "pva://POWER/value", "pva://POWER/display/precision", "pva://MODE", "pva://MODE/value", "pva://MODE"],
        channelValues: [7, 8, 3, 0, 1, 0], channelSelects: [true, true, true, true, true, false],
    })]);
    page.click("Restore value snapshot");
    assert.deepEqual((await writes()).sort(), [["pva://MODE", "value.index", 1], ["pva://POWER", "display.precision", 3], ["pva://POWER", "value", 8]]);
});

test("a saved value goes back to a PV of the same protocol only", () => {
    const openFile = (fields, protocol) => {
        const display = openTable({ channelNames: ["a", "ca://b"], channelSelects: [true, true], ...fields }, { values: { a: 1, "ca://b": 2 } });
        display.root.getDisplayWindowClient().getProfileEntry = () => protocol;
        return display;
    };
    const { table } = openFile({}, "CA");
    table.takeSnapshot();
    const { channelValues, channelValueNames } = table.getTdlCopy();
    assert.deepEqual(openFile({ channelValues, channelValueNames }, "PVA").restore(), { "ca://b": 2 });
    assert.deepEqual(openFile({ channelValues, channelValueNames }, "CA").restore(), { a: 1, "ca://b": 2 });
});

test("rows without a saved value survive a saved file, and rows without a check mark are not written", () => {
    const { table } = openTable({ channelNames: ["a", "b"], channelValues: [], channelSelects: [] });
    const saved = JSON.parse(JSON.stringify(table.getTdlCopy(false)));
    assert.deepEqual(saved.channelSelects, [false, false]);
    assert.deepEqual(normalizeWidgetTdl(saved).channelValues, [undefined, undefined]);
    table.getRows().toggleSelected(1);
    assert.deepEqual(table.getTdlCopy().channelSelects, [false, true]);
});

test("only the channels of present rows and fields stay connected", () => {
    const { table, menu, headerMenu, connected } = openTable({
        macros: [["P", "x:"]], channelNames: ["$(P)a", "$(P)a", "b.VAL", ""], fieldNames: ["value", "RTYP", "", "DESC"],
    });
    assert.deepEqual(connected(), ["ca://b.VAL", "ca://x:a", "ca://x:a.DESC", "ca://x:a.RTYP"]);
    headerMenu(1)["Remove field"]();
    assert.deepEqual(connected(), ["ca://b.VAL", "ca://x:a", "ca://x:a.DESC"]);
    // the other row still shows this PV
    menu(1)["Remove channel"]();
    assert.deepEqual(connected(), ["ca://b.VAL", "ca://x:a", "ca://x:a.DESC"]);
    table.renameRow(0, "c");
    assert.deepEqual(connected(), ["ca://b.VAL", "ca://c", "ca://c.DESC"]);
    // a macro can have the field name
    table.getMacros().getArr().push(["PV", "e.VAL"]);
    table.renameRow(0, "$(PV)");
    assert.deepEqual(connected(), ["ca://b.VAL", "ca://e.VAL"]);
    table.setFieldNames(["value"]);
    table.setChannelNames(["d"]);
    assert.deepEqual(connected(), ["ca://d"]);
    table.setFieldNames(["value", "RTYP"]);
    table.setChannelNames(["loc://one = 1"]);
    assert.deepEqual(connected(), ["loc://one"]);
});

test("an undo step does not follow later changes of the columns", () => {
    const { table, headerMenu } = openTable({ channelNames: ["a"], fieldNames: ["value", "RTYP", "units"] });
    const step = table.getTdlCopy();
    headerMenu(0)["Move to right"]();
    headerMenu(2)["Move to left"]();
    headerMenu(0)["Move to left"]();
    assert.deepEqual(table.getTdlCopy().fieldNames, ["RTYP", "units", "value"]);
    headerMenu(0)["Remove field"]();
    assert.deepEqual(step.fieldNames, ["value", "RTYP", "units"]);
});

test("the names can be replaced while editing without connecting them", () => {
    const { table, connected } = openTable(abc, { mode: editing });
    table.setChannelNames(["b", "d"]);
    assert.deepEqual(table.getTdlCopy().channelValues, [2, undefined]);
    assert.deepEqual(table.getChannelNamesLevel0(), ["b", "d"]);
    assert.deepEqual(connected().filter(name => name === "ca://d"), []);
});

test("a refused dotted name in the sidebar keeps the corresponding duplicate row", () => {
    const { table } = openTable({ channelNames: ["A", "A", "B"], channelValues: [11, 22, 33], channelSelects: [true, true, false] }, { mode: editing });
    table.createSidebar();
    table.getSidebar().getSidebarChannelNames().updateWidget(undefined, "A,A.VAL,B");
    const { channelNames, channelValues, channelSelects } = table.getTdlCopy(false);
    assert.deepEqual([channelNames, channelValues, channelSelects], [["A", "A", "B"], [11, 22, 33], [true, true, false]]);
});

test("the filter finds rows by their present name and always shows the row that is being named", () => {
    const { table, menu } = openTable({ channelNames: ["volt1", "temp", "VOLT2"] });
    const rows = table.getRows();
    assert.deepEqual(rows.filter([]), [0, 1, 2]);
    assert.deepEqual(rows.filter(["volt"]), [0, 2]);
    menu(0)["Remove channel"]();
    assert.deepEqual(rows.filter(["volt"]), [1]);
    assert.deepEqual(rows.filter(["nothing"]), []);
    rows.insert(0);
    assert.deepEqual(rows.filter(["volt"], 0), [0, 2]);
});

test("the elements of a waveform are separated", () => {
    const { table } = openTable({ channelNames: ["wave"] }, { values: { wave: [1, 2, 3] } });
    assert.equal(table.getChannelValueText("wave", "value"), "1,2,3");
    assert.equal(table.getChannelValueText("other", "value"), "");
});

test("the cells show the names of their PVs and fields while editing", () => {
    const { table } = openTable({ macros: [["P", "x:"]], channelNames: ["$(P)a"] }, { mode: editing, values: { "x:a": 5 } });
    const text = (name, field) => table.getChannelValueText(name, field);
    assert.equal(table.getRowChannelName(0), "x:a");
    assert.deepEqual(["value", "units", "DESC"].map(field => text("x:a", field)), ["x:a.value", "x:a.units", "x:a.DESC"]);
    // a name with a field has no other fields, and a new row or column has no name yet
    assert.deepEqual(["value", "DESC"].map(field => text("a.VAL", field)), ["a.VAL.value", ""]);
    assert.deepEqual([text("", "value"), text("a", "")], ["", ""]);
});

test("all columns have the same width at the beginning", () => {
    const { table } = openTable({ fieldNames: ["value", "RTYP", "severity", "time", "units"] });
    assert.equal(new Set(table.getTable().columnWidths.slice(0, 9)).size, 1);
});

test("names of local channels are not cut at the separators inside them", () => {
    assert.deepEqual(splitChannelNames("a, b\tc|d\n\n e"), ["a", "b", "c", "d", "e"]);
    const names = ['loc://sel<number[]>([1, 2, 3])', 'loc://state: ["OFF", "ON, 2"] = 1', "glb://v = [1, 2]", 'loc://text = "a b"', "loc://n=5", "$(P):x"];
    assert.deepEqual(splitChannelNames(names.join("\n")), names);
    assert.deepEqual(splitChannelNames(names.join(", ")), names);
    // the commas and spaces of a filter do not separate names, other braces are a part of the name
    const filtered = ['A.{"ts": {}}', 'A.VAL{"dbnd":{"abs":1.5}, "ts":{}}', "XF:1{Mir:2}Pos.RBV", "S{a", "b"];
    assert.deepEqual(splitChannelNames(filtered.join(", ")), filtered);
    // an escaped quote belongs to the text, one after an escaped backslash ends it
    const escaped = [String.raw`loc://label = "A\"B"`, String.raw`glb://label = "A, \\\"B, C"`, String.raw`loc://path = "C:\\"`, "ca://bench"];
    assert.deepEqual(splitChannelNames(escaped.join(",")), escaped);
    // a forgotten bracket does not take the next lines
    assert.deepEqual(splitChannelNames("loc://a = [1, 2\nb"), ["loc://a = [1, 2", "b"]);
    assert.deepEqual(splitChannelNames('a b, loc://x(0,1), c', /,/), ["a b", "loc://x(0,1)", "c"]);
});

test("the lines in view are counted from the first line", () => {
    assert.deepEqual(calcVisibleLines(0, 100, 58, 20, 1000), { start: 0, end: 3 });
    assert.deepEqual(calcVisibleLines(98, 100, 58, 20, 1000), { start: 2, end: 7 });
    assert.deepEqual(calcVisibleLines(98, 100, 58, 20, 5), { start: 2, end: 5 });
});

/** A PV table on a page */
function showTable(t, fields, options) {
    globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };
    const table = openTable(fields, options);
    const page = openPage(t, table.root.getElement());
    const checkBoxes = () => page.all("input").filter(({ type }) => type === "checkbox");
    const lines = () => checkBoxes().map(box => box.parentNode.parentNode);
    const cell = (line, column) => lines()[line].childNodes[column + 1];
    return {
        ...table, page, checkBoxes, cell,
        /** The texts of a column: 0 is the check box, 1 the name, 3 the snapshot, the fields begin at 4 */
        column: index => lines().map((_, line) => page.text(cell(line, index))),
        lineMenu: (line, entry) => page.choose(page.menusWith(entry, cell(line, 1))[0], entry),
        headerMenu: (field, entry) => page.choose(page.menusWith(entry)[field], entry),
        fieldBox: () => page.all("input", page.find("Selected").parentNode)[0],
        nameBox: line => page.all("input", cell(line, 1))[0],
        valueBox: line => page.all("input", cell(line, 2))[0],
        windows: () => table.requests.filter(({ event }) => event === "create-utility-display-window").map(({ data }) => [data.utilityType, data.utilityOptions.channelNames]),
    };
}

test("a value is written after the Enter key only, to the PV with its macros", t => {
    const { page, valueBox, writes, values, root } = showTable(t, { macros: [["P", "x:"]], channelNames: ["$(P)a", "b", ""] }, { values: { "x:a": 1, b: 2 } });
    assert.deepEqual([valueBox(0).value, valueBox(1).value, valueBox(2)], ["1", "2", undefined]);
    page.type(valueBox(0), "5");
    values["x:a"] = 3;
    page.act(() => root.flushWidgets(["PvTable_1"]));
    assert.equal(valueBox(0).value, "5", "the new value does not replace the typed text");
    page.leave();
    assert.equal(valueBox(0).value, "3");
    assert.deepEqual(writes, {});
    page.enter(valueBox(0), "5");
    assert.deepEqual(writes, { "x:a": "5" });
});

test("a new line is named at once, and a name that was not finished with the Enter key is forgotten", t => {
    const { page, column, nameBox, connected, lineMenu } = showTable(t, { channelNames: ["a", "b"] });
    page.click("Add channel");
    assert.deepEqual(column(1), ["", "a", "b"]);
    page.enter(nameBox(0), "new");
    assert.deepEqual(column(1), ["new", "a", "b"]);
    assert.ok(connected().includes("ca://new"));

    lineMenu(1, "Rename channel");
    page.type(nameBox(1), "x");
    page.leave();
    assert.deepEqual(column(1), ["new", "a", "b"]);
    assert.equal(nameBox(1), undefined);
    page.doubleClick("a");
    page.enter(nameBox(1), "c");
    assert.deepEqual(column(1), ["new", "c", "b"]);
    assert.deepEqual(connected(), ["ca://b", "ca://c", "ca://new"]);
});

test("the filter hides lines but a click still belongs to the line that is shown", t => {
    const { page, column, checkBoxes, table, lineMenu, windows } = showTable(t, { ...abc, channelNames: ["volt1", "temp", "volt2"] });
    page.type(page.inputOf("Filter:"), "2 TEMP");
    assert.deepEqual(column(1), ["temp", "volt2"]);
    page.click(checkBoxes()[1]);
    assert.deepEqual(table.getTdlCopy().channelSelects, [true, true, true]);
    lineMenu(1, "Probe");
    lineMenu(0, "Channel Graph");
    assert.deepEqual(windows(), [["Probe", ["volt2"]], ["ChannelGraph", ["temp"]]]);
    lineMenu(0, "Remove channel");
    assert.deepEqual(column(1), ["volt2"]);
    page.type(page.inputOf("Filter:"), "");
    assert.deepEqual(column(1), ["volt1", "volt2"]);
});

test("a new row above a filtered one stays visible until it is named", t => {
    const { page, column, lineMenu, nameBox } = showTable(t, { channelNames: ["A", "B"] });
    page.type(page.inputOf("Filter:"), "B");
    lineMenu(0, "Add new channel above");
    assert.deepEqual(column(1), ["", "B"]);
    page.enter(nameBox(0), "C");
    assert.deepEqual(column(1), ["B"]);
    page.type(page.inputOf("Filter:"), "");
    assert.deepEqual(column(1), ["A", "C", "B"]);
});

test("dotted macro keys and field macros use the same table macros for subscriptions and cells", t => {
    const { table, connected, column } = showTable(t, {
        macros: [["UNIT.PV", "MOTOR "], ["FIELD", "DESC"]], channelNames: ["$(UNIT.PV)"], fieldNames: ["value", "$(FIELD)", "EGU"],
    }, { externalMacros: [["FIELD", "EGU"]], values: { MOTOR: 27, "MOTOR.DESC": "motor", "MOTOR.EGU": "rpm" } });
    assert.deepEqual(connected(), ["ca://MOTOR", "ca://MOTOR.DESC", "ca://MOTOR.EGU"]);
    assert.deepEqual([column(4), column(5), column(6)], [["27"], ["motor"], ["rpm"]]);
    assert.deepEqual(table.getTdlCopy(false).fieldNames, ["value", "$(FIELD)", "EGU"]);
});

test("columns are added, named, moved and removed in the header", t => {
    const { page, headerMenu, fieldBox, column, table } = showTable(t, { channelNames: ["a"], fieldNames: ["value"] }, { values: { a: 1, "a.DESC": "pump" } });
    const fields = () => table.getTdlCopy().fieldNames;
    headerMenu(0, "Add new field to right");
    headerMenu(1, "Rename field");
    page.enter(fieldBox(), "x");
    headerMenu(1, "Rename field");
    page.type(fieldBox(), "y");
    page.leave();
    assert.deepEqual(fields(), ["value", "x"]);
    page.doubleClick("x");
    page.enter(fieldBox(), "DESC");
    assert.deepEqual([fields(), column(4), column(5)], [["value", "DESC"], ["1"], ["pump"]]);
    headerMenu(1, "Move to left");
    assert.deepEqual([column(4), column(5)], [["pump"], ["1"]]);
    headerMenu(0, "Add new field to left");
    headerMenu(1, "Remove field");
    assert.deepEqual(fields(), ["", "value"]);
});

test("the snapshot is shown, and it is restored for the checked lines", t => {
    const { page, column, checkBoxes, writes, values, root } = showTable(t, { channelNames: ["a", "b"], channelSelects: [true, true] }, { values: { a: 1, b: 2 } });
    page.click("Take value snapshot");
    values.a = values.b = 9;
    page.act(() => root.flushWidgets(["PvTable_1"]));
    assert.deepEqual([column(3), column(4)], [["1", "2"], ["9", "9"]]);
    page.click(checkBoxes()[0]);
    page.click("Restore value snapshot");
    assert.deepEqual(writes, { b: 2 });
});

test("the settings page replaces the PVs, fields and macros after OK", t => {
    const { page, table, connected } = showTable(t, { ...abc, macros: [["P", "x:"]], fieldNames: ["value"] });
    page.click("Settings");
    const [fields, channels] = page.all("textarea");
    assert.equal(channels.value, "a\nb\nc");
    page.type(fields, "value, DESC  units,");
    page.type(channels, "c $(P)d\nloc://n<number>(1, 2)");
    page.enter(page.all("input").find(input => input.value === "x:"), "y:");
    assert.deepEqual(table.getTdlCopy().channelNames, ["a", "b", "c"], "not before OK");
    page.click("OK");
    const { channelNames, channelValues, fieldNames, macros } = table.getTdlCopy();
    assert.deepEqual({ channelNames, channelValues, fieldNames, macros }, {
        channelNames: ["c", "$(P)d", "loc://n<number>(1, 2)"], channelValues: [3, undefined, undefined], fieldNames: ["value", "DESC", "units"], macros: [["P", "y:"]],
    });
    assert.deepEqual(connected().filter(name => name.startsWith("ca:")), ["ca://c", "ca://c.DESC", "ca://y:d", "ca://y:d.DESC"]);
    assert.ok(page.has("Take value snapshot"), "the table is shown again");
});

test("OK in the settings page changes nothing if nothing was typed", t => {
    const names = { channelNames: ['A.VAL{"dbnd": {"abs": 1}, "ts": {}}', "", "a b"], channelValues: [1, undefined, 3], channelSelects: [true, true, false] };
    const { page, table } = showTable(t, names);
    page.click("Settings");
    page.click("OK");
    const { channelNames, channelValues, channelSelects } = table.getTdlCopy();
    assert.deepEqual({ channelNames, channelValues, channelSelects }, names);
});

test("appending a PV in settings keeps values and check marks despite whitespace normalization", t => {
    const { page, table } = showTable(t, {
        channelNames: ["A ", "loc://one  = 1"], channelValues: [11, 22], channelSelects: [false, false],
    });
    page.click("Settings");
    const channels = page.all("textarea")[1];
    page.type(channels, channels.value + "\nC");
    page.click("OK");
    const { channelNames, channelValues, channelSelects } = table.getTdlCopy(false);
    assert.deepEqual(channelNames, ["A", "loc://one = 1", "C"]);
    assert.deepEqual(channelValues, [11, 22, undefined]);
    assert.deepEqual(channelSelects, [false, false, true]);
});

test("the data of all lines is copied under the names of the PVs", t => {
    const { page, channels } = showTable(t, { macros: [["P", "x:"]], channelNames: ["$(P)a", "b"] });
    channels.getSnapshot = name => name === "x:a" ? { value: NaN } : undefined;
    page.click("Copy all data");
    assert.deepEqual(page.copied.map(text => JSON.parse(text)), [{ "x:a": { value: null } }]);
});

test("A and A.VAL are one field: it is written once, with the value of the last checked line", async t => {
    for (const protocol of ["ca", "pva"]) {
        const names = ["A", "A.VAL", "B", "A"].map(name => `${protocol}://${name}`);
        const pvs = Object.fromEntries([...new Set(names)].map(name => [name, { value: 0 }]));
        const display = await openLiveDisplay(t, pvs, [widgetTdl("PvTable", "PvTable_1", { channelNames: names, channelValues: [1, 2, 3, 4], channelSelects: [true, true, true, true], fieldNames: ["value"] })]);
        await display.get("PvTable_1").restoreSnapshot();
        assert.deepEqual((await display.writes()).map(write => [write[0], write.at(-1)]), [[`${protocol}://B`, 3], [`${protocol}://A`, 4]]);
    }
});

test("a saved value waits in the editor until the macro in its PV name is known", async () => {
    const { table, root, setMode, writes } = openTable({ channelNames: ["$(P):SET"], channelValues: [12], channelSelects: [true] }, { mode: editing });
    assert.equal(savedFile(table).channelValueNames, undefined);
    root.getWidgetsManager().getCanvasWidget().getMacros().getArr().push(["P", "X"]);
    setMode(operating);
    table.restoreSnapshot();
    await new Promise(setImmediate);
    assert.deepEqual(writes, { "X:SET": 12 });
});

test("a name that the sidebar refuses changes nothing, also below an empty line", () => {
    const { table } = openTable({ channelNames: ["", "A", "B"], channelValues: [undefined, 11, 22], channelSelects: [true, false, true] }, { mode: editing });
    const { SidebarChannelNames } = require("../dist/rendererProcess/helperWidgets/SidebarComponents/SidebarChannelNames");
    table.createSidebar();
    const component = new SidebarChannelNames(table.getSidebar());
    component.updateWidget(undefined, ",A.VAL,B");
    const { channelNames, channelValues, channelSelects } = table.getTdlCopy(false);
    assert.deepEqual([channelNames, channelValues, channelSelects], [["", "A", "B"], [undefined, 11, 22], [true, false, true]]);
});
