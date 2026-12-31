// Numbers with the format "binary", which a Text Entry, a Spinner and a Text Update have. They look as in Phoebus, and what
// the widgets show can be typed back and gives the same value.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl } = require("./support/renderer.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { openDisplayPage } = require("./support/display-page.cjs");
const { formatBinary, parseBinary } = require("../dist/common/binary");
const { parseNumberText } = require("../dist/rendererProcess/channel/parseNumberText");
const { parsePvaInput } = require("../dist/rendererProcess/channel/parsePvaInput");
const { parseInternalInput } = require("../dist/rendererProcess/channel/parseInternalInput");

/** The 64 bits of a negative number: ones, and these digits at the end */
const negative = end => `0b${end.padStart(64, "1")}`;
const minus5 = negative("011");
const inputs = ["TextEntry", "Spinner"];

/** An operating widget with this format for one PV. What is written and the messages are taken out by each call. */
async function open(t, type, pvName, pv, text = {}) {
    const display = await openLiveDisplay(t, pv === undefined ? {} : { [pvName]: pv }, [widgetTdl(type, type, {
        channelNames: [pvName], text: { format: "binary", ...text }, style: { left: 10, top: 10, width: 124, height: 30 },
    })]);
    await display.settle();
    const { page, dialogs } = display;
    const input = () => page.all("input", display.element(type))[0];
    return {
        ...display, input,
        shown: () => display.get(type).getFormattedChannelValue(display.get(type).getAllText().showUnit),
        result: async () => [
            (await display.writes()).map(write => write.at(-1)),
            dialogs.splice(0).map(({ humanReadableMessages }) => humanReadableMessages[0].replace(/^Failed to change \S+: /, "")),
        ],
        /** Press Enter in the box, after typing a text if there is one. */
        enter(typed) {
            page.focus(input());
            if (typed !== undefined) page.type(input(), typed);
            page.press("Enter");
        },
    };
}

test("a number has the prefix 0b and loses its fraction, a negative one has 64 bits", () => {
    for (const [value, digits, text] of [
        // both are from the tests of Phoebus
        [42, 10, "0b0000101010"], [42, 0, "0b101010"],
        [0, undefined, "0b0"], [5.9, undefined, "0b101"], [-0.5, undefined, "0b0"], [1, 4, "0b0001"], [21, 4, "0b10101"], [4294967295, undefined, `0b${"1".repeat(32)}`],
        [-1, undefined, negative("1")], [-5, undefined, minus5], [-5.9, 8, minus5], [-5, 70, minus5], [-(2 ** 63), undefined, `0b1${"0".repeat(63)}`],
        // larger than the numbers of Phoebus
        [2 ** 63, undefined, `0b01${"0".repeat(63)}`], [2 ** 64, undefined, `0b1${"0".repeat(64)}`], [-(2 ** 64), undefined, `-0b1${"0".repeat(64)}`],
        [NaN, 4, "NaN"], [-Infinity, undefined, "-Infinity"],
    ]) {
        assert.equal(formatBinary(value, digits), text, `${value} with ${digits} digits`);
    }
});

test("each shown binary number is read as the same number", () => {
    const values = [0, 1, 5, 0x7fff, -1, -5, -0x8000, 2 ** 31, -(2 ** 31), 2 ** 53 - 1, -(2 ** 53 - 1), 2 ** 63, 1.5 * 2 ** 63, -(2 ** 63), 2 ** 64, -(2 ** 64)];
    for (const size of [undefined, 16, 32, 64]) {
        for (const value of values.filter(value => size === undefined || Math.abs(value) < 2 ** (size - 1) || value === -(2 ** (size - 1)))) {
            for (const digits of [0, 40, 70]) {
                const text = formatBinary(value, digits);
                assert.deepEqual(parseBinary(`${text} V`, size), { value: BigInt(value), length: text.length }, `${text} with ${size} bits`);
            }
        }
    }
});

test("a text is a binary number with and without 0b, everything else is refused", () => {
    for (const [text, value] of [
        ["10", 2], ["0b10", 2], ["0B10", 2], [" 0010 ", 2], ["0b0000101010", 42], ["-101", -5], ["0b-101", -5], ["+101", 5], ["-0b101", -5],
        [minus5, -5], [minus5.slice(2), -5], [`0b1${"0".repeat(53)}`, 2 ** 53],
    ]) {
        assert.equal(parseNumberText(text, 2), value, text);
    }
    for (const text of ["", " ", "0b", "2", "12", "1.1", "1e1", "0x1f", "1F", "0b12", "b10", "-0b-1", "1 0", "1,0", "0b1 mm", "1".repeat(1100)]) {
        assert.throws(() => parseNumberText(text, 2), { message: `"${text}" is not a binary number` });
    }
    // it does not fit in a 64-bit floating point number
    assert.throws(() => parseNumberText(`1${"0".repeat(52)}1`, 2), /has too many digits, it would become 9007199254740992/);
});

test("the bits of a negative number are read according to the type of the PV", () => {
    const read = (typeIndex, text) => parsePvaInput(text, { typeIndex }, "", 2);
    const ones = "1".repeat(32);
    // signed integers: Phoebus writes 32 ones to them as -1, too
    for (const type of ["0x20", "0x21", "0x22"]) assert.deepEqual([read(type, ones), read(type, minus5)], [-1, -5], type);
    // a 64-bit integer, an unsigned one and a floating point number have space for the large number
    for (const type of ["0x23", "0x26", "0x43"]) assert.equal(read(type, ones), 4294967295, type);
    assert.deepEqual([read("0x23", minus5), read("0x43", minus5)], [-5, -5]);
    assert.throws(() => read("0x26", minus5), /not in the range/);
    // the 16 bits of a register are a number that a signed PV does not have, as with hexadecimal numbers
    assert.throws(() => read("0x21", "1".repeat(16)), /not in the range of the PV, -32768 to 32767/);
    assert.equal(read("0x25", "1".repeat(16)), 65535);
    assert.deepEqual([read("0x0", "1"), read("0x0", "0")], [true, false]);
});

test("a widget shows the value of a CA, PVA or local PV in binary", async t => {
    for (const type of [...inputs, "TextUpdate"]) {
        for (const [name, pv, text, expected] of [
            ["ca://A", { type: "LONG", value: 5 }, {}, "0b101"], ["ca://A", { type: "LONG", value: -5 }, {}, minus5], ["ca://A", { type: "CHAR", value: -5 }, {}, minus5],
            ["ca://A", { value: 5.7, precision: 0 }, {}, "0b101"], ["ca://A", { value: -5, precision: 0 }, {}, minus5],
            ["pva://A", { type: "LONG", value: -5 }, {}, minus5], ["pva://A", { value: 6, precision: 0 }, {}, "0b110"],
            // the scale of the widget is the lowest number of digits, or else the precision of the PV
            ["ca://A", { value: 5, precision: 6 }, {}, "0b000101"], ["ca://A", { value: 5, precision: 6 }, { scale: 4 }, "0b0101"], ["ca://A", { value: 5, precision: 6 }, { scale: 0 }, "0b101"],
            ["ca://A", { type: "LONG", value: 5 }, { scale: 8 }, "0b00000101"], ["pva://A", { value: 5, precision: 4 }, {}, "0b0101"],
            // unit and arrays
            ["ca://A", { type: "LONG", value: 5, units: "mm" }, { showUnit: true }, "0b101 mm"], ["pva://A", { type: "LONG", value: 5, units: "mm" }, { showUnit: true, scale: 4 }, "0b0101 mm"],
            ["ca://A", { type: "LONG", value: [1, 2, -5], count: 3, units: "mm" }, { showUnit: true, scale: 2 }, `0b01, 0b10, ${minus5} mm`],
            // texts and states stay what they are
            ["ca://A", { type: "STRING", value: "10" }, {}, "10"], ["ca://A", { type: "ENUM", labels: ["Off", "On"], value: 1 }, {}, "On"],
            ["loc://A = 5", undefined, {}, "0b101"], ["loc://A = 5", undefined, { scale: 6 }, "0b000101"], ["loc://A = -5", undefined, {}, minus5],
        ]) {
            const display = await open(t, type, name, pv, { showUnit: false, scale: -1, ...text });
            assert.equal(display.shown(), expected, `${type} ${name} ${JSON.stringify([pv, text])}`);
        }
    }
});

test("Enter in a binary widget writes the value of the PV without an edit, and what was typed otherwise", async t => {
    const limits = [-4294967296, 4294967296];
    for (const type of inputs) {
        for (const [name, pv, typed, written, message] of [
            ["ca://A", { value: 5.7, precision: 0 }, undefined, 5.7], ["ca://A", { type: "LONG", value: -5 }, undefined, -5], ["ca://A", { value: -5.7, precision: 0 }, undefined, -5.7],
            ["pva://A", { value: 5.7 }, undefined, 5.7], ["ca://A", { type: "LONG", value: [5, -5], count: 2 }, undefined, [5, -5]],
            ["ca://A", { type: "LONG", value: 0 }, "1010", 10], ["ca://A", { type: "LONG", value: 0, units: "mm" }, "0b1010 mm", 10], ["ca://A", { type: "LONG", value: 0 }, "0b-1010", -10],
            ["ca://A", { value: 0 }, "0B11", 3], ["ca://A", { type: "LONG", value: -5 }, negative("010"), -6], ["ca://A", { value: -5 }, negative("010"), -6],
            ["pva://A", { type: "LONG", value: 0 }, "1010", 10], ["pva://A", { value: 0 }, "0b11", 3],
            ["ca://A", { type: "LONG", value: [1, 2], count: 2 }, "0b11, 100", [3, 4]],
            ["ca://A", { type: "STRING", value: "" }, "10", "10"], ["ca://A", { type: "ENUM", labels: ["Off", "On", "10", "Trip"], value: 0 }, "Trip", 3],
            ["ca://A", { type: "ENUM", labels: ["Off", "On", "Hold", "Trip"], value: 0 }, "11", 3], ["pva://A", { type: "ENUM", labels: ["Off", "On", "10", "Trip"], value: 0 }, "10", 2],
            ["ca://A", { type: "LONG", value: 0 }, "12", undefined, '"12" is not a binary number.'], ["ca://A", { type: "LONG", value: 0 }, "0x1f", undefined, '"0x1f" is not a binary number.'],
            ["ca://A", { value: 0, units: "mm" }, "101 cm", undefined, '"101 cm" is not a binary number in mm.'], ["pva://A", { value: 0 }, "1.1", undefined, '"1.1" is not a binary number.'],
            ["ca://A", { type: "LONG", value: 0 }, "", undefined, '"" is not a binary number.'], ["ca://A", { type: "LONG", value: [1, 2], count: 2 }, "11, 2", undefined, '" 2" is not a binary number.'],
        ]) {
            const display = await open(t, type, name, { limits, ...pv }, { showUnit: true });
            display.enter(typed);
            assert.deepEqual(await display.result(), [written === undefined ? [] : [written], message === undefined ? [] : [message]], `${type} ${name} ${typed}`);
        }
        for (const [typed, expected, messages] of [[undefined, 5, []], ["110", 6, []], ["0b-1", -1, []], ["3", 5, ['"3" is not a binary number.']]]) {
            const display = await open(t, type, "loc://A = 5");
            display.enter(typed);
            assert.deepEqual((await display.result())[1], messages, `${type} loc ${typed}`);
            await display.settle();
            assert.equal(display.channels.getWidgetValue(display.get(type).getChannelNames()[0]), expected, `${type} loc ${typed}`);
        }
    }
    assert.deepEqual(parseInternalInput("[10, 0b11, -1]", [0], [], { numberBase: 2 }), [2, 3, -1]);
});

test("the arrows of a Spinner count in the same steps when it shows binary numbers", async t => {
    for (const [name, pv] of [["ca://A", { type: "LONG", value: 6 }], ["pva://A", { type: "LONG", value: 6 }]]) {
        const display = await open(t, "Spinner", name, pv, { stepSize: 1, showUnit: false });
        const spinner = display.get("Spinner");
        const shown = [], written = [];
        for (const direction of ["positive", "positive", "negative"]) {
            spinner.changeChannelValue(direction);
            written.push(...(await display.result())[0]);
            await display.settle();
            shown.push(display.shown());
        }
        assert.deepEqual([written, shown], [[7, 8, 7], ["0b111", "0b1000", "0b111"]], name);
    }
});

test("a binary Spinner from a .bob file writes its limit instead of a number beyond it", async t => {
    for (const [typed, expected] of [["0b111", 7], ["1111", 10], ["0b-1", 0], [negative("1"), 0], ["12", undefined]]) {
        const display = await open(t, "Spinner", "ca://A", { type: "LONG", value: 5 }, { phoebus: true, usePvLimits: false, minPvValue: 0, maxPvValue: 10 });
        display.enter(typed);
        assert.deepEqual((await display.result())[0], expected === undefined ? [] : [expected], typed);
    }
});

test("the widgets that show a text offer the binary format, it is saved and can be undone", t => {
    for (const type of ["TextEntry", "Spinner", "TextUpdate", "Meter", "ScaledSlider", "Thermometer"]) {
        const display = openDisplayPage(t, [widgetTdl(type, type)]);
        display.select(type);
        const name = type === "Meter" ? "Value/Format" : "Channel/Format";
        const formats = display.field(name).node.options.map(({ value }) => value);
        const hasBinary = ["TextEntry", "Spinner", "TextUpdate"].includes(type);
        assert.deepEqual(formats, ["default", "decimal", "exponential", "hexadecimal", ...(hasBinary ? ["binary"] : []), "string"], type);
        if (hasBinary) {
            display.step(() => display.edit(name, "binary"));
            assert.deepEqual([display.tdl()[type].text.format, display.field(name).node.value], ["binary", "binary"], type);
            display.checkUndo();
            display.checkSaved();
        }
    }
});
