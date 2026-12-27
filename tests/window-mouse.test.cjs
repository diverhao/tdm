const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, fire } = require("./support/renderer.cjs");
const { DisplayWindowEvent } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowEvent");

globalThis.focus = () => {};
globalThis.HTMLTextAreaElement ??= class {};

const style = { left: 0, top: 0, width: 100, height: 50 };
const text = (key, channelName) => widgetTdl("TextUpdate", key, { style, channelNames: [channelName] });
let shown, isUtilityWindow;

new DisplayWindowEvent({
    getMainProcessMode: () => "desktop", getIsUtilityWindow: () => isUtilityWindow, getPrompt: () => ({ getId: () => "element-prompt" }),
    showContextMenu: widgetKey => { shown = widgetKey; },
}).startToListenMouseEvents();

/** The PV name shown by the middle button and the widget of the menu of the right button at a place in the window. */
function click(t, widgets, isUtility = false, channels = {}) {
    isUtilityWindow = isUtility;
    shown = undefined;
    const { root } = openDisplay(widgets);
    if (Object.keys(channels).length > 0) root.getChannelsManager().findChannel = channelName => channels[channelName];
    let name;
    t.mock.method(root.getPeekComponents(), "createChannelNamePeekDiv", (left, top, channelName) => { name = channelName; });
    for (const button of [1, 2]) fire("mousedown", { button, clientX: 10, clientY: 10, target: null });
    return [name, shown];
}

test("the middle and right buttons find a PV whose name starts with a digit", t => {
    assert.deepEqual(click(t, [text("TextUpdate_1", "13IDA:m1.VAL")]), ["13IDA:m1.VAL", "TextUpdate_1"]);
    assert.deepEqual(click(t, [text("TextUpdate_1", "SR:I"), text("TextUpdate_2", "13")]), ["SR:I", "TextUpdate_1"], "a number is not a PV");
    const channel = { getWidgetKeys: () => new Set(), isConnected: () => true };
    assert.deepEqual(click(t, [text("TextUpdate_1", "SR:I"), text("TextUpdate_2", "13")], false, { "13": channel }), ["13", "TextUpdate_2"], "unless there is such a PV");
    assert.deepEqual(click(t, [text("TextUpdate_1", " ")]), [undefined, "Canvas"]);
});

test("the middle button shows the whole name of a PV with @ in it", t => {
    assert.deepEqual(click(t, [text("TextUpdate_1", "ca://PV@HOST")]), ["ca://PV@HOST", "TextUpdate_1"]);
});

test("the first widget of a utility window gets the menu, not the plot that it uses", t => {
    const [, menu] = click(t, [widgetTdl("Label", "Label_1", { style }), text("TextUpdate_1", "SR:I")], true);
    assert.equal(menu, "Label_1");
});
