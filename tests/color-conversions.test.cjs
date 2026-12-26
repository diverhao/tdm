const assert = require("node:assert/strict");
const { test } = require("node:test");
const { hex2rgb, hsv2rgb, rgb2hex, rgb2hsv } = require("../dist/rendererProcess/helperWidgets/ColorPicker/Helper");

test("a color survives the conversion to HSV or hexadecimal and back", () => {
    for (let r = 0; r <= 255; r += 15) {
        for (let g = 0; g <= 255; g += 15) {
            for (let b = 0; b <= 255; b += 15) {
                const color = [r, g, b, 0.5];
                assert.deepEqual(hsv2rgb(rgb2hsv(color)), color);
                assert.deepEqual(hex2rgb(rgb2hex(color), 0.5), color);
            }
        }
    }
});

test("both ends of the hue circle are red", () => {
    assert.deepEqual(hsv2rgb([0, 100, 100, 1]), [255, 0, 0, 1]);
    assert.deepEqual(hsv2rgb([360, 100, 100, 1]), [255, 0, 0, 1]);
    assert.deepEqual(rgb2hsv([0, 0, 0, 1]), [0, 0, 0, 1]);
});
