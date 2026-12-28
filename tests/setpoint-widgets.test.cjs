// Widgets that write to a PV in steps or by dragging: nothing may be written that the operator did not ask for.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { openDisplay, widgetTdl, editing, fire, listenerCount } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");
const { StepSettings } = require("../dist/rendererProcess/helperWidgets/SharedElements/StepSettings");
const { ElementRectangleButton } = require("../dist/rendererProcess/helperWidgets/SharedElements/RectangleButton");

/** A display with one widget on the PV "a", which takes every write, and a clock that is moved by the test. */
function open(t, type, { value = 50, text, style, access = Channel_ACCESS_RIGHTS.READ_WRITE, mode } = {}) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    t.after(() => document.documentElement.scrollLeft = 0);
    const display = openDisplay([widgetTdl(type, `${type}_1`, { channelNames: ["a"], text, style })], { values: { a: value }, mode });
    const { root, values, get } = display;
    const channels = root.getChannelsManager();
    const pv = { access, accepts: true }, writes = [], dialogs = [];
    channels.findChannel = () => ({ isConnected: () => true, getLowerDisplayLimit() {}, getUpperDisplayLimit() {}, getEnumChoices: () => [], parseInput: input => input });
    channels.getAccessRight = () => pv.access;
    channels.getPrecision = () => pv.precision;
    channels.getUnit = () => pv.unit;
    channels.put = async (_, written) => {
        writes.push(written);
        if (pv.accepts) values.a = written;
        return pv.accepts;
    };
    const ipcManager = root.getDisplayWindowClient().getIpcManager();
    ipcManager.handleDialogShowMessageBox = ipcManager.handleDialogShowInputBox = ({ info }) => dialogs.push(info);
    // in small steps, because a timer that is set by another timer starts at the end of the tick
    const wait = ms => {
        for (let passed = 0; passed < ms; passed += 10) t.mock.timers.tick(10);
    };
    /** The writes since the last call */
    const newWrites = () => writes.splice(0);
    return { ...display, widget: get(`${type}_1`), pv, newWrites, dialogs, wait };
}

const mouse = (clientX, clientY = 10, more) => ({ button: 0, buttons: 1, clientX, clientY, preventDefault() {}, ...more });
const key = name => ({ key: name, repeat: false, preventDefault() {} });
/** Stand-in for the slider's block: position and size of its outline on the screen, and its own width */
const block = ({ left = 0, top = 0, width = 20, height = 20, offsetWidth = width } = {}) => ({
    current: { style: {}, offsetWidth, getBoundingClientRect: () => ({ left, top, width, height }) },
});
const sliderElement = { current: { style: {}, focus() {}, blur() {} } };

test("two arrow keys that overlap do not leave a repeat behind", t => {
    const { widget, newWrites, wait } = open(t, "ScaledSlider", { value: 0, text: { minPvValue: -100 } });
    widget.handleKeyDown(key("ArrowRight"));
    wait(80);
    widget.handleKeyDown(key("ArrowLeft"));
    wait(40);
    widget.handleKeyUp(key("ArrowRight"));
    wait(40);
    widget.handleKeyUp(key("ArrowLeft"));
    wait(5000);
    assert.deepEqual(newWrites(), [1, 0]);

    // the second key takes over, and goes on when the first one is released
    widget.handleKeyDown(key("ArrowRight"));
    wait(1100);
    widget.handleKeyDown(key("ArrowLeft"));
    widget.handleKeyUp(key("ArrowRight"));
    wait(1300);
    widget.handleKeyUp(key("ArrowLeft"));
    wait(5000);
    assert.deepEqual(newWrites(), [1, 2, 1, 0, -1]);
    assert.equal(listenerCount("blur"), 0);
});

for (const [type, input, press] of [
    ["ScaledSlider", "key", widget => widget.handleKeyDown(key("ArrowRight"))],
    ["ScaledSlider", "button", widget => widget.handleMouseDown(mouse(100), block())],
    ["Spinner", "button", widget => widget.handleMouseDownOnArrow(mouse(0), "positive")],
]) {
    const stop = widget => type === "Spinner" ? widget._holdRepeat.stop() : widget.stopRepeat();

    test(`a held ${input} repeats the step of a ${type} only while it is held`, t => {
        const ends = {
            "it is released": ({ widget }) => stop(widget),
            "the window loses the focus": () => fire("blur"),
            "editing begins": ({ setMode }) => setMode(editing),
            "a tab hides it": ({ widget }) => widget.hide(false),
            "write access is lost": ({ pv }) => pv.access = Channel_ACCESS_RIGHTS.READ_ONLY,
            "another display is loaded": ({ widget }) => openDisplay([widgetTdl(type, widget.getWidgetKey(), { channelNames: ["a"] })]),
        };
        for (const [name, end] of Object.entries(ends)) {
            const display = open(t, type, { value: 0 });
            press(display.widget);
            assert.deepEqual(display.newWrites(), [1], name);
            display.wait(1300);
            assert.ok(display.newWrites().length >= 2, name);
            end(display);
            display.wait(5000);
            assert.deepEqual(display.newWrites(), [], name);
            assert.equal(listenerCount("blur"), 0, name);
            t.mock.timers.reset();
        }
    });
}

test("the repeat ends when the step itself removes the widget", t => {
    const { widget, root, newWrites, wait } = open(t, "ScaledSlider", { value: 0 });
    const put = root.getChannelsManager().put;
    root.getChannelsManager().put = (...args) => { widget.stopRepeat(); return put(...args); };
    widget.handleKeyDown(key("ArrowRight"));
    wait(5000);
    assert.deepEqual(newWrites(), [1]);
});

test("a held button or a drag ends when the element disappears while the mouse is down", t => {
    for (const [type, element, press] of [
        ["ScaledSlider", "_ElementSliderTraditional", widget => widget.handleMouseDown(mouse(100), block())],
        ["ScaledSlider", "_ElementSliderContemporary", widget => widget.handleKeyDown(key("ArrowRight"))],
        ["Spinner", "_ElementSpinner", widget => widget.handleMouseDownOnArrow(mouse(0), "positive")],
        ["ScaledSlider", "_ElementSliderTraditional", widget => {
            widget.handleMouseDownOnBlock(mouse(100, 10, { stopPropagation() {} }), block(), "red", 20, "grey");
            for (const x of [110, 120]) fire("mousemove", mouse(x));
        }],
    ]) {
        const { widget, newWrites, wait } = open(t, type, { value: 0 });
        const cleanups = [];
        mount(t, widget[element]);
        t.mock.method(React, "useEffect", run => cleanups.push(run()));
        widget[element]();
        press(widget);
        assert.equal(newWrites().length, 1, element);
        for (const cleanup of cleanups) cleanup?.();
        fire("mousemove", mouse(130));
        wait(5000);
        assert.deepEqual(newWrites(), [], element);
        assert.equal(listenerCount("blur") + listenerCount("mousemove") + listenerCount("mouseup"), 0, element);
        React.useEffect.mock.restore();
        t.mock.timers.reset();
    }
});

test("a click beside the block moves the value towards the mouse", t => {
    const { widget, values, newWrites } = open(t, "ScaledSlider");
    const click = (event, ref) => {
        values.a = 50;
        widget.handleMouseDown(event, ref);
        widget.stopRepeat();
        return newWrites();
    };
    for (const scrollLeft of [0, 300]) {
        document.documentElement.scrollLeft = scrollLeft;
        assert.deepEqual(click(mouse(100), block({ left: 200 })), [49]);
        assert.deepEqual(click(mouse(300), block({ left: 200 })), [51]);
    }
    // a vertical slider: the block is 16 wide along the slider and 40 across it
    widget.getStyle().transform = "rotate(90deg)";
    widget.updateAllStyleAndText();
    const vertical = block({ left: 0, top: 100, width: 40, height: 16, offsetWidth: 16 });
    assert.deepEqual(click(mouse(20, 120), vertical), [51]);
    assert.deepEqual(click(mouse(20, 95), vertical), [49]);
    assert.deepEqual(click(mouse(20, 110), vertical), []);
});

/** Press the mouse on the block of a slider whose scale is 200 pixels long */
function drag(t, options) {
    const display = open(t, "ScaledSlider", { ...options, style: { width: 220 } });
    const { widget } = display;
    const ref = block();
    let stopped = false;
    widget.placeBlock(ref, 20);
    widget.handleMouseDownOnBlock(mouse(100, 10, { stopPropagation: () => stopped = true }), ref, "red", 20, "grey");
    return { ...display, ref, stopped, left: () => ref.current.style.left, move: (x, more) => fire("mousemove", mouse(x, 10, more)) };
}

test("a dragged block writes the value under the mouse, limited to the scale", t => {
    const { move, newWrites, wait, left } = drag(t);
    move(100);
    assert.deepEqual(newWrites(), []);
    move(120);
    assert.deepEqual(newWrites(), [60]);
    assert.equal(left(), "120px");
    // not more than one write in 250 ms, but always the last one
    move(130);
    move(140);
    assert.deepEqual(newWrites(), []);
    wait(250);
    assert.deepEqual(newWrites(), [70]);
    move(150);
    assert.deepEqual(newWrites(), []);
    move(500);
    fire("mouseup");
    assert.deepEqual(newWrites(), [100]);
    assert.equal(listenerCount("mousemove") + listenerCount("mouseup"), 0);
    move(100);
    wait(5000);
    assert.deepEqual(newWrites(), []);
});

test("the limits of a slider may be reversed", t => {
    const { move, newWrites, left } = drag(t, { text: { minPvValue: 100, maxPvValue: 0 } });
    move(102);
    assert.deepEqual(newWrites(), [49]);
    assert.equal(left(), "102px");
});

test("a slider without a range writes nothing when it is dragged", t => {
    const { move, newWrites, left } = drag(t, { value: 7, text: { minPvValue: 5, maxPvValue: 5 } });
    move(150);
    fire("mouseup");
    assert.deepEqual(newWrites(), []);
    assert.equal(left(), "200px");
});

test("a short drag on a very large scale does not go to the end of it", t => {
    // the size of the second scale is too large for a number
    for (const [minPvValue, maxPvValue, written] of [[0, 1e307, [1e306]], [-1.7e308, 1.7e308, []]]) {
        const { move, newWrites } = drag(t, { value: 0, text: { minPvValue, maxPvValue } });
        move(120);
        assert.deepEqual(newWrites(), written);
        fire("mouseup");
        t.mock.timers.reset();
    }
});

test("the block stays under the mouse while the PV lags behind, and shows the PV afterwards", t => {
    const { widget, pv, values, move, wait, left, ref } = drag(t, { text: { appearance: "contemporary" } });
    pv.accepts = false;
    move(150);
    assert.equal(left(), "150px");
    values.a = 51;
    widget.placeBlock(ref, 20);
    assert.equal(left(), "150px");
    // the coloured part of the bar shows the PV all the time
    const bar = mount(t, widget._ElementSliderContemporary).render().map(({ props }) => props.style.width);
    assert.ok(bar.includes(widget.calcSliderBlockPosition(14, 51) + 7), `${bar}`);
    fire("mouseup");
    assert.equal(left(), "150px");
    wait(500);
    assert.equal(left(), "102px");
});

test("a drag ends when the release of the button was not seen, and when the slider disappears", t => {
    const { widget, move, newWrites, wait } = drag(t);
    move(120);
    move(140, { buttons: 0 });
    move(160, { buttons: 0 });
    wait(1000);
    assert.deepEqual(newWrites(), [60]);

    widget.handleMouseDownOnBlock(mouse(100, 10, { stopPropagation() {} }), block(), "red", 20, "grey");
    move(110);
    move(120);
    widget.stopDrag();
    move(130);
    wait(1000);
    assert.equal(newWrites().length, 1);
    assert.equal(listenerCount("mousemove") + listenerCount("mouseup"), 0);
});

test("the block cannot be dragged without write access, and in editing mode it does not keep the mouse for itself", t => {
    const readOnly = drag(t, { access: Channel_ACCESS_RIGHTS.READ_ONLY });
    readOnly.move(150);
    assert.deepEqual(readOnly.newWrites(), []);
    assert.equal(readOnly.left(), "100px");
    t.mock.timers.reset();

    const { stopped } = drag(t, { mode: editing });
    assert.equal(stopped, false);
});

/** Open the settings of the widget, edit some fields and press OK */
function changeSettings(t, widget, fields, whileOpen = () => {}) {
    const settings = mount(t, StepSettings, widget._ElementSettings().props);
    const field = name => settings.render().find(({ props }) => props.name === name).props;
    const shown = { value: field("value").text, stepSize: field("stepSize").text };
    whileOpen();
    for (const [name, text] of Object.entries(fields)) {
        field(name).setText(text);
        assert.equal(field(name).text, text);
    }
    settings.find(ElementRectangleButton, ({ children }) => children === "OK").handleClick({});
    return shown;
}

for (const type of ["ScaledSlider", "Spinner"]) {
    test(`the settings write only what was edited (${type})`, t => {
        const { widget, values, pv, newWrites, dialogs } = open(t, type, { value: 1.23456 });
        const stepSize = () => widget.getTdlCopy(false).text.stepSize;
        pv.precision = 2;
        const shown = changeSettings(t, widget, { stepSize: "0.5" }, () => values.a = 7);
        assert.deepEqual(shown, { value: "1.23456", stepSize: "1" });
        assert.deepEqual(newWrites(), []);
        assert.equal(stepSize(), 0.5);

        changeSettings(t, widget, { value: "-3.5" });
        assert.deepEqual(newWrites(), [-3.5]);
        assert.equal(stepSize(), 0.5);

        // an empty field is not a number, and the others would become another number
        for (const text of ["", "1e-999", "9007199254740993"]) {
            widget.showSettings = true;
            changeSettings(t, widget, { value: text, stepSize: text });
            assert.deepEqual(newWrites(), [], text);
            // the text can be corrected after the message
            const isRefused = text !== "";
            assert.deepEqual([dialogs.splice(0).length, widget.showSettings], [isRefused ? 1 : 0, isRefused], text);
        }
        assert.equal(stepSize(), 0.5);

        pv.access = Channel_ACCESS_RIGHTS.READ_ONLY;
        changeSettings(t, widget, { value: "4" });
        assert.deepEqual(newWrites(), []);

        // the typed value does not depend on the present one, which this PV does not tell
        pv.access = Channel_ACCESS_RIGHTS.WRITE_ONLY;
        changeSettings(t, widget, { value: "4" });
        assert.deepEqual(newWrites(), [4]);
    });
}

test("every write of a Spinner waits for the confirmation", t => {
    const { widget, dialogs, newWrites, wait } = open(t, "Spinner", { value: 5, text: { confirmOnWrite: true } });
    widget.handleMouseDownOnArrow(mouse(0), "positive");
    wait(5000);
    assert.equal(dialogs.length, 1);
    widget.handleKeyDown(key("ArrowUp"));
    widget.handleKeyDown({ ...key("ArrowUp"), repeat: true });
    assert.equal(dialogs.length, 2);
    changeSettings(t, widget, { value: "9" });
    assert.equal(dialogs.length, 3);
    assert.deepEqual(newWrites(), []);
    dialogs[0].buttons.find(({ text }) => text === "Yes").handleClick();
    assert.deepEqual(newWrites(), [6]);

    t.mock.timers.reset();
    const locked = open(t, "Spinner", { value: 5, text: { confirmOnWrite: true, confirmOnWriteUsePassword: true, confirmOnWritePassword: "x" } });
    locked.widget.handleKeyDown(key("ArrowDown"));
    locked.dialogs[0].buttons[0].handleClick("wrong");
    assert.deepEqual(locked.newWrites(), []);
    locked.dialogs[0].buttons[0].handleClick("x");
    assert.deepEqual(locked.newWrites(), [4]);
});

test("the arrows need a usable step size and value", t => {
    const { widget, values, newWrites } = open(t, "Spinner", { value: 5 });
    widget.getText().stepSize = NaN;
    widget.updateAllStyleAndText();
    widget.handleKeyDown(key("ArrowUp"));
    widget.getText().stepSize = 1;
    widget.updateAllStyleAndText();
    for (const value of [NaN, "text", undefined]) {
        values.a = value;
        widget.handleKeyDown(key("ArrowUp"));
    }
    assert.deepEqual(newWrites(), []);
    values.a = 5;
    widget.handleKeyDown(key("ArrowUp"));
    assert.deepEqual(newWrites(), [6]);
});

test("a Spinner shows the value like the other widgets, and adds only the unit to it", t => {
    const { widget, values, pv } = open(t, "Spinner", { value: 1.23456 });
    const shown = text => {
        Object.assign(widget.getText(), { format: "default", scale: -1 }, text);
        widget.updateAllStyleAndText();
        return mount(t, widget._ElementSpinner).find(widget._ValueInputForm).valueRaw;
    };
    pv.precision = 3;
    assert.equal(shown({ format: "decimal" }), "1.235");
    assert.equal(shown({ format: "exponential" }), "1.235e+0");
    assert.equal(shown({ scale: 4 }), "1.2346");
    pv.unit = "mm";
    assert.equal(shown({}), "1.235 mm");
    assert.equal(shown({ showUnit: false }), "1.235");
    values.a = "abc";
    assert.equal(shown({ showUnit: false }), "abc");
});
