// The picture of an XY Plot is read with the numbers of its axes, and the plot is used with the mouse.
const assert = require("node:assert/strict");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { HiddenDisplay, definitions, runWithElectron, widget } = require("../support/hidden-display.cjs");
const { assertNear, clickText, findSpots, isColor, readAxes, readTexts } = require("../support/plot-reading.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");

const red = [200, 30, 60];
const place = [20, 20, 560, 360];
const trace = fields => ({ ...structuredClone(definitions.defaultXYPlotYAxis), label: "trace", lineColor: `rgba(${red},1)`, showGrid: false, ...fields });
const plot = ({ pvs = ["X", "Y"], traces = [{}], xAxis, ...fields } = {}) => widget("XYPlot", "XYPlot_1", {
    place, pvs, yAxes: traces.map(trace), xAxis: { ...definitions.defaultXYPlotTdl.xAxis, showGrid: false, ...xAxis }, ...fields,
});
const plotBox = async display => (await display.find("canvas"))[0];
const cursor = async display => (await readTexts(display)).find(({ text }) => /^\(.*, .*\)$/.test(text))?.text;

/** Points with these values are where the axes have these numbers. */
async function testPositions(display) {
    const x = [10, 50, 90], y = [20, 80, 40];
    const cases = {
        "a plain plot": { x, y },
        "negative values": { x: [-90, 0, 70], y: [-80, 60, -40], xAxis: { valMin: -100, valMax: 100 }, trace: { valMin: -100, valMax: 100 } },
        "tiny values": { x: [1e-9, 2e-9, 4e-9], y: [1e-12, 3e-12, 2e-12], xAxis: { valMin: 0, valMax: 5e-9 }, trace: { valMax: 4e-12 } },
        "a Log10 axis": { x, y: [2, 500, 40], trace: { valMin: 0.1, valMax: 1e4, displayScale: "Log10" } },
        "an automatic range": { x: [10, 50, 90, 30], y: [20, 80, 40, 5], trace: { autoScale: true }, points: 2 },
        "a reversed x axis": { x, y, xAxis: { valMin: 100, valMax: 0 } },
        "a reversed y axis": { x, y, trace: { valMin: 100, valMax: 0 } },
        "a wide plot": { x, y, place: [10, 10, 1000, 220] },
        "a zoomed window": { x, y, zoom: 2, place: [10, 10, 500, 330] },
        "a window zoomed out": { x, y, zoom: 0.5 },
    };
    for (const [name, { x, y, xAxis, trace, zoom = 1, ...fields }] of Object.entries(cases)) {
        display.page.setZoomFactor(zoom);
        display.ioc.set("ca://X", { value: x, count: x.length });
        display.ioc.set("ca://Y", { value: y, count: y.length });
        await display.load([plot({ ...fields, xAxis, traces: [{ pointType: "square", pointSize: 8, lineStyle: "none", ...trace }] })], { canvas: { width: 1100, height: 800 } });
        const box = await plotBox(display), log = trace?.displayScale === "Log10";
        const axes = await readAxes(display, box, { log });
        const spots = findSpots(await display.picture(), box, isColor(red)).filter(({ width, height }) => width > 7 && height > 7);
        const expected = x.map((value, index) => [axes.x.positionOf(value), axes.y.positionOf(y[index])]).sort((a, b) => a[0] - b[0]);
        // a point at the end of the automatic range is only half inside
        const visible = expected.filter(([, at]) => at > box.y + 5 && at < box.y + box.height - 5);
        assert.equal(spots.length, visible.length, name);
        visible.forEach(([atX, atY], index) => {
            assertNear(spots[index].x, atX, 2, `${name}, x of point ${index}`);
            assertNear(spots[index].y, atY, 2, `${name}, y of point ${index}`);
        });
    }
    display.page.setZoomFactor(1);
}

/** Both axes span four decades. Each interior power of ten is a quarter of the plot from the next. */
async function testLogAxes(display) {
    const axis = { displayScale: "Log10", valMin: 1, valMax: 1e4, autoScale: false, showGrid: true };
    display.ioc.set("ca://X", { value: [10, 100, 0, 100, 1000, 10, 1000], count: 7 });
    display.ioc.set("ca://Y", { value: [10, 10, 10, 100, 100, -1, 1000], count: 7 });
    await display.load([plot({
        place: [20, 20, 660, 660], xAxis: axis,
        traces: [{ ...axis, pointType: "square", pointSize: 12, lineWidth: 4 }],
    })], { canvas: { width: 1100, height: 800 } });
    const box = await plotBox(display), picture = await display.picture(), labels = await readTexts(display);
    const xAt = decade => box.x + box.width * decade / 4;
    const yAt = decade => box.y + box.height * (1 - decade / 4);
    const grid = isColor([190, 190, 190], 40);
    for (const decade of [1, 2, 3]) {
        const ticks = labels.filter(({ text }) => Number(text) === 10 ** decade);
        const x = xAt(decade), y = yAt(decade);
        assertNear(ticks.find(label => label.y > box.y + box.height)?.x, x, 2, "X label at decade " + decade);
        assertNear(ticks.find(label => label.x < box.x)?.y, y, 2, "Y label at decade " + decade);
        assert.ok(picture.find({ x: x - 2, y: box.y, width: 4, height: box.height }, grid).length > 50, "vertical grid at decade " + decade);
        assert.ok(picture.find({ x: box.x, y: y - 2, width: box.width, height: 4 }, grid).length > 50, "horizontal grid at decade " + decade);
    }

    const onCurve = (x, y) => isColor(red)(...picture.color(xAt(x), yAt(y)));
    assert.ok(onCurve(1.5, 1) && onCurve(2.5, 2), "both valid segments are drawn");
    assert.ok(!onCurve(2, 1.5), "zero X breaks the line");
    assert.ok(!onCurve(3, 2.5), "negative Y breaks the line");
    assert.ok(onCurve(3, 3), "the isolated point after the gap still has a marker");
    await display.move(xAt(2), yAt(1));
    await display.settle(1);
    assert.equal(await cursor(display), "(100.0, 10.00)");

    // Change just X while operating. The existing Y range and the saved settings must stay logarithmic.
    const [settings] = await display.find('img[src$="settings.svg"]');
    await display.click(settings.x + 5, settings.y + 5);
    assert.deepEqual(await display.run(() => [...document.querySelectorAll("select")].map(select => select.value)), ["Log10", "Log10"]);
    await display.run(() => {
        const select = document.querySelector("select");
        select.value = "Linear";
        select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await clickText(display, "OK");
    await display.settle();
    await display.move(xAt(2), yAt(1));
    await display.settle(1);
    assert.equal(await cursor(display), "(5001, 10.00)");
    await display.edit();
    const saved = (await display.tdl()).XYPlot_1;
    assert.deepEqual([saved.xAxis.displayScale, saved.yAxes[0].displayScale], ["Log10", "Log10"]);
}

/** Lengths of the dashes and the gaps between them along a line, without the first and the last dash */
function readDashes(picture, box, isVertical) {
    const spots = findSpots(picture, box, isColor(red, 60)).map(({ x, y, width, height }) => isVertical ? [y - height / 2, height] : [x - width / 2, width]).sort((a, b) => a[0] - b[0]);
    return spots.slice(1, -2).flatMap(([start, length], index) => [length, spots[index + 2][0] - start - length]);
}

async function testLines(display) {
    const canvas = { width: 1100, height: 800 };
    display.ioc.set("ca://X", { value: [0, 100], count: 2 });
    display.ioc.set("ca://Y", { value: [50, 50], count: 2 });
    display.ioc.set("ca://X2", { value: [50, 50.001], count: 2 });
    display.ioc.set("ca://Y2", { value: [0, 100], count: 2 });
    // the lengths are multiples of the line width of 4
    const patterns = { dashed: [16, 8], dotted: [4, 8], "dash-dot": [16, 8, 4, 8], "dash-dot-dot": [16, 8, 4, 8, 4, 8] };
    for (const [lineStyle, pattern] of Object.entries(patterns)) {
        for (const [pvs, isVertical] of [[["X", "Y"], false], [["X2", "Y2"], true]]) {
            await display.load([plot({ pvs, traces: [{ lineStyle, lineWidth: 4 }] })], { canvas });
            const dashes = readDashes(await display.picture(), await plotBox(display), isVertical);
            assert.ok(dashes.length >= pattern.length * 2, lineStyle);
            const offset = lineStyle === "dash-dot-dot" || lineStyle === "dash-dot" ? dashes.findIndex((length, index) => index % 2 === 0 && length > 10) : 0;
            dashes.slice(offset).forEach((length, index) => assertNear(length, pattern[index % pattern.length], 1.1, `${lineStyle}, vertical ${isVertical}, part ${index}`));
        }
    }

    // The first 4,000 samples add almost 600,000 pixels of distance. The last 16,000
    // move only 0.025 pixels each, but must keep advancing through the dash pattern.
    const burst = Array.from({ length: 20000 }, (_, i) => i < 4000 ? (i % 2 ? 75 : 25) : 50);
    display.ioc.set("ca://Y2", { value: burst, count: burst.length });
    for (const lineStyle of ["dashed", "dotted"]) {
        await display.load([plot({ pvs: ["", "Y2"], xAxis: { valMax: burst.length - 1 }, traces: [{ lineStyle, lineWidth: 2 }] })], { canvas });
        const { x, y, height } = await plotBox(display);
        const tail = { x: x + 125, y: y + height / 2 - 2, width: 350, height: 4 };
        const picture = await display.picture();
        assert.ok(picture.find(tail, isColor(red, 40)).length > 100, lineStyle);
    }

    // the grid is behind the curve, and a half transparent line is half transparent
    for (const [alpha, color] of [[1, red], [0.5, red.map(value => (value + 255) / 2)]]) {
        await display.load([plot({ xAxis: { showGrid: true }, traces: [{ lineWidth: 10, lineColor: `rgba(${red},${alpha})`, showGrid: true, numGrids: 10 }] })], { canvas });
        const { x, y, width, height } = await plotBox(display);
        const line = { x: x + 2, y: y + height / 2 - 3, width: width - 4, height: 6 };
        const picture = await display.picture();
        const total = picture.find(line, () => true).length;
        assert.ok(total > 1000);
        // through a half transparent line the grid is visible
        const share = picture.find(line, isColor(color)).length / total;
        assert.ok(alpha === 1 ? share === 1 : share > 0.85, `transparency ${alpha}: ${share}`);
    }

    // the tip of a triangle is at the top
    display.ioc.set("ca://Y", { value: [50], count: 1 });
    display.ioc.set("ca://X", { value: [50], count: 1 });
    await display.load([plot({ traces: [{ lineStyle: "none", pointType: "triangle", pointSize: 40 }] })], { canvas });
    const box = await plotBox(display), picture = await display.picture();
    const widthAt = y => picture.find({ x: box.x, y, width: box.width, height: 1 }, isColor(red)).length;
    const middle = box.y + box.height / 2;
    assert.ok(widthAt(middle - 12) > 0 && widthAt(middle - 12) < widthAt(middle) && widthAt(middle) < widthAt(middle + 8));

    // a diamond is as large as in the legend
    await display.load([plot({ traces: [{ lineStyle: "none", pointType: "diamond", pointSize: 36 }], text: { showLegend: true }, style: { fontSize: 36 } })], { canvas });
    const diamonds = findSpots(await display.picture(), await plotBox(display), isColor(red)).filter(({ width }) => width > 30);
    assert.equal(diamonds.length, 2);
    for (const { width, height, count } of diamonds) {
        assertNear(width, 36, 1.5, "width of a diamond");
        assertNear(height, 36, 1.5, "height of a diamond");
        assertNear(count / await display.run("devicePixelRatio ** 2") / (width * height), 0.5, 0.05, "area of a diamond");
    }
}

async function testAxes(display) {
    const canvas = { width: 1100, height: 800 };
    // without the axes the plot fills the widget
    display.ioc.set("ca://X", { value: [25, 75], count: 2 });
    display.ioc.set("ca://Y", { value: [90, 10], count: 2 });
    await display.load([plot({ text: { showFrame: false }, traces: [{ pointType: "square", pointSize: 8, lineStyle: "none" }] })], { canvas });
    const spots = findSpots(await display.picture(), { x: 0, y: 0, width: 1100, height: 800 }, isColor(red));
    assert.deepEqual(spots.map(({ x, y }) => [Math.round(x), Math.round(y)]), [[20 + 140, 20 + 36], [20 + 420, 20 + 324]]);
    assert.deepEqual(await readTexts(display), []);

    // the axes show their range also when the PV of the selected trace never connects
    await display.load([plot({ pvs: ["", "NOWHERE", "X", "Y"], xAxis: { valMax: 200 }, traces: [{ valMin: -5, valMax: 5 }, {}] })], { canvas });
    const box = await plotBox(display), axes = await readAxes(display, box);
    assert.deepEqual([axes.x.numbers[0], axes.x.numbers.at(-1), axes.y.numbers.at(-1), axes.y.numbers[0]], [0, 200, -4, 4]);
    assert.deepEqual(display.problems, []);

    // a plot without a trace has the same layout, its x label is below the middle
    await display.load([plot({ pvs: [], traces: [] })], { canvas });
    const labels = await readTexts(display);
    assert.deepEqual(labels.map(({ text }) => text), ["x"]);
    assertNear(labels[0].x, box.x + box.width / 2, 5, "the x label");
    await display.load([plot()], { canvas });

    // the curves stay sharp when the window is zoomed, also without new data
    const sharpness = () => display.run(() => { const canvas = document.querySelector("canvas"); return canvas.width / canvas.getBoundingClientRect().width / devicePixelRatio; });
    assert.equal(await sharpness(), 1);
    display.page.setZoomFactor(2);
    await display.until("the zoomed curves", async () => await display.run("innerWidth") < 600 && await sharpness() === 1);
    display.page.setZoomFactor(1);

    // the grid follows a plot whose size changes while it runs, also without new data
    const folder = mkdtempSync(join(tmpdir(), "tdm-plot-"));
    const content = plot({ place: [20, 20, 360, 260], xAxis: { showGrid: true, numGrids: 5 } });
    writeFileSync(join(folder, "plot.tdl"), JSON.stringify({ Canvas: { ...definitions.defaultCanvasTdl, style: { ...definitions.defaultCanvasTdl.style, width: 400, height: 300 } }, XYPlot_1: content }));
    const rules = [["Width", 800], ["Height", 600]].map(([propertyName, value], id) => ({ boolExpression: "[SIZE] == 1", propertyName, propertyValue: `${value}`, id: `${id}` }));
    display.allowed.add("read-embedded-display-tdl");
    display.ioc.set("ca://SIZE", { value: 0 });
    await display.load([widget("EmbeddedDisplay", "EmbeddedDisplay_1", {
        place: [20, 20, 400, 300], displays: [{ tdlFileName: join(folder, "plot.tdl"), name: "", macros: [], isWebpage: false }], text: { resize: "fit" }, rules,
    })], { canvas, fileName: join(folder, "main.tdl") });
    for (const size of [0, 1]) {
        display.ioc.set("ca://SIZE", { value: size });
        const box = await display.until("the plot", async () => {
            const box = await plotBox(display);
            return box?.width === (size === 0 ? 300 : 660) && box;
        });
        await display.settle();
        const { x } = await readAxes(display, box), picture = await display.picture();
        const isGridAt = value => picture.find({ x: x.positionOf(value) - 1.5, y: box.y, width: 3, height: box.height }, isColor([190, 190, 190], 30)).length > 50;
        assert.deepEqual([20, 30, 40, 50, 60].map(isGridAt), [true, false, true, false, true], `grid of size ${size}`);
        await display.move(x.positionOf(50), box.y + box.height / 2);
        await display.settle(1);
        assert.equal(await cursor(display), "(50.00, 50.00)");
    }
    removeFolder(folder);

    // too small for a plot
    await display.load([plot({ place: [10, 10, 40, 30] })], { canvas });
    assert.deepEqual(display.problems, []);
}

/** A second trace changes the common scale. Turning it off in Settings restores the manual limits. */
async function testSharedX(display) {
    const canvas = { width: 1100, height: 850 };
    const set = (name, value) => display.ioc.set("ca://" + name, { value, count: value.length });
    set("X", [0, 0.05, 0.1]);
    set("Y", [20, 50, 80]);
    set("X2", [0.1, 0.2]);
    set("Y2", [60, 70]);
    await display.load([plot({
        place: [20, 20, 650, 790], pvs: ["X", "Y", "X2", "Y2"], xAxis: { autoScale: true },
        traces: [{ lineStyle: "none", pointType: "square", pointSize: 10 }, { lineColor: "rgba(0,0,255,1)" }],
    })], { canvas });
    const box = await plotBox(display);
    const check = async max => {
        const { x } = await readAxes(display, box);
        assertNear(x.valueAt(box.x + box.width), max, 0.001, "right end of the shared X axis");
        const spots = findSpots(await display.picture(), box, isColor(red));
        assert.ok(spots.some(point => Math.abs(point.x - x.positionOf(0.05)) < 2), "the unchanged trace follows the axis");
    };
    await check(0.2);
    set("X2", [0.1, 0.4]);
    await display.settle();
    await check(0.4);
    await display.move(box.x + box.width / 2, box.y + box.height / 2);
    await display.settle(1);
    assert.equal(await cursor(display), "(0.2000, 50.00)");

    const [settings] = await display.find('img[src$="settings.svg"]');
    await display.click(settings.x + 5, settings.y + 5);
    const controls = await display.find("input[type=checkbox]");
    assert.equal(controls.length, 6);
    const autoX = controls[1];
    await display.click(autoX.x + 5, autoX.y + 5);
    await clickText(display, "OK");
    await display.settle();
    assert.equal((await readAxes(display, box)).x.numbers.at(-1), 100);
}

async function testMouse(display) {
    const canvas = { width: 1100, height: 800 };
    display.ioc.set("ca://X", { value: [10, 50, 90], count: 3 });
    display.ioc.set("ca://Y", { value: [20, 80, 40], count: 3 });
    const traces = [{ label: "one" }, { label: "two", valMax: 1000, lineColor: "rgba(0,0,255,1)" }];
    for (const angle of [0, 90, 30]) {
        await display.load([plot({ pvs: ["X", "Y", "X", "Y"], traces, text: { showLegend: true }, style: { transform: `rotate(${angle}deg)` } })], { canvas });
        // a widget turns around its center; the plot region is 500 x 300 and begins 60 from the left
        const [sin, cos] = [Math.sin(angle * Math.PI / 180), Math.cos(angle * Math.PI / 180)];
        const at = (x, y) => {
            const dx = 60 + x * 5 - place[2] / 2, dy = 300 - y * 3 - place[3] / 2;
            return [place[0] + place[2] / 2 + dx * cos - dy * sin, place[1] + place[3] / 2 + dx * sin + dy * cos];
        };
        await display.move(...at(30, 60));
        await display.settle(1);
        const [x, y] = (await cursor(display)).slice(1, -1).split(", ").map(Number);
        assertNear(x, 30, 0.3, `x under the mouse, ${angle} degrees`);
        assertNear(y, 60, 0.5, `y under the mouse, ${angle} degrees`);
    }

    await display.load([plot({ pvs: ["X", "Y", "X", "Y"], traces, text: { showLegend: true } })], { canvas });
    const box = await plotBox(display);
    const numbers = async () => (await readAxes(display, box)).y.numbers.toSorted((a, b) => a - b).at(-1);
    assert.equal(await numbers(), 100);
    // the right button is for the context menu
    await clickText(display, "two", { button: "right" });
    assert.equal(await numbers(), 100);
    // a click on a name shows the axis of that trace, and the values under the mouse belong to it
    await clickText(display, "two");
    assert.equal(await numbers(), 1000);
    const { y: axis } = await readAxes(display, box);
    assertNear(Number((await cursor(display)).slice(1, -1).split(", ")[1]), axis.valueAt(display.position[1]), 10, "the value after the click");
    await display.move(5, 5);
    await display.settle(1);
    assert.equal(await cursor(display), undefined);

    // the third button hides the names, not while editing
    const [, , legendButton] = await display.find("img");
    await display.click(legendButton.x + 5, legendButton.y + 5);
    assert.ok(!(await readTexts(display)).some(({ text }) => text === "one"));
    assert.deepEqual(display.ioc.writes, []);
    await display.edit();
    assert.equal((await display.tdl()).XYPlot_1.text.showLegend, true);
    assert.deepEqual(display.problems, []);

    // Long labels must leave a neighboring control and the plot's own gear clickable.
    const button = widget("BooleanButton", "BooleanButton_1", { place: [60, 55, 110, 40], pvs: ["SIZE"] });
    await display.load([button, plot({
        place: [100, 110, 220, 180], text: { overflowVisible: false }, xAxis: { label: "Elapsed time (seconds)" },
        traces: [{ label: "Beamline temperature (thermocouple 12)" }],
    })], { canvas });
    // the frame around the curves has all four sides
    const frame = await plotBox(display);
    const isDark = (red, green, blue) => red < 100 && green < 100 && blue < 100;
    const picture = await display.picture();
    for (const [name, x, y, width, height] of [
        ["top", frame.x + 20, frame.y - 2, 60, 4], ["bottom", frame.x + 20, frame.y + frame.height - 2, 60, 4],
        ["left", frame.x - 2, frame.y + 20, 4, 60], ["right", frame.x + frame.width - 2, frame.y + 20, 4, 60],
    ]) {
        assert.ok(picture.find({ x, y, width, height }, isDark).length >= 50, `the ${name} line of the frame`);
    }
    assert.ok((await readTexts(display)).some(({ text }) => text === "Elapsed time (seconds)"));
    await display.click(115, 75);
    await display.settle();
    assert.equal(display.ioc.writes.length, 1);
    const [gear] = await display.find('img[src$="settings.svg"]');
    await display.click(gear.x + gear.width / 2, gear.y + gear.height / 2);
    await display.settle();
    assert.ok((await display.find("#XYPlot input")).length > 0);
}

async function testContextRelease(display) {
    const wave = { value: [50, 50, 50], count: 3 };
    for (const pv of ["ca://Y", "ca://Y2"]) display.ioc.set(pv, wave);
    const plots = ["Y", "Y2"].map((pv, i) => widget("XYPlot", "XYPlot_" + i, {
        place: [20 + 400 * i, 20, 360, 260], pvs: ["", pv],
        xAxis: { ...definitions.defaultXYPlotTdl.xAxis, valMax: 2 }, yAxes: [trace({ lineWidth: 5 })],
    }));
    await display.load(plots, { canvas: { width: 1100, height: 800 } });
    const [box, second] = await display.find("#XYPlot canvas");
    assert.ok(second);
    // Force an eviction without depending on how many contexts this graphics card supports.
    await display.run(() => {
        const canvas = document.querySelector("#XYPlot canvas");
        canvas.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext();
    });
    await display.settle();
    display.ioc.set("ca://Y", { value: [30, 50, 70] });
    display.ioc.set("ca://Y2", { value: [] });
    await display.settle(6);
    assert.equal((await display.find("#XYPlot canvas")).length, 1);
    const picture = await display.picture();
    assert.ok(isColor(red)(...picture.color(box.x + 0.75 * box.width, box.y + 0.4 * box.height)), "the first plot shows fresh data");
}

/** The wheel scrolls a display that is larger than its window. The value under the mouse is that of the new place. */
async function testScrolling(display) {
    await display.load([plot(), widget("Rectangle", "Rectangle_1", { place: [20, 2000, 100, 100] })], { canvas: { width: 1100, height: 3000 } });
    display.window.setContentSize(1000, 700);
    await display.until("the smaller window", () => display.run("innerHeight === 700"));
    await display.settle();
    const { x, y } = await plotBox(display);
    await display.move(x + 100, y + 200);
    await display.settle(1);
    await display.wheel(x + 100, y + 200, 60);
    await display.until("the scrolled page", async () => { await display.picture(); return await display.run("scrollY") === 60; });
    await display.settle();
    const box = await plotBox(display), axes = await readAxes(display, box);
    assert.equal(box.y, y - 60);
    assertNear(Number((await cursor(display)).slice(1, -1).split(", ")[1]), axes.y.valueAt(y + 200), 0.5, "the value below the mouse");
    assert.deepEqual(display.problems, []);
}

runWithElectron("XY Plot", async () => {
    const pv = { value: [0], count: 1 };
    const display = await HiddenDisplay.open({ "ca://X": { ...pv }, "ca://Y": { ...pv }, "ca://X2": { ...pv }, "ca://Y2": { ...pv }, "ca://SIZE": { value: 0 } });
    await testPositions(display);
    await testLogAxes(display);
    await testLines(display);
    await testAxes(display);
    await testSharedX(display);
    await testMouse(display);
    await testContextRelease(display);
    await testScrolling(display);
    display.close();
});
