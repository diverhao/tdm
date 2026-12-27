// A widget without a PV of its own must never write to a PV that it only uses in a rule.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, operating, fire } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");

globalThis.resizeTo ??= () => {};

const mouse = (clientX, more) => ({ button: 0, buttons: 1, clientX, clientY: 10, preventDefault() {}, stopPropagation() {}, ...more });
const key = name => ({ key: name, repeat: false, preventDefault() {} });
const block = { current: { style: {}, offsetWidth: 20, getBoundingClientRect: () => ({ left: 0, top: 0, width: 20, height: 20 }) } };

/** Type a text into the input box of a component and press the enter key */
const typeInto = (t, component, props) => {
    const field = mount(t, component, props);
    field.find("input").onFocus({ currentTarget: { select() {} }, target: { style: {} } });
    field.type("55");
    field.find("input").onKeyDown({ key: "Enter", currentTarget: { blur() {} } });
};
const press = mode => (_, widget) => {
    widget.getText().mode = mode;
    widget.updateAllStyleAndText();
    widget.handleMouseDownOnButton(mouse(0));
    fire("mouseup", mouse(0));
};
const step = (_, widget) => {
    widget.changeChannelValue("positive");
    widget.changeChannelValue("negative");
};

/** Everything that an operator can do with a widget to change its PV, by widget type */
const actions = {
    TextEntry: { "typed text": (t, widget) => typeInto(t, widget._ValueInputForm) },
    Spinner: {
        "typed text": (t, widget) => typeInto(t, widget._ValueInputForm, { valueRaw: "1" }),
        "arrow key": (_, widget) => widget.handleKeyDown(key("ArrowUp")),
        "arrow button": (_, widget) => { widget.handleMouseDownOnArrow(mouse(0), "positive"); widget._holdRepeat.stop(); },
        settings: (_, widget) => widget.applySettings({ value: 5 }),
        step,
    },
    ScaledSlider: {
        "arrow key": (_, widget) => { widget.handleKeyDown(key("ArrowRight")); widget.stopRepeat(); },
        "click beside the block": (_, widget) => { widget.handleMouseDown(mouse(100), block); widget.stopRepeat(); },
        drag: (_, widget) => {
            widget.handleMouseDownOnBlock(mouse(0), block, "red", 20, "grey");
            fire("mousemove", mouse(30));
            fire("mouseup", mouse(30));
            widget.stopDrag();
        },
        "value of a drag": (_, widget) => widget.putDragValue(5),
        settings: (_, widget) => widget.applySettings({ value: 5 }),
        step,
    },
    ChoiceButton: { click: (_, widget) => widget.handleMouseClick(mouse(0), 1, widget.calcItemTexts()[1]) },
    RadioButton: { click: (_, widget) => widget.handleMouseClick(1, widget.calcItemTexts()[1]) },
    ComboBox: { choice: (_, widget) => widget.handleMouseClick({ ...mouse(0), target: { value: "1" } }, widget.calcItemTexts()) },
    BooleanButton: { toggle: press("Toggle"), push: press("Push"), "inverted push": press("Push (inverted)") },
    CheckBox: { click: (_, widget) => widget.handleMouseClick(mouse(0)) },
    SlideButton: { click: (_, widget) => widget.handleMouseClick(mouse(0)) },
};

/** A display with one widget that uses the PV "b" in a rule. Both "a" and "b" can be written. */
function open(type, channelNames, text) {
    const rules = [
        { id: "1", boolExpression: "[b] > 0", propertyName: "X", propertyValue: "[b]" },
        { id: "2", boolExpression: "[b] > 100", propertyName: "Y", propertyValue: "0" },
    ];
    const { root, get, setMode } = openDisplay([widgetTdl(type, `${type}_1`, { channelNames, rules, text })], { values: { a: 0, b: 1 } });
    const channels = root.getChannelsManager(), writes = [], dialogs = [];
    channels.findChannel = name => ["a", "b"].includes(name) ? { isConnected: () => true, parseInput: input => input, getSeverity: () => 0, getLowerDisplayLimit() {}, getUpperDisplayLimit() {}, getEnumChoices: () => [] } : undefined;
    channels.getAccessRight = () => Channel_ACCESS_RIGHTS.READ_WRITE;
    channels.getUnit = channels.getPrecision = channels.getNumerOfStringsUsed = () => undefined;
    channels.put = async (name, value) => { writes.push([name, value]); return true; };
    const ipcManager = root.getDisplayWindowClient().getIpcManager();
    ipcManager.handleDialogShowMessageBox = ipcManager.handleDialogShowInputBox = ({ info }) => dialogs.push(info);
    const widget = get(`${type}_1`);
    assert.ok(widget.getChannelNames().includes("b"), "the rule needs its PV");
    assert.equal(widget.getAllStyle().left, 1, "the rule works");
    return { widget, writes, dialogs, setMode };
}

test("without a PV of its own a widget writes nothing, with one it writes only to this PV", t => {
    for (const [type, ways] of Object.entries(actions)) {
        for (const [name, act] of Object.entries(ways)) {
            // the brackets of the last two contain no PV name
            for (const channelNames of [[], [""], ["[5] * 2"], ["[5]"]]) {
                for (const confirmOnWrite of [false, true]) {
                    const { widget, writes, dialogs } = open(type, channelNames, { confirmOnWrite });
                    act(t, widget);
                    assert.deepEqual([writes, dialogs], [[], []], `${type}, ${name}, ${JSON.stringify(channelNames)}`);
                }
            }
            const { widget, writes } = open(type, ["a"]);
            act(t, widget);
            assert.ok(writes.length > 0, `${type}, ${name}: the write arrives`);
            assert.ok(writes.every(([pvName]) => pvName === "a"), `${type}, ${name}: ${JSON.stringify(writes)}`);
        }
    }
});

test("a widget without a PV of its own shows that it cannot be changed", () => {
    for (const [channelNames, cursor] of [[[], "not-allowed"], [["a"], "pointer"]]) {
        for (const type of Object.keys(actions)) {
            const element = { current: { style: {} } };
            open(type, channelNames).widget.hanldeMouseEnterWriteWidget(mouse(0), element);
            assert.equal(element.current.style.cursor, cursor, type);
        }
    }
});

test("this holds for each widget that can have rules", () => {
    let count = 0;
    for (const type of Object.keys(definitions.type_widget_tdl_schema_registry)) {
        if (["Canvas", "GroupSelection2", "MouseSelectionRegion", "ErrorBox", "Talhk"].includes(type)) continue;
        const { get } = openDisplay([widgetTdl(type, `${type}_1`)], { mode: editing });
        if (get(`${type}_1`).getRules() === undefined) continue;
        count++;
        const { widget, writes, setMode } = open(type, []);
        const write = () => widget.putChannelValue(widget.getChannelNames()[0], 5);
        write();
        assert.equal(widget._getChannelAccessRight(), Channel_ACCESS_RIGHTS.NOT_AVAILABLE, type);
        // the names are the same after the display was edited
        setMode(editing);
        setMode(operating);
        write();
        assert.deepEqual(writes, [], type);
        widget.dispose();
    }
    assert.ok(count > 20, `${count}`);
});

test("this holds for the rows of a Repeater and in an Embedded Display, whose macros name the PV", async () => {
    const rules = [{ id: "1", boolExpression: "[b] > 0", propertyName: "X", propertyValue: "1" }];
    const checkBox = widgetTdl("CheckBox", "CheckBox_1", {
        style: { left: 10, top: 10, width: 10, height: 10 }, channelNames: ["$(PV)"], rules, text: { bit: -1 },
    });
    // only the first one names a PV
    const allMacros = [[["PV", "a"]], [["PV", ""]], [["OTHER", "a"]]];
    const repeater = widgetTdl("Repeater", "Repeater_1", {
        style: { left: 0, top: 0, width: 100, height: 100 }, widgetKeys: ["CheckBox_1"], widgetsMacros: allMacros,
    });
    const embeddedDisplays = allMacros.map((macros, index) => widgetTdl("EmbeddedDisplay", `EmbeddedDisplay_${index}`, {
        displays: [{ name: "", tdlFileName: "file.tdl", macros, isWebpage: false }],
    }));
    for (const widgets of [[repeater, checkBox], embeddedDisplays]) {
        const display = openDisplay(structuredClone(widgets), { mode: editing, values: { a: 0, b: 1 } });
        const { root, requests } = display, manager = root.getWidgetsManager();
        Object.assign(root.getDisplayWindowClient(), { getTdlFileName: () => "/a/window.tdl", getTdlFolder: () => "/a" });
        const channels = root.getChannelsManager(), writes = [];
        channels.connectAllChannels = () => {};
        channels.findChannel = name => ["a", "b"].includes(name) ? { isConnected: () => true, parseInput: input => input, getEnumChoices: () => [] } : undefined;
        channels.getAccessRight = () => Channel_ACCESS_RIGHTS.READ_WRITE;
        channels.getNumerOfStringsUsed = () => undefined;
        channels.put = async (name, value) => { writes.push([name, value]); return true; };
        await root.getWindowModeController().setMode(operating, false, true);
        for (const { event, data } of requests.splice(0)) {
            if (event !== "read-embedded-display-tdl") continue;
            const { currentTdlFolder, ...reply } = data;
            const tdl = { Canvas: structuredClone(definitions.defaultCanvasTdl), CheckBox_1: structuredClone(checkBox) };
            manager.getWidget(data.widgetKey).loadDisplayFromTdl({ ...reply, tdl, fullTdlFileName: "/a/file.tdl" });
        }
        const checkBoxes = [...manager.getBaseWidgets().values()].filter(widget => widget?.getType() === "CheckBox");
        assert.equal(checkBoxes.length, 3);
        for (const widget of checkBoxes) {
            assert.ok(widget.getChannelNames().includes("b"));
            widget.updateAllStyleAndText();
            assert.equal(widget.calcCheckState(), false);
            widget.handleMouseClick(mouse(0));
        }
        assert.deepEqual(writes, [["a", 1]], widgets[0].type);
    }
});

test("an Action Button writes only to the PV of its action", () => {
    const action = { type: "WritePV", label: "", channelValue: "1", confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" };
    const rules = [{ id: "1", boolExpression: "[b] > 0", propertyName: "X", propertyValue: "1" }];
    const actionsTdl = ["", "RESET"].map(channelName => ({ ...action, channelName }));
    const { root, get } = openDisplay([widgetTdl("ActionButton", "ActionButton_1", { rules, actions: actionsTdl })], { values: { b: 1 } });
    const writes = [];
    root.getChannelsManager().writeOnce = async name => { writes.push(name); };
    [0, 1].forEach(index => get("ActionButton_1").executeAction(index));
    assert.deepEqual(writes, ["RESET"]);
});
