// The steps of a Scaled Slider: an arrow key or a click beside the block never moves the PV beyond the scale.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, listenerCount } = require("./support/renderer.cjs");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");

const key = name => ({ key: name, repeat: false, preventDefault() {} });
const [right, left] = [key("ArrowRight"), key("ArrowLeft")];
// the block is between 100 and 120, a click at 200 is to the right of it
const block = { current: { style: {}, offsetWidth: 20, getBoundingClientRect: () => ({ left: 100, top: 0, width: 20, height: 20 }) } };
const click = clientX => ({ button: 0, clientX, clientY: 10, preventDefault() {} });

/** A slider on the PV "a", which takes every write. The scale is 0 to 100. */
function openSlider(t, value, text, pvLimits = []) {
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { root, values, get } = openDisplay([widgetTdl("ScaledSlider", "ScaledSlider_1", { channelNames: ["a"], text })], { values: { a: value } });
    const channels = root.getChannelsManager(), writes = [];
    channels.findChannel = () => ({
        isConnected: () => true, getLowerDisplayLimit: () => pvLimits[0], getUpperDisplayLimit: () => pvLimits[1], getEnumChoices: () => [], parseInput: input => input,
    });
    channels.getAccessRight = () => Channel_ACCESS_RIGHTS.READ_WRITE;
    channels.put = async (name, written) => { writes.push(written); values[name] = written; return true; };
    const widget = get("ScaledSlider_1");
    /** What one press writes */
    const press = event => {
        widget.handleKeyDown(event);
        widget.stopRepeat();
        return writes.splice(0);
    };
    const wait = ms => {
        for (let passed = 0; passed < ms; passed += 10) t.mock.timers.tick(10);
    };
    return { widget, values, writes, press, wait };
}

test("a step ends at the limits of the scale", t => {
    for (const [value, text, onRight, onLeft] of [
        [50, {}, [51], [49]],
        [99.5, {}, [100], [98.5]], [0.5, {}, [1.5], [0]],
        [100, {}, [], [99]], [0, {}, [1], []],
        // a PV that is already outside can only come back
        [150, {}, [], [149]], [100.5, {}, [], [99.5]], [-150, {}, [-149], []],
        // one step can be longer than the way to the other end
        [150, { stepSize: 500 }, [], [0]], [-150, { stepSize: 500 }, [100], []], [50, { stepSize: 500 }, [100], [0]],
        // the limits may be reversed, then the smaller values are on the right, or equal, and a step size may be negative
        [99.5, { minPvValue: 100, maxPvValue: 0 }, [98.5], [100]], [0, { minPvValue: 100, maxPvValue: 0 }, [], [1]],
        [7, { minPvValue: 5, maxPvValue: 5 }, [], [6]], [5, { minPvValue: 5, maxPvValue: 5 }, [], []],
        [50, { stepSize: -1 }, [49], [51]], [100, { stepSize: -1 }, [99], []],
        // nothing to calculate a step from
        [50, { stepSize: 0 }, [], []], [NaN, {}, [], []], ["text", {}, [], []], [undefined, {}, [], []], [Infinity, {}, [], []],
    ]) {
        const name = `${value} ${JSON.stringify(text)}`;
        assert.deepEqual(openSlider(t, value, text).press(right), onRight, `${name} right`);
        assert.deepEqual(openSlider(t, value, text).press(left), onLeft, `${name} left`);
    }
});

test("the limits of the PV are used when the widget is told so", t => {
    const limits = [-5, 20];
    assert.deepEqual(openSlider(t, 19.5, { usePvLimits: true }, limits).press(right), [20]);
    assert.deepEqual(openSlider(t, -4.5, { usePvLimits: true }, limits).press(left), [-5]);
    assert.deepEqual(openSlider(t, 19.5, { usePvLimits: false }, limits).press(right), [20.5]);
    assert.deepEqual(openSlider(t, 99.5, { usePvLimits: true }, []).press(right), [100], "a PV without limits");
});

test("a held key or button stops at the limit and leaves nothing behind", t => {
    for (const [name, press] of [
        ["key", ({ widget }) => widget.handleKeyDown(right)], ["button", ({ widget }) => widget.handleMouseDown(click(200), block)],
    ]) {
        const slider = openSlider(t, 97.5);
        press(slider);
        slider.wait(10000);
        assert.deepEqual(slider.writes, [98.5, 99.5, 100], name);
        assert.equal(listenerCount("blur"), 0, name);
        // something else moves the PV while the key is still down
        slider.values.a = 10;
        slider.wait(5000);
        assert.equal(slider.writes.length, 3, name);
        // the next press works
        slider.widget.stopRepeat();
        press(slider);
        slider.widget.stopRepeat();
        assert.deepEqual(slider.writes.slice(3), [11], name);
    }
});
