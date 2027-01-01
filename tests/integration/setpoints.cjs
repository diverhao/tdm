// Run with Electron: slider and Spinner with the real mouse and keyboard. Each action writes the right value once, the
// block goes where the mouse is, and nothing goes on after the button was released, the mouse has left or the PV was lost.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron, delay } = require("../support/hidden-display.cjs");

const pv = "ca://A", readOnly = 1, readWrite = 3;

/** The middle of the block of the only slider, and of the ticks by the number beside them */
function findSlider() {
    const middle = element => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left + width / 2, top + height / 2];
    };
    const bar = document.querySelector(`div[tabindex="0"]`), scale = document.querySelector("svg").parentElement;
    const ticks = [...scale.querySelectorAll("path")].map(middle);
    const texts = [...scale.querySelectorAll("div")].filter(({ children }) => children.length === 0).map(({ textContent }) => textContent);
    return { block: middle(bar.lastElementChild), ticks: Object.fromEntries(texts.map((text, index) => [text, ticks[index]])) };
}

runWithElectron("setpoints", async () => {
    const d = await HiddenDisplay.open({ [pv]: { value: 50, units: "mm" }, "ca://HIDE": { value: 0 } });
    const writes = () => d.ioc.writes.splice(0).map(([, value]) => value);
    const canvas = { width: 1000, height: 700 };
    /** Show a display. Nothing can be written before TDM has the first value of the PV, which takes longer on a busy computer. */
    const load = async (...options) => {
        await d.load(...options);
        await d.until("the first value of the PV", () => d.ioc.countMonitors(pv) > 0);
        await d.settle(1);
    };
    /** Give the PV a value from outside. */
    const set = async value => {
        d.ioc.set(pv, { value });
        await d.settle();
        writes();
    };
    const openSlider = async (text, fields = {}) => {
        await load([widget("ScaledSlider", "ScaledSlider_1", { place: [100, 200, 300, 80], pvs: [pv], text, ...fields })], { canvas });
        await set(50);
        return d.run(findSlider);
    };
    const block = async () => (await d.run(findSlider)).block;

    // ------------------------- slider -------------------------

    for (const [appearance, minPvValue, maxPvValue] of [["traditional", 0, 100], ["contemporary", 100, 0]]) {
        const name = `${appearance} ${minPvValue}..${maxPvValue}`, up = minPvValue < maxPvValue ? 1 : -1;
        const settings = { appearance, minPvValue, maxPvValue, stepSize: 5 };
        const { block: [x, y], ticks } = await openSlider(settings);

        // Reloading under a stationary pointer should give the new slider keyboard focus.
        await d.move(x, y);
        await openSlider(settings);
        await d.move(x, y);
        await d.key("ArrowRight");
        await d.settle();
        assert.deepEqual(writes(), [50 + 5 * up], `${name}, keyboard after reload`);

        // a click beside the block and an arrow key move it one step in this direction
        for (const [what, direction, act] of [
            ["click on the right", 1, () => d.click(x + 70, y)], ["click on the left", -1, () => d.click(x - 70, y)],
            ["right arrow", 1, () => d.key("ArrowRight")], ["left arrow", -1, () => d.key("ArrowLeft")],
        ]) {
            await set(50);
            await d.move(x, y);
            await act();
            await d.settle();
            assert.deepEqual(writes(), [50 + 5 * up * direction], `${name}, ${what}`);
            assert.equal(Math.sign((await block())[0] - x), direction, `${name}, ${what}`);
        }
        // nothing else does
        await set(50);
        for (const act of [() => d.click(x, y), () => d.wheel(x, y, 100), () => d.key("ArrowUp"), () => d.click(x + 70, y, { button: "middle" }), () => d.click(x + 70, y, { button: "right" })]) {
            await act();
            await d.settle();
            assert.deepEqual(writes(), [], name);
        }
        await d.click(700, 600);

        // the block of a value outside is at the end, and it follows the mouse from there
        await set(maxPvValue + 50 * up);
        const isAt = value => d.until(`the block at ${value}`, async () => Math.abs((await block())[0] - ticks[value][0]) < 1.01);
        await isAt(maxPvValue);
        await d.drag([[ticks[maxPvValue][0], y], [ticks[60][0], y]]);
        await d.settle();
        const fromOutside = writes();
        assert.ok(Math.abs(fromOutside.at(-1) - 60) < 0.4, `${name}, from outside: ${fromOutside}`);
        await set(50);
        await d.until("the block at 50", async () => Math.abs((await block())[0] - x) < 0.6);

        // the block is dragged to the tick of a number, over another one and without staying at the height of the bar;
        // the position of the mouse is a whole number of pixels
        const seen = [];
        await d.drag([[x, y], [ticks[20][0], y + 100], [ticks[80][0], y - 100]], { beforeRelease: async () => seen.push(await block()) });
        await d.settle();
        assert.ok(Math.abs(seen[0][0] - ticks[80][0]) < 1.01, `${name}: the block is at ${seen[0]}, the mouse at ${ticks[80]}`);
        const written = writes();
        assert.ok(Math.abs(written.at(-1) - 80) < 0.4, `${name}: ${written}`);
        assert.equal(new Set(written).size, written.length, `${name}: ${written}`);
        assert.ok(Math.abs((await block())[0] - ticks[80][0]) < 1.01, name);
        // then it does not follow the mouse any more
        await d.move(ticks[20][0], y);
        await delay(300);
        assert.deepEqual(writes(), [], name);

        // far outside of the window, the limit is written once
        await set(60);
        await isAt(60);
        await d.drag([await block(), [1090, y], [3000, 3000]], { steps: 12, beforeRelease: () => delay(300) });
        const toLimit = writes();
        assert.equal(toLimit.at(-1), maxPvValue, `${name}: ${toLimit}`);
        assert.equal(new Set(toLimit).size, toLimit.length, `${name}: ${toLimit}`);

        // a step ends at the limit, and leads back from outside
        await set(maxPvValue - 2 * up);
        await d.move(x, y);
        for (const expected of [[maxPvValue], []]) {
            await d.key("ArrowRight");
            await d.settle();
            assert.deepEqual(writes(), expected, name);
        }
        await set(maxPvValue + 50 * up);
        await d.click(x, y);
        assert.deepEqual(writes(), [maxPvValue + 45 * up], name);
    }

    // a slider without space for the block to move
    await openSlider({}, { place: [100, 200, 24, 80] });
    await d.drag([[112, 270], [115, 270]]);
    await d.settle();
    assert.deepEqual(writes(), []);

    // zoomed, scrolled and rotated
    for (const [zoom, scroll, angle] of [[2, 0, 0], [0.5, 60, 90], [1, 60, 180]]) {
        d.page.setZoomFactor(zoom);
        await openSlider({}, { place: [100, 150, 200, 60], style: { transform: `rotate(${angle}deg)` } });
        await d.run(scroll => scrollTo(scroll, scroll), scroll);
        await d.settle();
        const { block: start, ticks } = await d.run(findSlider);
        await d.drag([start, ticks[100]]);
        await d.settle();
        assert.equal(writes().at(-1), 100, `zoom ${zoom}, scrolled ${scroll}, ${angle} degrees`);
        const end = await block(), along = angle % 180 === 0 ? 0 : 1;
        assert.ok(Math.abs(end[along] - ticks[100][along]) < 1.01, `zoom ${zoom}, ${angle} degrees: the block is at ${end}, the tick at ${ticks[100]}`);
    }
    d.page.setZoomFactor(1);

    // a held button repeats the step until the mouse leaves the bar, and it does not go on when a lost PV comes back
    const { block: [x, y] } = await openSlider({});
    const press = async (...point) => {
        await d.press(...point);
        await d.settle(1);
    };
    await d.move(x + 70, y);
    await press(x + 70, y);
    await d.until("the repeated steps", async () => {
        await d.settle(1);
        return d.ioc.writes.length >= 3;
    });
    await d.move(x + 70, y + 150, { button: "left", buttons: 1 });
    await d.settle();
    const steps = writes();
    assert.deepEqual(steps, steps.map((_, index) => 51 + index), "one step each time");
    await delay(400);
    assert.deepEqual(writes(), [], "no step after the mouse has left the bar");
    await d.release(x + 70, y + 150);
    /** Press, lose the PV until the first repeat, and get it back. */
    const loseWhilePressed = async (point, firstRepeat) => {
        await d.move(...point);
        await press(...point);
        d.ioc.disconnect(pv);
        await d.settle();
        writes();
        await delay(firstRepeat);
        d.ioc.reconnect(pv, { value: 20 });
        await d.settle();
        await delay(400);
        await d.release(...point);
        return writes();
    };
    assert.deepEqual(await loseWhilePressed([x + 70, y], 1100), []);

    // the PV is lost while the block is dragged: nothing is written then, and afterwards the block shows the PV
    await set(50);
    await d.drag([[x, y], [x + 30, y]], {
        beforeRelease: async () => {
            d.ioc.disconnect(pv);
            await d.settle();
            writes();
            await d.move(x + 60, y, { button: "left", buttons: 1 });
        },
    });
    d.ioc.reconnect(pv, { value: 50 });
    await d.until("the block at the value of the PV", async () => Math.abs((await block())[0] - x) < 0.6);
    assert.deepEqual(writes(), []);

    // a rule makes the slider invisible while the block is dragged: nothing is written from then on
    await openSlider({}, { rules: [{ id: "1", boolExpression: "[HIDE] == 1", propertyName: "Invisible in Operation", propertyValue: "true" }] });
    await d.drag([[x, y], [x + 30, y]], {
        beforeRelease: async () => {
            await d.until("the first value", () => writes().length > 0);
            d.ioc.set("ca://HIDE", { value: 1 });
            await d.settle();
            writes();
            await d.move(x + 60, y, { button: "left", buttons: 1 });
        },
    });
    await d.settle();
    assert.deepEqual(writes(), []);
    d.ioc.set("ca://HIDE", { value: 0 });

    // a rule disables an input box: it has no text of its own then, which would be written later, and shows the PV
    const disable = isDisabled => {
        d.ioc.set("ca://HIDE", { value: Number(isDisabled) });
        return d.settle();
    };
    const rules = [{ id: "1", boolExpression: "[HIDE] == 1", propertyName: "Disabled", propertyValue: "true" }];
    for (const type of ["TextEntry", "Spinner"]) {
        await load([widget(type, `${type}_1`, { place: [100, 200, 200, 40], pvs: [pv], text: { showUnit: false }, rules })], { canvas });
        const shown = async () => Number((await d.find("input"))[0].value);
        const enter = async () => {
            await d.key("Enter");
            await d.settle();
            return writes();
        };
        await disable(true);
        await d.click(150, 220);
        assert.equal(await d.cursor(150, 220), "not-allowed", type);
        await set(61);
        assert.equal(await shown(), 61, type);
        await disable(false);
        assert.equal(await d.cursor(150, 220), "text", type);
        assert.deepEqual(await enter(), [], type);
        await d.click(150, 220);
        await d.type("33");
        await disable(true);
        assert.equal(await shown(), 61, type);
        assert.deepEqual(await enter(), [], type);
        await disable(false);
        await d.click(150, 220);
        await d.type("34");
        assert.deepEqual(await enter(), [34], type);
    }
    // a held key does not go on by itself when the Spinner is enabled again
    const holdKey = async autoRepeat => {
        await d.devtools("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38, autoRepeat });
        await d.settle();
        return writes();
    };
    await d.move(290, 210);
    assert.deepEqual([await holdKey(false), await holdKey(true)], [[35], [36]]);
    await disable(true);
    assert.deepEqual(await holdKey(true), []);
    await disable(false);
    assert.deepEqual([await holdKey(true), await holdKey(false)], [[], [37]]);
    // a key that is still held does not step another Spinner when the mouse goes there
    const spinner = (index, y, name) => widget("Spinner", `Spinner_${index}`, { place: [100, y, 200, 40], pvs: [name] });
    await load([spinner(1, 200, pv), spinner(2, 300, "ca://HIDE")], { canvas });
    await set(50);
    await d.move(290, 210);
    assert.deepEqual([await holdKey(false), await holdKey(true)], [[51], [52]]);
    await d.move(290, 310);
    assert.deepEqual([await holdKey(true), await holdKey(false)], [[], [1]]);
    await disable(false);
    await openSlider({});

    // without the permission to write
    d.ioc.setAccess(pv, readOnly);
    await d.settle();
    await d.move(700, 600);
    await d.click(x + 70, y);
    assert.equal(await d.cursor(x + 70, y), "not-allowed");
    await d.drag([[x, y], [x + 70, y]]);
    await d.key("ArrowRight");
    assert.deepEqual(writes(), []);
    assert.equal((await block())[0], x);
    d.ioc.setAccess(pv, readWrite);

    // ------------------------- settings -------------------------

    // the form with the value and the step size is above the widgets around it, and belongs to the running display
    for (const type of ["ScaledSlider", "Spinner"]) {
        const neighbor = index => widget("TextUpdate", `TextUpdate_${index}`, { place: [100 + 210 * index, 190, 200, 200], pvs: [pv], style: { backgroundColor: "rgba(255, 0, 0, 1)" } });
        await load([widget(type, `${type}_1`, { place: [100, 100, 200, 80], pvs: [pv] }), neighbor(0), neighbor(1)], { canvas });
        await set(50);
        const openForm = async () => {
            d.agent.sendFromMainProcess("widget-specific-action", { widgetKey: `${type}_1`, actionName: "open-settings" });
            await d.settle();
        };
        const fields = () => d.find(`input[type="number"][name]`);
        await openForm();
        const [value, stepSize] = await fields();
        assert.deepEqual([value.value, stepSize.value], ["50", "1"], type);
        await d.click(stepSize.x + 20, stepSize.y + 10);
        await d.key("Backspace", { times: 3 });
        await d.type("5");
        const ok = (await d.find("div")).findLast(({ text }) => text?.trim() === "OK");
        await d.click(ok.x + ok.width / 2, ok.y + ok.height / 2);
        assert.equal((await fields()).length, 0, type);
        assert.deepEqual(writes(), [], type);
        if (type === "ScaledSlider") {
            await d.move(...await block());
            await d.key("ArrowRight");
        } else {
            await d.click(280, 110);
        }
        await d.settle();
        assert.deepEqual(writes(), [55], type);
        await openForm();
        await d.edit();
        assert.equal((await fields()).filter(({ x }) => x < 700 && x > 100).length, 0, `${type}: the form is still open in editing mode`);
        await d.operate();
        assert.equal((await fields()).length, 0, type);
        assert.deepEqual(writes(), [], type);
    }

    // the form is upright and inside of the window, wherever the widget is and also if it is rotated
    for (const type of ["ScaledSlider", "Spinner"]) {
        for (const [place, angle] of [[[930, 730, 150, 40], 0], [[900, 20, 150, 60], 0], [[900, 20, 150, 60], 270], [[0, 700, 150, 60], 90], [[300, 300, 200, 60], 30]]) {
            await load([widget(type, `${type}_1`, { place, pvs: [pv], style: { transform: `rotate(${angle}deg)` } })], { canvas });
            d.agent.sendFromMainProcess("widget-specific-action", { widgetKey: `${type}_1`, actionName: "open-settings" });
            await d.settle();
            const what = `the form of ${type} at ${place}, ${angle} degrees`;
            const parts = [...await d.find(`input[type="number"][name]`), ...(await d.find("div")).filter(({ text }) => ["OK", "Cancel"].includes(text?.trim()))];
            assert.ok(parts.length >= 4, what);
            for (const { x, y, width, height } of parts) {
                assert.ok(width > height && x >= 0 && x + width <= 1100 && y >= 0 && y + height <= 800, `${what}: ${[x, y, width, height]}`);
            }
        }
    }

    // ------------------------- Spinner -------------------------

    await load([widget("Spinner", "Spinner_1", { place: [100, 100, 200, 40], pvs: [pv], text: { stepSize: 5 } })], { canvas });
    const upArrow = [280, 110], downArrow = [280, 130], field = [150, 120];
    const shown = async () => (await d.find("input"))[0].value;
    /** Start with 50, act, and compare what is written and what is shown then. */
    const spin = async (what, act, expected, text) => {
        await set(50);
        await d.move(700, 600);
        await act();
        await d.settle();
        assert.deepEqual(writes(), expected, what);
        assert.equal(await shown(), text, what);
    };
    const typeText = async (text, end) => {
        await d.click(...field);
        await d.type(text);
        await end();
    };
    await spin("up", () => d.click(...upArrow), [55], "55.00 mm");
    await spin("down", () => d.click(...downArrow), [45], "45.00 mm");
    await spin("right button", () => d.click(...upArrow, { button: "right" }), [], "50.00 mm");
    await d.click(700, 600);
    await spin("arrow keys", async () => {
        await d.move(...upArrow);
        await d.key("ArrowUp");
        await d.settle();
        await d.key("ArrowUp");
        await d.settle();
        await d.key("ArrowDown");
    }, [55, 60, 55], "55.00 mm");
    await spin("typed", () => typeText("12.5", () => d.key("Enter")), [12.5], "12.50 mm");
    await spin("typed and Escape", () => typeText("12.5", () => d.key("Escape")), [], "50.00 mm");
    await spin("typed and a click elsewhere", () => typeText("12.5", () => d.click(700, 600)), [], "50.00 mm");
    await spin("typed and up", () => typeText("12.5", () => d.click(...upArrow)), [55], "55.00 mm");
    await spin("wheel", () => d.wheel(...upArrow, 100), [], "50.00 mm");
    await spin("pressed on the upper arrow, moved to the lower one", async () => {
        await d.move(...upArrow);
        await d.press(...upArrow);
        await d.move(...downArrow, { button: "left", buttons: 1 });
        await delay(650);
        await d.release(...downArrow);
    }, [55], "55.00 mm");
    await set(50);
    assert.deepEqual(await loseWhilePressed(upArrow, 600), []);
    d.ioc.setAccess(pv, readOnly);
    await spin("read-only", async () => {
        await d.click(...upArrow);
        await d.key("ArrowUp");
        await typeText("7", () => d.key("Enter"));
    }, [], "50.00 mm");
    d.ioc.setAccess(pv, readWrite);

    // the log of the page tells about the PV that was lost during the first drag
    assert.deepEqual(d.problems.filter(problem => !problem.includes("The channel is not connected")), []);
    d.close();
});
