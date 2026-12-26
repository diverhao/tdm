// Reads a plot as a person does: with the numbers along its axes and the colors in its picture. It uses no
// calculation of the program, so it finds a curve that is not where the axis says.
const assert = require("node:assert/strict");

/** Whether a color is this one, with a small difference for the edges and the rounding */
const isColor = ([red, green, blue], tolerance = 8) => (r, g, b) =>
    Math.abs(r - red) <= tolerance && Math.abs(g - green) <= tolerance && Math.abs(b - blue) <= tolerance;

/** All texts on the page that have no other element in them, with the middle of the letters */
const readTexts = display => display.run(() => [...document.querySelectorAll("div, span")]
    .filter(element => element.children.length === 0 && element.innerText?.trim())
    .map(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const { left, top, width, height } = range.getBoundingClientRect();
        return { text: element.innerText.trim(), x: left + width / 2, y: top + height / 2, color: getComputedStyle(element).color };
    }));

const findText = async (display, text) => {
    const found = (await readTexts(display)).find(({ text: other }) => other === text);
    assert.ok(found, `no text "${text}"`);
    return found;
};

const clickText = async (display, text, options) => {
    const { x, y } = await findText(display, text);
    await display.click(x, y, options);
};

/**
 * The axes of a plot.
 *
 * @param box the plot region { x, y, width, height }
 * @returns the numbers along each axis, and functions that tell the value at a position and the position of a value
 */
async function readAxes(display, box, { log = false } = {}) {
    const numbers = (await readTexts(display)).filter(({ text }) => /^-?[\d.]+(e[-+]?\d+)?$/.test(text)).map(label => ({ ...label, value: Number(label.text) }));
    const bottom = box.y + box.height;
    const below = numbers.filter(({ x, y }) => y > bottom && y < bottom + 40 && x > box.x - 5 && x < box.x + box.width + 5);
    const left = numbers.filter(({ x, y }) => x < box.x && x > box.x - 40 && y > box.y - 5 && y < bottom + 5);
    const createAxis = (labels, position, isLog) => {
        const scale = isLog ? Math.log10 : value => value, unscale = isLog ? value => 10 ** value : value => value;
        // the labels at the ends of an axis are not below their tick, they stay inside
        const inner = labels.sort((a, b) => a[position] - b[position]).slice(1, -1);
        assert.ok(inner.length >= 2, `not enough numbers along the axis: ${labels.map(({ text }) => text)}`);
        const [first, last] = [inner[0], inner.at(-1)];
        const slope = (scale(last.value) - scale(first.value)) / (last[position] - first[position]);
        return {
            numbers: labels.map(({ value }) => value),
            valueAt: at => unscale(scale(first.value) + (at - first[position]) * slope),
            positionOf: value => first[position] + (scale(value) - scale(first.value)) / slope,
        };
    };
    return { x: createAxis(below, "x", false), y: createAxis(left, "y", log) };
}

/** The spots of a color in a part of a picture, from left to right: their middle, size and number of pixels */
function findSpots(picture, box, matches) {
    const step = 1.5 / picture.scale, spots = [];
    for (const [x, y] of picture.find(box, matches)) {
        const touching = spots.filter(spot => x >= spot.left - step && x <= spot.right + step && y >= spot.top - step && y <= spot.bottom + step);
        const spot = touching[0] ?? { left: x, right: x, top: y, bottom: y, count: 0 };
        for (const other of touching.slice(1)) {
            spots.splice(spots.indexOf(other), 1);
            Object.assign(spot, {
                left: Math.min(spot.left, other.left), right: Math.max(spot.right, other.right),
                top: Math.min(spot.top, other.top), bottom: Math.max(spot.bottom, other.bottom), count: spot.count + other.count,
            });
        }
        if (touching.length === 0) spots.push(spot);
        Object.assign(spot, {
            left: Math.min(spot.left, x), right: Math.max(spot.right, x), top: Math.min(spot.top, y), bottom: Math.max(spot.bottom, y), count: spot.count + 1,
        });
    }
    const pixel = 1 / picture.scale;
    return spots.map(({ left, right, top, bottom, count }) => ({
        x: (left + right) / 2, y: (top + bottom) / 2, width: right - left + pixel, height: bottom - top + pixel, count,
    })).sort((a, b) => a.x - b.x);
}

/** @param tolerance in the unit of the values */
const assertNear = (actual, expected, tolerance, message) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} instead of ${expected}`);

module.exports = { assertNear, clickText, findSpots, findText, isColor, readAxes, readTexts };
