const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, readdirSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { Log } = require("../dist/common/Log");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { BobPropertyConverter } = require("../dist/mainProcess/file/BobPropertyConverter");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
const { verifyWidgetTdl } = require("../dist/common/types/type_widget_tdl");

function folder(t, files) {
    const dir = mkdtempSync(join(tmpdir(), "tdm-phoebus-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    return dir;
}

const widget = (type, content = "") => `<widget type="${type}" version="2.0.0">${content}</widget>`;
const display = content => `<?xml version="1.0" encoding="UTF-8"?><display version="2.0.0">${content}</display>`;

// Read "main.bob" with this content and return all widgets but the Canvas.
async function convert(t, content, { files = {}, suffix = false } = {}) {
    const dir = folder(t, { "main.bob": display(content), ...files });
    const { tdl } = await FileReader.readTdlFile(join(dir, "main.bob"), undefined, undefined, suffix);
    assert.equal(Object.values(tdl)[0].type, "Canvas");
    return Object.values(tdl).slice(1);
}

const readCanvas = async (t, content) => {
    const dir = folder(t, { "main.bob": display(content) });
    return (await FileReader.readTdlFile(join(dir, "main.bob"))).tdl.Canvas;
};

const convertOne = async (t, ...args) => {
    const widgets = await convert(t, widget(...args));
    assert.equal(widgets.length, 1, args.join());
    verifyWidgetTdl(normalizeWidgetTdl(widgets[0]));
    return widgets[0];
};

test("displays without widgets open", async t => {
    assert.deepEqual(await convert(t, ""), []);
    assert.deepEqual(await convert(t, "<name>Empty</name><width>300</width>"), []);
    const dir = folder(t, { "bare.bob": "<display/>" });
    assert.deepEqual(Object.keys((await FileReader.readTdlFile(join(dir, "bare.bob"))).tdl), ["Canvas"]);
});

test("a widget that cannot be converted does not take the others along", async t => {
    const error = t.mock.method(Log, "error", () => {});
    const broken = widget("action_button", "<name>Bad</name><actions><action/></actions>");
    const good = widget("label", "<text>good</text>");
    const widgets = await convert(t, good + broken + good + widget("tabs", `<tabs><tab><name>A</name><children>${broken + good}</children></tab></tabs>`));
    assert.deepEqual(widgets.map(w => w.type), ["Label", "Label", "Group", "Label"]);
    assert.deepEqual(widgets[2].items.map(item => item.widgetKeys), [[widgets[3].widgetKey]]);
    assert.equal(error.mock.callCount(), 2);
    assert.match(error.mock.calls[0].arguments.join(" "), /action_button "Bad"/);
    // the same for a widget of an old file, which gets the present form first
    const old = '<widget typeId="org.csstudio.opibuilder.widgets.polyline"><name>Old</name><points><point/></points></widget>';
    assert.deepEqual((await convert(t, good + old + good)).map(w => w.type), ["Label", "Label"]);
    assert.match(error.mock.calls[2].arguments.join(" "), /polyline "Old"/);
});

test("a StripTool file has the period of its redraws", async t => {
    const period = async line => {
        const dir = folder(t, { "a.stp": `StripConfig 1.2\n${line}\nStrip.Curve.0.Name A\n` });
        return Object.values((await FileReader.readTdlFile(join(dir, "a.stp"))).tdl)[1].text.updatePeriod;
    };
    assert.deepEqual([await period("Strip.Time.RefreshInterval 3.000000"), await period("Strip.Time.RefreshInterval 0"), await period("")], [3, 1, 1]);
});

test("empty lists and missing optional elements are accepted", async t => {
    const error = t.mock.method(Log, "error", () => {});
    const cases = [
        ["byte_monitor", "<labels/>"],
        ["combo", "<items/>"],
        ["choice", "<items></items>"],
        ["radio", "<items/>"],
        ["symbol", "<symbols/>"],
        ["text-symbol", "<symbols></symbols>"],
        ["multi_state_led", "<states/>"],
        ["action_button", '<actions execute_as_one="true"></actions>'],
        ["action_button", '<actions><action type="execute"><script file="a.py"/></action><action type="open_file"/><action type="write_pv"/><action type="command"/><action type="open_webpage"/><action type="open_display"/></actions>'],
        ["stripchart", "<y_axes/><traces/>"],
        ["stripchart", "<y_axes><y_axis/></y_axes><traces><trace><y_pv>a</y_pv></trace></traces>"],
        ["xyplot", "<x_axis/><y_axes/><traces/>"],
        ["xyplot", "<y_axes><y_axis/></y_axes><traces><trace><y_pv>a</y_pv></trace></traces>"],
        ["image", "<color_map/>"],
        ["image", '<color_map><section value="0" red="0" green="0" blue="0"/></color_map>'],
        ["tabs", "<tabs/>"],
        ["tabs", "<tabs><tab/></tabs>"],
        ["navtabs", "<tabs/>"],
        ["navtabs", "<tabs><tab><file>a.bob</file></tab></tabs>"],
        ["template", "<instances/>"],
        ["template", "<instances><instance/></instances>"],
        ["polygon", "<points/>"],
    ];
    for (const [type, content] of cases) {
        assert.equal((await convert(t, widget(type, content))).length, 1, type + content);
    }
    const plots = { "a.plt": "<databrowser><axes/><pvlist/></databrowser>", "b.plt": "<databrowser/>", "c.plt": "<databrowser><pvlist><formula/></pvlist></databrowser>" };
    const dir = folder(t, plots);
    for (const name of Object.keys(plots)) {
        const { tdl } = await FileReader.readTdlFile(join(dir, name));
        assert.deepEqual(Object.values(tdl)[1].yAxes, [], name);
    }
    const led = await convertOne(t, "multi_state_led", '<states><state><color><color red="1" green="2" blue="3"/></color></state><state><value>7</value><label></label><color><color red="1" green="2" blue="3"/></color></state></states>');
    assert.deepEqual([led.itemNames, led.itemValues], [["State 1", ""], [0, 7]]);
    assert.equal(error.mock.callCount(), 0);
});

test("values that come from a widget class are read like other values", async t => {
    const label = await convertOne(t, "label", '<text use_class="true">Hello</text><wrap_words use_class="true">true</wrap_words><visible use_class="true">true</visible><width use_class="true">77</width><height>40</height>');
    assert.deepEqual([label.text.text, label.text.wrapWord, label.text.invisibleInOperation, label.style.width], ["Hello", true, false, 77]);
    const combo = await convertOne(t, "combo", '<items><item use_class="true">A</item><item>B</item></items>');
    assert.deepEqual(combo.itemNames, ["A", "B"]);
});

test("colors without numbers are looked up by their name", async t => {
    const label = await convertOne(t, "label", '<foreground_color><color name="MAJOR"/></foreground_color><transparent>false</transparent><background_color><color name="Read_Background"/></background_color>');
    assert.deepEqual([label.style.color, label.style.backgroundColor], ["rgba(255, 0, 0, 1)", "rgba(240, 240, 240, 1)"]);
    const unknown = await convertOne(t, "label", '<foreground_color><color name="Mine"/></foreground_color>');
    assert.equal(unknown.style.color, "rgba(0, 0, 0, 1)");
});

test("arcs and ellipses are filled unless they are transparent", async t => {
    for (const type of ["arc", "ellipse"]) {
        const radius = type === "arc" ? "radius" : "none";
        for (const [content, fill, showRadius] of [["", true, radius], ["<transparent>false</transparent>", true, radius], ["<transparent>true</transparent>", false, "none"]]) {
            const { text } = await convertOne(t, type, content);
            assert.deepEqual([text.fill, text.showRadius], [fill, showRadius], type + content);
        }
    }
});

test("XY Plot has one X scale independent of autoscale and the Y scale of each trace", async t => {
    const traces = `<y_axes><y_axis><log_scale>true</log_scale></y_axis><y_axis><log_scale>false</log_scale></y_axis></y_axes>
        <traces><trace><x_pv>X</x_pv><y_pv>A</y_pv><axis>0</axis></trace><trace><y_pv>B</y_pv><axis>1</axis></trace></traces>`;
    for (const [value, autoScale, expected] of [
        ["true", false, "Log10"], ["1", true, "Log10"], ["false", true, "Linear"], ["invalid", false, "Linear"],
    ]) {
        const x = `<x_axis><log_scale>${value}</log_scale><autoscale>${autoScale}</autoscale><minimum>0.01</minimum><maximum>1000</maximum></x_axis>`;
        const { xAxis, yAxes } = await convertOne(t, "xyplot", x + traces);
        assert.deepEqual([xAxis.displayScale, xAxis.autoScale, xAxis.valMin, xAxis.valMax], [expected, autoScale, 0.01, 1000], x);
        assert.deepEqual(yAxes.map(axis => axis.displayScale), ["Log10", "Linear"]);
    }
});

test("an older XY Plot TDL without an X scale stays linear", async t => {
    const tdl = await convertOne(t, "xyplot", "<x_axis><minimum>-7</minimum><autoscale>true</autoscale></x_axis>");
    delete tdl.xAxis.displayScale;
    const restored = normalizeWidgetTdl(tdl);
    verifyWidgetTdl(restored);
    assert.deepEqual(restored.xAxis, { ...tdl.xAxis, displayScale: "Linear" });
});

test("properties that Phoebus leaves out get the Phoebus default", async t => {
    const size = tdl => [tdl.style.width, tdl.style.height];
    assert.equal((await convertOne(t, "led")).text.bit, -1);
    assert.equal((await convertOne(t, "led", "<bit>3</bit>")).text.bit, 3);
    assert.equal((await convertOne(t, "multi_state_led")).text.fallbackText, "Err");
    assert.equal((await convertOne(t, "spinner")).text.showUnit, false);
    // there is space for one line only
    assert.equal((await convertOne(t, "textupdate")).text.wrapWord, false);
    assert.equal((await convertOne(t, "textupdate", "<height>40</height>")).text.wrapWord, true);
    assert.equal((await convertOne(t, "picture")).text.stretchToFit, false);
    assert.match((await convertOne(t, "symbol")).style.backgroundColor, /, ?0\)$/);
    const image = await convertOne(t, "image");
    assert.deepEqual([image.text.zMin, image.text.zMax], [0, 255]);
    const strip = await convertOne(t, "stripchart");
    assert.deepEqual([size(strip), strip.text.title], [[400, 300], ""]);
    assert.deepEqual(size(await convertOne(t, "tabs")), [400, 300]);
    const xyplot = await convertOne(t, "xyplot");
    assert.deepEqual([size(xyplot), xyplot.text.showLegend, xyplot.channelNames, xyplot.yAxes], [[400, 300], true, [], []]);
    assert.deepEqual(xyplot.xAxis, { label: "X", valMin: 0, valMax: 100, autoScale: false, displayScale: "Linear", showGrid: false, numGrids: 5 });
    // a number of decimals below 0 means the precision of the PV
    assert.equal((await convertOne(t, "meter")).text.scale, -1);
    assert.equal((await convertOne(t, "meter", "<precision>2</precision>")).text.scale, 2);
    for (const type of ["action_button", "bool_button", "checkbox", "led", "meter", "tank", "textupdate", "textentry"]) {
        assert.equal((await convertOne(t, type)).text.alarmBorder, true, type);
    }
    assert.deepEqual((await convertOne(t, "bool_button")).itemColors, ["rgba(60, 100, 60, 1)", "rgba(60, 255, 60, 1)"]);
    assert.deepEqual((await convertOne(t, "slide_button")).itemColors, ["rgba(210, 210, 210, 1)", "rgba(0, 255, 0, 1)"]);
    const { text: choice } = await convertOne(t, "choice");
    assert.deepEqual([choice.unselectedBackgroundColor, choice.selectedBackgroundColor], ["rgba(210, 210, 210, 1)", "rgba(174, 174, 174, 1)"]);
    for (const type of ["symbol", "text-symbol"]) {
        assert.equal((await convertOne(t, type, "<transparent>false</transparent>")).style.backgroundColor, "rgba(255, 255, 255, 1)", type);
    }
    assert.equal((await convertOne(t, "embedded", "<border_width>2</border_width>")).style.borderColor, "rgba(0, 0, 0, 1)");
    const canvas = await readCanvas(t, "");
    assert.equal(canvas.gridColor, "rgba(128,128,128,0.1)");
    // a text symbol without symbols is a smiley for every value
    const symbol = await convertOne(t, "text-symbol");
    assert.deepEqual([symbol.itemNames, symbol.itemValues, symbol.text.fallbackText], [["\u263A"], [0], "\u263A"]);
    // the title of a group is its name
    assert.deepEqual((await convertOne(t, "group", "<transparent>true</transparent>")).items.map(item => item.name), [""]);
    assert.deepEqual((await convertOne(t, "tabs")).items.map(item => item.name), ["Tab 1", "Tab 2"]);
    assert.deepEqual((await convertOne(t, "tabs", "<tabs><tab/><tab><name>B</name></tab></tabs>")).items.map(item => item.name), ["Tab 1", "B"]);
    assert.deepEqual((await convertOne(t, "navtabs", "<tabs><tab/></tabs>")).displays.map(item => item.name), ["Tab 1"]);
});

test("the elements of lists get their own defaults", async t => {
    const error = t.mock.method(Log, "error", () => {});
    const led = await convertOne(t, "multi_state_led", "<states><state/><state/><state><value>$(V)</value></state></states>");
    assert.deepEqual(led.itemColors, ["rgba(60, 100, 60, 1)", "rgba(0, 255, 0, 1)", "rgba(10, 0, 80, 1)"]);
    assert.deepEqual(led.itemValues, [0, 1, 2]);
    const traces = "<y_axes><y_axis/></y_axes><traces><trace/><trace/></traces>";
    const axes = tdl => tdl.yAxes.map(axis => [axis.lineColor, axis.lineWidth, axis.valMin, axis.valMax]);
    const strip = await convertOne(t, "stripchart", traces);
    assert.deepEqual(axes(strip), [["rgba(0, 0, 255, 1)", 2, 0, 100], ["rgba(255, 0, 0, 1)", 2, 0, 100]]);
    assert.deepEqual(strip.yAxes.map(axis => axis.show), [true, true]);
    const xyplot = await convertOne(t, "xyplot", `<x_axis/>${traces}`);
    assert.deepEqual(axes(xyplot), [["rgba(0, 0, 255, 1)", 1, 0, 100], ["rgba(255, 0, 0, 1)", 1, 0, 100]]);
    assert.deepEqual([xyplot.yAxes[0].pointSize, xyplot.xAxis.valMax, xyplot.xAxis.label], [10, 100, "X"]);
    const green = "<pv><color><red>0</red><green>255</green><blue>0</blue></color></pv>";
    const dir = folder(t, { "p.plt": `<databrowser><axes><axis/></axes><pvlist><pv><name>a</name></pv>${green}<pv/></pvlist></databrowser>` });
    const browserAxes = Object.values((await FileReader.readTdlFile(join(dir, "p.plt"))).tdl)[1].yAxes;
    const [axis] = browserAxes;
    assert.deepEqual([axis.show, axis.lineWidth, axis.bufferSize, axis.valMax], [true, 2, 5000, 10]);
    // a PV without a color gets the first one that is not used yet
    assert.deepEqual(browserAxes.map(({ lineColor }) => lineColor), ["rgba(255, 0, 0, 1)", "rgba(0, 255, 0, 1)", "rgba(0, 0, 255, 1)"]);
    assert.equal(error.mock.callCount(), 0);
});

test("yes and no are read as in Phoebus, everything else gives the default", async t => {
    const isVisible = async value => !(await convertOne(t, "label", `<visible>${value}</visible>`)).text.invisibleInOperation;
    const isFilled = async value => (await convertOne(t, "rectangle", `<transparent>${value}</transparent>`)).text.fill;
    for (const yes of ["true", "TRUE", "Yes", "1"]) {
        assert.deepEqual([await isVisible(yes), await isFilled(yes)], [true, false], yes);
    }
    for (const no of ["false", "False", "no", "0"]) {
        assert.deepEqual([await isVisible(no), await isFilled(no)], [false, true], no);
    }
    // by default a label is visible and a rectangle is not transparent
    for (const other of ["", "$(M)", "\n  true\n"]) {
        assert.deepEqual([await isVisible(other), await isFilled(other)], [true, true], JSON.stringify(other));
    }
    // the default depends on the widget
    const rotation = async type => (await convertOne(t, type, "<horizontal>$(M)</horizontal>")).style.transform;
    assert.deepEqual([await rotation("progressbar"), await rotation("tank")], ["rotate(90deg)", "rotate(0deg)"]);
});

test("a number that is empty or a macro gives the default", async t => {
    const macro = names => names.map(name => `<${name}>$(M)</${name}>`).join("");
    const update = await convertOne(t, "textupdate", macro(["x", "width", "height"]) + "<precision></precision>");
    assert.deepEqual([update.style.left, update.style.width, update.style.height, update.text.scale], [0, 100, 20, -1]);
    const slider = await convertOne(t, "scaledslider", macro(["width", "minimum", "maximum", "increment"]));
    assert.deepEqual([slider.style.width, slider.text.minPvValue, slider.text.maxPvValue, slider.text.stepSize], [400, 0, 100, 1]);
    assert.equal((await convertOne(t, "led", macro(["bit"]))).text.bit, -1);
});

test("check boxes and slide buttons always show their label", async t => {
    for (const type of ["checkbox", "slide_button"]) {
        for (const [content, label] of [["", "Label"], ["<label>Pump</label>", "Pump"], ["<label></label>", ""]]) {
            const tdl = await convertOne(t, type, content);
            assert.deepEqual([tdl.itemNames, tdl.itemValues, tdl.text.fallbackText], [[label, label], [0, 1], label], type + content);
            // not the names of the states of the PV
            assert.equal(tdl.text.useChannelItems, false, type);
        }
    }
});

test("actions without a description have the names that Phoebus gives them", async t => {
    const types = ["open_display", "write_pv", "command", "open_webpage"];
    const labels = async description => (await convertOne(t, "action_button", `<actions>${types.map(type => `<action type="${type}">${description}</action>`).join("")}</actions>`)).actions.map(a => a.label);
    assert.deepEqual(await labels(""), ["Open Display", "Write PV", "Execute Command", "Open Web Page"]);
    assert.deepEqual(await labels("<description></description>"), await labels(""));
    assert.deepEqual(await labels("<description>Go</description>"), Array(4).fill("Go"));
    // the button shows the name of its only action
    const text = async actions => (await convertOne(t, "action_button", `<actions>${actions}</actions>`)).text.text;
    assert.equal(await text('<action type="write_pv"/>'), "Write PV");
    assert.equal(await text(""), "EMPTY");
    assert.equal(await text('<action type="write_pv"/>'.repeat(2)), "Choose 1 of 2");
});

test("thermometers keep both limits", async t => {
    const { text } = await convertOne(t, "thermometer", "<limits_from_pv>false</limits_from_pv><minimum>10.0</minimum><maximum>50.0</maximum>");
    assert.deepEqual([text.minPvValue, text.maxPvValue, text.usePvLimits], [10, 50, false]);
});

test("text symbols have one transparent entry per symbol, and use the font", async t => {
    const tdl = await convertOne(t, "text-symbol", '<symbols><symbol>A</symbol><symbol>B</symbol><symbol>C</symbol></symbols><font><font family="Arial" style="BOLD" size="40.0"/></font>');
    assert.deepEqual([tdl.itemNames, tdl.itemValues], [["A", "B", "C"], [0, 1, 2]]);
    assert.deepEqual(tdl.itemColors, Array(3).fill("rgba(0, 0, 0, 0)"));
    assert.deepEqual([tdl.style.fontFamily, tdl.style.fontWeight, tdl.style.fontSize], ["Arial", "bold", 40]);
});

test("every plot trace has an axis, also when the file relies on the default axis", async t => {
    const trace = (name, axis) => `<trace><x_pv>${name}x</x_pv><y_pv>${name}y</y_pv><axis>${axis}</axis><color><color red="1" green="2" blue="3"/></color><visible>true</visible></trace>`;
    const axes = "<y_axes><y_axis><minimum>1.0</minimum><maximum>2.0</maximum><log_scale>true</log_scale><visible>true</visible></y_axis></y_axes>";
    const ranges = tdl => tdl.yAxes.map(axis => [axis.label, axis.valMin, axis.valMax, axis.displayScale]);

    const xyplot = await convertOne(t, "xyplot", `${axes}<traces>${trace("a", 3) + trace("b", 0)}</traces>`);
    assert.deepEqual(xyplot.channelNames, ["ax", "ay", "bx", "by"]);
    assert.deepEqual(ranges(xyplot), [["ay", 0, 100, "Linear"], ["by", 1, 2, "Log10"]]);

    const strip = await convertOne(t, "stripchart", `<traces>${trace("a", 0)}</traces>`);
    assert.deepEqual([strip.channelNames, ranges(strip)], [["ay"], [["ay", 0, 100, "Linear"]]]);
    assert.ok(!("axis" in strip.yAxes[0]));
});

test("polylines keep fractional points and scale the arrow to the line width", async t => {
    const arrow = async content => (await convertOne(t, "polyline", content)).text.arrowLength;
    assert.equal(await arrow(""), 20 / 3 + 2.56);
    assert.equal(await arrow("<line_width>6</line_width>"), 20 / 6 + 2.56);
    assert.equal(await arrow("<line_width>0</line_width><arrow_length>10</arrow_length>"), 10 + 2.56);
    const polygon = await convertOne(t, "polygon", '<points><point x="0.5" y="1.9"/><point x="3.0" y="4"/></points>');
    assert.deepEqual([polygon.pointsX, polygon.pointsY], [[0.5, 3], [1.9, 4]]);
});

test("an unknown rotation step is no rotation, and 90 degrees swap width and height", async t => {
    const box = async step => {
        const { style } = await convertOne(t, "label", `<x>10</x><y>20</y><width>100</width><height>20</height><rotation_step>${step}</rotation_step>`);
        return [style.transform, style.left, style.top, style.width, style.height];
    };
    assert.deepEqual(await box(7), ["rotate(0deg)", 10, 20, 100, 20]);
    assert.deepEqual(await box(1), ["rotate(270deg)", 50, -20, 20, 100]);
    assert.deepEqual(await box(2), ["rotate(180deg)", 10, 20, 100, 20]);
});

test("the target of an open-display action is kept", async t => {
    const sameWindow = async content => (await convertOne(t, "action_button", `<actions><action type="open_display"><file>a.bob</file>${content}</action></actions>`)).actions[0].openInSameWindow;
    const cases = {
        "": true, "<target>replace</target>": true, "<target>REPLACE</target>": true, "<target>tab</target>": false, "<target>window</target>": false,
        // old files
        "<replace>0</replace>": false, "<replace>1</replace>": true, "<replace>2</replace>": false,
        "<mode>0</mode>": true, "<mode>1</mode>": false, "<mode>7</mode>": false,
        "<target>tab</target><replace>1</replace>": false,
    };
    for (const [content, expected] of Object.entries(cases)) {
        assert.equal(await sameWindow(content), expected, content);
    }
});

const plot = '<databrowser><title>Beam</title><axes><axis><visible>false</visible><min>-5.0</min><max>5.0</max></axis></axes><pvlist>'
    + '<pv><display_name>Beam current</display_name><visible>true</visible><name>SR:DCCT</name><axis>0</axis><linewidth>2</linewidth><color><red>1</red><green>2</green><blue>3</blue></color><ring_size>5000</ring_size></pv>'
    + '<pv><display_name>Hidden</display_name><visible>false</visible><name>b</name><axis>0</axis></pv>'
    + '<pv><name>c</name><axis>3</axis></pv></pvlist></databrowser>';

test("data browser files keep all PVs under their own name", async t => {
    const dir = folder(t, { "p.plt": plot });
    const { tdl } = await FileReader.readTdlFile(join(dir, "p.plt"));
    const viewer = Object.values(tdl)[1];
    assert.equal(viewer.text.title, "Beam");
    assert.deepEqual(viewer.channelNames, ["SR:DCCT", "b", "c"]);
    assert.deepEqual(viewer.yAxes.map(axis => [axis.label, axis.show, axis.valMin, axis.valMax]), [["Beam current", true, -5, 5], ["Hidden", false, -5, 5], ["c", true, 0, 10]]);
    assert.equal(viewer.yAxes[0].lineColor, "rgba(1, 2, 3, 1)");
});

test("a trace of one element of a waveform is reported and left out, the first element is an ordinary trace", async t => {
    const trace = (name, index) => `<pv><display_name>${name}</display_name><name>W</name><waveform_index>${index}</waveform_index></pv>`;
    const dir = folder(t, { "p.plt": `<databrowser><pvlist>${trace("Sensor 0", 0)}${trace("Sensor 3", 3)}</pvlist></databrowser>` });
    const missing = t.mock.method(BobPropertyConverter, "reportMissing", () => {}).mock;
    const [, viewer] = Object.values((await FileReader.readTdlFile(join(dir, "p.plt"))).tdl);
    assert.deepEqual([viewer.channelNames, viewer.yAxes.map(({ label }) => label)], [["W"], ["Sensor 0"]]);
    assert.deepEqual(missing.calls.map(({ arguments: [part] }) => part), ['trace "Sensor 3" with element 3 of a waveform in a data browser']);
});

test("files are found next to the display, also from inside of groups and tabs", async t => {
    const inner = widget("databrowser", "<file>p.plt</file>") + widget("template", "<file>part.bob</file><instances><instance><macros><A>1</A></macros></instance></instances>");
    const files = { "p.plt": plot, "part.bob": display("<height>22</height>" + widget("label", "<x>1</x><y>2</y>")) };
    const content = inner + widget("group", `<style>3</style><x>100</x><y>200</y>${inner}`) + widget("tabs", `<tabs><tab><name>A</name><children>${inner}</children></tab></tabs>`);
    const widgets = await convert(t, content, { files });
    const viewers = widgets.filter(w => w.type === "DataViewer");
    assert.deepEqual(viewers.map(w => [w.channelNames.length, w.text.title]), Array(3).fill([3, "Beam"]));
    assert.deepEqual(widgets.filter(w => w.type === "Repeater").map(w => w.widgetKeys.length), [1, 1, 1]);
    const labels = widgets.filter(w => w.type === "Label");
    assert.deepEqual(labels.slice(0, 2).map(w => [w.style.left, w.style.top]), [[1, 2], [101, 202]]);
});

test("the file of a template or a data browser can come from a macro", async t => {
    const files = { "p.plt": plot, "part.bob": display("<height>22</height>" + widget("label", "<x>1</x>")) };
    const load = (part, plt) => convert(t, "<macros><PART>part.bob</PART><PLT>p</PLT></macros>" + widget("template", `<file>${part}</file>`) + widget("databrowser", `<file>${plt}</file>`), { files });
    const summary = widgets => widgets.map(w => [w.type, w.widgetKeys?.length ?? w.channelNames.length]);
    const expected = summary(await load("part.bob", "p.plt"));
    assert.deepEqual(expected, [["Repeater", 1], ["Label", 0], ["DataViewer", 3]]);
    assert.deepEqual(summary(await load("$(PART)", "$(PLT).plt")), expected);
    // a macro from outside can select another file when the display is open
    const [repeater, row, viewer] = await load("$(OTHER=part.bob)", "$(OTHER=p.plt)");
    assert.deepEqual([repeater.widgetKeys, row.type, row.displays[0].tdlFileName, row.style.height], [[row.widgetKey], "EmbeddedDisplay", "$(OTHER=part.bob)", 22]);
    assert.equal(viewer.channelNames.length, 3);
});

test("converting a folder renames the links in navigation tabs, groups and templates", async t => {
    const embedded = widget("embedded", "<file>x.bob</file>");
    const content = widget("navtabs", "<tabs><tab><name>A</name><file>a.bob</file></tab></tabs>") + widget("template", "<file>part.bob</file>") + widget("group", embedded);
    const links = widgets => widgets.filter(w => w.type === "EmbeddedDisplay").flatMap(w => w.displays.map(d => d.tdlFileName));
    const files = { "part.bob": display("<height>300</height>" + embedded) };
    assert.deepEqual(links(await convert(t, content, { files, suffix: true })), ["a.tdl", "x.tdl", "x.tdl"]);
    assert.deepEqual(links(await convert(t, content, { files })), ["a.bob", "x.bob", "x.bob"]);
});

test("a template that contains itself is read once", async t => {
    const error = t.mock.method(Log, "error", () => {});
    const template = file => widget("template", `<file>${file}</file>`);
    const self = await convert(t, template("main.bob") + widget("label"));
    assert.deepEqual(self.map(w => w.type), ["Repeater", "Label"]);
    // two files that contain each other, below a group
    const files = { "other.bob": display(widget("group", template("main.bob")) + widget("label")) };
    const loop = await convert(t, template("other.bob"), { files });
    assert.deepEqual(loop.map(w => w.type), ["Repeater", "EmbeddedDisplay"]);
    assert.equal(error.mock.callCount(), 2);
    // the same file twice side by side is no loop
    const twice = await convert(t, template("part.bob") + template("part.bob"), { files: { "part.bob": display("<height>20</height>" + widget("label")) } });
    assert.deepEqual(twice.map(w => w.type), ["Repeater", "Label", "Repeater", "Label"]);
});

test("buttons, menus and check boxes keep their confirmation and password", async t => {
    const confirmation = async (type, content) => {
        const { text } = await convertOne(t, type, content);
        return [text.confirmOnWrite, text.confirmOnWriteUsePassword, text.confirmOnWritePassword];
    };
    const dialog = value => `<show_confirm_dialog>${value}</show_confirm_dialog><confirm_message>Sure?</confirm_message>`;
    // 0 is never, 1 always, 2 only for on, 3 only for off
    const cases = { bool_button: [0, 1, 2, 3], checkbox: [0, 1, 2, 3], slide_button: [0, 1, 2, 3], choice: [false, true], combo: [false, true], radio: [false, true] };
    for (const [type, [never, ...others]] of Object.entries(cases)) {
        for (const content of ["", dialog(""), dialog(never)]) {
            assert.deepEqual(await confirmation(type, content), [false, false, ""], type + content);
        }
        for (const value of others) {
            assert.deepEqual(await confirmation(type, dialog(value) + "<password></password>"), [true, false, ""], type + value);
            assert.deepEqual(await confirmation(type, dialog(value) + "<password>a&amp;b</password>"), [true, true, "a&b"], type + value);
        }
        // like Phoebus, a password without the confirmation is not asked for
        assert.equal((await confirmation(type, "<password>x</password>"))[0], false);
    }
    // the other ways to write yes and no in Phoebus, and a macro whose value is not known here
    const actions = '<actions><action type="write_pv"/><action type="command"/><action type="open_display"/></actions>';
    for (const [value, asks] of [["", false], ["false", false], ["False", false], ["no", false], ["true", true], ["TRUE", true], ["Yes", true], ["1", true], ["$(ASK)", true]]) {
        assert.equal((await confirmation("combo", dialog(value)))[0], asks, value);
        const button = await convertOne(t, "action_button", dialog(value) + "<password>x</password>" + actions);
        assert.deepEqual(button.actions.map(a => [a.confirmOnWrite, a.confirmOnWritePassword]), [[asks, "x"], [asks, "x"], [undefined, undefined]], value);
    }
});

test("rules that are left out are reported, other properties are not logged", async t => {
    const warn = t.mock.method(Log, "warn", () => {});
    const info = t.mock.method(Log, "info", () => {});
    const rules = '<rules><rule name="Hide" prop_id="visible" out_exp="false"/></rules>';
    await convert(t, `<name>Main</name>${rules}${widget("rectangle", `<name>Beam on</name>${rules}`)}${widget("label")}`);
    const lines = warn.mock.calls.map(call => call.arguments.join(" "));
    assert.equal(lines.length, 2);
    assert.match(lines[0], /"Hide".*display "Main"/);
    assert.match(lines[1], /"Hide".*rectangle "Beam on"/);
    assert.equal(info.mock.callCount(), 0);
});

test("the sample files of all Phoebus widgets give valid TDL widgets", async t => {
    const error = t.mock.method(Log, "error", () => {});
    t.mock.method(Log, "warn", () => {});
    const dir = join(__dirname, "../src/mainProcess/file/bobs");
    for (const file of readdirSync(dir).filter(name => name.endsWith(".bob"))) {
        const { tdl } = await FileReader.readTdlFile(join(dir, file));
        for (const item of Object.values(tdl)) {
            if (item.type !== "Canvas") verifyWidgetTdl(normalizeWidgetTdl(item));
        }
    }
    const failures = error.mock.calls.map(call => call.arguments.join(" ")).filter(line => line.includes("Cannot convert"));
    assert.deepEqual(failures, []);
});

test("the widgets of a template stay in their Repeater, and no other widget gets into it", async t => {
    const { openDisplay, editing } = require("./support/renderer.cjs");
    const place = (x, y, width, height) => `<x>${x}</x><y>${y}</y><width>${width}</width><height>${height}</height>`;
    // the last label is outside of the 100 pixels of the template widget, the line has no height
    const part = "<height>30</height>" + widget("label", `<text>a</text>${place(0.1, 0, 60.2, 20)}`) + widget("label", `<text>b</text>${place(150, 0, 30, 20)}`)
        + widget("polyline", `${place(0, 0, 180, 0)}<points><point x="0" y="0"/><point x="180" y="0"/></points>`);
    const rows = "<instances><instance><macros><A>1</A></macros></instance><instance><macros><A>2</A></macros></instance></instances>";
    const column = widget("label", `<text>column</text>${place(70, 50, 20, 200)}`);
    const widgets = await convert(t, widget("template", `<file>part.bob</file>${place(10, 50, 100, 200)}${rows}`) + column, { files: { "part.bob": display(part) } });
    const repeater = widgets.find(({ type }) => type === "Repeater");
    assert.equal(repeater.widgetKeys.length, 3);
    // the first row of a Repeater is below a gap, and the rows are 30 + 10 pixels apart
    assert.deepEqual([repeater.style.left, repeater.style.top, repeater.text.gap], [10, 30, 20]);

    const manager = openDisplay(widgets, { mode: editing }).root.getWidgetsManager();
    manager.refreshRepeaters();
    assert.deepEqual(manager.getBaseWidget(repeater.widgetKey).getTemplateWidgetKeys().sort(), repeater.widgetKeys.toSorted());
});

test("the last one of two elements with the same name counts", async t => {
    const label = await convertOne(t, "label", "<border_width>1</border_width><text>a</text><border_width>2</border_width><text>b</text>");
    assert.deepEqual([label.style.borderWidth, label.text.text], [2, "b"]);
});

test("a line that goes beyond the left and the upper side of its place is complete", async t => {
    const points = values => `<points>${values.map(([x, y]) => `<point x="${x}" y="${y}"/>`).join("")}</points>`;
    const line = await convertOne(t, "polyline", `<x>100</x><y>200</y>${points([[0, 0], [0, -50], [-10, -50], [25, 5]])}`);
    assert.deepEqual([line.style.left, line.style.top, line.pointsX, line.pointsY], [90, 150, [10, 10, 0, 35], [50, 0, 0, 55]]);
    const other = await convertOne(t, "polyline", `<x>100</x><y>200</y>${points([[5, 6], [7, 8]])}`);
    assert.deepEqual([other.style.left, other.style.top, other.pointsX, other.pointsY], [100, 200, [5, 7], [6, 8]]);
});

test("a label that is not transparent is white without a color", async t => {
    assert.match((await convertOne(t, "label", "<transparent>false</transparent>")).style.backgroundColor, /^rgba\(255, ?255, ?255, ?1\)$/);
    assert.match((await convertOne(t, "label")).style.backgroundColor, /, ?0\)$/);
});
