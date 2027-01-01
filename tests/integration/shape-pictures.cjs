// What Rectangle, Arc, Polyline, LED and ByteMonitor draw, read back from the picture of the page: every setting has to
// be there at the place where the user expects it.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

const [red, green, blue, yellow, pink] = ["rgba(255,0,0,1)", "rgba(0,255,0,1)", "rgba(0,0,255,1)", "rgba(255,255,0,1)", "rgba(255,0,255,1)"];

let display, picture;
/** The names of the colors, and their numbers in a picture */
let names = [];

// without a graphics card the outermost pixel of a circle is smoothed a little
const isLike = (color, other) => color.every((value, part) => Math.abs(value - other[part]) <= 12);
const nameOf = color => names.find(([, other]) => isLike(color, other))?.[0];
/** The color at a position, its name if it is one of the above */
const colorAt = (x, y) => nameOf(picture.color(x, y)) ?? `${picture.color(x, y)}`;

/** Left, top, width and height of everything that has this color, without the smooth edges */
function boxOf(name, [x, y, width, height]) {
    const [, wanted] = names.find(([other]) => other === name);
    const found = picture.find({ x, y, width, height }, (...color) => isLike(color, wanted));
    if (found.length === 0) return undefined;
    // one pixel of the picture is a half or a whole CSS pixel
    const half = 0.5 / picture.scale;
    const [xs, ys] = [0, 1].map(axis => found.map(point => point[axis]));
    const range = values => [values.reduce((a, b) => Math.min(a, b)) - half, values.reduce((a, b) => Math.max(a, b)) + half];
    const [[left, right], [top, bottom]] = [range(xs), range(ys)];
    return [left, top, right - left, bottom - top];
}

/** Show widgets, each with its fields, and read the picture. */
async function draw(widgets, options) {
    await display.load(widgets.map(([type, fields], index) => widget(type, `${type}_${index}`, fields)), { canvas: { width: 800, height: 600 }, ...options });
    picture = await display.picture();
}

const turned = (x, y, degrees) => {
    const angle = degrees * Math.PI / 180;
    return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
};

async function testRectangles() {
    const text = { lineColor: blue, fillColor: red, lineWidth: 4 };
    const places = [[20, 20, 100, 60], [150, 20, 61, 33], [250, 20, 40, 200], [320, 20, 200, 9]];
    await draw(places.map(place => ["Rectangle", { place, text }]));
    for (const [x, y, width, height] of places) {
        const around = [x - 10, y - 10, width + 20, height + 20];
        assert.deepEqual(boxOf("blue", around), [x, y, width, height], "the line is inside the widget");
        assert.deepEqual(boxOf("red", around), [x + 4, y + 4, width - 8, height - 8], "the filling is inside the line");
    }

    await draw([
        ["Rectangle", { place: [20, 20, 100, 60], text: { ...text, lineWidth: 0 } }],
        ["Rectangle", { place: [150, 20, 100, 60], text: { ...text, fill: false } }],
        ["Rectangle", { place: [280, 20, 100, 60], text: { ...text, lineWidth: 10, lineColor: "rgba(0,0,255,0.5)", fillColor: "rgba(255,0,0,0.2)" } }],
        ["Rectangle", { place: [410, 20, 100, 60], text: { ...text, cornerWidth: 30, cornerHeight: 10 } }],
        ["Rectangle", { place: [540, 40, 100, 60], text, style: { transform: "rotate(30deg)" } }],
        ["Rectangle", { place: [20, 120, 100, 1], text: { ...text, lineWidth: 1, fill: false } }],
        ["Rectangle", { place: [150, 120, 100, 60], text: { ...text, fill: false }, style: { backgroundColor: yellow } }],
    ]);
    assert.deepEqual([boxOf("red", [10, 10, 120, 80]), boxOf("blue", [10, 10, 120, 80])], [[20, 20, 100, 60], undefined], "no line");
    assert.deepEqual([colorAt(200, 50), boxOf("blue", [140, 10, 120, 80])], ["white", [150, 20, 100, 60]], "no filling");
    const mixed = await display.shownColors(["rgba(255,0,0,0.2)", "rgba(0,0,255,0.5)"]);
    [[330, 50], [282, 50]].forEach((position, i) => {
        const color = picture.color(...position);
        assert.ok(isLike(color, mixed[i]), `half transparent, ${color} is not ${mixed[i]}`);
    });
    // round corners: an ellipse of 30 by 10 px around (440, 30)
    for (const [angle, shown] of [[200, true], [225, true], [250, true]]) {
        const [dx, dy] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)];
        assert.equal(colorAt(440 + 28 * dx, 30 + 8.5 * dy), shown ? "blue" : "white", `the corner at ${angle} degrees`);
        assert.equal(colorAt(440 + 33 * dx, 30 + 12 * dy), "white", `outside of the corner at ${angle} degrees`);
    }
    assert.equal(colorAt(411, 21), "white");
    // it is turned clockwise around its center
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const [x1, y1] = turned(dx * 48, dy * 28, 30), [x2, y2] = turned(dx * 52, dy * 32, 30);
        assert.deepEqual([colorAt(590 + x1, 70 + y1), colorAt(590 + x2, 70 + y2)], ["blue", "white"]);
    }
    assert.deepEqual(boxOf("blue", [10, 110, 120, 20]), [20, 120, 100, 1], "a line");
    assert.equal(colorAt(200, 150), "yellow", "the background");
}

/** The lengths of the drawn and the empty parts of a horizontal line */
function partsOfLine(x, y, length) {
    const parts = [];
    let drawn = true, start = x;
    for (let position = x; position < x + length; position += 0.5) {
        const isDrawn = colorAt(position + 0.1, y) === "blue";
        if (isDrawn !== drawn) {
            parts.push(position - start);
            [drawn, start] = [isDrawn, position];
        }
    }
    return parts;
}

async function testLineStyles() {
    const styles = {
        solid: [], dashed: [16, 8, 16, 8, 16, 8], dotted: [4, 4, 4, 4, 4, 4], "dash-dot": [16, 4, 4, 4, 16, 4, 4, 4],
        "dash-dot-dot": [16, 4, 4, 4, 4, 4, 16, 4, 4, 4, 4, 4],
    };
    const entries = Object.entries(styles);
    const text = lineStyle => ({ lineStyle, lineColor: blue, lineWidth: 4, fill: false });
    await draw(entries.flatMap(([lineStyle], i) => [
        ["Polyline", { place: [20, 20 + 40 * i, 150, 20], pointsX: [0, 150], pointsY: [10, 10], text: text(lineStyle) }],
        ["Rectangle", { place: [220, 20 + 40 * i, 150, 30], text: text(lineStyle) }],
    ]));
    entries.forEach(([lineStyle, expected], i) => {
        const y = 20 + 40 * i;
        assert.deepEqual(partsOfLine(20, y + 10, 150).slice(0, expected.length), expected, `Polyline, ${lineStyle}`);
        // the line of a Rectangle starts in the middle of its corner
        assert.deepEqual(partsOfLine(222, y + 2, 140).slice(0, expected.length), expected, `Rectangle, ${lineStyle}`);
    });
}

async function testArcs() {
    const arcs = [[0, 135], [90, 90], [200, 100], [30, -90], [0, 360], [45, -360], [10, 720], [350, 20], [0, 180]];
    const [width, height, lineWidth] = [140, 100, 6];
    await draw(arcs.map(([angleStart, angleRange], i) => ["Arc", {
        place: [20 + 180 * (i % 4), 20 + 130 * Math.floor(i / 4), width, height],
        text: { angleStart, angleRange, lineWidth, lineColor: blue, fill: false, showRadius: "none" },
    }]));
    arcs.forEach(([start, range], i) => {
        const [centerX, centerY] = [20 + 180 * (i % 4) + width / 2, 20 + 130 * Math.floor(i / 4) + height / 2];
        const [first, last] = range > 0 ? [start, start + range] : [start + range, start];
        for (let angle = 0.25; angle < 360; angle += 0.5) {
            // counterclockwise from the right, not close to the ends
            const distance = Math.min(...[first, last].map(end => Math.abs((angle - end + 540) % 360 - 180)));
            if (distance < 2 && Math.abs(range) < 360) continue;
            const isDrawn = [-360, 0, 360].some(turn => angle + turn > first && angle + turn < last) || Math.abs(range) >= 360;
            const radians = angle * Math.PI / 180;
            const color = colorAt(centerX + (width - lineWidth) / 2 * Math.cos(radians), centerY - (height - lineWidth) / 2 * Math.sin(radians));
            assert.equal(color, isDrawn ? "blue" : "white", `${start} + ${range} degrees at ${angle}`);
        }
    });

    const text = { angleStart: 0, angleRange: 90, lineWidth: 20, lineColor: blue, fillColor: red, fill: true };
    await draw([
        ["Arc", { place: [20, 20, 200, 200], text: { ...text, showRadius: "radius" } }],
        ["Arc", { place: [240, 20, 200, 200], text: { ...text, showRadius: "secant" } }],
        ["Arc", { place: [460, 20, 200, 200], text: { ...text, showRadius: "none" } }],
    ]);
    // the line is inside the widget, its center is at 90 px; the sector is at the upper right
    const at = (left, x, y) => colorAt(left + 100 + x, 120 - y);
    assert.deepEqual([at(20, 90 * Math.SQRT1_2, 90 * Math.SQRT1_2), at(20, 45, 0), at(20, 0, 45), at(20, 40, 40), at(20, -30, -30)], ["blue", "blue", "blue", "red", "white"]);
    assert.deepEqual([at(20, 97, -7), at(20, -7, 97)], ["blue", "blue"], "the corners are complete");
    assert.deepEqual([at(240, 45, 45), at(240, 30, 5), at(240, 52, 58)], ["blue", "white", "red"], "the ends are connected");
    assert.deepEqual([at(460, 47, 47), at(460, 52, 58), at(460, 30, 5)], ["red", "red", "white"], "no other lines");
}

/** Whether an arrow of 40 by 30 px has its tip at a position and points in a direction */
function hasArrow([x, y], [dx, dy]) {
    const length = Math.hypot(dx, dy);
    const at = (back, aside) => colorAt(x - (dx * back + dy * aside) / length, y - (dy * back - dx * aside) / length);
    // it is as wide as the line at the tip, and 24 px wide at 32 px from the tip
    const isWide = at(32, 10) === "blue" && at(32, -10) === "blue";
    return isWide && at(8, 10) === "white" && at(8, -10) === "white" && at(-4, 0) === "white";
}

async function testPolylines() {
    const points = { pointsX: [0, 180, 180], pointsY: [20, 20, 200] };
    const text = { lineColor: blue, fillColor: red, lineWidth: 5, arrowLength: 8, arrowWidth: 6 };
    const line = (left, more, style) => ["Polyline", { place: [left, 40, 180, 200], ...points, text: { ...text, ...more }, style }];
    const [first, middle, last] = [[0, 60], [180, 60], [180, 240]];
    const at = (left, [x, y]) => [left + x, y];
    for (const smootherize of [false, true]) {
        for (const closed of [false, true]) {
            await draw([[false, false], [true, false], [false, true]].map(([showArrowHead, showArrowTail], i) =>
                line(30 + 250 * i, { smootherize, closed, showArrowHead, showArrowTail })));
            [["neither", false, false], ["head", true, false], ["tail", false, true]].forEach(([name, head, tail], i) => {
                const left = 30 + 250 * i, what = `${smootherize ? "smooth, " : ""}${closed ? "closed, " : ""}${name}`;
                assert.equal(colorAt(...at(left, middle)), "blue", `${what}: the line goes through its points`);
                // the closing line leaves the tip of the arrow at this place
                if (!smootherize && !closed) {
                    assert.equal(hasArrow(at(left, last), [0, 1]), head, `${what}: at the last point`);
                    assert.equal(hasArrow(at(left, first), [-1, 0]), tail, `${what}: at the first point`);
                } else if (!smootherize) {
                    assert.equal(colorAt(left + 180 + 10, 240 - 32) === "blue", head, `${what}: at the last point`);
                    assert.equal(colorAt(left + 32, 60 - 10) === "blue", tail, `${what}: at the first point`);
                }
                assert.equal(colorAt(left + 90, 150), closed ? "blue" : "white", `${what}: the closing line`);
                assert.equal(colorAt(left + 90, 60), smootherize ? "white" : "blue", `${what}: between the points`);
            });
        }
    }

    await draw([
        line(30, { closed: true, fill: true, lineWidth: 0 }), line(280, { fill: true }, { backgroundColor: yellow }),
        ["Polyline", { place: [520, 40, 180, 200], ...points, text, style: { transform: "rotate(90deg)" } }],
    ]);
    assert.deepEqual([colorAt(30 + 120, 100), colorAt(30 + 60, 180), boxOf("blue", [20, 30, 220, 240])], ["red", "white", undefined], "filled without a line");
    assert.deepEqual([colorAt(280 + 120, 100), colorAt(280 + 60, 180)], ["red", "yellow"], "the background");
    // turned around the center (610, 140): what was at the upper left is at the upper right
    assert.deepEqual([colorAt(690, 100), colorAt(560, 230), colorAt(530, 60)], ["blue", "blue", "white"]);
}

async function testLeds() {
    const items = { itemNames: ["", "", ""], itemColors: [red, green, blue], itemValues: [0, 1, 7] };
    const led = (type, x, shape, pv, more) => [type, { place: [x, 20, 80, 40], pvs: [pv], ...items, text: { shape, lineWidth: 6, lineColor: yellow, fallbackColor: pink, useChannelItems: false, alarmBorder: false, ...more } }];
    for (const [value, bit1, state] of [[0, "red", "red"], [1, "red", "green"], [7, "green", "blue"], [2, "green", "pink"], [-1, "green", "pink"]]) {
        display.ioc.set("ca://N", { value });
        await draw([led("LED", 20, "round", "N", { bit: 1 }), led("LED", 130, "square", "N", { bit: 1 }), led("LEDMultiState", 240, "round", "N"), led("LEDMultiState", 350, "square", "N")]);
        assert.deepEqual([60, 170, 280, 390].map(x => colorAt(x, 40)), [bit1, bit1, state, state], `the value ${value}`);
        // the line lies on the edge of the widget
        for (const x of [20, 130, 240, 350]) assert.deepEqual(boxOf("yellow", [x - 10, 5, 100, 70]), [x - 3, 17, 86, 46]);
        assert.deepEqual([colorAt(21, 21), colorAt(131, 21)], ["white", "yellow"], "round and square");
    }
}

async function testByteMonitors() {
    const place = [30, 30, 160, 160];
    const monitor = (text, x) => ["ByteMonitor", {
        place: [x, ...place.slice(1)], pvs: ["N"], itemColors: [red, green], text: { lineWidth: 0, alarmBorder: false, fallbackColor: pink, ...text },
    }];
    const value = 0b1010_0110_1110_0001;
    display.ioc.set("ca://N", { value });
    for (const [bitStart, bitLength] of [[0, 8], [3, 5], [8, 8], [12, 1]]) {
        const cases = ["horizontal", "vertical"].flatMap(direction => ["positive", "reverse"].map(sequence => ({ direction, sequence, bitStart, bitLength })));
        await draw(cases.map((text, i) => monitor({ ...text, shape: i % 2 ? "round" : "square" }, 30 + 190 * i)));
        cases.forEach(({ direction, sequence }, i) => {
            const size = 160 / bitLength;
            const shown = Array.from({ length: bitLength }, (_, bit) => {
                const along = size * (bit + 0.5), across = size / 2;
                return colorAt(30 + 190 * i + (direction === "horizontal" ? along : across), 30 + (direction === "horizontal" ? across : along)) === "green" ? "1" : "0";
            }).join("");
            // as a number is written, or from the first bit to the last one
            const bits = value.toString(2).slice(16 - bitStart - bitLength, 16 - bitStart);
            assert.equal(shown, sequence === "positive" ? bits : [...bits].reverse().join(""), `${bitLength} bits from ${bitStart}, ${direction}, ${sequence}`);
        });
    }
    // without a PV there are no bits, whatever the PV of a rule has
    const [type, { pvs: _, ...withoutPv }] = monitor({ bitStart: 0, bitLength: 4, direction: "horizontal", shape: "square" }, 30);
    await draw([[type, { ...withoutPv, rules: [{ id: "1", boolExpression: "[N] == 5", propertyName: "Line Width", propertyValue: "1" }] }]]);
    assert.deepEqual([50, 90, 130, 170].map(x => colorAt(x, 50)), ["pink", "pink", "pink", "pink"]);
    // the names are next to their bits
    await draw(["horizontal", "vertical"].map((direction, i) => {
        const [type, fields] = monitor({ direction, bitStart: 0, bitLength: 2, sequence: "positive", shape: "square" }, 30 + 300 * i);
        return [type, { ...fields, bitNames: ["a", "bbbb"], style: { color: blue } }];
    }));
    const [below, belowLast, beside, besideLast] = [[30, 110, 80, 100], [110, 110, 80, 100], [410, 30, 100, 80], [410, 110, 100, 80]].map(area => boxOf("blue", area));
    assert.ok(below[3] > 2 * belowLast[3], "bbbb is below the left bit, from top to bottom");
    assert.ok(beside[2] > 2 * besideLast[2], "bbbb is beside the upper bit");
}

/** While the display is edited, a light shows all its colors and its line is complete. */
async function testLightsInEditingMode() {
    const text = { shape: "square", lineWidth: 10, lineColor: yellow };
    const place = [40, 40, 100, 100];
    const colors = { itemNames: ["", "", "", ""], itemColors: [red, green, blue, red], itemValues: [0, 1, 2, 3] };
    await draw([
        ["LED", { place, text, ...colors }], ["LEDMultiState", { place: [200, ...place.slice(1)], text, ...colors }],
        ["ByteMonitor", { place: [360, ...place.slice(1)], text: { ...text, bitLength: 1 }, ...colors }],
    ], { mode: "editing" });
    for (const left of [40, 200, 360]) {
        for (const [x, y] of [[0, 0], [100, 0], [0, 100], [100, 100]]) {
            // 4 px outside of the corner, 1 px less than the half of the line
            assert.equal(colorAt(left + x + (x ? 4 : -4), 40 + y + (y ? 4 : -4)), "yellow", `the corner ${x}, ${y} at ${left}`);
        }
    }
    assert.deepEqual([colorAt(70, 70), colorAt(110, 110), colorAt(390, 70), colorAt(430, 110)], ["red", "green", "red", "green"]);
    // the states are drawn counterclockwise from the top
    assert.deepEqual([colorAt(250, 60), colorAt(220, 90), colorAt(250, 120), colorAt(280, 90)], ["red", "green", "blue", "red"]);
}

runWithElectron("Shapes and lights", async () => {
    display = await HiddenDisplay.open({ "ca://N": { type: "LONG", value: 0 } }, { width: 800, height: 600 });
    try {
        const shown = await display.shownColors([red, green, blue, yellow, pink, "white"]);
        names = ["red", "green", "blue", "yellow", "pink", "white"].map((name, i) => [name, shown[i]]);
        for (const test of [testRectangles, testLineStyles, testArcs, testPolylines, testLeds, testByteMonitors, testLightsInEditingMode]) await test();
        assert.deepEqual(display.problems, []);
    } finally {
        display.close();
    }
});
