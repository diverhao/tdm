const assert = require("node:assert/strict");
const { nativeImage } = require("electron");
const { HiddenDisplay, runWithElectron, widget } = require("../support/hidden-display.cjs");
const { isColor } = require("../support/plot-reading.cjs");

// A square PNG with a red stripe on the right and a blue stripe at the bottom.
function frame() {
    const pixels = Buffer.alloc(20 * 20 * 4);
    for (let y = 0; y < 20; y++) {
        for (let x = 0; x < 20; x++) {
            const bgra = x >= 18 ? [0, 0, 255, 255] : y >= 18 ? [255, 0, 0, 255] : [0, 255, 0, 255];
            pixels.set(bgra, (20 * y + x) * 4);
        }
    }
    return nativeImage.createFromBitmap(pixels, { width: 20, height: 20 }).toPNG().toString("base64");
}

runWithElectron("Binary Image alignment and borders", async () => {
    const display = await HiddenDisplay.open({ "pva://FRAME": { type: "STRING", value: frame() }, "ca://SWITCH": { value: 0 } });
    try {
        const image = (key, place, propertyName, propertyValue, stretchToFit = false) => widget("BinaryImage", "BinaryImage_" + key, {
            place, pvs: ["pva://FRAME"], text: { stretchToFit }, style: { boxSizing: "border-box", backgroundColor: "white" },
            rules: [{ id: key, boolExpression: "[SWITCH] == 1", propertyName, propertyValue }],
        });
        await display.load([
            image("wide", [20, 20, 200, 100], "Horizontal Align", "flex-end"),
            image("tall", [250, 20, 100, 200], "Vertical Align", "flex-end"),
            image("fit", [400, 20, 120, 120], "Border Width", "10"),
            image("stretch", [560, 20, 120, 120], "Border Width", "10", true),
        ], { canvas: { width: 720, height: 260 } });
        await display.until("four decoded images", () => display.run(() =>
            [...document.images].filter(img => img.naturalWidth === 20 && img.src.startsWith("data:image/")).length === 4));

        const green = [0, 255, 0], white = [255, 255, 255];
        for (const value of [0, 1, 0]) {
            display.ioc.set("ca://SWITCH", { value });
            await display.settle();
            const picture = await display.picture();
            const check = (x, y, color) => assert.ok(isColor(color)(...picture.color(x, y)), `expected ${color} at (${x}, ${y}) for switch ${value}`);
            // without a rule the picture is in the middle
            check(40, 70, white);
            check(95, 70, value ? white : green);
            check(200, 70, value ? green : white);
            check(300, 40, white);
            check(300, 95, value ? white : green);
            check(300, 200, value ? green : white);
            const size = value ? 100 : 120;
            for (const left of [400, 560]) {
                check(left + size - 5, 70, [255, 0, 0]);
                check(left + 50, 20 + size - 5, [0, 0, 255]);
            }
        }
    } finally {
        display.close();
    }
});
