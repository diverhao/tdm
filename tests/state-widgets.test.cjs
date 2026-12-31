// Widgets that show a state of a PV with a color or a text: LED, LEDMultiState, TextSymbol and ByteMonitor.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, definitions } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");

const red = "rgba(255,0,0,1)";

test("states that are not in the file do not come back", () => {
    for (const type of ["TextSymbol", "LEDMultiState"]) {
        const states = { itemNames: ["ONLY"], itemColors: [red], itemValues: [0] };
        const show = value => {
            const text = { fallbackText: "?", fallbackColor: "rgba(1,1,1,1)", useChannelItems: false };
            const { get } = openDisplay([widgetTdl(type, `${type}_1`, { channelNames: ["a"], text, ...states })], { values: { a: value } });
            const widget = get(`${type}_1`);
            const { itemNames, itemColors, itemValues } = widget.getTdlCopy();
            assert.deepEqual({ itemNames, itemColors, itemValues }, states, type);
            return [widget.calcItemText(), widget.calcItemColor()];
        };
        assert.deepEqual(show(0), ["ONLY", red], type);
        assert.deepEqual(show(1), ["?", "rgba(1,1,1,1)"], type);
    }
});

test("a Text Symbol shows the text of the value 0 as long as the PV has no value", t => {
    const show = (text, { a, ...fields } = {}) => {
        const states = { itemNames: ["ONE", "ZERO"], itemValues: [1, 0], itemColors: [red, red] };
        const tdl = widgetTdl("TextSymbol", "TextSymbol_1", { channelNames: ["a"], text, ...states, ...fields });
        const { get } = openDisplay([tdl], { values: a === undefined ? {} : { a } });
        return mount(t, get("TextSymbol_1")._ElementTextSymbol).find("div").children;
    };
    assert.deepEqual([undefined, 0, 1, 7].map(a => show({}, { a })), ["ZERO", "ZERO", "ONE", ""]);
    assert.equal(show({}, { channelNames: [] }), "ZERO");
    // a text for this case that the user has chosen
    assert.deepEqual([undefined, 0, 7].map(a => show({ fallbackText: "?" }, { a })), ["?", "ZERO", "?"]);
    // the names come from the PV, or there is no state for 0
    assert.equal(show({ useChannelItems: true }), "");
    assert.equal(show({}, { itemNames: ["ONE"], itemValues: [1] }), "");
});

test("a state without a color keeps its name and value, and has the fallback color", () => {
    const [names, values, fallbackColor] = [["A", "B", "C"], [0, 1, 2], "rgba(1,1,1,1)"];
    for (const type of ["TextSymbol", "LEDMultiState"]) {
        for (const itemColors of [[red, red], []]) {
            const tdl = widgetTdl(type, `${type}_1`, { channelNames: ["a"], text: { fallbackColor, useChannelItems: false }, itemNames: names, itemValues: values, itemColors });
            const widget = openDisplay([tdl], { values: { a: 2 } }).get(`${type}_1`);
            assert.deepEqual([widget.calcItemText(), widget.calcItemColor()], ["C", fallbackColor], type);
            const saved = widget.getTdlCopy();
            assert.deepEqual([saved.itemNames, saved.itemValues, saved.itemColors], [names, values, [...itemColors, ...Array(3 - itemColors.length).fill(fallbackColor)]], type);
        }
    }
});

test("widgets with two states complete a shorter list", () => {
    const { get } = openDisplay([
        widgetTdl("LED", "LED_1", { itemNames: ["OFF"], itemColors: [red], itemValues: [5] }),
        widgetTdl("ByteMonitor", "ByteMonitor_1", { itemColors: [red] }),
    ]);
    const { itemNames, itemColors, itemValues } = definitions.defaultLEDTdl;
    const led = get("LED_1");
    assert.deepEqual([led.getItemNames(), led.getItemColors(), led.getItemValues()], [["OFF", itemNames[1]], [red, itemColors[1]], [5, itemValues[1]]]);
    assert.deepEqual(get("ByteMonitor_1").getItemColors(), [red, definitions.defaultByteMonitorTdl.itemColors[1]]);
});

test("an edit of the states changes neither the file contents nor another widget", () => {
    for (const type of ["TextSymbol", "LEDMultiState", "LED", "ByteMonitor"]) {
        const tdl = widgetTdl(type, `${type}_1`);
        const original = structuredClone(tdl);
        const [first, second] = [tdl, { ...tdl, widgetKey: `${type}_2`, key: `${type}_2` }];
        const { get } = openDisplay([first, second]);
        const lists = widget => [widget.getItemNames(), widget.getItemColors(), widget.getItemValues(), widget.getBitNames?.() ?? []];
        const before = structuredClone(lists(get(`${type}_2`)));
        lists(get(`${type}_1`)).forEach(list => list.push("new"));
        assert.deepEqual(lists(get(`${type}_2`)), before, type);
        assert.deepEqual(tdl, original, type);
    }
});

test("a round LED with one state is drawn as a complete circle in editing mode", t => {
    const outlines = numStates => {
        const states = { itemNames: Array(numStates).fill("x"), itemColors: Array(numStates).fill(red), itemValues: Array(numStates).fill(0) };
        const { get } = openDisplay([widgetTdl("LEDMultiState", "LEDMultiState_1", { ...states, style: { width: 100, height: 100 } })], { mode: editing });
        const paths = mount(t, get("LEDMultiState_1")._ElementLEDRoundEditing).render().filter(({ type }) => type === "path");
        return paths.filter((_, index) => index % 2 === 0).map(({ props }) => props.d);
    };
    // "M x y A rx ry 0 0 0 x y": the end of a half circle is on the other side of the center
    for (const d of outlines(1)) {
        const [x1, y1, x2, y2] = [1, 2, 9, 10].map(index => Number(d.split(" ")[index]));
        assert.ok(Math.abs(x1 + x2 - 100) < 0.01 && Math.abs(y1 + y2 - 100) < 0.01, d);
    }
    assert.deepEqual([0, 1, 2, 3].map(numStates => outlines(numStates).length), [0, 2, 2, 3]);
});

test("the bits of a Byte Monitor keep their elements and names when the value changes", t => {
    for (const [sequence, names, bits] of [["reverse", ["b0", "b1", "", ""], [0, 1, 1, 0]], ["positive", ["", "", "b1", "b0"], [0, 1, 1, 0].reverse()]]) {
        const text = { bitStart: 0, bitLength: 4, sequence };
        const { get, values } = openDisplay([widgetTdl("ByteMonitor", "ByteMonitor_1", { channelNames: ["a"], text, bitNames: ["b0", "b1"] })], { values: { a: 0 } });
        const widget = get("ByteMonitor_1");
        const { render } = mount(t, widget._ElementByteMonitor);
        const propsOf = (elements, type) => elements.filter(element => element.type === type).map(({ props }) => props);
        const keys = elements => elements.filter(({ key }) => key !== null).map(({ key }) => key);
        const before = render();
        values.a = 6;
        const after = render();
        assert.equal(keys(before).length, 4);
        assert.deepEqual(keys(after), keys(before));
        assert.deepEqual(propsOf(after, widget._ElementLED).map(({ bitValue }) => bitValue), bits);
        assert.deepEqual(propsOf(after, widget._ElementText).map(({ bitName }) => bitName), names);
        for (const noBits of [NaN, Infinity, "text", undefined]) {
            values.a = noBits;
            assert.deepEqual(widget.calcBitValues(), Array(4).fill(undefined), `${noBits}`);
        }
    }
});
