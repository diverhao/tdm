// A text that does not fit the PV: nothing is written, not even a part of it, and the operator is told instead of asked.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");

/** A Text Entry or another widget with an input box for each PV */
async function open(t, pvs, { type = "TextEntry", text, names = Object.keys(pvs) } = {}) {
    const lists = type === "PvTable" ? { channelValues: [], channelSelects: [], fieldNames: [] } : {};
    const display = await openLiveDisplay(t, pvs, names.map((name, i) => widgetTdl(type, `${type}_${i}`, {
        channelNames: [name], text, style: { left: 10, top: 10 + 300 * i, width: 300, height: 30 }, ...lists,
    })));
    await display.settle();
    return {
        ...display,
        /** Type a text and press Enter. Returns what was written and the first line of each message. */
        async enter(name, input) {
            const boxes = display.page.all("input", display.element(`${type}_${names.indexOf(name)}`));
            display.operator.enter(boxes.at(type === "Probe" ? 1 : -1), input);
            return [(await display.writes()).map(write => write.at(-1)), display.dialogs.splice(0).map(({ humanReadableMessages }) => humanReadableMessages[0])];
        },
        /** Press a button of the last question. */
        async answer(question, name) {
            display.page.act(() => question.buttons.find(({ text }) => text === name).handleClick());
            return (await display.writes()).map(write => write.at(-1));
        },
    };
}

test("a mistyped number or another unit is refused with a message, and never cut to its beginning", async t => {
    for (const type of ["TextEntry", "Spinner", "PvTable", "Probe"]) {
        const display = await open(t, { "ca://N": { value: 98 }, "pva://N": { value: 98 }, "ca://MM": { value: 1, units: "mm" }, "pva://MM": { value: 1, units: "mm" } }, { type });
        for (const protocol of ["ca", "pva"]) {
            for (const input of ["3e-", "3E+", "3e -2", "4-8", "2+3", "5 V"]) {
                const [written, messages] = await display.enter(`${protocol}://N`, input);
                assert.deepEqual(written, [], `${type} ${protocol} ${input}`);
                assert.equal(messages.length, 1, `${type} ${protocol} ${input}`);
                assert.match(messages[0], /^Failed to change .*N: ".*" is not a number\.$/);
                assert.ok(messages[0].includes(`"${input}"`), messages[0]);
            }
            const [written, [message]] = await display.enter(`${protocol}://MM`, "75 cm");
            assert.deepEqual(written, [], `${type} ${protocol}`);
            assert.match(message, /"75 cm" is not a number in mm/);
            assert.deepEqual(await display.enter(`${protocol}://MM`, "75 mm"), [[75], []], `${type} ${protocol}`);
            assert.deepEqual(await display.enter(`${protocol}://MM`, "3e-2"), [[0.03], []], `${type} ${protocol}`);
        }
    }
});

test("one wrong element refuses the whole array", async t => {
    const display = await open(t, { "ca://W": { value: [1, 2, 3], count: 3, units: "V" }, "pva://W": { type: "DOUBLE_ARRAY", value: [1, 2, 3], units: "V" } });
    for (const name of ["ca://W", "pva://W"]) {
        for (const input of ["1, 2e-, 3", "21;22;23", "1, 2 A, 3", "1, 1e-999, 3", "1, 9007199254740993, 3"]) {
            const [written, messages] = await display.enter(name, input);
            assert.deepEqual([written, messages.length], [[], 1], `${name} ${input}`);
        }
        assert.deepEqual(await display.enter(name, "4.00, 5.00, 6.00 V"), [[[4, 5, 6]], []], name);
    }
});

test("a value that the PV would change is refused before the question", async t => {
    const display = await open(t, {
        "ca://TEXT": { type: "STRING", value: "" }, "ca://ID": { value: 0 }, "ca://TINY": { type: "FLOAT", value: 0 },
    }, { text: { confirmOnWrite: true } });
    for (const [name, input, reason] of [
        ["ca://TEXT", "C".repeat(40), "the text has 40 bytes, but the PV has space for 39"],
        ["ca://TEXT", `${"D".repeat(38)}é`, "the text has 40 bytes, but the PV has space for 39"],
        ["ca://ID", "9007199254740993", "9007199254740993 has too many digits, it would become 9007199254740992"],
        ["ca://ID", "1e-999", "1e-999 is too small for the PV, it would become 0"],
        ["ca://TINY", "1e-55", "1e-55 is too small for the PV, it would become 0"],
        ["ca://ID", "3e-", "\"3e-\" is not a number"],
    ]) {
        assert.deepEqual(await display.enter(name, input), [[], [`Failed to change ${name}: ${reason}.`]], input);
    }
    for (const [name, input, value] of [
        ["ca://TEXT", "C".repeat(39), "C".repeat(39)], ["ca://TEXT", `${"D".repeat(37)}é`, `${"D".repeat(37)}é`],
        ["ca://ID", "9007199254740991", 9007199254740991], ["ca://ID", "0", 0], ["ca://TINY", "1e-30", 1e-30],
    ]) {
        display.operator.enter(display.find(`TextEntry_${["ca://TEXT", "ca://ID", "ca://TINY"].indexOf(name)}`, "input"), input);
        assert.deepEqual(await display.writes(), []);
        const [question] = display.dialogs.splice(0);
        assert.equal(question.humanReadableMessages[0], `You are about to change ${name} to ${input}`);
        assert.deepEqual(await display.answer(question, "Yes"), [value]);
    }
    assert.deepEqual(display.dialogs, []);
});

test("a unit that changes while the operator types or is asked is noticed", async t => {
    const display = await open(t, { "ca://MM": { value: 1, units: "mm" } }, { text: { confirmOnWrite: true } });
    const restart = async units => {
        display.ioc.disconnect("ca://MM");
        await display.settle();
        display.ioc.reconnect("ca://MM", { units });
        await display.settle();
        await display.settle();
    };
    const input = display.find("TextEntry_0", "input");
    display.page.focus(input);
    display.page.type(input, "75 mm");
    await restart("cm");
    display.page.press("Enter");
    assert.deepEqual(await display.writes(), []);
    assert.deepEqual(display.dialogs.splice(0).map(({ humanReadableMessages }) => humanReadableMessages[0]), [`Failed to change ca://MM: "75 mm" is not a number in cm.`]);

    display.operator.enter(input, "75 cm");
    await display.settle();
    const [question] = display.dialogs.splice(0);
    await restart("mm");
    assert.deepEqual(await display.answer(question, "Yes"), []);
    assert.deepEqual(display.dialogs.map(({ humanReadableMessages }) => humanReadableMessages[0]), [`Failed to change ca://MM: "75 cm" is not a number in mm.`]);
});

test("an Action Button tells why the PV did not take its text, a program gets as much of it as fits", async t => {
    const text = "x".repeat(45);
    const display = await openLiveDisplay(t, { "ca://TEXT": { type: "STRING", value: "" } }, [
        widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["ca://TEXT"], style: { left: 1, top: 1 } }),
    ]);
    const { channels } = display;
    assert.equal(await channels.writeOnce("ca://TEXT", text, "ActionButton_1"),
        "the PV did not accept the value: the text has 45 bytes, but the PV has space for 39");
    assert.equal(await channels.put("ca://TEXT", text), false);
    assert.deepEqual(await display.writes(), []);
    assert.equal(await channels.put("ca://TEXT", text, { mayCutText: true }), true);
    assert.deepEqual(await display.writes(), [["ca://TEXT", "x".repeat(39)]]);
});
