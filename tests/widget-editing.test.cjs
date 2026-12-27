const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, operating, fire, listenerCount } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { ChannelNameHint } = require("../dist/rendererProcess/helperWidgets/ChannelNameHint/ChannelNameHint");

const textUpdate = (key = "TextUpdate_1", fields) => widgetTdl("TextUpdate", key, fields);
const leftOf = widget => widget.getStyle().left;

test("widgets made from one definition do not share anything that can be edited", () => {
    const tdl = textUpdate("TextUpdate_1", { channelNames: ["a"], groupNames: ["g"], rules: [] });
    const display = openDisplay([tdl]);
    const first = display.get("TextUpdate_1");
    const second = display.root.getWidgetsManager().getWidgetCreator().createBaseWidget({ ...tdl, widgetKey: "TextUpdate_2" }, false);
    for (const get of ["getStyle", "getText", "getChannelNamesLevel0", "getGroupNames", "getRulesTdl"]) {
        assert.notEqual(first[get](), second[get](), get);
        assert.deepEqual(first[get](), second[get](), get);
    }
    first.getStyle().left = 7;
    first.getChannelNamesLevel0()[0] = "b";
    assert.notEqual(leftOf(second), 7);
    assert.deepEqual([tdl.channelNames, tdl.style.left], [["a"], definitions.defaultTextUpdateTdl.style.left]);
    assert.notEqual(definitions.defaultTextUpdateTdl.style.left, 7);
});

test("a dragged widget follows the mouse, also in a zoomed window", () => {
    const display = openDisplay([textUpdate()], { mode: editing });
    const widget = display.get("TextUpdate_1");
    const start = leftOf(widget);
    // at a zoom of 200 % the movement is 40 pixels on the screen, but 20 pixels in the page
    widget._handleMouseDown({ button: 0, clientX: 100, clientY: 100, preventDefault() {} });
    fire("mousemove", { clientX: 110, clientY: 100, movementX: 20, movementY: 0 });
    fire("mousemove", { clientX: 120, clientY: 100, movementX: 20, movementY: 0 });
    fire("mouseup", { clientX: 120, clientY: 100 });
    assert.equal(leftOf(widget), start + 20);
    assert.equal(display.history.popTdl().TextUpdate_1.style.left, start);
    assert.deepEqual([listenerCount("mousemove"), listenerCount("mouseup")], [0, 0]);
});

test("a click on a resize handle changes nothing, dragging it is one undo step", () => {
    const display = openDisplay([textUpdate()], { mode: editing });
    const widget = display.get("TextUpdate_1");
    widget.simpleSelect(false);
    display.history.registerAction(true);
    const { width } = widget.getStyle();
    const press = () => widget._handleMouseDownOnResizer({ button: 0, clientX: 100, clientY: 100, preventDefault() {} }, "D");
    press();
    fire("mouseup", { clientX: 100, clientY: 100 });
    assert.equal(display.history.getModified(), false);
    press();
    fire("mousemove", { clientX: 130, clientY: 100 });
    fire("mouseup", { clientX: 130, clientY: 100 });
    assert.equal(display.history.getModified(), true);
    assert.equal(widget.getStyle().width, width + 30);
});

test("the middle button on a resize handle leaves the widget as it is, it moves the window", () => {
    const display = openDisplay([textUpdate()], { mode: editing });
    const widget = display.get("TextUpdate_1");
    widget.simpleSelect(false);
    display.history.registerAction(true);
    const { width } = widget.getStyle();
    widget._handleMouseDownOnResizer({ button: 1, clientX: 100, clientY: 100, preventDefault() {} }, "D");
    fire("mousemove", { clientX: 140, clientY: 100 });
    fire("mouseup", { clientX: 140, clientY: 100 });
    assert.equal(widget.getStyle().width, width);
    assert.equal(widget.isSelected(), true);
    assert.equal(display.history.getModified(), false);
    assert.equal(display.root.getWindowState().getState(), editing);
});

test("the sidebar of a widget is made when it is needed, and only in editing mode", () => {
    const display = openDisplay([textUpdate(), textUpdate("TextUpdate_2")]);
    const [first, second] = ["TextUpdate_1", "TextUpdate_2"].map(display.get);
    assert.equal(first.getSidebar(), undefined);
    display.setMode(editing);
    const sidebar = first.getSidebar();
    assert.ok(sidebar);
    assert.equal(first.getSidebar(), sidebar);
    assert.equal(second._sidebar, undefined);
    assert.equal(second.showSidebar(), false);
    display.root.getWidgetsManager().getWidgetsSidebar().setSidebarWidgetKey("TextUpdate_2", false);
    assert.equal(second.showSidebar(), true);
    assert.ok(second._sidebar);
});

test("the input of a double click stores the main text of the widget", () => {
    const widgets = [textUpdate(), widgetTdl("Media", "Media_1"), widgetTdl("Label", "Label_1"), textUpdate("TextUpdate_bad", { rules: 5 })];
    const display = openDisplay(widgets, { mode: editing });
    const inputs = [];
    /** Double click the widget, then type a text and press OK */
    const enter = (key, text) => {
        const widget = display.get(key);
        widget.setNumSelectedWidgetsOnMouseDown(1);
        widget.getSidebar().getSidebarLargeInput().createElement = (value, setValue, readableText, updater) => {
            inputs.push([key, readableText]);
            updater(text);
        };
        widget._handleMouseDoubleClick({});
        return widget;
    };
    assert.equal(enter("TextUpdate_1", "loc://b").getChannelNamesLevel0()[0], "loc://b");
    assert.equal(enter("Media_1", "movie.mp4").getText().fileName, "movie.mp4");
    assert.equal(enter("Label_1", "Hello").getText().text, "Hello");
    enter("TextUpdate_bad", "loc://b");
    assert.deepEqual(inputs, [["TextUpdate_1", "channel name"], ["Media_1", "file name"], ["Label_1", "label text"]],
        "an error box has no main text, although it has the key of the broken widget");
});

test("the input of a double click suggests channel names, but only for a channel name", async t => {
    const display = openDisplay([textUpdate()], { mode: editing });
    const input = display.get("TextUpdate_1").getSidebar().getSidebarLargeInput();
    const hint = new ChannelNameHint();
    Object.assign(display.root.getDisplayWindowClient(), { getChannelNameHint: () => hint, generateChannelLookupQuery: text => `http://lookup/${text}` });
    t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => ({ abc: {} }) }));
    const suggestions = async readableText => {
        input.readableText = readableText;
        const page = mount(t, input._Element, { hitEnterAsOK: true }, [{ getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 20 }) }]);
        page.type("ab");
        await new Promise(setImmediate);
        return page.render().find(({ type }) => type === hint._Element).props.channelNames;
    };
    assert.deepEqual(await suggestions("channel name"), ["abc"]);
    assert.deepEqual(await suggestions("Channel Name"), ["abc"]);
    assert.deepEqual(await suggestions("label text"), []);
});

test("the step size in the sidebar is the one that the widget uses", () => {
    for (const type of ["Spinner", "ThumbWheel", "ScaledSlider"]) {
        const display = openDisplay([widgetTdl(type, `${type}_1`, { text: { stepSize: 0.25 } })], { mode: editing });
        const field = display.get(`${type}_1`).getSidebar().getSidebarStepSize();
        assert.equal(field.getPropertyValue(), 0.25, type);
    }
});

test("sidebars and rules listen to the keyboard only while their input is open", t => {
    const before = listenerCount("keydown");
    const rules = [{ id: "1", boolExpression: "true", propertyName: "X", propertyValue: "1" }];
    const display = openDisplay([textUpdate("TextUpdate_1", { rules }), textUpdate("TextUpdate_2", { rules })], { mode: editing });
    const [first, second] = ["TextUpdate_1", "TextUpdate_2"].map(key => display.get(key).getSidebar().getSidebarLargeInput());
    assert.equal(listenerCount("keydown"), before);

    let shown = 0;
    t.mock.method(require("react-dom/client"), "createRoot", () => ({ render: () => shown++, unmount: () => shown-- }));
    const open = input => input.createElement("text", () => {}, "label text", () => {});
    const state = () => [shown, listenerCount("keydown") - before];
    open(first);
    assert.deepEqual(state(), [1, 1]);
    open(second);
    assert.deepEqual(state(), [1, 1], "the second input replaces the first one");
    fire("keydown", { key: "a" });
    assert.deepEqual(state(), [1, 1]);
    fire("keydown", { key: "Escape" });
    assert.deepEqual(state(), [0, 0]);
    fire("keydown", { key: "Escape" });
    assert.deepEqual(state(), [0, 0]);
});

test("a removed widget stops its timers and runs its cleanups once", t => {
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
    const calls = [];
    const display = openDisplay([widgetTdl("Probe", "Probe_1"), textUpdate()], { mode: operating });
    const before = listenerCount("resize");
    const widget = display.get("TextUpdate_1");
    widget.registerUtilityWindowResizeCallback(() => calls.push("resize"));
    assert.equal(listenerCount("resize"), before + 1);
    widget.addSchedule(setInterval(() => calls.push("interval"), 10));
    widget.addSchedule(setTimeout(() => calls.push("timeout"), 10));
    widget.addCleanup(() => { throw new Error("must not stop the others"); });
    widget.addCleanup(() => calls.push("cleanup"));
    display.root.getWidgetsManager().markForRedraw("TextUpdate_1");
    display.root.getWidgetsManager().getWidgetCreator().removeBaseWidget("TextUpdate_1", false);
    t.mock.timers.tick(50);
    assert.deepEqual(calls, ["cleanup"]);
    assert.equal(listenerCount("resize"), before);
    // a new value can arrive just before that, and each file of an Embedded Display brings new keys
    assert.equal(display.root.getWidgetsManager().getWidgetsToRedraw().has("TextUpdate_1"), false);

    // the next display replaces this one
    display.root.dispose();
    display.root.dispose();
    assert.deepEqual(calls, ["cleanup"]);
    assert.ok(listenerCount("resize") < before);
});
