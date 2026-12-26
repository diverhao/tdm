const { test } = require("node:test");
const assert = require("node:assert/strict");
const { calcMousePosition, calcRotatedSize, undoRotation, undoRotationOfMovement } = require("../dist/rendererProcess/global/PlotHelpers");

const round = numbers => numbers.map(value => Math.round(value * 1e6) / 1e6 + 0);

test("a point of a rotated widget is found where it would be without the rotation", () => {
    const place = { left: 100, top: 50, width: 200, height: 100 };
    assert.deepEqual(undoRotation(120, 60, place, "rotate(0deg)"), [120, 60]);
    // the center stays, the left upper corner is at the right end now
    for (const angle of [0, 30, 90, -45]) assert.deepEqual(round(undoRotation(200, 100, place, `rotate(${angle}deg)`)), [200, 100]);
    assert.deepEqual(round(undoRotation(250, 0, place, "rotate(90deg)")), [100, 50]);
    assert.deepEqual(round(undoRotation(300, 150, place, "rotate(180deg)")), [100, 50]);
});

test("the rectangle around a rotated widget", () => {
    const sizes = [0, 90, 180, -90, 45].map(angle => round(calcRotatedSize(200, 100, `rotate(${angle}deg)`)));
    assert.deepEqual(sizes, [[200, 100], [100, 200], [200, 100], [100, 200], [212.132034, 212.132034]]);
});

test("the mouse position counts from the corner of the plot region, also when it is rotated", () => {
    // a region of 200 x 100 at (100, 50), turned by 90 degrees it is 100 x 200 around the same center
    const at = (left, top, width, height) => ({ getBoundingClientRect: () => ({ left, top, width, height }) });
    assert.deepEqual(calcMousePosition({ clientX: 130, clientY: 60 }, at(100, 50, 200, 100), 200, 100, "rotate(0deg)"), [30, 10]);
    assert.deepEqual(round(calcMousePosition({ clientX: 240, clientY: 30 }, at(150, 0, 100, 200), 200, 100, "rotate(90deg)")), [30, 10]);
});

test("a movement of the mouse has the directions of the rotated plot", () => {
    assert.deepEqual(undoRotationOfMovement(3, 4, "rotate(0deg)"), [3, 4]);
    // down on the screen is to the right in the plot
    assert.deepEqual(round(undoRotationOfMovement(0, 5, "rotate(90deg)")), [5, 0]);
    assert.deepEqual(round(undoRotationOfMovement(5, 0, "rotate(180deg)")), [-5, 0]);
});
