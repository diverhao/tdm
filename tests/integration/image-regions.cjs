// The pixels, the color bar and the regions of interest of an Image, read from its picture, and the mouse on them.
const assert = require("node:assert/strict");
const { HiddenDisplay, runWithElectron, widget } = require("../support/hidden-display.cjs");
const { assertNear, isColor, readAxes, readTexts } = require("../support/plot-reading.cjs");

const canvas = { width: 1100, height: 800 };
const colorModes = { mono: 0, rgb1: 2, rgb2: 3, rgb3: 4 };

/** An NTNDArray. pixel(x, y) is a number or [red, green, blue], y counts from the first row. */
function frame(width, height, pixel, colorMode = colorModes.mono, [xBinning, yBinning] = [1, 1]) {
    const dimension = (size, binning = 1) => ({ size, offset: 0, fullSize: size * binning, binning, reverse: false });
    const [x, y, colors] = [dimension(width, xBinning), dimension(height, yBinning), dimension(3)];
    const rows = Array.from({ length: height }, (_, row) => Array.from({ length: width }, (_, column) => pixel(column, row)));
    const plane = (pixels, color) => pixels.map(value => value[color]);
    const [sizes, value] = {
        [colorModes.mono]: () => [[x, y], rows.flat()],
        [colorModes.rgb1]: () => [[colors, x, y], rows.flat(2)],
        [colorModes.rgb2]: () => [[x, colors, y], rows.flatMap(row => [0, 1, 2].flatMap(color => plane(row, color)))],
        [colorModes.rgb3]: () => [[x, y, colors], [0, 1, 2].flatMap(color => plane(rows.flat(), color))],
    }[colorMode]();
    const attribute = colorMode === colorModes.mono ? [] : [{ name: "ColorMode", value: { value: colorMode } }];
    return { dimension: sizes, attribute, value: { index: 6, value } };
}

/** The picture area is 400 x 320 screen pixels, its left upper corner is at (76, 10). */
const image = ({ text, ...fields } = {}) => widget("Image", "Image_1", {
    place: [10, 10, 516, 416], pvs: ["pva://CAM"], text: { xMin: 0, xMax: 10, yMin: 0, yMax: 8, colorMap: "gray", ...text }, ...fields,
});
const box = { x: 76, y: 10, width: 400, height: 320 };
const readout = async display => (await readTexts(display)).find(({ text }) => /^\(.*, .*, .*\)$/.test(text))?.text;

async function testPixels(display) {
    const gray = level => [level, level, level];
    const show = async (structure, text) => {
        display.ioc.set("pva://CAM", { structure });
        await display.load([image({ text })], { canvas });
        return display.picture();
    };
    /** The color in the middle of a pixel of a 10 x 8 image, y counts from the first row */
    const colorAt = (picture, x, y) => picture.color(box.x + (x + 0.5) * 40, box.y + (y + 0.5) * 40);
    const assertColor = (color, expected, message) => assert.ok(isColor(expected, 2)(...color), `${message}: ${color} instead of ${expected}`);

    // integers, negative and fractional numbers, 64-bit integers as text, booleans, no number
    const values = {
        integer: [(x, y) => x + 10 * y, (x, y) => (x + 10 * y) / 79], negative: [(x, y) => -x - 10 * y, (x, y) => 1 - (x + 10 * y) / 79],
        fraction: [(x, y) => (x + 10 * y) * 1e-6, (x, y) => (x + 10 * y) / 79], text: [(x, y) => `${x + 10 * y}`, (x, y) => (x + 10 * y) / 79],
        boolean: [(x, y) => (x + y) % 2 === 0, (x, y) => (x + y + 1) % 2], missing: [(x, y) => x === 3 ? NaN : y, (x, y) => x === 3 ? 0 : y / 7],
    };
    for (const [name, [value, level]] of Object.entries(values)) {
        const picture = await show(frame(10, 8, value));
        for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) assertColor(colorAt(picture, x, y), gray(Math.round(level(x, y) * 255)), `${name} at ${x}, ${y}`);
    }

    // the border between two pixels is sharp, also in a zoomed window
    for (const zoom of [1, 2]) {
        display.page.setZoomFactor(zoom);
        const picture = await show(frame(10, 8, x => x % 2));
        const colors = picture.find({ x: box.x, y: box.y + 20, width: box.width, height: 20 }, () => true).length;
        const ends = picture.find({ x: box.x, y: box.y + 20, width: box.width, height: 20 }, (r, g, b) => r === g && g === b && (r === 0 || r === 255)).length;
        assert.equal(ends, colors, `window zoom ${zoom}`);
    }
    display.page.setZoomFactor(1);

    const color = (x, y) => [x * 25, y * 30, 255 - x * 20];
    for (const mode of ["rgb1", "rgb2", "rgb3"]) {
        const picture = await show(frame(10, 8, color, colorModes[mode]));
        for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) assertColor(colorAt(picture, x, y), color(x, y), `${mode} at ${x}, ${y}`);
    }

    // a pixel has the color that the color bar has at its number
    for (const colorMap of ["jet", "viridis", "hot"]) {
        const picture = await show(frame(10, 8, (x, y) => x + 10 * y), { colorMap, autoZ: false, zMin: 0, zMax: 80 });
        const labels = (await readTexts(display)).filter(({ text, x, y }) => /^\d+$/.test(text) && x > box.x + box.width && y < box.y + box.height).map(({ text, y }) => [Number(text), y]);
        const [first, last] = [labels.find(([value]) => value === 20) ?? labels[1], labels.at(-2)];
        const yOf = value => first[1] + (value - first[0]) / (last[0] - first[0]) * (last[1] - first[1]);
        for (const value of [15, 33, 47, 62]) {
            const bar = picture.color(box.x + box.width + 7, yOf(value));
            assert.ok(isColor(bar, 16)(...colorAt(picture, value % 10, Math.floor(value / 10))), `${colorMap} at ${value}`);
        }
    }
    assert.deepEqual(display.problems, []);
}

async function testReadout(display) {
    // each data pixel is 4 x 2 pixels of the detector
    const structure = offset => frame(10, 8, (x, y) => x + 10 * y + offset, colorModes.mono, [4, 2]);
    display.ioc.set("pva://CAM", { structure: structure(0) });
    const options = { text: { xMax: 40, yMax: 16 } };
    for (const angle of [0, 90, 30]) {
        await display.load([image({ ...options, style: { transform: `rotate(${angle}deg)` } })], { canvas });
        // the widget turns around its center (268, 218)
        const [sin, cos] = [Math.sin(angle * Math.PI / 180), Math.cos(angle * Math.PI / 180)];
        const at = (x, y) => [268 + (x - 268) * cos - (y - 218) * sin, 218 + (x - 268) * sin + (y - 218) * cos];
        await display.move(...at(box.x + 125, box.y + 90));
        await display.settle(1);
        assert.equal(await readout(display), "(12, 4, 23)", `${angle} degrees`);
        await display.drag([at(box.x + 125, box.y + 90), at(box.x + 205, box.y + 50)]);
        await display.settle(1);
        assert.equal(await readout(display), "(12, 4, 23)", `dragged with ${angle} degrees`);
    }

    await display.load([image(options)], { canvas });
    const axes = await readAxes(display, box);
    await display.move(box.x + 125, box.y + 90);
    await display.settle(1);
    const [x, y, value] = (await readout(display)).slice(1, -1).split(", ").map(Number);
    assertNear(x + 0.5, axes.x.valueAt(box.x + 125), 0.6, "x under the mouse");
    assertNear(y + 0.5, axes.y.valueAt(box.y + 90), 0.6, "y under the mouse");
    // the next image has another value there, the mouse does not move
    display.ioc.set("pva://CAM", { structure: structure(100) });
    await display.settle();
    assert.equal(await readout(display), `(${x}, ${y}, ${value + 100})`);
    // zoomed at the mouse, the same pixel stays below it
    for (const deltaY of [-100, -100, 100]) {
        await display.wheel(box.x + 125, box.y + 90, deltaY);
        await display.settle(1);
        assert.equal(await readout(display), `(${x}, ${y}, ${value + 100})`);
    }
    await display.move(5, 5);
    await display.settle(1);
    assert.equal(await readout(display), undefined);

    // nothing of it is left while editing, and the axes follow the settings
    await display.move(box.x + 125, box.y + 90);
    await display.wheel(box.x + 125, box.y + 90, -100);
    await display.settle(1);
    await display.edit();
    assert.equal(await readout(display), undefined);
    assert.equal((await readAxes(display, box)).x.numbers.at(-1), 40);
    await display.click(box.x + 100, box.y + 100);
    const label = (await readTexts(display)).find(({ text }) => text.startsWith("X max"));
    const input = (await display.find("input")).find(({ x, y, height }) => x > label.x && Math.abs(y + height / 2 - label.y) < 12);
    await display.doubleClick(input.x + 8, input.y + input.height / 2);
    await display.type("20");
    await display.key("Enter");
    assert.equal((await readAxes(display, box)).x.numbers.at(-1), 20);
    assert.deepEqual(display.problems, []);
}

async function testRegions(display) {
    const set = (name, value) => display.ioc.set("ca://" + name, { value });
    const reset = () => { set("X", 10); set("Y", 20); set("W", 30); set("H", 25); };
    const writes = () => display.ioc.writes.splice(0).map(([name, value]) => [name.replace("ca://", ""), value]);
    /** x, y, width and height of the red frame in image pixels, y counts from the first row */
    const region = async () => {
        const red = (await display.picture()).find(box, isColor([255, 0, 0]));
        const xs = red.map(([x]) => x), ys = red.map(([, y]) => y);
        const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        return [(left - box.x) / 4, (top - box.y) / 4, (right - left) / 4, (bottom - top) / 4].map(Math.round);
    };
    const at = (x, row) => [box.x + x * 4, box.y + row * 4];
    display.ioc.set("pva://CAM", { structure: frame(100, 80, (x, y) => x + y) });
    reset();
    await display.load([image({
        text: { xMax: 100, yMax: 80 }, regionsOfInterest: [{ xPv: "X", yPv: "Y", widthPv: "W", heightPv: "H", color: "rgba(255,0,0,1)" }],
    })], { canvas });
    assert.deepEqual(await region(), [10, 20, 30, 25]);

    const drags = {
        inside: [[25, 30], [35, 40], [["X", 20], ["Y", 30]]], "the left edge": [[10, 30], [5, 30], [["X", 5], ["W", 35]]],
        "the right edge": [[40, 30], [50, 30], [["W", 40]]], "the top edge": [[25, 20], [25, 15], [["Y", 15], ["H", 30]]],
        "the bottom edge": [[25, 45], [25, 40], [["H", 20]]],
    };
    for (const [name, [from, to, expected]] of Object.entries(drags)) {
        reset();
        await display.settle();
        await display.drag([at(...from), at(...to)], { beforeRelease: () => assert.deepEqual(display.ioc.writes, [], "nothing is written during the drag") });
        assert.deepEqual(writes(), expected, name);
        await display.settle();
        assert.deepEqual(await region(), ["X", "Y", "W", "H"].map((pv, index) => expected.find(([name]) => name === pv)?.[1] ?? [10, 20, 30, 25][index]), name);
    }

    // an edge that was pushed over the opposite one comes back with the mouse, at each speed
    const overAndBack = {
        left: [[10, 30], [60, 30], [20, 30], [20, 20, 20, 25]], right: [[40, 30], [-5, 30], [30, 30], [10, 20, 20, 25]],
        top: [[25, 20], [25, 70], [25, 30], [10, 30, 30, 15]], bottom: [[25, 45], [25, 5], [25, 35], [10, 20, 30, 15]],
    };
    for (const [name, [from, over, back, expected]] of Object.entries(overAndBack)) {
        for (const steps of [2, 10]) {
            reset();
            await display.settle();
            await display.drag([at(...from), at(...over), at(...back)], { steps });
            await display.settle();
            assert.deepEqual(await region(), expected, `the ${name} edge in ${steps} steps`);
        }
    }
    writes();
    // half a pixel is rounded, the right edge stays at 40
    reset();
    await display.settle();
    await display.drag([at(10, 30), at(12.5, 30)]);
    const written = Object.fromEntries(writes());
    assert.equal(written.X + written.W, 40);

    // the wheel zooms during a drag, the region stays below the mouse
    reset();
    await display.settle();
    await display.move(...at(25, 30));
    await display.press(...at(25, 30));
    await display.wheel(...at(25, 30), -100, { button: "left", buttons: 1 });
    await display.settle(1);
    await display.move(...at(36, 41), { button: "left", buttons: 1 });
    await display.release(...at(36, 41));
    await display.settle(1);
    // 11 / 1.1
    assert.deepEqual(writes(), [["X", 20], ["Y", 30]]);
    const buttons = await display.find("img");
    await display.click(buttons[1].x + 5, buttons[1].y + 5);

    // new images and another value of the PV do not disturb the drag, it is written once
    reset();
    await display.settle();
    await display.move(...at(25, 30));
    await display.press(...at(25, 30));
    for (let i = 1; i <= 10; i++) {
        await display.move(...at(25 + i, 30), { button: "left", buttons: 1 });
        display.ioc.set("pva://CAM", { structure: frame(100, 80, (x, y) => x + y + i) });
        if (i === 5) set("X", 3);
        await display.settle(1);
    }
    assert.equal((await region())[0], 20);
    await display.release(...at(35, 30));
    await display.settle();
    assert.deepEqual(writes(), [["X", 20]]);

    // when the window did not notice that the button was released, a position that nobody chose is not written
    reset();
    await display.settle();
    await display.move(...at(25, 30));
    await display.press(...at(25, 30));
    await display.move(...at(30, 30), { button: "left", buttons: 1 });
    await display.move(...at(60, 60));
    await display.settle();
    assert.deepEqual(await region(), [10, 20, 30, 25]);
    await display.release(...at(60, 60));
    await display.settle(1);

    // the right button and a click change nothing
    await display.drag([at(25, 30), at(30, 35)], { button: "right" });
    await display.click(...at(25, 30));
    // without a value of each PV the region stays where it is
    display.ioc.disconnect("ca://Y");
    await display.settle();
    await display.drag([at(25, 30), at(30, 35)]);
    assert.deepEqual(writes(), []);
    display.ioc.reconnect("ca://Y");
    await display.settle();

    // Losing even one of the PVs cancels the old drag, also if the IOC is back before release.
    await display.move(...at(10, 30));
    await display.press(...at(10, 30));
    await display.move(...at(5, 30), { button: "left", buttons: 1 });
    await display.settle();
    assert.deepEqual(await region(), [5, 20, 35, 25]);
    display.ioc.disconnect("ca://X");
    await display.settle();
    display.ioc.reconnect("ca://X", { value: 1 });
    set("W", 3);
    await display.settle();
    await display.release(...at(5, 30));
    await display.settle();
    assert.deepEqual(writes(), []);
    assert.deepEqual(await region(), [1, 20, 3, 25]);

    // PVs that refuse the new values: the region goes back to them, also without a new image
    reset();
    await display.settle();
    display.ioc.acceptsWrites = false;
    await display.drag([at(25, 30), at(30, 35)]);
    assert.deepEqual(writes(), [["X", 15], ["Y", 25]]);
    await display.until("the region at its PVs", async () => `${await region()}` === "10,20,30,25");
    display.ioc.acceptsWrites = true;

    // while editing the same drag moves the widget
    await display.edit();
    await display.drag([at(25, 30), at(30, 35)]);
    assert.deepEqual(writes(), []);
    const { style } = (await display.tdl()).Image_1;
    assert.deepEqual([style.left, style.top], [30, 30]);
    assert.deepEqual(display.problems, []);
}

runWithElectron("Image regions", async () => {
    const region = Object.fromEntries(["X", "Y", "W", "H"].map(name => ["ca://" + name, { type: "LONG", value: 10 }]));
    const display = await HiddenDisplay.open({
        "pva://CAM": { typeName: "epics:nt/NTNDArray:1.0", structure: frame(10, 8, x => x) }, ...region,
        "ca://POS": { value: 0.1 }, "ca://SIZE": { value: 0.2 },
    });
    await testPixels(display);
    await testReadout(display);
    await testRegions(display);

    // Moving along an edge must not write a position changed only by floating-point rounding.
    await display.load([image({ text: { axisMode: "fixed", xMax: 1, yMin: 0.8, yMax: 0 },
        regionsOfInterest: [{ xPv: "POS", yPv: "POS", widthPv: "SIZE", heightPv: "SIZE", color: "red" }] })], { canvas });
    for (const [from, to, handle] of [[[116, 70], [116, 110], "ew-resize"], [[136, 50], [176, 50], "ns-resize"]]) {
        await display.move(...from);
        assert.equal(await display.cursor(...from), handle);
        await display.drag([from, to]);
        assert.deepEqual(display.ioc.writes, [], handle);
    }

    // A smaller frame fills a fixed coordinate system without stretching its ROI PV values.
    display.ioc.set("pva://CAM", { structure: frame(160, 120, (x, y) => y * 160 + x) });
    for (const [key, value] of Object.entries({ X: 0, Y: 0, W: 160, H: 120 })) display.ioc.set("ca://" + key, { value });
    await display.load([image({ text: { axisMode: "fixed", xMax: 640, yMin: 480, yMax: 0 },
        regionsOfInterest: [{ xPv: "X", yPv: "Y", widthPv: "W", heightPv: "H", color: "red" }] })], { canvas });
    const red = (await display.picture()).find(box, isColor([255, 0, 0]));
    assert.ok(red.length > 200);
    assertNear(Math.max(...red.map(([x]) => x)) - box.x, 100, 2, "ROI right");
    assertNear(Math.max(...red.map(([,y]) => y)) - box.y, 80, 2, "ROI bottom");
    const axes = await readAxes(display, box);
    assertNear(axes.y.valueAt(box.y + 80), 120, 5, "Y increases downwards");
    await display.move(box.x + 201, box.y + 161);
    await display.settle();
    assert.equal(await readout(display), "(321, 241, 9680)");
    display.ioc.writes.splice(0);
    await display.drag([[box.x + 50, box.y + 40], [box.x + 100, box.y + 80]]);
    assert.deepEqual(display.ioc.writes.map(([k,v]) => [k,v]), [["ca://X", 80], ["ca://Y", 60]]);
    display.close();
});
