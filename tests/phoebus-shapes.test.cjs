// Labels, shapes, LEDs and containers of Phoebus: what its widgets do by themselves, and where they draw what is inside
// of them. The numbers come from pictures that Phoebus has drawn.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdirSync, mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { dirname, join } = require("node:path");
const { renderToStaticMarkup } = require("react-dom/server");
const { openDisplay, editing, operating, Log } = require("./support/renderer.cjs");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
const { verifyWidgetTdl } = require("../dist/common/types/type_widget_tdl");
const { removeFolder } = require("./support/remove-folder.cjs");

const xml = properties => Object.entries(properties).map(([name, value]) => `<${name}>${value}</${name}>`).join("");
const widget = (type, properties = {}, content = "", version = "2.0.0") => `<widget type="${type}" version="${version}">${xml(properties)}${content}</widget>`;
const color = (red, green, blue) => `<color red="${red}" green="${green}" blue="${blue}"/>`;
const font = (family, size = 14) => `<font family="${family}" style="REGULAR" size="${size}"/>`;
const place = ({ style }) => [style.left, style.top, style.width, style.height];
const position = ({ style }) => [style.left, style.top];

/** Convert these widgets. All of them must be valid, and nothing may be reported unless the test expects it. */
async function convert(t, content, files = {}) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-shapes-"));
    t.after(() => removeFolder(folder));
    const save = (name, text) => writeFileSync(join(folder, name), `<?xml version="1.0" encoding="UTF-8"?><display version="2.0.0">${text}</display>`);
    save("main.bob", content);
    for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(folder, name)), { recursive: true });
        save(name, text);
    }
    const [, ...widgets] = Object.values((await FileReader.readTdlFile(join(folder, "main.bob"))).tdl);
    widgets.forEach(tdl => verifyWidgetTdl(normalizeWidgetTdl(tdl)));
    return JSON.parse(JSON.stringify(widgets));
}

const convertOne = async (t, ...args) => {
    const widgets = await convert(t, widget(...args));
    assert.equal(widgets.length, 1);
    return widgets[0];
};

const draw = (tdl, values) => renderToStaticMarkup(openDisplay([structuredClone(tdl)], { values, mode: operating }).get(tdl.widgetKey).getElement()).replaceAll(", ", ",");

// ------------------------- texts -------------------------

test("a text has the setting of the file, and is wrapped if the widget has space for a second line", async t => {
    const values = { S: 0 };
    /** The setting in the TDL, and whether the text is drawn with several lines while the display runs and in the editor */
    const look = async (type, properties, change = () => {}) => {
        const tdl = await convertOne(t, type, { pv_name: "S", ...properties });
        change(tdl);
        const drawn = [operating, editing].map(mode => {
            const html = renderToStaticMarkup(openDisplay([structuredClone(tdl)], { values, mode }).get(tdl.widgetKey).getElement());
            return /white-space:normal/.test(html);
        });
        assert.equal(drawn[0], drawn[1], type);
        return [tdl.text.wrapWord, drawn[0]];
    };
    for (const type of ["label", "textupdate", "text-symbol"]) {
        // the default of Phoebus, and what the file says
        assert.deepEqual(await look(type, { height: 20 }), [true, false], type);
        assert.deepEqual(await look(type, { height: 20, wrap_words: true }), [true, false], type);
        assert.deepEqual(await look(type, { height: 100, wrap_words: false }), [false, false], type);
        // two lines of Liberation Sans need 2.3 times the size of the font
        assert.deepEqual([await look(type, { height: 32 }), await look(type, { height: 33 })], [[true, false], [true, true]], type);
        assert.deepEqual(await look(type, { height: 33, font: font("Arial", 20) }), [true, false], type);
        // the lines of a text that is turned by 90 degrees are beside each other
        assert.deepEqual([await look(type, { width: 20, height: 100, rotation_step: 1 }), await look(type, { width: 60, height: 20, rotation_step: 3 })], [[true, false], [true, true]], type);
        // the text is wrapped as soon as somebody makes the widget higher
        assert.deepEqual(await look(type, { height: 20 }, tdl => { tdl.style.height = 60; }), [true, true], type);
        // a widget of TDM itself does what its setting says
        assert.deepEqual(await look(type, { height: 20 }, tdl => { delete tdl.text.phoebus; }), [true, true], type);
    }
    // a disabled text entry is a Text Update. Phoebus never wraps the text in a field with one line.
    const entry = async properties => (await convertOne(t, "textentry", { pv_name: "S", enabled: false, ...properties })).text.wrapWord;
    assert.deepEqual([await entry({ wrap_words: true }), await entry({ multi_line: true }), await entry({ wrap_words: true, multi_line: true })], [false, false, true]);
});

test("a label with automatic size starts at its position", async t => {
    const { text } = await convertOne(t, "label", { auto_size: true, height: 50, horizontal_alignment: 2, vertical_alignment: 1 });
    assert.deepEqual([text.wrapWord, text.horizontalAlign, text.verticalAlign], [false, "flex-start", "flex-start"]);
});

test("a font that is not installed gets a similar one of TDM", async t => {
    const family = async name => (await convertOne(t, "label", { font: font(name) })).style.fontFamily;
    for (const name of ["Liberation Sans", "Arial", "arial", "Courier New"]) assert.equal(await family(name), name);
    for (const name of ["Sans", "sans", "SansSerif", "System"]) assert.equal(await family(name), "Liberation Sans");
    assert.equal(await family("Monospaced"), "IBM Plex Mono");
    assert.deepEqual([await family("Serif"), await family("Liberation Serif")], ["Nimbus Roman", '"Liberation Serif", "Nimbus Roman"']);
    assert.equal(await family("Noto Sans"), '"Noto Sans", "Liberation Sans"');
    assert.equal(await family("Liberation Mono"), '"Liberation Mono", "IBM Plex Mono"');
    // Phoebus takes its default font for an incomplete one
    for (const incomplete of ['<font name="Header 1"/>', '<font family="Arial"/>', ""]) {
        const { style } = await convertOne(t, "label", { font: incomplete });
        assert.deepEqual([style.fontFamily, style.fontSize, style.fontWeight], ["Liberation Sans", 14, "normal"], incomplete);
    }
});

test("the spaces in a text with several lines are kept", async t => {
    const text = async (value, properties) => (await convertOne(t, "label", { text: value, height: 60, ...properties })).text.text;
    // at the beginning of a line and after another space, but the text can still be wrapped between two words
    assert.equal(await text("HI:  5 V\n  LO: 3 V"), "HI: \u00a05 V\n\u00a0\u00a0LO: 3 V");
    // TDM keeps them in a single line, and without wrapping
    assert.equal(await text("HI:  5 V", { height: 20 }), "HI:  5 V");
    assert.equal(await text("HI:  5 V", { wrap_words: false }), "HI:  5 V");
});

test("a label without a size shows no text", async t => {
    const text = async properties => (await convertOne(t, "label", { text: "A", ...properties })).text.text;
    assert.deepEqual([await text({ width: 0, height: 0 }), await text({ width: 50, height: 0 }), await text({ width: 50, height: 2 })], ["", "", "A"]);
    // the size in the file does not count
    assert.equal(await text({ width: 0, height: 0, auto_size: true }), "A");
});

test("a widget does not begin outside of its display or group", async t => {
    const negative = { x: -30, y: -5, width: 60, height: 20 };
    for (const type of ["label", "rectangle", "led", "embedded", "byte_monitor"]) assert.deepEqual(place(await convertOne(t, type, negative)), [0, 0, 60, 20], type);
    const [group, child] = await convert(t, widget("group", { ...negative, x: 10, style: 3 }, widget("rectangle", negative)));
    assert.deepEqual([position(group), position(child)], [[10, 0], [10, 0]]);
    // a line keeps its points
    const line = await convertOne(t, "polyline", { ...negative, points: '<point x="0" y="0"/><point x="60" y="20"/>' });
    assert.deepEqual([position(line), line.pointsX], [[0, 0], [0, 60]]);
    const rule = '<rule name="a" prop_id="x" out_exp="false"><exp bool_exp="pv0&gt;1"><value>-20</value></exp><pv_name>A</pv_name></rule>';
    assert.deepEqual((await convertOne(t, "rectangle", { x: 7, rules: rule })).rules.map(({ propertyName, propertyValue }) => [propertyName, propertyValue]), [["X", "0"]]);
});

test("an empty PV name is no PV", async t => {
    for (const type of ["textupdate", "led", "multi_state_led", "byte_monitor", "symbol", "text-symbol", "action_button", "bool_button", "combo", "tank", "meter", "textentry"]) {
        assert.deepEqual((await convertOne(t, type, { pv_name: "" })).channelNames, [], type);
        assert.deepEqual((await convertOne(t, type, { pv_name: "loc://a(5)" })).channelNames, ["loc://a = 5"], type);
    }
});

test("links to .opi files open the .bob files that took their place", async t => {
    assert.equal((await convertOne(t, "embedded", { file: "sub/a.opi" })).displays[0].tdlFileName, "sub/a.bob");
    const button = await convertOne(t, "action_button", { actions: '<action type="open_display"><file>../b.opi</file></action>' });
    assert.equal(button.actions[0].fileName, "../b.bob");
});

// ------------------------- shapes -------------------------

test("the lines of a small rectangle cover it completely", async t => {
    const colors = { line_color: color(1, 2, 3), background_color: color(4, 5, 6) };
    const fill = async properties => {
        const { text } = await convertOne(t, "rectangle", { ...colors, ...properties });
        return text.fill && text.fillColor;
    };
    const line = "rgba(1, 2, 3, 1)", background = "rgba(4, 5, 6, 1)";
    assert.deepEqual([await fill({ height: 1 }), await fill({ width: 6 }), await fill({ height: 2, line_width: 1 })], [line, line, line]);
    assert.equal(await fill({ height: 6, transparent: true }), line);
    assert.deepEqual([await fill({ height: 7 }), await fill({ height: 3, line_width: 1 }), await fill({ height: 1, line_width: 0 })], [background, background, background]);
    assert.equal(await fill({ height: 7, transparent: true }), false);
});

test("a polyline always has a line, a polygon can be without", async t => {
    const lineWidth = async (type, width) => (await convertOne(t, type, { line_width: width })).text.lineWidth;
    assert.deepEqual([await lineWidth("polyline", 0), await lineWidth("polyline", 5), await lineWidth("polygon", 0)], [1, 5, 0]);
});

test("a rotated picture fits into the place of its widget", async t => {
    const properties = { x: 10, y: 20, width: 200, height: 100 };
    const picture = async rotation => {
        const tdl = await convertOne(t, "picture", { ...properties, rotation });
        return { angle: tdl.style.transform, place: place(tdl).map(value => Math.round(value * 100) / 100) };
    };
    assert.deepEqual(await picture(0), { angle: "rotate(0deg)", place: [10, 20, 200, 100] });
    assert.deepEqual(await picture(180), { angle: "rotate(180deg)", place: [10, 20, 200, 100] });
    // the place after the rotation is the same
    assert.deepEqual(await picture(90), { angle: "rotate(90deg)", place: [60, -30, 100, 200] });
    // 200 x 100 needs 212 x 212 pixels at 45 degrees
    assert.deepEqual(await picture(45), { angle: "rotate(45deg)", place: [62.86, 46.43, 94.28, 47.14] });
});

// ------------------------- LEDs -------------------------

const off = "rgba(60,100,60,1)", on = "rgba(0,255,0,1)", disconnected = "rgba(200,0,200,0.7843137254901961)";
const fillOf = html => /fill="(rgba[^"]*)"/.exec(html)[1];
/** The color and the text of the element around it. The body has the color of the widget. */
const textOf = html => [/(?<!-)color:(rgba[^;"]*)/.exec(html)[1], />([^<>]+)</.exec(html)?.[1] ?? ""];

test("an LED is on for every number but 0, and its text is visible on both colors", async t => {
    const led = await convertOne(t, "led", { pv_name: "A", on_label: "On", off_label: "Off" });
    assert.deepEqual([0, 1, 2, -1, 65535].map(A => fillOf(draw(led, { A }))), [off, on, on, on, on]);
    assert.equal(fillOf(draw(led, {})), disconnected);
    // black text on the dark color would be hard to read
    assert.deepEqual(textOf(draw(led, { A: 0 })), ["rgba(255,255,255,1)", "Off"]);
    assert.deepEqual(textOf(draw(led, { A: 1 })), ["rgba(0,0,0,1)", "On"]);

    const bit = await convertOne(t, "led", { pv_name: "A", bit: 3, on_label: "On", off_label: "Off" });
    assert.deepEqual([0, 7, 8, 9].map(A => fillOf(draw(bit, { A }))), [off, off, on, on]);
    assert.equal(fillOf(draw(bit, {})), disconnected);
    assert.deepEqual([7, 7.9, 8, 8.9].map(A => textOf(draw(bit, { A }))[0]), ["rgba(255,255,255,1)", "rgba(255,255,255,1)", "rgba(0,0,0,1)", "rgba(0,0,0,1)"]);

    // the bit functions of mathjs only work on 32 bits
    const high = await convertOne(t, "led", { pv_name: "A", bit: 40, on_label: "On", off_label: "Off" });
    assert.deepEqual([0, 2 ** 40 - 1, 2 ** 40, 3 * 2 ** 40, -1].map(A => textOf(draw(high, { A }))), [["rgba(255,255,255,1)", "Off"], ["rgba(255,255,255,1)", "Off"], ...Array(3).fill(["rgba(0,0,0,1)", "On"])]);

    // a color that is visible stays
    const red = await convertOne(t, "led", { pv_name: "A", on_label: "On", off_label: "Off", foreground_color: color(255, 255, 255), on_color: color(0, 0, 90) });
    assert.deepEqual([0, 1].map(A => textOf(draw(red, { A }))[0]), ["rgba(255,255,255,1)", "rgba(255,255,255,1)"]);
    // rules only where they change something
    assert.deepEqual((await convertOne(t, "led", { pv_name: "A", bit: 0 })).rules, []);
});

test("an LED without a PV is off, and a label for both states is always shown", async t => {
    const alone = await convertOne(t, "led", { off_label: "Off", on_label: "On" });
    assert.deepEqual([fillOf(draw(alone, {})), textOf(draw(alone, {}))], [off, ["rgba(255,255,255,1)", "Off"]]);
    const bits = await convertOne(t, "byte_monitor", { off_color: color(1, 2, 3) });
    assert.deepEqual(new Set([...draw(bits, {}).matchAll(/fill="(rgba[^"]*)"/g)].map(match => match[1])), new Set(["rgba(1,2,3,1)"]));
    const same = await convertOne(t, "led", { pv_name: "A", off_label: "Beam", on_label: "Beam" });
    assert.deepEqual([undefined, 0, 1].map(A => textOf(draw(same, A === undefined ? {} : { A }))[1]), ["Beam", "Beam", "Beam"]);
});

test("the bits of a Byte Monitor are off as long as the PV has no value, with a label that can be read", async t => {
    const colors = { off_color: color(1, 2, 3), on_color: color(250, 250, 200), foreground_color: color(0, 0, 0) };
    const circles = await convertOne(t, "byte_monitor", { pv_name: "A", ...colors });
    const fills = values => new Set([...draw(circles, values).matchAll(/fill="(rgba[^"]*)"/g)].map(match => match[1].replaceAll(" ", "")));
    assert.deepEqual([fills({}), fills({ A: 0 }), fills({ A: 255 })], ["rgba(1,2,3,1)", "rgba(1,2,3,1)", "rgba(250,250,200,1)"].map(fill => new Set([fill])));

    // a rule for this color also counts without a value
    const rule = `<rule name="a" prop_id="off_color" out_exp="false"><exp bool_exp="pv0==1"><value>${color(9, 9, 9)}</value></exp><pv_name>B</pv_name></rule>`;
    const withRule = await convertOne(t, "byte_monitor", { pv_name: "A", rules: rule, ...colors });
    const ruledFills = values => new Set([...draw(withRule, values).matchAll(/fill="(rgba[^"]*)"/g)].map(match => match[1].replaceAll(" ", "")));
    for (const [values, fill] of [[{ B: 1 }, "rgba(9,9,9,1)"], [{ A: 0, B: 1 }, "rgba(9,9,9,1)"], [{ A: 255, B: 1 }, "rgba(250,250,200,1)"], [{ A: 0, B: 0 }, "rgba(1,2,3,1)"], [{}, "rgba(1,2,3,1)"]]) {
        assert.deepEqual(ruledFills(values), new Set([fill]), JSON.stringify(values));
    }

    const labels = "<text>a</text><text>b</text>";
    const squares = await convert(t, widget("byte_monitor", { pv_name: "A", square: true, numBits: 2, width: 80, height: 40, labels, ...colors }));
    const [white, black] = ["rgba(255,255,255,1)", "rgba(0,0,0,1)"];
    for (const [index, bit] of [[0, 1], [1, 0]]) {
        const led = squares[index];
        assert.equal(led.type, "LED");
        const show = values => [fillOf(draw(led, values)).replaceAll(" ", ""), ...textOf(draw(led, values))];
        const label = ["a", "b"][bit];
        assert.deepEqual(show({}), ["rgba(1,2,3,1)", white, label], "no value");
        assert.deepEqual(show({ A: 0 }), ["rgba(1,2,3,1)", white, label]);
        assert.deepEqual(show({ A: 1 << bit }), ["rgba(250,250,200,1)", black, label]);
    }
});

test("the text of a multi-state LED is visible in each state", async t => {
    const states = [[0, "Zero", color(0, 0, 0)], [4, "Four", color(255, 255, 0)]].map(([value, label, stateColor]) => `<state>${xml({ value, label, color: stateColor })}</state>`).join("");
    const led = await convertOne(t, "multi_state_led", { pv_name: "A", states, fallback_label: "?", fallback_color: color(200, 200, 200) });
    assert.deepEqual([0, 4, 7].map(A => textOf(draw(led, { A }))), [["rgba(255,255,255,1)", "Zero"], ["rgba(0,0,0,1)", "Four"], ["rgba(0,0,0,1)", "?"]]);
    const calculated = await convertOne(t, "multi_state_led", { pv_name: "=`A` - 1", states, fallback_label: "?", fallback_color: color(200, 200, 200) });
    assert.deepEqual([1, 5, 7].map(A => textOf(draw(calculated, { A }))), [["rgba(255,255,255,1)", "Zero"], ["rgba(0,0,0,1)", "Four"], ["rgba(0,0,0,1)", "?"]]);
});

test("an LED with a calculated PV behaves like one with an ordinary PV", async t => {
    const led = await convertOne(t, "led", { pv_name: "=`A` - 1", on_label: "On", off_label: "Off" });
    assert.deepEqual([1, 2, 8, -4].map(A => fillOf(draw(led, { A }))), [off, on, on, on]);
    assert.equal(fillOf(draw(led, {})), disconnected);
    assert.deepEqual([1, 2].map(A => textOf(draw(led, { A }))[0]), ["rgba(255,255,255,1)", "rgba(0,0,0,1)"]);
});

test("square bits with labels, or that are wider than high, become LEDs", async t => {
    const labels = names => names.map(name => `<text>${name}</text>`).join("");
    const monitor = properties => convert(t, widget("byte_monitor", { x: 10, y: 20, square: true, numBits: 4, startBit: 2, pv_name: "A", ...properties }));
    const isMonitor = async properties => (await monitor(properties)).map(({ type }) => type).join() === "ByteMonitor";
    // without labels, and circles
    assert.deepEqual([await isMonitor({ width: 80, height: 20 }), await isMonitor({ width: 20, height: 80, horizontal: false })], [true, true]);
    assert.equal((await monitor({ width: 80, height: 20 }))[0].text.shape, "square");
    assert.equal(await isMonitor({ width: 400, height: 40, square: false }), true);
    // however wide the bits are, one beside the other looks like this one
    assert.equal(await isMonitor({ width: 100, height: 80, horizontal: false, labels: labels(["a"]) }), false);
    // the labels of circles are beside them, or not shown
    const bitNames = async width => (await monitor({ width, height: 80, horizontal: false, square: false, labels: labels(["a", "b"]) }))[0].bitNames;
    assert.deepEqual([await bitNames(100), await bitNames(20)], [["a", "b"], []]);
    const rule = property => `<rule name="a" prop_id="${property}" out_exp="false"><exp bool_exp="pv0==1"><value>${property === "visible" ? "false" : color(1, 1, 1)}</value></exp><pv_name>B</pv_name></rule>`;
    assert.equal(await isMonitor({ width: 400, height: 40, rules: rule("on_color") }), true);
    // all of them are hidden together
    const hidden = await monitor({ width: 400, height: 40, rules: rule("visible") });
    assert.deepEqual(hidden.map(({ type, rules }) => [type, rules.filter(({ propertyName }) => propertyName === "Invisible in Operation").length]), Array(4).fill(["LED", 1]));

    const vertical = await monitor({ width: 20, height: 80, horizontal: false, labels: labels(["a", "b", "c", "d"]), off_color: color(1, 1, 1) });
    assert.deepEqual(vertical.map(place), [0, 1, 2, 3].map(index => [10, 20 + 20 * index, 20, 20]));
    // the lowest bit is the last one
    assert.deepEqual(vertical.map(({ text, itemNames }) => [text.bit, ...itemNames]), [[5, "d", "d"], [4, "c", "c"], [3, "b", "b"], [2, "a", "a"]]);
    assert.deepEqual([0b1000, 0b10000, 0].map(A => vertical.map(led => fillOf(draw(led, { A })) === "rgba(60,255,60,1)")), [[false, false, true, false], [false, true, false, false], [false, false, false, false]]);
    assert.equal(new Set(vertical.map(({ groupNames }) => groupNames.join())).size, 1);
    assert.notEqual(vertical[0].groupNames[0], undefined);

    const horizontal = await monitor({ width: 400, height: 40, bitReverse: true });
    assert.deepEqual(horizontal.map(({ text }) => text.bit), [2, 3, 4, 5]);
    // turned by 90 degrees, so that a label is read from below. The place on the screen is 100 x 40.
    assert.deepEqual([horizontal[1].style.transform, ...place(horizontal[1])], ["rotate(270deg)", 140, -10, 40, 100]);
});

// ------------------------- groups and tabs -------------------------

const inside = widget("rectangle", { x: 5, y: 6, width: 10, height: 10 });

test("the four styles of a group have their lines, title and widgets at the same place", async t => {
    const properties = { name: "Pumps", x: 100, y: 200, width: 170, height: 120, line_color: color(1, 2, 3), foreground_color: color(4, 5, 6) };
    const group = async (style, more, version = "3.0.0") => convert(t, widget("group", { ...properties, style, ...more }, inside, version));

    // 0: a line around it, 9 pixels inside, and the title in it. TDM draws its upper line 7 pixels, half a font size, below the top.
    const [box, boxChild, ...none] = await group(0, { transparent: true });
    assert.deepEqual([place(box), position(boxChild), none], [[109, 202, 152, 109], [100 + 18 + 5, 200 + 18 + 6], []]);
    assert.deepEqual([box.items[0].name, box.style.color], ["Pumps", "rgba(4, 5, 6, 1)"]);
    // the background goes beyond the lines, and is moved together with the group
    const [background, filledBox] = await group(0, { background_color: color(7, 8, 9) });
    assert.deepEqual([background.type, place(background), background.text.lineWidth, background.text.fillColor], ["Rectangle", [100, 200, 170, 120], 0, "rgba(7, 8, 9, 1)"]);
    assert.deepEqual([place(filledBox), filledBox.groupNames, filledBox.groupNames.length], [place(box), background.groupNames, 1]);

    // 1: a title bar of the color of the lines
    const [frame, title, titleChild] = await group(1);
    const outer = ({ style: { left, top, width, height, borderWidth } }) => [left - borderWidth, top - borderWidth, width + 2 * borderWidth, height + 2 * borderWidth];
    assert.deepEqual([outer(frame), frame.style.borderColor, position(titleChild)], [[100, 200, 170, 120], "rgba(1, 2, 3, 1)", [100 + 1 + 5, 200 + 1 + 18 + 6]]);
    assert.deepEqual([title.type, title.text.text, outer(title)], ["Label", "Pumps", [101, 201, 168, 18]]);
    assert.deepEqual([title.style.backgroundColor, title.style.borderColor, title.style.color], ["rgba(1, 2, 3, 1)", "rgba(1, 2, 3, 1)", "rgba(4, 5, 6, 1)"]);

    // 2: lines only
    const [line, lineChild] = await group(2);
    assert.deepEqual([outer(line), line.style.borderWidth, line.style.borderColor, position(lineChild)], [[100, 200, 170, 120], 1, "rgba(1, 2, 3, 1)", [106, 207]]);

    // 3: nothing
    const [invisible, invisibleChild] = await group(3);
    assert.deepEqual([outer(invisible), invisible.style.borderWidth, position(invisibleChild)], [[100, 200, 170, 120], 0, [105, 206]]);
    for (const { style } of [frame, line, invisible]) assert.equal(style.color, "rgba(0,0,0,0)");

    // version 2 had the lines in the color of the text, and the title in the color of the background
    const old = { line_color: "", background_color: color(7, 8, 9) };
    const [oldFrame, oldTitle] = await group(1, old, "2.0.0");
    assert.deepEqual([oldFrame.style.borderColor, oldTitle.style.backgroundColor, oldTitle.style.color], ["rgba(4, 5, 6, 1)", "rgba(4, 5, 6, 1)", "rgba(7, 8, 9, 1)"]);
    assert.equal((await group(2, old, "2.0.0"))[0].style.borderColor, "rgba(4, 5, 6, 1)");
});

test("groups inside of groups move their widgets together", async t => {
    const inner = widget("group", { x: 10, y: 20, style: 2 }, inside);
    const [, , rectangle] = await convert(t, widget("group", { x: 100, y: 200, style: 0, transparent: true, font: font("Arial", 20) }, inner));
    assert.deepEqual(position(rectangle), [100 + 26 + 10 + 1 + 5, 200 + 26 + 20 + 1 + 6]);
});

test("the title of a group shows the values of its macros", async t => {
    const [group] = await convert(t, widget("group", { name: "Pump $(N)", x: 10, y: 10, transparent: true }));
    const display = openDisplay([group], { mode: operating, macros: [["N", "7"]] });
    display.get(group.widgetKey).setMacros?.(new (require("../dist/common/Macros").Macros)([["N", "7"]]));
    assert.match(renderToStaticMarkup(display.get(group.widgetKey).getElement()), />Pump 7</);
});

test("the widgets on tabs are below or beside the tabs", async t => {
    const tabs = async properties => convert(t, widget("tabs", { x: 100, y: 200, tabs: `<tab><name>A</name><children>${inside}</children></tab>`, ...properties }));
    const offset = async properties => {
        const [, child] = await tabs(properties);
        return [child.style.left - 105, child.style.top - 206];
    };
    assert.deepEqual([await offset({}), await offset({ tab_height: 50 })], [[2, 38], [2, 58]]);
    // the tabs are as high as their text at least
    assert.deepEqual([await offset({ tab_height: 10 }), await offset({ tab_height: 0 }), await offset({ tab_height: 10, font: font("Arial", 18) })], [[2, 25], [2, 25], [2, 29]]);
    assert.deepEqual([await offset({ direction: 1 }), await offset({ direction: 1, tab_height: 50 })], [[38, 2], [58, 2]]);
    // the names of vertical tabs are above, where nothing is in their way
    assert.deepEqual(place((await tabs({ direction: 1 }))[0]), [100, 186, 400, 314]);
    const [top, topChild] = await tabs({ direction: 1, y: 4 });
    assert.deepEqual([top.style.top, topChild.style.top], [0, 4 + 2 + 10 + 6]);
});

test("the names of tabs are visible on their background", async t => {
    const nameColor = async properties => (await convertOne(t, "tabs", properties)).style.color.replaceAll(" ", "");
    assert.deepEqual([await nameColor({}), await nameColor({ background_color: color(0, 0, 0) }), await nameColor({ background_color: color(210, 210, 210) })],
        ["rgba(0,0,0,1)", "rgba(255,255,255,1)", "rgba(0,0,0,1)"]);
});

test("navigation tabs without a size are not shown", async t => {
    const tabs = "<tab><name>A</name><file>a.bob</file></tab><tab><name>B</name><file>b.bob</file></tab>";
    const navtabs = properties => convertOne(t, "navtabs", { width: 300, height: 200, tabs, ...properties });
    const hidden = await navtabs({ tab_width: 0, tab_height: 0 });
    assert.deepEqual([hidden.text.showTab, ...place(hidden)], [false, 6, 6, 288, 188]);
    const shown = await navtabs({});
    assert.deepEqual([shown.text.showTab, shown.text.tabPosition, ...place(shown)], [true, "left", 106, 6, 188, 188]);
});

test("navigation tabs open the requested page first and still allow manual selection", async t => {
    const tabs = ["A", "B", "C"].map(name =>
        `<tab><name>${name}</name><file>${name}.bob</file><macros><P>${name}</P></macros></tab>`
    ).join("");
    const convertTabs = properties => convertOne(t, "navtabs", { tabs, ...properties });
    const [a, b, c] = (await convertTabs({})).displays;
    const tdl = await convertTabs({ active_tab: 1 });
    assert.deepEqual(tdl.displays, [b, a, c]);
    assert.deepEqual(tdl.rules, []);

    const display = openDisplay([tdl], { mode: editing });
    display.root.getDisplayWindowClient().getTdlFolder = () => "/displays";
    display.setMode(operating);
    display.get(tdl.widgetKey).selectTab(2, false, true);
    const requests = display.requests.filter(({ event }) => event === "read-embedded-display-tdl");
    assert.deepEqual(requests.map(({ data }) => [data.tdlFileName, Object.fromEntries(data.macros).P]), [["B.bob", "B"], ["C.bob", "C"]]);

    for (const active_tab of [0, -1, 1.5, "invalid"]) {
        assert.deepEqual((await convertTabs({ active_tab })).displays, [a, b, c]);
    }
    for (const active_tab of [2, 9]) {
        assert.deepEqual((await convertTabs({ active_tab })).displays, [c, a, b]);
    }
    assert.deepEqual((await convertOne(t, "navtabs", { tabs: "", active_tab: 2 })).displays, []);
    // the number can be a macro of the display, or have a default value
    const withMacros = async (macros, active_tab) => (await convert(t, macros + widget("navtabs", { tabs, active_tab })))[0].displays;
    assert.deepEqual(await withMacros("<macros><T>1</T></macros>", "$(T)"), [b, a, c]);
    assert.deepEqual(await withMacros("", "$(T=2)"), [c, a, b]);
});

test("an embedded display without a file shows nothing", async t => {
    for (const properties of [{}, { file: "", macros: "<A>1</A>" }]) {
        const { displays, style } = await convertOne(t, "embedded", properties);
        assert.deepEqual([displays, style.backgroundColor], [[], "rgba(255, 255, 255, 0)"]);
    }
});

// ------------------------- templates -------------------------

const instances = names => names.map(name => `<instance><macros>${name === "" ? "" : `<N>${name}</N>`}</macros></instance>`).join("");

/** Where the instances of a template are in operating mode, by the value of their macro N */
function rowPlaces(widgets) {
    const display = openDisplay(structuredClone(widgets), { mode: editing });
    display.root.getDisplayWindowClient().getTdlFolder = () => "/displays";
    display.setMode(operating);
    const places = {};
    for (const { type, widgetKey } of widgets) {
        if (type !== "Repeater") continue;
        for (const rowKey of display.get(widgetKey).getGeneratedWidgetKeys()) {
            const row = display.get(rowKey);
            const name = new Map(row.getAllMacros().getArr()).get("N");
            (places[name] ??= []).push([row.getStyle().left, row.getStyle().top]);
        }
    }
    return places;
}

test("the instances of a template are as far apart as the template is large", async t => {
    const line = "<width>100</width><height>30</height>" + widget("label", { x: 5, y: 5, width: 60, text: "$(N)" }) + widget("textupdate", { x: 70, y: 5, width: 20, pv_name: "$(N)" });
    const template = properties => convert(t, widget("template", { x: 100, y: 200, file: "part.bob", instances: instances(["a", "b", "c", "d", "e"]), ...properties }), { "part.bob": line });
    const rows = await template({ gap: 3 });
    assert.deepEqual(rows.map(({ type }) => type), ["Repeater", "Label", "TextUpdate"]);
    const firsts = places => Object.fromEntries(Object.entries(places).map(([name, [first]]) => [name, first]));
    assert.deepEqual(firsts(rowPlaces(rows)), { a: [105, 205], b: [105, 238], c: [105, 271], d: [105, 304], e: [105, 337] });

    // columns, each of them is a Repeater with the display in its rows
    const horizontal = await template({ horizontal: true });
    assert.deepEqual(firsts(rowPlaces(horizontal)), { a: [100, 200], b: [210, 200], c: [320, 200], d: [430, 200], e: [540, 200] });
    assert.deepEqual(horizontal[1].displays, [{ tdlFileName: "part.bob", name: "", isWebpage: false, macros: [] }]);
    assert.deepEqual(firsts(rowPlaces(await template({ horizontal: true, wrap_count: 2 }))), { a: [100, 200], b: [210, 200], c: [100, 240], d: [210, 240], e: [100, 280] });
    assert.deepEqual(firsts(rowPlaces(await template({ wrap_count: 2 }))), { a: [100, 200], b: [100, 240], c: [210, 200], d: [210, 240], e: [320, 200] });
});

test("a template with widgets below each other keeps its layout", async t => {
    const part = "<width>100</width><height>60</height>" + widget("label", { y: 0 }) + widget("label", { y: 30 });
    const template = more => widget("template", { x: 100, y: 200, file: "part.bob", instances: instances(["a", ""]), ...more });
    const widgets = await convert(t, template(), { "part.bob": part });
    // a Repeater would put both labels at the same height
    assert.deepEqual(widgets.map(({ type }) => type), ["Repeater", "EmbeddedDisplay"]);
    assert.deepEqual(place(widgets[1]), [100, 200, 100, 60]);
    // an instance without macros is shown, too
    assert.deepEqual(rowPlaces(widgets), { a: [[100, 200]], undefined: [[100, 270]] });
    // the same inside of a group
    const inGroup = await convert(t, widget("group", { x: 10, y: 20, style: 3 }, template()), { "part.bob": part });
    assert.deepEqual(rowPlaces(inGroup), { a: [[110, 220]], undefined: [[110, 290]] });
});

test("a template in another folder finds the displays of its macros", async t => {
    const values = { NEAR: "pumps/a.bob", FAR: "/opi/a.bob", WEB: "https://host/a.bob", MACRO: "$(DIR)/a.bob", TEXT: "valve" };
    const instance = `<instance><macros>${xml(values)}</macros></instance>`;
    const macrosOf = async (file, part) => (await convert(t, widget("template", { file, instances: instance }), { [file]: part }))[0].widgetsMacros[0];
    const line = `<width>100</width><height>20</height>${widget("label")}`, two = line + widget("label", { y: 30 });
    // Phoebus looks for them in the folder of the display with the template, an Embedded Display in that of the template
    assert.deepEqual(await macrosOf("parts/small/two.bob", two), Object.entries({ ...values, NEAR: "../../pumps/a.bob" }));
    assert.deepEqual(await macrosOf("two.bob", two), Object.entries(values));
    // these widgets are a part of the display itself
    assert.deepEqual(await macrosOf("parts/line.bob", line), Object.entries(values));
});

// ------------------------- the first version of the files -------------------------

test("widgets of BOY are read as Phoebus does", async t => {
    const old = (type, properties, content = "", version = "1.0.0") => `<widget typeId="org.csstudio.opibuilder.widgets.${type}" version="${version}">${xml(properties)}${content}</widget>`;
    const at = { x: 10, y: 20, width: 100, height: 40 };
    const one = async (...args) => {
        const widgets = await convert(t, old(...args));
        assert.equal(widgets.length, 1);
        return widgets[0];
    };

    const label = await one("Label", { ...at, text: "A", border_style: 1, border_width: 2, rotation_angle: 90, font: '<opifont.name fontName="Arial" height="10.1" style="1">Mine</opifont.name>' });
    // turned to the right, with the border inside, and in the middle
    assert.deepEqual([label.style.transform, label.text.verticalAlign, label.style.borderWidth], ["rotate(90deg)", "center", 2]);
    assert.deepEqual([label.style.fontFamily, label.style.fontSize, label.style.fontWeight], ["Arial", 10, "bold"]);
    assert.deepEqual(place(label), [42, -8, 36, 96]);
    // most labels have a border width, but no border
    assert.deepEqual((({ style }) => [style.borderWidth, style.width])(await one("Label", { ...at, border_style: 0, border_width: 1 })), [0, 100]);
    assert.equal((await one("Label", { font: '<fontdata fontName="Arial" height="12" style="0" pixels="true"/>' })).style.fontSize, 12);

    const update = await one("TextUpdate", { pv_name: "A", format_type: 3, precision: 2, precision_from_pv: true });
    assert.deepEqual([update.type, update.text.format, update.text.scale], ["TextUpdate", "hexadecimal", -1]);
    // used as a label
    assert.deepEqual((({ type, text }) => [type, text.text])(await one("TextUpdate", { pv_name: "", text: "Hello" })), ["Label", "Hello"]);
    assert.equal((await one("TextInput", { pv_name: "A" }, "", "2.0.0")).type, "TextEntry");
    // an input box has a frame, with and without a border
    const frame = async properties => (({ style }) => [style.borderWidth, style.borderColor.replaceAll(" ", ""), ...place({ style })])(await one("TextInput", { ...at, pv_name: "A", border_color: color(0, 128, 255), ...properties }));
    assert.deepEqual(await frame({ border_style: 3, border_width: 1 }), [1, "rgba(0,0,0,1)", 10, 20, 100, 40]);
    assert.deepEqual(await frame({ border_style: 1, border_width: 2 }), [2, "rgba(0,128,255,1)", 12, 22, 96, 36]);

    const rectangle = await one("Rectangle", { ...at, line_width: 0, border_style: 9, border_width: 3, border_color: color(1, 2, 3) });
    assert.deepEqual([rectangle.text.lineWidth, rectangle.text.lineStyle, rectangle.text.lineColor], [3, "dashed", "rgba(1, 2, 3, 1)"]);
    const polyline = await one("polyline", { ...at, background_color: color(1, 2, 3), points: '<point x="10" y="20"/><point x="110" y="60"/>' });
    assert.deepEqual([polyline.pointsX, polyline.pointsY, polyline.text.lineColor], [[0, 100], [0, 40], "rgba(1, 2, 3, 1)"]);
    assert.equal((await one("Image", { image_file: "a.png", stretch_to_fit: true })).text.fileName, "a.png");
    assert.equal((await one("LED", { pv_name: "A", square_led: true })).text.shape, "square");
    const states = await one("LED", { pv_name: "A", state_count: 2, state_value_0: 3, state_label_0: "x", state_value_1: 5, state_label_1: "y", state_label_fallback: "z" });
    assert.deepEqual([states.type, states.itemValues, states.itemNames, states.text.fallbackText], ["LEDMultiState", [3, 5], ["x", "y"], "z"]);

    const embedded = await one("linkingContainer", { opi_file: "a.opi", resize_behaviour: 0 });
    assert.deepEqual([embedded.displays[0].tdlFileName, embedded.text.resize], ["a.bob", "fit"]);
    const [group, child] = await convert(t, old("groupingContainer", { ...at, border_style: 0 }, old("Label", { x: 1, y: 2 })));
    assert.deepEqual([group.type, group.style.borderWidth, child.type, position(child)], ["Group", 0, "Label", [11, 22]]);
    const content = old("groupingContainer", {}, old("Label", { x: 1, y: 2 }));
    const [tabs, tabChild] = await convert(t, old("tab", { ...at, tab_count: 2, tab_0_title: "One", minimum_tab_height: 40 }, content));
    assert.deepEqual([tabs.items.map(({ name }) => name), position(tabChild)], [["One", "Tab 2"], [13, 70]]);

    const button = await one("ActionButton", { actions: '<action type="OPEN_DISPLAY"><path>b.opi</path><mode>1</mode></action><action type="WRITE_PV"><pv_name>A</pv_name><value>1</value></action>' }, "", "2.0.0");
    assert.deepEqual(button.actions.map(({ type, fileName, channelName }) => [type, fileName ?? channelName]), [["OpenDisplay", "b.bob"], ["WritePV", "A"]]);
    assert.equal((await one("MenuButton", { pv_name: "A", actions_from_pv: true })).type, "ComboBox");
});

test("a widget that TDM does not have is reported and leaves the others where they are", async t => {
    const warn = t.mock.method(Log, "warn", () => {});
    const unknown = ["table", "array", "clock", "digital_clock", "3dviewer"];
    const widgets = await convert(t, unknown.map(type => widget(type, { name: `My ${type}` }) + widget("label", { x: 7, text: type })).join(""));
    assert.deepEqual(widgets.map(({ type, text, style }) => [type, text.text, style.left]), unknown.map(type => ["Label", type, 7]));
    assert.deepEqual(warn.mock.calls.map(call => call.arguments.join(" ")), unknown.map(type => `Skip converting Phoebus widget ${type} "My ${type}"`));
});
