// What a control writes when the PV is not the same any more as on the screen, or when the text on the screen is not its
// whole value: the operator must get what he has seen and chosen, or nothing and a message.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { fire } = require("./support/renderer.cjs");
const { READ_ONLY, READ_WRITE } = require("../dist/common/Epics").Channel_ACCESS_RIGHTS;

/** A display with one control. What is written and shown afterwards is without the name of the PV. */
async function open(t, type, pvName, pv, fields = {}) {
    const display = await openLiveDisplay(t, pv === undefined ? {} : { [pvName]: pv }, [widgetTdl(type, type, {
        channelNames: [pvName], ...fields, style: { left: 10, top: 10, width: 124, height: 30, ...fields.style },
    })]);
    await display.settle();
    const { ioc, page, operator, settle, dialogs } = display;
    const block = () => display.find(type, "div", node => node.style.position === "absolute" && node.style.left !== "" && node.style.height === "100%" && node.style.boxSizing === "border-box");
    return {
        ...display, block,
        input: () => display.find(type, "input"),
        written: async () => (await display.writes()).map(write => write.at(-1)),
        messages: () => dialogs.splice(0).map(({ humanReadableMessages }) => humanReadableMessages[0].replace(`Failed to change ${pvName}: `, "")),
        answer: text => page.act(() => dialogs.splice(0)[0].buttons.find(button => button.text === text).handleClick()),
        async restart(newFields) {
            ioc.disconnect(pvName);
            await settle();
            ioc.reconnect(pvName, newFields);
            await settle();
            await settle();
        },
        /** Choose an item by its name on the page. */
        choose(name) {
            if (type === "ComboBox") operator.choose(display.find(type, "select"), name);
            else if (type === "RadioButton") operator.click(display.find(type, "input", node => node.id.includes(`-${name}-`)));
            else operator.click(display.find(type, "div", node => page.text(node) === name));
        },
        mouse: (event, clientX = 0, clientY = 0) => page.send(event === "mousedown" ? block() : page.all()[0], event, { buttons: event === "mouseup" ? 0 : 1, clientX, clientY }),
        left: () => block().style.left,
    };
}

const lists = ["ChoiceButton", "ComboBox", "RadioButton"];
const inputs = ["TextEntry", "Spinner"];

test("an item is not written after the PV has moved its states, although the page still shows the old ones", async t => {
    for (const type of lists) {
        for (const name of ["ca://A", "pva://A"]) {
            const display = await open(t, type, name, { type: "ENUM", labels: ["A", "Run", "Stop"] }, { text: { useChannelItems: true } });
            // the channel knows the new states before the page is drawn again
            const channel = display.channels.findChannel(name), { getEnumChoices } = channel;
            channel.getEnumChoices = () => ["A", "Stop", "Run"];
            display.choose("Run");
            assert.deepEqual([await display.written(), display.messages()], [[], ["this would now set it to Stop instead of Run."]], `${type} ${name}`);
            channel.getEnumChoices = getEnumChoices;
            await display.settle();
            display.choose("Run");
            assert.deepEqual([await display.written(), display.messages()], [[1], []], `${type} ${name}`);
        }
    }
});

test("an item does not replace an array", async t => {
    for (const type of lists) {
        for (const [name, pvType] of [["ca://A", "LONG"], ["pva://A", "DOUBLE_ARRAY"]]) {
            // only the menu can have texts as values
            const fields = { itemNames: ["Off", "On", "All"], itemValues: [0, 1, type === "ComboBox" ? "4, 5" : 2], text: { useChannelItems: false } };
            const display = await open(t, type, name, { type: pvType, value: [1, 2, 3], count: 10 }, fields);
            display.choose("On");
            assert.deepEqual([await display.written(), display.messages()], [[], ["it has 3 elements, this would replace all of them by one value."]], `${type} ${name}`);
            if (type === "ComboBox") {
                display.choose("All");
                assert.deepEqual([await display.written(), display.messages()], [[[4, 5]], []], name);
            }
        }
    }
});

test("Enter without an edit writes the value of the PV, not the text for it", async t => {
    const labels = ["Off", "Run", "Run"];
    for (const type of inputs) {
        for (const [name, pv, text, shown, value] of [
            // the first state with this name is another one
            ["ca://A", { type: "ENUM", labels, value: 2 }, {}, "Run", 2],
            ["pva://A", { type: "ENUM", labels, value: 2 }, {}, "Run", 2],
            // rounded
            ["ca://A", { type: "LONG", value: 12345 }, { format: "exponential" }, "1e+4", 12345],
            ["ca://A", { value: 12.75 }, { format: "hexadecimal" }, "0xc", 12.75],
            ["pva://A", { value: 1.23456, units: "mm" }, {}, "1.23 mm", 1.23456],
            // characters
            ["ca://A", { type: "CHAR", value: 53 }, { format: "string" }, "5", 53],
            ["ca://A", { type: "LONG", value: [54, 55], count: 5 }, { format: "string" }, "67", [54, 55]],
            ["ca://A", { type: "CHAR", value: [53, 0], count: 5 }, { format: "string" }, "5", [53, 0]],
            // the unit is not a part of the text
            ["pva://A", { type: "STRING", value: "Hello", units: "mm" }, {}, "Hello mm", "Hello"],
            ["pva://A", { type: "ENUM", labels: ["Off", "On"], value: 1, units: "mm" }, {}, "On mm", 1],
        ]) {
            const display = await open(t, type, name, pv, { text: { showUnit: true, ...text } });
            const label = `${type} ${name} ${shown}`;
            display.page.focus(display.input());
            assert.equal(display.input().value, shown);
            display.page.press("Enter");
            assert.deepEqual([await display.written(), display.messages()], [[value], []], label);
            // also if it was edited and is the same again
            display.page.focus(display.input());
            display.page.type(display.input(), "x");
            display.page.type(display.input(), shown);
            display.page.press("Enter");
            assert.deepEqual([await display.written(), display.messages()], [[value], []], label);
        }
        const arrays = await open(t, type, 'loc://A = ["Run, Stop"," x "]');
        arrays.page.focus(arrays.input());
        arrays.page.press("Enter");
        await arrays.settle();
        assert.deepEqual(arrays.channels.getWidgetValue("loc://A"), ["Run, Stop", " x "], type);
    }
});

test("the text does not change when the box gets the focus, although a new value is not drawn yet", async t => {
    // a text that changes then is not selected any more, and the first key would be added to it
    for (const type of inputs) {
        const display = await open(t, type, "ca://A", { value: 12.345 });
        display.ioc.set("ca://A", { value: 34 });
        display.server.flushNewChannelData();
        assert.equal(display.channels.getWidgetValue("ca://A"), 34);
        display.page.focus(display.input());
        assert.equal(display.input().value, "12.35", type);
        display.page.press("Enter");
        assert.deepEqual([await display.written(), display.input().value], [[12.345], "12.35"], type);
    }
});

test("an edited text is written as it was typed", async t => {
    for (const type of inputs) {
        const text = await open(t, type, "pva://A", { type: "STRING", value: "Hello", units: "mm" }, { text: { showUnit: true } });
        text.operator.enter(text.input(), "Hello 2 mm");
        text.operator.enter(text.input(), "3 mm mm");
        assert.deepEqual(await text.written(), ["Hello 2", "3 mm"], type);

        const array = await open(t, type, "ca://A", { type: "LONG", value: [54, 55], count: 5 }, { text: { format: "string" } });
        array.operator.enter(array.input(), "68");
        assert.deepEqual([await array.written(), array.messages()], [[], ["it has 2 elements, this would replace all of them by one value."]], type);
    }
});

test("a text that was typed for another PV is not written", async t => {
    for (const type of inputs) {
        for (const name of ["ca://A", "pva://A"]) {
            for (const typed of [undefined, "9"]) {
                const display = await open(t, type, name, { type: "LONG", value: 7, precision: 0 });
                display.page.focus(display.input());
                if (typed) display.page.type(display.input(), typed);
                await display.restart({ type: "ENUM", labels: ["Hold", "Run", "7", "9"], value: 0 });
                assert.equal(display.input().value, typed ?? "7");
                display.page.press("Enter");
                assert.deepEqual([await display.written(), display.messages()], [[], ["the PV has another type or other states now."]], `${type} ${name}`);
                // after a new edit it is meant
                display.operator.enter(display.input(), "7");
                assert.deepEqual([await display.written(), display.messages()], [[2], []], `${type} ${name}`);

                display.page.focus(display.input());
                display.page.type(display.input(), "Run");
                await display.restart({ value: 3 });
                display.page.press("Enter");
                assert.deepEqual([await display.written(), display.messages()], [[1], []], "the same PV is back");
            }
        }
    }
});

test("the confirmed state is written, also if it was typed as a number or its name is a number", async t => {
    for (const name of ["ca://A", "pva://A"]) {
        const display = await open(t, "TextEntry", name, { type: "ENUM", labels: ["Off", "Stop", "1"] }, { text: { confirmOnWrite: true } });
        const enter = async text => {
            display.operator.enter(display.input(), text);
            await display.settle();
            assert.equal(display.dialogs[0].humanReadableMessages[0], `You are about to change ${name} to ${text}`);
        };
        await enter("1");
        await display.restart({ labels: ["Off", "Stop", "Run"] });
        display.answer("Yes");
        assert.deepEqual([await display.written(), display.messages()], [[], ["this would now set it to Stop instead of 1."]], name);
        await enter("2");
        await display.restart({ labels: ["Off", "Run", "Stop"] });
        display.answer("Yes");
        assert.deepEqual([await display.written(), display.messages()], [[], ["this would now set it to Stop instead of Run."]], name);
        await enter("2");
        display.answer("Yes");
        assert.deepEqual([await display.written(), display.messages()], [[2], []], name);
    }
});

test("nothing can be typed while the PV is away, and a text that was typed before is not lost silently", async t => {
    for (const type of inputs) {
        for (const name of ["ca://A", "pva://A"]) {
            const display = await open(t, type, name, { value: 5 });
            display.page.focus(display.input());
            display.page.type(display.input(), "6");
            display.ioc.disconnect(name);
            await display.settle();
            display.page.type(display.input(), "7");
            assert.equal(display.input().value, "6", `${type} ${name}`);
            display.page.press("Enter");
            assert.deepEqual([await display.written(), display.messages()], [[], ["the PV is not connected."]], `${type} ${name}`);
            // the name of the PV was not typed
            display.page.focus(display.input());
            display.page.press("Enter");
            assert.deepEqual([await display.written(), display.messages()], [[], []], `${type} ${name}`);
        }
    }
});

test("a write that the PV does not take is told once", async t => {
    const refused = "the PV did not accept the value or did not answer.";
    const steps = { Spinner: display => display.get("Spinner").changeChannelValue("positive"), ScaledSlider: display => display.get("ScaledSlider").changeChannelValue("positive") };
    for (const name of ["ca://A", "pva://A"]) {
        for (const [type, act] of Object.entries(steps)) {
            const display = await open(t, type, name, { type: "INT", value: 32767 }, { text: { maxPvValue: 100000 } });
            act(display);
            assert.deepEqual([await display.written(), display.messages()], [[], ["32768 is not in the range of the PV, -32768 to 32767."]], `${type} ${name}`);
            display.ioc.set(name, { value: 10 });
            await display.settle();
            display.ioc.refusesWrites = true;
            for (let i = 0; i < 3; i++) act(display);
            await display.settle();
            assert.deepEqual([await display.written(), display.messages()], [[], [refused]], `${type} ${name}`);
        }
        const entry = await open(t, "TextEntry", name, { value: 1 });
        entry.ioc.refusesWrites = true;
        entry.operator.enter(entry.input(), "3");
        assert.deepEqual([await entry.written(), entry.messages()], [[], [refused]], name);
    }
});

const pressKey = (display, type, isUp = true) => {
    const names = type === "Spinner" ? ["ArrowUp", "ArrowDown"] : ["ArrowRight", "ArrowLeft"];
    display.page.act(() => display.get(type).handleKeyDown({ key: names[isUp ? 0 : 1], repeat: false, preventDefault() {} }));
};

test("quick steps add up, a held arrow waits for the PV", async t => {
    for (const type of ["Spinner", "ScaledSlider"]) {
        for (const name of ["ca://A", "pva://A"]) {
            const display = await open(t, type, name, { value: 10 }, { style: { width: 124 } });
            t.mock.timers.enable({ apis: ["setTimeout"] });
            const wait = ms => { for (let i = 0; i < ms; i += 10) t.mock.timers.tick(10); };
            const stop = () => (display.get(type).stopRepeat ?? display.get(type)._holdRepeat.stop)();
            display.ioc.acceptsWrites = false;
            for (const isUp of [true, true, true, false]) {
                pressKey(display, type, isUp);
                stop();
            }
            assert.deepEqual(await display.written(), [11, 12, 13, 12], `${type} ${name}`);
            for (const value of [11, 12, 13, 12]) display.ioc.set(name, { value });
            await display.settle();

            const hold = () => type === "Spinner" ? display.get(type).handleMouseDownOnArrow({ button: 0, preventDefault() {} }, "positive") : pressKey(display, type);
            hold();
            wait(1600);
            assert.deepEqual(await display.written(), [13], `${type} ${name}`);
            display.ioc.set(name, { value: 13 });
            await display.settle();
            wait(300);
            assert.deepEqual(await display.written(), [14], `${type} ${name}`);
            // the same PV is back before the next step is due
            await display.restart({ value: 73 });
            wait(3000);
            assert.deepEqual(await display.written(), [], `${type} ${name}`);
            stop();

            // a record at its limit does not answer to a larger number, and quick steps must not go back to the last answer.
            // The last PV is outside of limits that it does not keep.
            for (const [value, steps, expected] of [[100, [true, false], [101, 99]], [98, [true, true, true, true, false], [99, 100, 101, 101, 99]], [150, [true, true, false], [151, 151, 149]]]) {
                if (type !== "Spinner") break;
                display.ioc.set(name, { value });
                await display.settle();
                for (const isUp of steps) pressKey(display, type, isUp);
                assert.deepEqual(await display.written(), expected, name);
            }
            t.mock.timers.reset();
        }
    }
});

test("a Spinner without a step writes nothing", async t => {
    const display = await open(t, "Spinner", "ca://A", { value: 10 }, { text: { stepSize: 0 } });
    pressKey(display, "Spinner");
    assert.deepEqual(await display.written(), []);
});

test("a drag ends when the slider cannot write, changes its size or loses the mouse", async t => {
    const display = await open(t, "ScaledSlider", "ca://A", { value: 40 }, { text: { appearance: "traditional" } });
    const slider = display.get("ScaledSlider");
    const set = async access => {
        display.ioc.setAccess("ca://A", access);
        await display.settle();
    };
    const changes = {
        "write access is lost and comes back": async () => {
            await set(READ_ONLY);
            display.mouse("mousemove", 50);
            await set(READ_WRITE);
        },
        "a rule changes the width": () => { slider.getAllStyle().width = 49; },
        "a rule changes the angle": () => { slider.getAllStyle().transform = "rotate(180deg)"; },
        "another window takes the focus": () => display.page.act(() => fire("blur")),
    };
    for (const [name, change] of Object.entries(changes)) {
        display.ioc.set("ca://A", { value: 40 });
        await display.settle();
        display.mouse("mousedown");
        display.mouse("mousemove", 15);
        assert.deepEqual(await display.written(), [55], name);
        await change();
        display.mouse("mousemove", 16);
        display.mouse("mouseup", 16);
        assert.deepEqual(await display.written(), [], name);
        slider.updateAllStyleAndText();
    }
});

test("the block of a slider starts at the present value of the PV", async t => {
    for (const name of ["ca://A", "pva://A"]) {
        const display = await open(t, "ScaledSlider", name, { value: 25 }, { text: { appearance: "traditional" } });
        display.mouse("mousedown");
        display.mouse("mouseup");
        display.ioc.set(name, { value: 90 });
        await display.settle();
        assert.equal(display.left(), "90px", "a click wrote nothing, so there is nothing to wait for");
        display.mouse("mousedown");
        display.mouse("mousemove", 1);
        display.mouse("mouseup", 1);
        assert.deepEqual(await display.written(), [91], name);

        // the PV has answered to the drag, and then somebody else has changed it
        display.mouse("mousedown");
        display.mouse("mousemove", -46);
        display.mouse("mouseup", -46);
        assert.deepEqual(await display.written(), [45], name);
        display.ioc.set(name, { value: 80 });
        await display.settle();
        display.mouse("mousedown");
        display.mouse("mousemove", 1);
        display.mouse("mouseup", 1);
        assert.deepEqual(await display.written(), [81], name);
    }
});

test("a rotated slider writes the same integers as one that is not rotated", async t => {
    for (const [angle, x, y] of [[0, 1, 0], [90, 0, 1], [180, -1, 0], [270, 0, -1], [-90, 0, -1]]) {
        const display = await open(t, "ScaledSlider", "ca://A", { type: "LONG", value: 10 }, {
            text: { appearance: "traditional" }, style: { transform: `rotate(${angle}deg)` },
        });
        display.mouse("mousedown");
        // across the slider
        display.mouse("mousemove", -y, x);
        assert.deepEqual(await display.written(), [], `${angle}`);
        display.mouse("mousemove", 10 * x, 10 * y);
        display.mouse("mouseup", 10 * x, 10 * y);
        assert.deepEqual(await display.written(), [20], `${angle}`);
    }
});

test("the message about a failed write does not say that nothing was written when the answer was lost", async t => {
    for (const name of ["ca://A", "pva://A"]) {
        const { channels } = await open(t, "TextEntry", name, { type: "DOUBLE", value: 1 });
        const channel = channels.findChannel(name);
        // the value is on its way when the connection ends
        const put = t.mock.method(channels, "put", async () => { channel.handleDisconnected(); return false; });
        assert.equal(await channels.write(name, 5), "the connection was lost before the answer came, the value may have been written");
        assert.equal(await channels.write(name, 5), "the PV is not connected");
        put.mock.restore();
    }
});
