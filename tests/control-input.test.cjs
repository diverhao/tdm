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
        /** The box for the value, a Probe and a table have others before it */
        input: () => page.all("input", display.element(type)).at({ PvTable: -1, Probe: 1 }[type] ?? 0),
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
/** All widgets with an input box for the value of a PV, and the fields that they need */
const boxes = { TextEntry: {}, Spinner: {}, Probe: {}, PvTable: { channelValues: [], channelSelects: [], fieldNames: [] } };
const isAnotherPv = "the PV has another type, unit or other states now.";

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
        // the last column is what the same text means if it is typed again, if that is not the value
        for (const [name, pv, text, shown, value, typed = value] of [
            // the first state with this name is another one
            ["ca://A", { type: "ENUM", labels, value: 2 }, {}, "Run", 2],
            ["pva://A", { type: "ENUM", labels, value: 2 }, {}, "Run", 2],
            // rounded
            ["ca://A", { type: "LONG", value: 12345 }, { format: "exponential" }, "1e+4", 12345, 10000],
            ["ca://A", { value: 12.75 }, { format: "hexadecimal" }, "0xc", 12.75, 12],
            ["pva://A", { value: 1.23456, units: "mm" }, {}, "1.23 mm", 1.23456, 1.23],
            ["ca://A", { value: [1.234, 5.678], count: 2 }, {}, "1.23, 5.68", [1.234, 5.678], [1.23, 5.68]],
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
            // a number that is typed is meant as it is, the name of a state is the one that was shown
            display.page.focus(display.input());
            display.page.type(display.input(), "x");
            display.page.type(display.input(), shown);
            display.page.press("Enter");
            assert.deepEqual([await display.written(), display.messages()], [[typed], []], label);
        }
        const arrays = await open(t, type, 'loc://A = ["Run, Stop"," x "]');
        arrays.page.focus(arrays.input());
        arrays.page.press("Enter");
        await arrays.settle();
        assert.deepEqual(arrays.channels.getWidgetValue("loc://A"), ["Run, Stop", " x "], type);
    }
    for (const type of ["PvTable", "Probe"]) {
        for (const name of ["ca://A", "pva://A"]) {
            const display = await open(t, type, name, { type: "ENUM", labels, value: 2 }, boxes[type]);
            display.page.focus(display.input());
            assert.equal(display.input().value, "Run");
            display.page.press("Enter");
            assert.deepEqual([await display.written(), display.messages()], [[2], []], `${type} ${name}`);
            // a name that is typed is the one of the first state
            for (const [typed, value] of [["Off", 0], ["Run", 1]]) {
                display.operator.enter(display.input(), typed);
                assert.deepEqual([await display.written(), display.messages()], [[value], []], `${type} ${name} ${typed}`);
            }
        }
    }
});

test("the question tells what is written, not the rounded text on the screen", async t => {
    for (const type of inputs) {
        for (const [pv, typed, asked, value] of [
            [{ value: 0.49 }, undefined, "0.49", 0.49], [{ value: 0.49 }, "0 mm", "0 mm", 0], [{ value: 0.49 }, "0", "0", 0], [{ value: 12.4 }, "13", "13", 13],
            [{ value: [1.23, 4.56], count: 2 }, undefined, "1.23,4.56", [1.23, 4.56]],
            [{ type: "ENUM", labels: ["Off", "Run"], value: 1 }, undefined, "Run", 1],
        ]) {
            const display = await open(t, type, "ca://A", { precision: 0, units: "mm", ...pv }, { text: { confirmOnWrite: true, showUnit: true } });
            display.page.focus(display.input());
            if (typed !== undefined) {
                display.page.type(display.input(), "");
                display.page.type(display.input(), typed);
            }
            display.page.press("Enter");
            assert.equal(display.dialogs[0].humanReadableMessages[0], `You are about to change ca://A to ${asked}`, type);
            display.answer("Yes");
            assert.deepEqual([await display.written(), display.messages()], [[value], []], `${type} ${asked}`);
        }
    }
    // a Spinner from a .bob file writes its limit, whatever format it has
    for (const format of ["default", "string"]) {
        const display = await open(t, "Spinner", "ca://A", { value: 5 }, { text: { phoebus: true, minPvValue: 0, maxPvValue: 100, usePvLimits: false, format, confirmOnWrite: true } });
        display.operator.enter(display.input(), "200");
        assert.equal(display.dialogs[0].humanReadableMessages[0], "You are about to change ca://A to 100", format);
        display.answer("Yes");
        assert.deepEqual(await display.written(), [100], format);
    }
});

test("an untouched box shows the PV while it cannot be written, and loses the focus", async t => {
    for (const type of Object.keys(boxes)) {
        for (const [what, lose, comeBack] of [
            ["without write access", ({ ioc }) => { ioc.setAccess("ca://A", READ_ONLY); ioc.set("ca://A", { value: 99 }); }, ({ ioc }) => ioc.setAccess("ca://A", READ_WRITE)],
            ["away", ({ ioc }) => ioc.disconnect("ca://A"), ({ ioc }) => ioc.reconnect("ca://A", { value: 99 })],
        ]) {
            for (const isFocusedFirst of [true, false]) {
                const label = `${type}, ${what}, ${isFocusedFirst ? "focus before" : "focus after"}`;
                const display = await open(t, type, "ca://A", { value: 8, precision: 0 }, boxes[type]);
                if (isFocusedFirst) display.page.focus(display.input());
                assert.equal(display.input().value, "8", label);
                lose(display);
                await display.settle();
                if (!isFocusedFirst) display.page.focus(display.input());
                assert.notEqual(display.input().value, "8", label);
                comeBack(display);
                await display.settle();
                await display.settle();
                assert.deepEqual([display.input().value, document.activeElement === display.input()], ["99", false], label);
                display.page.press("Enter");
                assert.deepEqual([await display.written(), display.messages()], [[], []], label);
                display.operator.enter(display.input(), "12");
                assert.deepEqual([await display.written(), display.messages()], [[12], []], label);
            }
        }
        // what was typed is not lost
        const display = await open(t, type, "ca://A", { value: 8, precision: 0 }, boxes[type]);
        display.page.type(display.input(), "12");
        display.ioc.setAccess("ca://A", READ_ONLY);
        display.ioc.set("ca://A", { value: 99 });
        await display.settle();
        assert.equal(display.input().value, "12", type);
        display.ioc.setAccess("ca://A", READ_WRITE);
        await display.settle();
        display.page.press("Enter");
        assert.deepEqual([await display.written(), display.messages()], [[12], []], type);
        display.page.focus(display.input());
        display.page.type(display.input(), "13");
        display.ioc.setAccess("ca://A", READ_ONLY);
        await display.settle();
        display.page.type(display.input(), "134");
        assert.equal(display.input().value, "134", type);
        display.page.press("Enter");
        const problem = type === "PvTable" ? "the PV did not accept the value or did not answer." : "the PV is read-only.";
        assert.deepEqual([await display.written(), display.messages()], [[], [problem]], type);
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

test("a clicked Spinner keeps its color and the color of its alarm, unless it has a highlight color", async t => {
    for (const [text, expected] of [[{}, "rgba(0,0,0,0)"], [{ highlightBackgroundColor: "rgba(1,2,3,1)" }, "rgba(1,2,3,1)"]]) {
        const display = await open(t, "Spinner", "ca://A", { value: 5 }, { text });
        display.page.focus(display.input());
        display.page.type(display.input(), "7");
        assert.equal(display.input().style.backgroundColor, expected);
        display.page.press("Escape");
        assert.equal(display.input().style.backgroundColor, "rgba(0,0,0,0)");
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
                // an untouched text was given up when the PV went away
                assert.equal(display.input().value, typed ?? "Hold");
                display.page.press("Enter");
                assert.deepEqual([await display.written(), display.messages()], [[], typed ? [isAnotherPv] : []], `${type} ${name}`);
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

test("a number is not written to a PV that came back with another type, size or unit, also not after the question", async t => {
    const array = { value: [23, 55, 5], count: 3 };
    for (const type of Object.keys(boxes)) {
        for (const [before, after, isWritten] of [
            [{}, { type: "LONG", value: 55 }, false], [{}, array, false], [array, { value: 5, count: 1 }, false], [{}, { units: "A" }, false],
            [{}, { value: 6 }, true], [{ ...array, value: [23, 55] }, { value: [1, 2, 3] }, true],
        ]) {
            // the others do not ask, and the last key can come after the restart
            for (const [isAsked, typed] of inputs.includes(type) ? [[false, "7.75"], [false, "7.7"], [true, "7.75"]] : [[false, "7.75"], [false, "7.7"]]) {
                const label = `${type}, ${JSON.stringify([before, after])}, typed before: ${typed}, asked: ${isAsked}`;
                const display = await open(t, type, "ca://A", { value: 5, units: "mA", ...before }, { ...boxes[type], text: { confirmOnWrite: isAsked } });
                display.page.focus(display.input());
                display.page.type(display.input(), typed);
                if (isAsked) display.page.press("Enter");
                await display.restart(after);
                if (typed !== "7.75") display.page.type(display.input(), "7.75");
                if (isAsked) display.answer("Yes");
                else display.page.press("Enter");
                assert.deepEqual([await display.written(), display.messages()], isWritten ? [[7.75], []] : [[], [isAnotherPv]], label);
            }
        }
    }
});

test("a text that was typed in a PV Table before the PV was connected for the first time is written", async t => {
    for (const name of ["ca://A", "pva://A"]) {
        for (const [pv, typed, value] of [[{ value: 5, units: "mm" }, "12", 12], [{ type: "ENUM", labels: ["Off", "Run"] }, "Run", 1]]) {
            const display = await open(t, "PvTable", name, { ...pv, online: false }, boxes.PvTable);
            display.page.type(display.input(), typed);
            display.ioc.reconnect(name);
            await display.settle();
            await display.settle();
            assert.equal(display.input().value, typed);
            display.page.press("Enter");
            assert.deepEqual([await display.written(), display.messages()], [[value], []], `${name} ${typed}`);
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
        assert.deepEqual([await display.written(), display.messages()], [[], [isAnotherPv]], name);
        await enter("2");
        await display.restart({ labels: ["Off", "Run", "Stop"] });
        display.answer("Yes");
        assert.deepEqual([await display.written(), display.messages()], [[], [isAnotherPv]], name);
        await enter("2");
        display.answer("Yes");
        assert.deepEqual([await display.written(), display.messages()], [[2], []], name);
    }
});

test("no text can be begun while the PV is away, and a text that was begun before is not lost silently", async t => {
    for (const type of [...inputs, "Probe"]) {
        for (const name of ["ca://A", "pva://A"]) {
            const display = await open(t, type, name, { value: 5 });
            display.page.focus(display.input());
            display.page.type(display.input(), "6");
            display.ioc.disconnect(name);
            await display.settle();
            display.page.type(display.input(), "67");
            assert.equal(display.input().value, "67", `${type} ${name}`);
            display.page.press("Enter");
            assert.deepEqual([await display.written(), display.messages()], [[], ["the PV is not connected."]], `${type} ${name}`);
            // the name of the PV was not typed
            display.page.focus(display.input());
            if (type !== "Probe") display.page.type(display.input(), "7");
            assert.equal(display.input().value, `<${name}>`, `${type} ${name}`);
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

const [longMin, longMax, unsignedMax] = [-(2n ** 63n), 2n ** 63n - 1n, 2n ** 64n - 1n];

test("a limit that the PV does not have, or that is a large integer, is not 0 for the steps of a Spinner", async t => {
    const spin = async (name, fields, steps, text) => {
        const display = await open(t, "Spinner", name, { controlLimits: fields.limits, ...fields }, { text: { usePvLimits: true, minPvValue: -1000, maxPvValue: 1000, ...text } });
        display.ioc.acceptsWrites = false;
        for (const isUp of steps) pressKey(display, "Spinner", isUp);
        return display.written();
    };
    const [int64, double] = [{ type: "INT64" }, {}];
    // a Spinner of a .bob file stays inside of the limits
    for (const [name, fields, value, limits, isUp, expected] of [
        ["pva://A", int64, -20, [longMin, 100n], false, -21], ["pva://A", int64, -20, [longMin, 100n], true, -19],
        ["pva://A", int64, 2000, [longMin, longMax], true, 2001], ["pva://A", int64, 2000, [0n, unsignedMax], true, 2001],
        ["pva://A", double, -20, [NaN, 100], false, -21], ["ca://A", double, -20, [NaN, 100], false, -21], ["ca://A", double, 20, [-100, NaN], true, 21],
        // real limits, also a real 0
        ["pva://A", int64, 100, [longMin, 100n], true, 100], ["pva://A", double, 0, [0, 100], false, 0], ["ca://A", double, 0, [0, 100], false, 0],
        // without limits those of the widget count
        ["ca://A", double, 1000, [0, 0], true, 1000], ["pva://A", double, 1000, [NaN, NaN], true, 1000],
    ]) {
        assert.deepEqual(await spin(name, { ...fields, value, limits }, [isUp], { phoebus: true }), [expected], `${name}, ${value}, limits ${limits}`);
    }
    for (const [name, fields, limits] of [["pva://A", int64, [longMin, 100n]], ["pva://A", double, [NaN, 100]], ["ca://A", double, [NaN, 100]]]) {
        assert.deepEqual(await spin(name, { ...fields, value: -20, limits }, [false, true]), [-21, -20], `${name}, limits ${limits}: two quick steps cancel each other`);
    }
});

test("a held key counts only for the Spinner where it was pressed", async t => {
    const spinner = (key, top) => widgetTdl("Spinner", key, { channelNames: [`ca://${key}`], style: { left: 10, top, width: 124, height: 30 } });
    const display = await openLiveDisplay(t, { "ca://A": { value: 4 }, "ca://B": { value: 50 } }, [spinner("A", 10), spinner("B", 60)]);
    await display.settle();
    const { page } = display;
    const enter = key => page.send(page.all()[0], "mouseout", { relatedTarget: display.find(key, "div", node => node.getAttribute("tabindex") === "0") });
    const press = async repeat => {
        page.press("ArrowUp", { repeat });
        return display.writes();
    };
    enter("A");
    assert.deepEqual([await press(false), await press(true)], [[["ca://A", 5]], [["ca://A", 6]]]);
    enter("B");
    assert.deepEqual([await press(true), await press(true)], [[], []], "the key is still held");
    enter("A");
    assert.deepEqual(await press(true), [], "back again");
    enter("B");
    assert.deepEqual([await press(false), await press(true)], [[["ca://B", 51]], [["ca://B", 52]]], "pressed again");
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
