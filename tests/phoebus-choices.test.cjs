// A Choice Button, Combo Box or Radio Button with its own list of items, also from a .bob file: it shows the names of the
// items, but only their values are compared with the PV and written.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { ChannelProtocol, Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");
const { removeFolder } = require("./support/remove-folder.cjs");

/** Open the converted widget with the PV "X" and click on its items. */
async function open(t, type, items, pv, fromPv = false, externalMacros = [], inputProblem = undefined) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-phoebus-choices-"));
    t.after(() => removeFolder(folder));
    const list = `<items_from_pv>${fromPv}</items_from_pv><items>${items.map(item => `<item>${item}</item>`).join("")}</items>`;
    writeFileSync(join(folder, "a.bob"), `<display version="2.0.0"><macros><OFF>Idle</OFF></macros><widget type="${type}" version="2.0.0"><pv_name>X</pv_name>${list}</widget></display>`);
    const { Canvas, ...widgets } = (await FileReader.readTdlFile(join(folder, "a.bob"))).tdl;
    return control(Object.values(widgets)[0], pv, { canvas: Canvas, externalMacros }, inputProblem);
}

function control(tdl, state, options, inputProblem) {
    const display = openDisplay([tdl], options);
    const writes = [], messages = [];
    Object.assign(display.root.getChannelsManager(), {
        findChannel: () => ({ protocol: ChannelProtocol.CA, isConnected: () => true, getValueForDisplay: () => state.value, getValueType: () => undefined }), getAccessRight: () => Channel_ACCESS_RIGHTS.READ_WRITE,
        getNumerOfStringsUsed: () => state.states?.length ?? 0, getEnumChoices: () => state.states ?? [], findInputProblem: () => inputProblem,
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

const types = ["choice", "combo", "radio"];

test("the name of an item is only a label, whatever the states of the PV are called", async t => {
    for (const type of types) {
        for (const states of [["Z", "O"], ["ONE", "ZERO"], ["ZERO", "ONE"], undefined]) {
            const { widget, state, click } = await open(t, type, ["ZERO", "ONE"], { value: 0, states });
            const what = `${type} ${states}`;
            assert.deepEqual([widget.calcItemTexts(), widget.calcItemValues()], [["ZERO", "ONE"], [0, 1]], what);
            assert.deepEqual([click("ZERO"), click("ONE")], [[[0], []], [[1], []]], what);
            assert.deepEqual([0, 1, 2].map(value => { state.value = value; return widget.calcItemIndex(); }), [0, 1, undefined], what);
        }
    }
});

test("a changed value is written and shown, a changed name changes nothing", async t => {
    for (const type of types) {
        const { widget, state, click } = await open(t, type, ["Stop", "Idle"], { value: 2, states: ["Idle", "Run", "Stop"] });
        widget.getItemValues().splice(0, 2, 2, 0);
        for (const name of ["Stop", "Halt", "Idle", ""]) {
            widget.getItemNames()[0] = name;
            state.value = 2;
            assert.deepEqual([widget.calcItemIndex(), click(name)], [0, [[2], []]], `${type} ${name}`);
        }
    }
});

test("a value that does not fit the PV is not written, and the user is told", async t => {
    for (const type of types) {
        const { click } = await open(t, type, ["Idle", "Run", "Halt"], { value: 0, states: ["Idle", "Run"] }, false, [], "the PV has no state \"2\"");
        assert.deepEqual(click("Halt"), [[], ['Failed to change X: the PV has no state "2".']], type);
    }
});

test("the labels can have macros", async t => {
    for (const type of ["choice", "radio"]) {
        const items = ["$(LAST)", "$(OFF)", "$(MISSING=Run)"];
        const { widget, click } = await open(t, type, items, { value: 1, states: ["A", "B", "C"] }, false, [["LAST", "Stop"]]);
        assert.deepEqual(widget.calcItemTexts(), ["Stop", "Idle", "Run"], type);
        assert.deepEqual([widget.calcItemIndex(), click("Stop"), click("Idle"), click("Run")], [1, [[0], []], [[1], []], [[2], []]], type);
        assert.deepEqual(widget.getTdlCopy().itemNames, items, type);
    }
});

test("a list from the PV has all of its states", async t => {
    for (const type of types) {
        const { widget, click } = await open(t, type, ["Stop", "Idle"], { value: 0, states: ["Idle", "Run", "Stop"] }, true);
        assert.deepEqual([widget.calcItemTexts(), click("Stop")], [["Idle", "Run", "Stop"], [[2], []]], type);
    }
});

test("a combo box with numbers has them as its values, a macro in a value can be a number", async t => {
    assert.deepEqual((await open(t, "combo", ["2.5", "5"], { value: 5 })).click("2.5"), [[2.5], []]);
    // one item with a text does not change the numbers of the others
    const { widget, click } = await open(t, "combo", ["0", "50", "n/a", "$(MORE)"], { value: 50 }, false, [["MORE", "75"]]);
    assert.deepEqual([widget.calcItemIndex(), click("50"), click("0"), click("75")], [1, [[50], []], [[0], []], [[75], []]]);
    // the value counts here, too, not the label
    widget.getItemNames().splice(0, 4, "none", "half", "?", "more");
    assert.deepEqual([click("half"), click("more")], [[[50], []], [[75], []]]);
    assert.deepEqual(widget.getTdlCopy().itemValues, [0, 50, "n/a", "$(MORE)"]);
});

test("a PV with a text is compared with the values, too", async t => {
    for (const type of types) {
        for (const fromPv of [true, false]) {
            const { widget, state, click } = await open(t, type, ["Idle", "Run"], { value: "1" }, fromPv);
            assert.deepEqual([widget.calcItemIndex(), click("Idle"), click("Run")], [1, [[0], []], [[1], []]], type);
            state.value = "Idle";
            assert.equal(widget.calcItemIndex(), undefined, type);
        }
    }
});

test("a widget of a TDL file writes the values of its own list", () => {
    for (const type of ["ChoiceButton", "ComboBox", "RadioButton"]) {
        const tdl = widgetTdl(type, `${type}_1`, { channelNames: ["X"], itemNames: ["Stop", "Halt"], itemValues: [0, 1], itemColors: [], text: { useChannelItems: false } });
        const { click } = control(tdl, { value: 0, states: ["Idle", "Run", "Stop"] });
        assert.deepEqual([click("Stop"), click("Halt")], [[[0], []], [[1], []]], type);
    }
});
