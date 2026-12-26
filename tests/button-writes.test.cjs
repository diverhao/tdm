// What the control widgets write to their PVs: which PV, which bit, which value, and when they must not write.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, fire, listenerCount } = require("./support/renderer.cjs");
const { network } = require("./support/network.cjs");
const { createDisplay } = require("./support/display.cjs");
const { setBit } = require("../dist/common/bits");
const { ChannelProtocol, Channel_ACCESS_RIGHTS, Channel_DBR_TYPE } = require("../dist/common/Epics");

const { READ_ONLY, READ_WRITE } = Channel_ACCESS_RIGHTS;
const mouse = { preventDefault() {}, button: 0 };

/** A display with one control widget on the PV "X", whose state is changed by the test. */
function openControl(type, { text, ...fields } = {}, pv = {}) {
    const state = { value: 0, enums: [], accessRight: READ_WRITE, connected: true, type: Channel_DBR_TYPE.DBR_DOUBLE, ...pv };
    const display = openDisplay([widgetTdl(type, `${type}_1`, { channelNames: ["X"], text, ...fields })]);
    const channels = display.root.getChannelsManager();
    const channel = { protocol: ChannelProtocol.CA, isConnected: () => state.connected, getValueType: () => state.type };
    const writes = [], dialogs = [];
    Object.assign(channels, {
        findChannel: name => name === "X" ? channel : undefined,
        getAccessRight: () => state.accessRight,
        getNumerOfStringsUsed: () => state.enums.length,
        getEnumChoices: () => state.enums,
        // labels that are written as text
        findInputProblem: () => undefined,
        getWidgetValue: (name, raw) => !state.connected ? undefined : raw ? state.value : state.enums[state.value] ?? state.value,
        put: (name, value) => { assert.equal(name, "X"); writes.push(value); return Promise.resolve(true); },
    });
    const ipcManager = display.root.getDisplayWindowClient().getIpcManager();
    ipcManager.handleDialogShowMessageBox = ({ info }) => dialogs.push(info);
    ipcManager.handleDialogShowInputBox = ({ info }) => dialogs.push(info);
    const widget = display.get(`${type}_1`);
    const click = () => {
        if (type === "BooleanButton") { widget.handleMouseDownOnButton(mouse); fire("mouseup", mouse); } else widget.handleMouseClick(mouse);
        return writes.splice(0);
    };
    return { display, channels, widget, state, writes, dialogs, click };
}

const twoStateTypes = ["BooleanButton", "CheckBox", "SlideButton"];

test("one bit is changed and the word keeps its other bits, also when the word is signed", () => {
    for (let i = 0; i < 5000; i++) {
        const word = Math.floor((Math.random() - 0.5) * 2 ** 32), bit = i % 32;
        assert.equal(setBit(word, bit, 1, 32), word | (1 << bit));
        assert.equal(setBit(word, bit, 0, 32), word & ~(1 << bit));
        assert.equal(setBit(word >>> 0, bit, 1), (word | (1 << bit)) >>> 0);
    }
    assert.equal(setBit(5, 40, 1), 2 ** 40 + 5);
});

test("a two-state widget with a bit number writes only this bit", () => {
    const { DBR_LONG, DBR_INT, DBR_CHAR } = Channel_DBR_TYPE;
    for (const type of twoStateTypes) {
        for (const [bit, value, expected, dbrType] of [
            [0, 0, 1], [0, 1, 0],
            [0, 10, 11], [0, 11, 10], [3, 5, 13], [3, 13, 5], [3, 0, 8],
            [1, -1, -3, DBR_LONG], [31, 0, -(2 ** 31), DBR_LONG], [31, -1, 2 ** 31 - 1, DBR_LONG],
            [15, 0, -32768, DBR_INT], [7, 0, -128, DBR_CHAR], [7, -56, 72, DBR_CHAR], [0, -56, -55, DBR_CHAR], [31, 0, 2 ** 31],
        ]) {
            const control = openControl(type, { text: { bit } }, { value, ...dbrType !== undefined && { type: dbrType } });
            assert.deepEqual(control.click(), [expected], `${type} bit ${bit} of ${value}`);
            // when 1 means off, a click still changes the bit
            const inverted = openControl(type, { text: { bit }, itemValues: [1, 0] }, { value, ...dbrType !== undefined && { type: dbrType } });
            assert.deepEqual(inverted.click(), [expected], `${type}, 1 means off, bit ${bit} of ${value}`);
        }
    }
});

test("a two-state widget without a bit number writes its item values", () => {
    for (const type of twoStateTypes) {
        const control = openControl(type, { text: { bit: -1 }, itemValues: [2, 7] }, { value: 2 });
        assert.deepEqual(control.click(), [7], type);
        for (const value of [7, 5]) {
            control.state.value = value;
            assert.deepEqual(control.click(), [2], type);
        }
        // other item values than 0 and 1 cannot be a bit
        const whole = openControl(type, { text: { bit: 0 }, itemValues: [0, 5] }, { value: 0 });
        assert.deepEqual(whole.click(), [5], type);
        whole.state.value = 5;
        assert.deepEqual(whole.click(), [0], type);
    }
});

test("a control follows the choices of an enum PV and never selects a state that does not exist", () => {
    for (const type of twoStateTypes) {
        const control = openControl(type, { itemValues: [1, 5] }, { value: 0, enums: ["Closed", "Open"] });
        assert.deepEqual(control.click(), [1], type);
        control.state.value = 1;
        assert.deepEqual(control.click(), [0], type);
        Object.assign(control.state, { value: 2, enums: ["A", "B", "C"] });
        assert.deepEqual(control.click(), [], `${type}: 3 is not a state`);
    }
    // older files store labels as item values
    const labels = openControl("BooleanButton", { text: { bit: -1, useChannelItems: false }, itemValues: ["Off", "On"] }, { value: 1, enums: ["Off", "On"] });
    assert.deepEqual(labels.click(), ["Off"]);
    labels.state.value = 0;
    assert.deepEqual(labels.click(), ["On"]);
    Object.assign(labels.state, { value: "something else", enums: [] });
    assert.deepEqual(labels.click(), ["On"]);
});

test("a control does not write when it must not", () => {
    for (const type of twoStateTypes) {
        for (const state of [{ accessRight: READ_ONLY }, { connected: false }, { value: [1, 2, 3] }, { value: 2 ** 60 }, { value: "9007199254740995" }]) {
            const control = openControl(type, {}, state);
            assert.deepEqual(control.click(), [], `${type} ${JSON.stringify(state)}`);
            assert.ok(!control.widget.buttonPressed || typeof state.value !== "object");
        }
        const { display, widget, writes } = openControl(type);
        display.root.getWindowState().setState(editing);
        const down = widget.handleMouseDownOnButton ?? widget.handleMouseClick;
        down(mouse);
        fire("mouseup", mouse);
        display.root.getWindowState().setState(display.root.getInitialMode());
        down({ ...mouse, button: 2 });
        assert.deepEqual(writes, [], type);
    }
});

test("a push button writes its release value once, wherever and however the press ends", () => {
    const events = ["mouseup", "mousedown", "blur", "pagehide"], counts = events.map(listenerCount);
    const endings = {
        "mouse up anywhere in the window": () => fire("mouseup", mouse),
        "window loses the focus": () => fire("blur"),
        "another mouse button goes down": () => fire("mousedown", { ...mouse, button: 2 }),
        "page is left": () => fire("pagehide"),
        "window is closed": ({ channels }) => channels.finishLastWrites(),
        "change to editing": ({ channels }) => channels.destroyAllChannels(),
        "widget is removed": ({ display }) => display.root.getWidgetsManager().getWidgetCreator().removeBaseWidget("BooleanButton_1", false),
        "display is replaced": ({ display }) => display.root.dispose(),
        "write permission is lost": ({ state }) => { state.accessRight = READ_ONLY; fire("mouseup", mouse); },
    };
    for (const [name, end] of Object.entries(endings)) {
        for (const [mode, bit, pressed, released] of [["Push", -1, 1, 0], ["Push (inverted)", -1, 0, 1], ["Push", 2, 7, 3], ["Push (inverted)", 2, 3, 7]]) {
            const control = openControl("BooleanButton", { text: { mode, bit } }, { value: 3 });
            fire("mouseup", mouse);
            assert.deepEqual(control.writes, [], "no release without a press");
            control.widget.handleMouseDownOnButton(mouse);
            assert.deepEqual(control.writes, [pressed]);
            control.state.value = pressed;
            fire("mouseup", { ...mouse, button: 2 });
            assert.equal(control.writes.length, 1, "another mouse button");
            end(control);
            assert.deepEqual(control.writes, [pressed, released], `${mode}, bit ${bit}: ${name}`);
            fire("mouseup", mouse);
            fire("blur");
            control.channels.destroyAllChannels();
            assert.equal(control.writes.length, 2, `released twice: ${name}`);
        }
    }
    assert.deepEqual(events.map(listenerCount), counts);
});

test("a push button is released before the window tells that it can be closed", t => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const { IpcManagerOnDisplayWindow } = require("../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");
    const { display, widget, writes } = openControl("BooleanButton", { text: { mode: "Push" } });
    const client = display.root.getDisplayWindowClient();
    client.getPrompt = () => undefined;
    client.getActionHistory = () => ({ getModified: () => false });
    client.getDisplayWindowFile = () => ({ registerPendingEdits() {} });
    const ipcManager = new IpcManagerOnDisplayWindow(client, 4000);
    ipcManager.sendFromRendererProcess = (event, { select }) => writes.push(select);
    widget.handleMouseDownOnButton(mouse);
    ipcManager.handleWindowWillBeClosed({});
    fire("mouseup", mouse);
    assert.deepEqual(writes, [1, 0, "don't save"]);
});

test("a push button that asks for a confirmation writes nothing and tells why", () => {
    for (const mode of ["Push", "Push (inverted)"]) {
        const { widget, channels, writes, dialogs } = openControl("BooleanButton", { text: { mode, confirmOnWrite: true } });
        widget.handleMouseDownOnButton(mouse);
        fire("mouseup", mouse);
        channels.destroyAllChannels();
        assert.deepEqual(writes, [], mode);
        assert.deepEqual(dialogs.map(({ messageType, buttons }) => [messageType, buttons]), [["error", undefined]], mode);
        assert.match(dialogs[0].humanReadableMessages[0], /^Failed to change X: a push button cannot ask for a confirmation/);
    }
});

test("a last write that fails does not keep the channels of the display", () => {
    const { channels } = openControl("BooleanButton");
    const done = [];
    channels.setLastWrite("a", () => { throw new Error("test"); });
    channels.setLastWrite("b", () => done.push("b"));
    channels.destroyAllChannels();
    channels.destroyWidgetChannels("a");
    assert.deepEqual(done, ["b"]);
});

test("another bit that changes while a push button is held is kept", () => {
    const control = openControl("BooleanButton", { text: { mode: "Push", bit: 0 } }, { value: 4 });
    control.widget.handleMouseDownOnButton(mouse);
    control.state.value = 5 + 16;
    fire("mouseup", mouse);
    assert.deepEqual(control.writes, [5, 20]);
});

test("a confirmed write changes the bit in the value that the PV has then", () => {
    const { widget, state, writes, dialogs } = openControl("CheckBox", { text: { confirmOnWrite: true } }, { value: 4 });
    widget.handleMouseClick(mouse);
    assert.deepEqual(writes, []);
    const [{ humanReadableMessages, buttons: [yes, no] }] = dialogs;
    assert.equal(humanReadableMessages[0], "You are about to set bit 0 of X to 1");
    no.handleClick();
    assert.deepEqual(writes, []);
    state.value = 16;
    yes.handleClick();
    assert.deepEqual(writes, [17]);
});

test("a write with a password needs the right password", () => {
    const text = { confirmOnWrite: true, confirmOnWriteUsePassword: true, confirmOnWritePassword: "test" };
    const { widget, writes, dialogs } = openControl("SlideButton", { text });
    widget.handleMouseClick(mouse);
    const [{ buttons: [ok] }] = dialogs;
    ok.handleClick("wrong");
    assert.deepEqual(writes, []);
    assert.deepEqual(dialogs[1].humanReadableMessages, ["Wrong password."]);
    ok.handleClick("test");
    assert.deepEqual(writes, [1]);
});

test("the item widgets write the number of the chosen item, a removed item does not come back", () => {
    const select = (type, widget, index) => {
        if (type === "ChoiceButton") widget.handleMouseClick(mouse, index);
        else if (type === "ComboBox") widget.handleMouseClick({ ...mouse, target: { value: `${index}` } });
        else widget.handleMouseClick(index);
    };
    for (const type of ["ChoiceButton", "ComboBox", "RadioButton"]) {
        const own = openControl(type, { itemNames: ["Only"], itemValues: [5], itemColors: ["rgba(1,2,3,1)"] });
        assert.deepEqual([own.widget.getItemNames(), own.widget.getItemValues(), own.widget.getItemColors()], [["Only"], [5], ["rgba(1,2,3,1)"]]);
        for (const index of [0, 1]) select(type, own.widget, index);
        assert.deepEqual(own.writes, [5], type);

        const ofPv = openControl(type, { itemNames: ["Only"], itemValues: [5] }, { enums: ["1", "2", "5", "10"] });
        select(type, ofPv.widget, 1);
        select(type, ofPv.widget, 3);
        ofPv.state.accessRight = READ_ONLY;
        select(type, ofPv.widget, 2);
        assert.deepEqual(ofPv.writes, [1, 3], type);
    }
});

const writePvAction = fields => ({
    type: "WritePV", label: "Reset", channelName: "RESET", channelValue: "1",
    confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "", ...fields,
});

/** A display with one Action Button, the channels record what it wants to write. */
function openActionButton(actions, { problem } = {}) {
    const display = openDisplay([widgetTdl("ActionButton", "ActionButton_1", { actions })]);
    const writes = [], dialogs = [];
    display.root.getChannelsManager().writeOnce = async (...args) => { writes.push(args); return problem; };
    display.root.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox = ({ info }) => dialogs.push(info);
    return { display, widget: display.get("ActionButton_1"), writes, dialogs };
}

test("an action writes to the PV of its own display, inside an embedded display too", async () => {
    const { Macros } = require("../dist/common/Macros");
    const { display, widget, writes, dialogs } = openActionButton([
        writePvAction({ channelName: "$(P):reset", channelValue: "5" }), writePvAction({ confirmOnWrite: true }), writePvAction({ channelName: " " }),
    ]);
    widget.setMacros(new Macros([["P", "PS2"]]));
    widget.executeAction(0);
    assert.deepEqual(writes.splice(0), [["PS2:reset", "5", "ActionButton_1"]]);

    widget.executeAction(1);
    assert.deepEqual([writes.length, dialogs[0].humanReadableMessages[0]], [0, "You are about to change RESET to 1"]);
    dialogs[0].buttons[0].handleClick();
    assert.equal(writes.splice(0)[0][0], "RESET");

    widget.executeAction(2);
    widget.executeAction(7);
    assert.deepEqual(writes, []);

    // the display is edited or replaced before the user answers
    widget.executeAction(1);
    const [yes] = dialogs[1].buttons;
    display.root.getWindowState().setState(editing);
    yes.handleClick();
    display.root.getWindowState().setState(display.root.getInitialMode());
    openDisplay([]);
    yes.handleClick();
    assert.deepEqual(writes, []);
});

test("an action tells the operator that a PV cannot be written", async () => {
    const { widget, dialogs } = openActionButton([writePvAction()], { problem: "the PV is not connected" });
    widget.executeAction(0);
    await new Promise(setImmediate);
    assert.equal(dialogs.length, 1);
    assert.equal(dialogs[0].messageType, "error");
    assert.deepEqual(dialogs[0].humanReadableMessages, ["Failed to change RESET to 1: the PV is not connected."]);
});

test("a PV without a widget is connected for one write and released, a shared channel stays", async t => {
    const net = network();
    const { renderer, flush } = createDisplay(t, net, "1-1", { text: ["PV"] });
    renderer.connectAllChannels();
    await flush();
    assert.equal(await renderer.writeOnce("RESET", "1", "ActionButton_1"), undefined);
    assert.equal(await renderer.writeOnce("ca://PV", "7", "ActionButton_1"), undefined);
    assert.deepEqual(net.writes.map(({ key, value }) => [key, value]), [["ca://RESET", 1], ["ca://PV", 7]]);
    await flush();
    assert.deepEqual([...net.connections.keys()], ["ca://PV"]);
    assert.equal(renderer.getWidgetValue("PV"), 7);

    assert.equal(await renderer.writeOnce("PV.SEVR", "1", "ActionButton_1"), "the PV is read-only");
    assert.match(await renderer.writeOnce("PV", "abc", "ActionButton_1"), /did not accept/);
    net.profile.disablePut = "Yes";
    assert.equal(await renderer.writeOnce("RESET", "1", "ActionButton_1"), "the PV is read-only");
    assert.equal(net.writes.length, 2);
    net.context.createChannel = async () => undefined;
    assert.equal(await renderer.writeOnce("GONE", "1", "ActionButton_1", 0.01), "the PV is not connected");
});

test("a write that is requested just before the channel is released reaches the PV", async t => {
    const net = network();
    const { renderer, flush } = createDisplay(t, net, "1-1", { button: ["PV"] });
    renderer.connectAllChannels();
    await flush();
    // as the network library: nothing is sent on a channel that was destroyed
    const channel = net.connections.get("ca://PV"), put = channel.put;
    channel.put = async (...args) => net.connections.has("ca://PV") ? put(...args) : undefined;
    renderer.setLastWrite("button", () => { renderer.setLastWrite("button", undefined); void renderer.put("PV", 0); });
    renderer.destroyAllChannels();
    await flush();
    assert.deepEqual(net.writes.map(({ key, value }) => [key, value]), [["ca://PV", 0]]);
    assert.equal(net.connections.size, 0);
});

test("in web mode an action passes its macros and folder to the new display", () => {
    const { display, widget } = openActionButton([{
        type: "OpenDisplay", label: "", fileName: "$(D).tdl", externalMacros: [["D", "motor"]], useParentMacros: false, openInSameWindow: false,
    }]);
    const client = display.root.getDisplayWindowClient();
    const expected = { macros: [["D", "motor"]], currentTdlFolder: "/displays", editable: true };
    client.getTdlFolder = () => "/displays";
    widget.executeAction(0);
    const { data } = display.requests.find(({ event }) => event === "open-tdl-file");
    assert.deepEqual([data.tdlFileNames, data.macros, data.currentTdlFolder, data.editable], [["motor.tdl"], ...Object.values(expected)]);

    const opened = [];
    client.getMainProcessMode = () => "web";
    client.getDisplayWindowFile = () => ({ openServerTdlFileInWebMode: (...args) => opened.push(args) });
    widget.executeAction(0);
    assert.deepEqual(opened, [["motor.tdl", expected]]);
});

test("a relative file name belongs to the file that the widget comes from", () => {
    const { getCurrentTdlFolder } = require("../dist/rendererProcess/widgets/BaseWidget/currentTdlFolder");
    const display = openDisplay([widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_1"), widgetTdl("ActionButton", "ActionButton_1")]);
    display.root.getDisplayWindowClient().getTdlFolder = () => "/a";
    const button = display.get("ActionButton_1");
    assert.equal(getCurrentTdlFolder(button), "/a");
    button.setEmbeddedDisplayWidgetKey("EmbeddedDisplay_1");
    assert.equal(getCurrentTdlFolder(button), "/a", "the embedded file is not loaded yet");
    display.get("EmbeddedDisplay_1").getFullTdlFileName = () => "/a/sub/panel.tdl";
    assert.equal(getCurrentTdlFolder(button), "/a/sub");
});

test("only a button with several actions prepares a dropdown menu, and not after it is removed", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { display, widget } = openActionButton([writePvAction(), writePvAction()]);
    const activated = [];
    widget.setDropDownActivated = value => activated.push(value);
    t.mock.timers.tick(200);
    assert.deepEqual(activated, [true]);

    const single = openActionButton([writePvAction()]).widget;
    assert.equal(single._schedules.length, 0);
    const removed = openActionButton([writePvAction(), writePvAction()]).widget;
    removed.setDropDownActivated = () => assert.fail("the widget is gone");
    removed.dispose();
    t.mock.timers.tick(200);
    display.root.dispose();
});
