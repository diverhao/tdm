// Run with Electron: read Meter, Tank, Thermometer and slider in the picture as an operator does. The pointer, the level
// or the block must be where the numbers beside the ticks say that the value is. No formula of TDM is used here.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

const blue = "rgba(0, 0, 255, 1)", lightGray = "rgba(220, 220, 220, 1)", white = "rgba(255, 255, 255, 1)";
const isBlue = (r, g, b) => b - Math.max(r, g) > 120;
const mean = numbers => numbers.reduce((sum, number) => sum + number, 0) / numbers.length;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (value, [min, max]) => Math.min(Math.max(value, Math.min(min, max)), Math.max(min, max));

/** What the page shows inside a rectangle: the ticks as the points of their two ends, and the numbers with their places */
function readScale([left, top, width, height]) {
    const isInside = ({ left: x, top: y, width: w, height: h }) => x + w / 2 > left - 3 && x + w / 2 < left + width + 3 && y + h / 2 > top - 3 && y + h / 2 < top + height + 3;
    const ticks = [...document.querySelectorAll("path")]
        .filter(path => isInside(path.getBoundingClientRect()) && /^M \S+ \S+ L \S+ \S+$/.test(path.getAttribute("d")) && path.getTotalLength() <= 30)
        .map(path => [0, path.getTotalLength()].map(length => {
            const { x, y } = path.getPointAtLength(length).matrixTransform(path.getScreenCTM());
            return [x, y];
        }));
    const numbers = [];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(texts.currentNode);
        const place = range.getBoundingClientRect();
        const text = texts.currentNode.textContent.trim();
        if (text !== "" && isInside(place)) numbers.push({ text, left: place.left, right: place.right, top: place.top, bottom: place.bottom });
    }
    return { ticks, numbers };
}

/** The value at a position between two ticks with numbers */
function interpolate(marks, position, isLog10) {
    const sorted = marks.toSorted((a, b) => a.position - b.position);
    // outside of the numbers with the two at this end
    const next = Math.min(Math.max(sorted.filter(mark => mark.position < position).length, 1), sorted.length - 1);
    const [a, b] = [sorted[next - 1], sorted[next]];
    const fraction = (position - a.position) / (b.position - a.position);
    return isLog10 ? a.value * (b.value / a.value) ** fraction : a.value + (b.value - a.value) * fraction;
}

/**
 * Read a straight scale.
 *
 * @param place [x, y, width, height] on the screen
 * @param toRight whether the scale is horizontal
 * @param level position of the level or of the block in pixels
 */
function readStraight({ ticks, numbers }, toRight, level, isLog10) {
    const tickPositions = ticks.map(([[x, y]]) => toRight ? x : y).sort((a, b) => a - b);
    const texts = numbers.map(({ text, left, right, top, bottom }) => toRight ? { text, start: left, end: right } : { text, start: top, end: bottom }).sort((a, b) => a.start - b.start);
    const marks = texts.map(({ text, start, end }, index) => {
        // the number stands in the middle over its tick, only one at the end of the scale may be moved inwards
        const middle = (start + end) / 2;
        const outer = index === 0 ? tickPositions[0] : index === texts.length - 1 ? tickPositions.at(-1) : NaN;
        const position = outer > start - 2 && outer < end + 2 ? outer : tickPositions.toSorted((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
        assert.ok(position === outer || Math.abs(position - middle) < 2, `the number ${text} is ${Math.abs(position - middle)} pixels away from the next tick`);
        return { value: Number(text), position, start, end };
    });
    marks.slice(1).forEach(({ start, value }, index) => assert.ok(start - marks[index].end > 2, `${marks[index].value} and ${value} touch`));
    assert.ok(marks.length > 1, `only the numbers ${marks.map(({ value }) => value)}`);
    return interpolate(marks, level, isLog10);
}

/** Read the dial of a Meter: the direction of the pointer between those of the ticks, as seen from the middle */
function readDial({ ticks, numbers }, pointer) {
    // the lines of all ticks cross in the middle
    const sums = [0, 0, 0, 0, 0];
    for (const [a, b] of ticks) {
        const normal = [(a[1] - b[1]) / distance(a, b), (b[0] - a[0]) / distance(a, b)], offset = normal[0] * a[0] + normal[1] * a[1];
        [normal[0] ** 2, normal[0] * normal[1], normal[1] ** 2, normal[0] * offset, normal[1] * offset].forEach((term, index) => sums[index] += term);
    }
    const [xx, xy, yy, x, y] = sums, determinant = xx * yy - xy * xy;
    const center = [(x * yy - y * xy) / determinant, (xx * y - xy * x) / determinant];
    // clockwise, 0 is down
    const direction = ([x, y]) => (Math.atan2(y - center[1], x - center[0]) * 180 / Math.PI + 270) % 360;
    const marks = numbers.map(({ text, left, right, top, bottom }) => {
        const own = direction([(left + right) / 2, (top + bottom) / 2]);
        const [position] = ticks.map(([outer]) => direction(outer)).sort((a, b) => Math.abs(a - own) - Math.abs(b - own));
        assert.ok(Math.abs(position - own) < 2, `the number ${text} is ${Math.abs(position - own)} degrees away from the next tick`);
        return { value: Number(text), position };
    });
    const length = Math.max(...pointer.map(point => distance(point, center)));
    const tip = pointer.filter(point => distance(point, center) > length - 3);
    return interpolate(marks, direction([mean(tip.map(([x]) => x)), mean(tip.map(([, y]) => y))]));
}

const colors = { fillColor: blue, containerColor: lightGray, pointerColor: blue };

/** The picture of each kind of widget, read as a value */
const readers = {
    Meter: (scale, picture, [x, y, width, height]) => readDial(scale, picture.find({ x, y, width, height }, isBlue)),
    Tank: (scale, picture, [x, y, width, height], { isLog10, isTurned }) => {
        const water = picture.find({ x, y, width, height }, isBlue);
        if (isTurned) return readStraight(scale, true, Math.max(...water.map(([x]) => x)));
        return readStraight(scale, false, water.length === 0 ? y + height : Math.min(...water.map(([, y]) => y)), isLog10);
    },
    Thermometer: (scale, picture, [x, y, width, height], { isLog10, isTurned }) => {
        const mercury = picture.find({ x, y, width, height }, isBlue);
        return isTurned ? readStraight(scale, true, Math.max(...mercury.map(([x]) => x))) : readStraight(scale, false, Math.min(...mercury.map(([, y]) => y)), isLog10);
    },
    ScaledSlider: (scale, picture, [x, , width], { bar }) => {
        // the bar is blue and the block is not, its shadow on the bar is dark blue
        const block = picture.find({ x: x + 5, y: bar, width: width - 10, height: 0.4 }, (red, green) => Math.max(red, green) > 30).map(([x]) => x);
        return readStraight(scale, true, (Math.min(...block) + Math.max(...block)) / 2);
    },
};

runWithElectron("scales", async () => {
    const alarmPvs = Object.fromEntries([0, 1, 2, 3].map(severity => [`ca://ALARM${severity}`, { value: 40, severity }]));
    const d = await HiddenDisplay.open({ "ca://A": { value: 7, limits: [-10, 30] }, ...alarmPvs }, { width: 1400, height: 1000 });
    const canvas = { width: 1390, height: 990 };
    let count = 0;

    /** Show many widgets { type, size, text, style, value } side by side, and compare what can be read with their values. */
    async function check(name, items, { tolerance = 0.012 } = {}) {
        const places = [];
        let x = 20, y = 20, rowHeight = 0;
        for (const { size: [width, height] } of items) {
            if (x + width > 1380) [x, y, rowHeight] = [20, y + rowHeight + 20, 0];
            places.push([x, y, width, height]);
            x += width + 25;
            rowHeight = Math.max(rowHeight, height);
        }
        assert.ok(y + rowHeight < 1000, `${name}: the widgets do not fit in the window`);
        await d.load(items.map(({ type, value, text, style, pv }, index) => widget(type, `${type}_${index}`, {
            place: places[index], pvs: [pv ?? `loc://v${count++} = ${value}`],
            text: { usePvLimits: false, showPvValue: false, alarmBorder: false, ...colors, ...text }, style: { backgroundColor: white, ...style },
        })), { canvas });
        const picture = await d.picture();
        for (const [index, { type, value, text, style, limits = [text.minPvValue, text.maxPvValue] }] of items.entries()) {
            const place = places[index], isLog10 = text?.displayScale === "Log10";
            const bar = (await d.find(`[tabindex="0"]`)).find(({ x, y }) => x >= place[0] && x < place[0] + place[2] && y >= place[1] && y < place[1] + place[3]);
            const what = `${name}: ${type} ${place.slice(2)} with ${value} on ${limits} ${JSON.stringify(text)}`;
            let read;
            try {
                read = readers[type](await d.run(readScale, place), picture, place, { isLog10, isTurned: style?.transform === "rotate(90deg)", bar: bar && bar.y + bar.height / 2 });
            } catch (error) {
                throw new Error(`${what}: ${error.message}`);
            }
            const expected = clamp(value, limits);
            const difference = isLog10 ? Math.log(read / expected) / Math.log(limits[1] / limits[0]) : (read - expected) / (limits[1] - limits[0]);
            assert.ok(Math.abs(difference) < tolerance, `${what} reads ${read}`);
        }
        assert.deepEqual(d.problems, [], name);
    }

    const ranges = [[0, 100], [100, 0], [-10, 10], [0, 1e-5], [1e10, 0], [3, 97], [-0.25, 0.5]];
    const valueAt = ([min, max], fraction) => min + (max - min) * fraction;
    const straight = [["Tank", [90, 200]], ["Tank", [120, 90], { scalePosition: "left" }], ["Thermometer", [90, 220]], ["Thermometer", [60, 160], { tubeWidth: 4, bulbDiameter: 24 }],
        ["ScaledSlider", [230, 60]], ["ScaledSlider", [230, 60], { appearance: "contemporary" }]];
    for (const range of ranges) {
        await check("limits", straight.flatMap(([type, size, more]) => [-0.3, 0, 0.13, 0.5, 0.86, 1, 1.2].map(fraction =>
            ({ type, size, value: valueAt(range, fraction), text: { minPvValue: range[0], maxPvValue: range[1], ...more } }))));
    }
    // these sizes make a round dial, a pointer between two ticks of an oval one is not in the middle
    const dials = [[[200, 193], 275], [[200, 111], 180], [[160, 176], 340]];
    for (const range of ranges) {
        await check("dials", dials.flatMap(([size, angleRange]) => [-0.3, 0.02, 0.13, 0.5, 0.86, 0.98].map(fraction =>
            ({ type: "Meter", size, value: valueAt(range, fraction), text: { minPvValue: range[0], maxPvValue: range[1], angleRange } }))));
    }
    await check("oval dials", [[260, 120], [120, 200], [90, 90]].flatMap(size => [0, 20, 40, 60, 80, 100].map(value =>
        ({ type: "Meter", size, value, text: { minPvValue: 0, maxPvValue: 100, angleRange: 240 } }))));

    // the scale of the setting 0 begins at 1, or 3 decades below the other end
    const decades = [[[1, 1e4], [1, 1e4]], [[1e4, 1], [1e4, 1]], [[0, 1000], [1, 1000]], [[0, 5], [0.005, 5]], [[2, 60], [2, 60]]];
    await check("Log10", decades.flatMap(([[minPvValue, maxPvValue], limits]) => [["Tank", [80, 200]], ["Thermometer", [80, 220]]].flatMap(([type, size]) => [0, 0.3, 0.75, 1].map(fraction =>
        ({ type, size, value: limits[0] * (limits[1] / limits[0]) ** fraction, limits, text: { minPvValue, maxPvValue, displayScale: "Log10" } })))), { tolerance: 0.02 });

    const settings = [{ numTickIntervals: 10 }, { numTickIntervals: 2 }, { numTickIntervals: 1 }, { numTickIntervals: 7 }];
    await check("numbers of intervals", settings.flatMap(more => straight.map(([type, size, look]) => ({ type, size, value: 37, text: { minPvValue: 0, maxPvValue: 130, ...look, ...more } }))));
    await check("fonts", [8, 24].flatMap(fontSize => straight.map(([type, [width, height], look]) =>
        ({ type, size: [width * 1.5, height * 1.5], value: 37, style: { fontSize }, text: { minPvValue: 0, maxPvValue: 100, ...look } }))));
    await check("turned clockwise", ["Tank", "Thermometer"].flatMap(type => [0, 27, 100].map(value =>
        ({ type, size: [160, 160], value, text: { minPvValue: -10, maxPvValue: 100 }, style: { transform: "rotate(90deg)" } }))));
    d.page.setZoomFactor(1.5);
    await check("zoomed window", straight.map(([type, [width, height], look]) => ({ type, size: [width / 2 + 40, height], value: 37, text: { minPvValue: 0, maxPvValue: 100, ...look } })));
    d.page.setZoomFactor(1);
    await check("limits of the PV", ["Meter", "Tank", "Thermometer", "ScaledSlider"].map(type =>
        ({ type, pv: "ca://A", size: [200, 193], value: 7, limits: [-10, 30], text: { usePvLimits: true, minPvValue: 0, maxPvValue: 1 } })));

    // ------------------------- what has no value to read -------------------------

    /** The numbers in one widget */
    async function numbersOf(type, [width, height], text, fields = {}) {
        await d.load([widget(type, `${type}_1`, { place: [50, 50, width, height], pvs: [`loc://v${count++} = 5`], text: { usePvLimits: false, showPvValue: false, ...text }, ...fields })]);
        return (await d.run(readScale, [50, 50, width, height])).numbers.map(({ text }) => text);
    }
    for (const [type] of [...straight, ["Meter"]]) {
        assert.deepEqual(await numbersOf(type, [200, 200], { minPvValue: 5, maxPvValue: 5 }), ["5"], `${type} without a range`);
        // tiny and flat ones are drawn without errors
        for (const size of [[5, 5], [20, 20], [150, 25], [400, 8], [8, 200]]) await numbersOf(type, size, { minPvValue: 0, maxPvValue: 100 });
        assert.deepEqual(d.problems, [], type);
    }
    // long numbers get an exponent before they run into each other
    assert.deepEqual(await numbersOf("Meter", [200, 200], { minPvValue: 0, maxPvValue: 2e7, numTickIntervals: 4 }), ["0", "5e+6", "1e+7", "1.5e+7", "2e+7"]);
    assert.deepEqual(await numbersOf("Meter", [200, 200], { minPvValue: 0, maxPvValue: 200000, numTickIntervals: 4 }), ["0", "50000", "100000", "150000", "200000"]);

    // a full circle is a circle
    await d.load([widget("Meter", "Meter_1", { place: [50, 50, 200, 222], pvs: ["loc://m = 5"], text: { usePvLimits: false, angleRange: 360, dialColor: blue, dialThickness: 8 } })]);
    const circle = await d.picture();
    for (let angle = 0; angle < 360; angle += 15) {
        const [x, y] = [150 + 96 * Math.cos(angle * Math.PI / 180), 150 - 96 * Math.sin(angle * Math.PI / 180)];
        assert.ok(isBlue(...circle.color(x, y)), `the dial has a gap at ${angle} degrees`);
    }

    // nothing of a thermometer or a spinner is outside of the widget
    await d.load([
        widget("Thermometer", "Thermometer_1", { place: [50, 50, 60, 100], pvs: ["loc://m = 5"], text: { ...colors, containerColor: blue, bulbDiameter: 10, tubeWidth: 30, showLabels: false, alarmBorder: false } }),
        widget("Thermometer", "Thermometer_2", { place: [150, 50, 60, 20], pvs: ["loc://m = 5"], text: { ...colors, containerColor: blue, showLabels: false, alarmBorder: false } }),
        widget("Spinner", "Spinner_1", { place: [250, 50, 300, 30], pvs: ["loc://m = 5"], style: { backgroundColor: blue } }),
        widget("Spinner", "Spinner_2", { place: [250, 110, 60, 90], pvs: ["loc://m = 5"], style: { backgroundColor: blue } }),
    ], { canvas });
    const picture = await d.picture();
    for (const [x, y, width, height] of [[50, 50, 60, 100], [150, 50, 60, 20], [250, 50, 300, 30], [250, 110, 60, 90]]) {
        const drawn = (...color) => Math.min(...color) < 230;
        const outside = picture.find({ x: x - 10, y: y - 10, width: width + 20, height: height + 20 }, drawn)
            .filter(([px, py]) => px < x - 1 || px > x + width + 1 || py < y - 1 || py > y + height + 1);
        assert.deepEqual(outside.slice(0, 3), [], `drawn outside of ${[x, y, width, height]}`);
    }
    // the two arrows of a wide spinner do not touch: between them there is only the line between the buttons
    const column = picture.find({ x: 520, y: 51, width: 0.4, height: 28 }, (r, g, b) => Math.max(r, g, b) < 60).map(([, y]) => y);
    const gaps = column.slice(1).filter((y, index) => y - column[index] > 1.5).length;
    assert.equal(gaps, 2, `arrow, line, arrow: ${column}`);

    // ------------------------- alarms -------------------------

    // each part has the color of the severity if its setting is on, and only then
    const alarmParts = {
        Meter: ["alarmPointer", "alarmDial", "alarmText"], Tank: ["alarmFill", "alarmContainer", "alarmText"], Thermometer: ["alarmFill", "alarmContainer", "alarmText"],
        ScaledSlider: ["alarmFill", "alarmText"], Spinner: ["alarmText"],
    };
    const looks = [["Meter"], ["Tank"], ["Thermometer"], ["ScaledSlider"], ["ScaledSlider", { appearance: "contemporary" }], ["Spinner"]];
    const alarms = looks.flatMap(([type, look]) => [undefined, ...alarmParts[type], "alarmBackground"].flatMap(part => ["ALARM0", "ALARM1", "ALARM2", "ALARM3", "GONE"].map(pv => ({ type, look, part, pv }))));
    const alarmPlace = index => [15 + 98 * (index % 14), 15 + 98 * Math.floor(index / 14), 80, 80];
    await d.load(alarms.map(({ type, look, part, pv }, index) => widget(type, `${type}_${index}`, {
        place: alarmPlace(index), pvs: [pv], style: { backgroundColor: white, color: "rgba(0,0,0,1)" },
        text: { ...look, usePvLimits: false, alarmBorder: part === undefined, ...(part === undefined ? {} : { [part]: true }) },
    })), { canvas });
    // of the parts and of the outline
    const severityColors = ["rgb(255,128,0)", "rgb(255,0,0)", "rgb(255,0,255)", "rgb(200,0,200)"], outlineColors = ["rgb(255,0,0)", ...severityColors.slice(1)];
    const shownColors = await d.shownColors([...severityColors, ...outlineColors]);
    const alarmPicture = await d.picture();
    /** The color that most of the pixels have, undefined if there are only a few in any of them */
    const findColor = (rectangle, colors) => {
        const counts = colors.map(expected => alarmPicture.find(rectangle, (...color) => color.every((value, index) => Math.abs(value - expected[index]) < 5)).length);
        return Math.max(...counts) > 30 ? colors[counts.indexOf(Math.max(...counts))] : undefined;
    };
    alarms.forEach(({ type, look, part, pv }, index) => {
        const [x, y, width, height] = alarmPlace(index), severity = pv === "GONE" ? 4 : Number(pv.at(-1));
        const what = `${type} ${JSON.stringify(look)} ${part} ${pv}`;
        const inside = findColor({ x: x + 2, y: y + 2, width: width - 4, height: height - 4 }, shownColors.slice(0, 4));
        const isEmpty = type === "Tank" && part === "alarmFill" && severity === 4;
        assert.deepEqual(inside, part === undefined || isEmpty ? undefined : shownColors[severity - 1], what);
        // a lost PV always has its outline
        const hasOutline = severity === 4 || (part === undefined && severity > 0);
        assert.deepEqual(findColor({ x: x - 3, y, width: 3, height }, shownColors.slice(4)), hasOutline ? shownColors[3 + severity] : undefined, `the outline of ${what}`);
    });
    for (const pv of ["ALARM2", "GONE"]) {
        await d.load(looks.map(([type, look], index) => widget(type, `${type}_${index}`, { place: alarmPlace(index), pvs: [pv], text: { ...look, invisibleInOperation: true, alarmBorder: true } })), { canvas });
        assert.deepEqual((await d.picture()).find({ x: 0, y: 0, ...canvas }, (...color) => Math.min(...color) < 250).slice(0, 3), [], `invisible, ${pv}`);
    }

    // ------------------------- editing -------------------------

    // moved and resized with the mouse, a widget is drawn at once as it is after the file was loaded again
    const types = [["Meter"], ["Tank"], ["Thermometer"], ["ScaledSlider"], ["ScaledSlider", { appearance: "contemporary" }], ["Spinner"]];
    const size = [120, 100], corner = index => [30 + (index % 3) * 260, 30 + Math.floor(index / 3) * 250];
    await d.load(types.map(([type, text], index) => widget(type, `${type}_${index}`, { place: [...corner(index), ...size], pvs: ["ca://A"], text })), { mode: "editing", canvas: { width: 800, height: 600 } });
    for (const index of types.keys()) {
        const [x, y] = corner(index);
        await d.drag([[x + 60, y + 50], [x + 90, y + 80]]);
        await d.drag([[x + 30 + size[0], y + 30 + size[1]], [x + 110 + size[0], y + 70 + size[1]]]);
        await d.drag([[x + 30, y + 30], [x + 10, y + 50]]);
    }
    await d.click(790, 590);
    const tdl = await d.tdl();
    types.forEach(([type], index) => {
        const { left, top, width, height } = tdl[`${type}_${index}`].style, [x, y] = corner(index);
        assert.deepEqual([left, top, width, height], [x + 10, y + 50, 220, 120], type);
    });
    for (const change of [d.edit, d.operate]) {
        await change();
        const edited = await d.picture();
        await d.load(await d.tdl(), { mode: change === d.edit ? "editing" : "operating" });
        if (change === d.edit) await d.click(790, 590);
        const loaded = await d.picture();
        assert.equal(edited.data.length, loaded.data.length);
        // the edges of a text can differ a little
        assert.ok(edited.data.every((value, index) => Math.abs(value - loaded.data[index]) < 40), "the picture after editing is not the one after loading");
    }
    assert.deepEqual(d.ioc.writes, []);
    assert.deepEqual(d.problems, []);
    d.close();
});
