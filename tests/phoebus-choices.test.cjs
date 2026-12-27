// A Choice Button or Combo Box from a .bob file with its own list of items: it shows only these, and writes the state of
// the PV that has the same name.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { ChannelProtocol, Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");

/** Open the converted widget with the PV "X" and click on its items. */
async function open(t, type, items, pv, fromPv = false, externalMacros = []) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-phoebus-choices-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const list = `<items_from_pv>${fromPv}</items_from_pv><items>${items.map(item => `<item>${item}</item>`).join("")}</items>`;
    writeFileSync(join(folder, "a.bob"), `<display version="2.0.0"><macros><OFF>Idle</OFF></macros><widget type="${type}" version="2.0.0"><pv_name>X</pv_name>${list}</widget></display>`);
    const { Canvas, ...widgets } = (await FileReader.readTdlFile(join(folder, "a.bob"))).tdl;
    return control(Object.values(widgets)[0], pv, { canvas: Canvas, externalMacros });
}

function control(tdl, state, options) {
    const display = openDisplay([tdl], options);
    const writes = [], messages = [];
    Object.assign(display.root.getChannelsManager(), {
        findChannel: () => ({ protocol: ChannelProtocol.CA, isConnected: () => true, getValueForDisplay: () => state.value, getValueType: () => undefined }), getAccessRight: () => Channel_ACCESS_RIGHTS.READ_WRITE,
        getNumerOfStringsUsed: () => state.states?.length ?? 0, getEnumChoices: () => state.states ?? [], findInputProblem: () => undefined,
        getWidgetValue: (_name, raw) => raw ? state.value : state.states?.[state.value] ?? state.value,
        put: (_name, value) => { writes.push(value); return Promise.resolve(true); },
    });
    display.root.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox = ({ info }) => messages.push(...info.humanReadableMessages);
    const widget = display.get(tdl.widgetKey);
    const click = name => {
        const index = widget.calcItemTexts().indexOf(name);
        assert.notEqual(index, -1, `${name} is shown`);
        if (widget.getType() === "RadioButton") widget.handleMouseClick(index, name);
        else widget.handleMouseClick({ preventDefault() {}, button: 0, target: { value: `${index}` } }, ...(widget.getType() === "ComboBox" ? [widget.calcItemTexts()] : [index, name]));
        return [writes.splice(0), messages.splice(0)];
    };
    return { widget, state, click };
}

test("only the items of the file are shown, and each writes the state with its name", async t => {
    for (const type of ["choice", "combo"]) {
        const states = ["Idle", "Run", "Stop"];
        const { widget, state, click } = await open(t, type, ["Stop", "Idle"], { value: 2, states });
        assert.deepEqual(widget.calcItemTexts(), ["Stop", "Idle"], type);
        assert.deepEqual([click("Stop"), click("Idle")], [[[2], []], [[0], []]], type);
        // the item of the present state is marked, no item if the file does not have it
        const marked = [2, 0, 1].map(value => { state.value = value; return widget.calcItemIndex(); });
        assert.deepEqual(marked, [0, 1, undefined], type);
        // the server can come back with its states in another order
        state.states = ["Stop", "Run", "Idle"];
        assert.deepEqual(click("Stop"), [[0], []], type);
    }
});

test("an item that the PV does not have writes nothing and says so", async t => {
    for (const type of ["choice", "combo"]) {
        const { click } = await open(t, type, ["Idle", "Halt"], { value: 0, states: ["Idle", "Run"] });
        assert.deepEqual(click("Halt"), [[], ['Failed to change X: it has no state "Halt".']], type);
        assert.deepEqual(click("Idle"), [[0], []], type);
    }
});

test("the items can have macros, and blanks at the end of a name do not matter", async t => {
    for (const type of ["choice", "combo"]) {
        const items = ["$(LAST)", "$(OFF)", "$(MISSING=Run)"];
        const { widget, state, click } = await open(t, type, items, { value: 1, states: ["Idle", "Run ", "Stop"] }, false, [["LAST", "Stop"]]);
        assert.deepEqual(widget.calcItemTexts(), ["Stop", "Idle", "Run"], type);
        assert.deepEqual([widget.calcItemIndex(), click("Stop"), click("Idle"), click("Run")], [2, [[2], []], [[0], []], [[1], []]], type);
        // also for a PV without states
        state.states = undefined;
        assert.deepEqual([widget.calcItemTexts(), click("Idle")], [["Stop", "Idle", "Run"], [[type === "combo" ? "Idle" : 1], []]], type);
        assert.deepEqual(widget.getTdlCopy().itemNames, items, type);
    }
});

test("a PV without states gets the index of an item, or from a combo box what it shows. A list from the PV has all of its states", async t => {
    for (const type of ["choice", "combo"]) {
        assert.deepEqual((await open(t, type, ["Stop", "Idle"], { value: 0 })).click("Idle"), [[type === "combo" ? "Idle" : 1], []], type);
        const { widget, click } = await open(t, type, ["Stop", "Idle"], { value: 0, states: ["Idle", "Run", "Stop"] }, true);
        assert.deepEqual([widget.calcItemTexts(), click("Stop")], [["Idle", "Run", "Stop"], [[2], []]], type);
    }
    assert.deepEqual((await open(t, "combo", ["2.5", "5"], { value: 5 })).click("2.5"), [[2.5], []]);
    // one item with a text does not change the numbers of the others, and one with a macro can be a number
    const { widget, click } = await open(t, "combo", ["0", "50", "n/a", "$(MORE)"], { value: 50 }, false, [["MORE", "75"]]);
    assert.deepEqual([widget.calcItemIndex(), click("50"), click("0"), click("75")], [1, [[50], []], [[0], []], [[75], []]]);
});

test("a PV with a text gets the text of an item, also one that looks like a number", async t => {
    for (const type of ["choice", "combo", "radio"]) {
        for (const fromPv of [true, false]) {
            const { widget, state, click } = await open(t, type, ["Idle", "007", "010", "$(OFF)x"], { value: "010" }, fromPv);
            assert.equal(widget.calcItemIndex(), 2, type);
            assert.deepEqual([click("Idle"), click("007"), click("010"), click("Idlex")], [[["Idle"], []], [["007"], []], [["010"], []], [["Idlex"], []]], type);
            state.value = "Other";
            assert.equal(widget.calcItemIndex(), undefined, type);
        }
    }
    // a number or an enum gets the index from a radio button
    for (const states of [undefined, ["Off", "On"]]) assert.deepEqual((await open(t, "radio", ["Stop", "Idle"], { value: 0, states })).click("Idle"), [[1], []]);
});

test("a widget of a TDL file writes the values of its own list", () => {
    for (const type of ["ChoiceButton", "ComboBox"]) {
        const tdl = widgetTdl(type, `${type}_1`, { channelNames: ["X"], itemNames: ["Stop", "Halt"], itemValues: [0, 1], itemColors: [], text: { useChannelItems: false } });
        const { click } = control(tdl, { value: 0, states: ["Idle", "Run", "Stop"] });
        assert.deepEqual([click("Stop"), click("Halt")], [[[0], []], [[1], []]], type);
    }
});
