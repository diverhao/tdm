// The settings pages that open inside of a running widget: a trace of the Data Viewer, the view of an Image and the
// program of a Seq Graph.
const assert = require("node:assert/strict");
const { test } = require("node:test");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { widgetTdl, definitions, operating } = require("./support/renderer.cjs");
const { openDisplayPage, asTextField, valueAt, preset } = require("./support/display-page.cjs");
const { act } = require("./support/browser-page.cjs");

/** The field beside this text. */
function fieldOf(page, label) {
    let node = page.all().filter(({ childNodes }) => childNodes.length === 1 && childNodes[0].nodeType === 3 && page.text(childNodes[0].parentNode) === label).at(-1);
    assert.ok(node, `there is no "${label}"`);
    for (; node; node = node.parentNode) {
        const [field] = page.all("*", node).filter(({ localName }) => localName === "input" || localName === "select");
        if (field) return asTextField(field);
    }
    return undefined;
}

test("each setting of a trace changes this trace, is one undo step and is saved", t => {
    const trace = label => ({ ...definitions.defaultDataViewerYAxis, label, show: true, displayScale: "Linear" });
    const display = openDisplayPage(t, [widgetTdl("DataViewer", "DataViewer_1", { channelNames: ["A", "B"], yAxes: [trace("A"), trace("B")] })], { mode: operating });
    const { page } = display;
    const channels = display.manager().getChannelsManager();
    t.after(() => channels.destroyAllChannels());
    // the first "B" can be the title of the axis, the last one is the legend
    const open = name => page.doubleClick(page.withText(name).at(-1));
    const isOpen = () => page.has("Buffer size");
    const viewer = () => display.tdl().DataViewer_1;
    assert.equal(isOpen(), false);
    open("B");
    assert.equal(isOpen(), true);

    for (const [label, text, path, stored] of [["Min", "-3.5", "valMin", -3.5], ["Max", "42", "valMax", 42], ["Line width", "5", "lineWidth", 5], ["Buffer size", "777", "bufferSize", 777]]) {
        assert.equal(fieldOf(page, label).value, `${viewer().yAxes[1][path]}`);
        assert.deepEqual(display.step(() => page.enter(fieldOf(page, label), text)), [`DataViewer_1.yAxes.1.${path}`], label);
        assert.strictEqual(viewer().yAxes[1][path], stored);
    }
    assert.deepEqual(display.step(() => page.click(fieldOf(page, "Show"))), ["DataViewer_1.yAxes.1.show"]);
    assert.deepEqual(display.step(() => page.choose(fieldOf(page, "Y scale"), "Log10")), ["DataViewer_1.yAxes.1.displayScale"]);
    assert.ok(page.text().includes("(hidden) B"));

    // a color is shown behind its title
    const colorBox = () => page.all("div").find(({ style, childNodes }) => style.cursor === "pointer" && childNodes[1]?.style?.background?.startsWith("rgb("));
    page.click(colorBox());
    const change = display.step(() => page.click(page.all("div").find(({ style }) => style.background === "rgb(12, 34, 56)" && style.padding !== undefined)));
    assert.deepEqual([change, viewer().yAxes[1].lineColor], [["DataViewer_1.yAxes.1.lineColor"], preset]);

    const steps = display.numSteps();
    page.click("OK");
    assert.deepEqual([isOpen(), display.numSteps()], [false, steps]);
    display.checkSaved();
});

test("a trace is renamed and removed on its settings page", t => {
    const display = openDisplayPage(t, [widgetTdl("DataViewer", "DataViewer_1", { channelNames: ["A", "B"] })], { mode: operating });
    const { page } = display;
    const channels = display.manager().getChannelsManager();
    t.after(() => channels.destroyAllChannels());
    const names = () => { const { channelNames, yAxes } = display.tdl().DataViewer_1; return [channelNames, yAxes.map(({ label }) => label)]; };
    page.doubleClick(page.withText("A").at(-1));
    const input = () => page.all("input").find(({ attributes }) => attributes.placeholder === "Channel Name");
    // without the enter key nothing happens
    page.type(input(), "C");
    page.leave();
    assert.deepEqual([names(), input().value], [[["A", "B"], ["A", "B"]], "A"]);
    display.step(() => page.enter(input(), "C"));
    assert.deepEqual(names(), [["C", "B"], ["C", "B"]]);
    display.step(() => page.click("Remove"));
    assert.deepEqual([names(), page.has("Buffer size")], [[["B"], ["B"]], false]);
});

test("the view of an Image is changed on its page, and this is no edit of the display", t => {
    const text = { xMin: 0, xMax: 200, yMin: 0, yMax: 100, zMin: 5, zMax: 50, autoZ: false, colorMap: "gray" };
    const display = openDisplayPage(t, [widgetTdl("Image", "Image_1", { channelNames: ["pva://IMG"], text })], { mode: operating });
    const { page } = display;
    const saved = display.tdl(), steps = display.numSteps();
    const plot = display.get("Image_1").getPlot();
    const info = (...names) => names.map(name => plot.getImageInfo()[name]);
    const icon = name => page.all("img").find(({ attributes }) => attributes.src.includes(name));
    const shownRange = ["imageShownXmin", "imageShownXmax", "imageShownYmin", "imageShownYmax"];

    page.click(icon("settings"));
    for (const [label, value, name] of [["X min", "10", shownRange[0]], ["X max", "60.5", shownRange[1]], ["Y min", "-5", shownRange[2]], ["Y max", "70", shownRange[3]]]) {
        const field = fieldOf(page, label);
        assert.equal(field.value, `${info(name)}`);
        page.enter(field, value);
        assert.deepEqual(info(name), [Number(value)], label);
        // what is not a number is not used, and the present limit is shown again
        page.enter(fieldOf(page, label), "abc");
        assert.deepEqual([info(name)[0], fieldOf(page, label).value], [Number(value), value], label);
    }
    // limits in the wrong order show the same part of the image as in the right order
    page.enter(fieldOf(page, "X min"), "80");
    assert.deepEqual(plot.getShownRange(), { xMin: 60.5, xMax: 80, yMin: -5, yMax: 70 });
    // the boxes follow the mouse wheel, and leaving a box or Enter without typing changes nothing
    act(() => plot.showRange(25, 75, 0, 100));
    assert.deepEqual(["X min", "X max", "Y min", "Y max"].map(label => fieldOf(page, label).value), ["25", "75", "0", "100"]);
    page.enter(fieldOf(page, "X min"), "");
    assert.deepEqual(info(...shownRange), [25, 75, 0, 100]);
    page.choose(fieldOf(page, "Color map"), "JET");
    assert.deepEqual(info("colorMap"), ["jet"]);

    // the range of the display; a click beside the page closes it
    page.click(icon("scale-y"));
    assert.deepEqual([info(...shownRange), page.has("X min")], [[0, 200, 0, 100], false]);
    assert.deepEqual([display.tdl(), display.numSteps()], [saved, steps]);
});

test("the full view of an Image keeps the proportions of its pixels", t => {
    const display = openDisplayPage(t, [widgetTdl("Image", "Image_1", { channelNames: ["pva://IMG"], style: { width: 616, height: 396 } })], { mode: operating });
    const { page } = display;
    const plot = display.get("Image_1").getPlot();
    const icon = name => page.all("img").find(({ attributes }) => attributes.src.includes(name));
    // [columns, rows, x binning, y binning]
    for (const [imageWidth, imageHeight, xBinning, yBinning] of [[1000, 10, 1, 1], [10, 1000, 1, 1], [400, 400, 4, 1]]) {
        plot.setImageInfo({ ...plot.getImageInfo(), imageWidth, imageHeight, xBinning, yBinning });
        page.click(icon("scale-2y"));
        const { imageShownXmin, imageShownXmax, imageShownYmin, imageShownYmax } = plot.getImageInfo();
        const width = imageWidth * xBinning, height = imageHeight * yBinning;
        assert.deepEqual([imageShownXmin, imageShownYmin], [0, 0]);
        assert.ok(imageShownXmax >= width - 1e-6 && imageShownYmax >= height - 1e-6, "everything is shown");
        assert.ok(Math.abs(imageShownXmax - width) < 1e-6 || Math.abs(imageShownYmax - height) < 1e-6, "as large as possible");
        assert.ok(Math.abs(imageShownXmax / plot.getPlotWidth() - imageShownYmax / plot.getPlotHeight()) < 1e-6, "square pixels");
    }
});

test("an Image can be stopped, and its buttons tell what they do", t => {
    const display = openDisplayPage(t, [widgetTdl("Image", "Image_1", { channelNames: ["pva://IMG"], text: { zMin: 1, zMax: 9, autoZ: false } })], { mode: operating });
    const { page } = display;
    const plot = display.get("Image_1").getPlot();
    const icon = name => page.all("img").find(({ attributes }) => attributes.src.includes(name));
    for (const [picture, hint] of [["settings", "More options"], ["scale-y", "Set XY to original range"], ["scale-2y", "See full image"], ["pause", "Stop image update"]]) {
        page.send(icon(picture), "mouseover");
        assert.equal(page.has(hint), true, hint);
        page.send(icon(picture), "mouseout");
        assert.equal(page.has(hint), false, hint);
    }
    page.click(icon("pause"));
    assert.deepEqual([plot.playing, icon("pause")], [false, undefined]);
    page.click(icon("play"));
    assert.equal(plot.playing, true);

    // the color range is grey and cannot be typed while it is automatic
    const [low, high, auto] = page.all("input");
    assert.deepEqual([low.value, high.value, auto.checked], ["1", "9", false]);
    page.click(auto);
    assert.deepEqual([plot.getImageInfo().autoZ, page.all("input")[0].style.cursor], [true, "not-allowed"]);
    page.click(page.all("input")[2]);
    page.enter(page.all("input")[1], "20");
    assert.deepEqual([plot.getImageInfo().autoZ, plot.getImageInfo().zMax], [false, 20]);
});

test("the program of a Seq Graph is typed, searched and stored as one edit", t => {
    const code = "ss a {\n  state idle {\n    when (delay(1)) { } state IDLE2\n  }\n}";
    const display = openDisplayPage(t, [widgetTdl("SeqGraph", "SeqGraph_1", { text: { seqContent: code, emulateMode: true } })], { mode: operating });
    const { page } = display;
    const area = () => page.all("textarea")[0];
    const isOpen = () => page.find("Sequencer").parentNode.parentNode.parentNode.parentNode.parentNode.style.width !== "0px" && page.all("textarea").length === 1;
    page.click("Edit Program Code");
    assert.equal(isOpen(), true);
    assert.equal(area().value, code);

    // each click finds the next place, upper and lower case are the same, and it starts again at the top
    const search = text => {
        page.type(page.all("input").find(({ attributes }) => attributes.placeholder === "Search"), text);
        page.click("Search");
        return code.slice(area().selectionStart, area().selectionEnd);
    };
    Object.assign(area(), { selectionStart: 0, selectionEnd: 0 });
    const found = [1, 2, 3].map(() => [search("idle"), area().selectionStart]);
    assert.deepEqual(found, [["idle", code.indexOf("idle")], ["IDLE", code.indexOf("IDLE")], ["idle", code.indexOf("idle")]]);
    assert.equal(search("delay(1)"), "delay(1)");
    assert.equal(search("nothing"), "delay(1)", "the last place stays");

    const changed = display.step(() => {
        page.type(area(), `${code} `);
        page.type(area(), `${code} // new`);
        page.leave();
    });
    assert.deepEqual([changed, display.tdl().SeqGraph_1.text.seqContent], [["SeqGraph_1.text.seqContent"], `${code} // new`]);
    const emulation = page.all("input").find(({ type }) => type === "checkbox");
    assert.deepEqual(display.step(() => page.click(emulation)), ["SeqGraph_1.text.emulateMode"]);
    assert.equal(valueAt(display.tdl(), "SeqGraph_1.text.emulateMode"), false);

    display.step(() => page.click(page.all("img").find(({ attributes }) => attributes.src.includes("add-symbol"))));
    const cells = () => page.all("table").flatMap(table => page.all("input", table));
    display.step(() => page.enter(cells()[0], "SYS"));
    display.step(() => page.enter(cells()[1], "SR"));
    assert.deepEqual(display.tdl().SeqGraph_1.macros, [["SYS", "SR"]]);
    page.click("OK");
    display.checkSaved();
});
