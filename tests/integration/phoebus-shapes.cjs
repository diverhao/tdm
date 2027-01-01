// Displays of Phoebus with shapes, LEDs, groups, tabs and other displays inside, as TDM draws them: the page is a real
// one in a hidden window, and the PVs come from a simulated IOC. The places are the ones in pictures of Phoebus.
const assert = require("node:assert/strict");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { HiddenDisplay, runWithElectron } = require("../support/hidden-display.cjs");
const { built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { FileReader } = built("mainProcess/file/FileReader");

const xml = properties => Object.entries(properties).map(([name, value]) => `<${name}>${value}</${name}>`).join("");
const widget = (type, properties, content = "", version = "3.0.0") => `<widget type="${type}" version="${version}">${xml(properties)}${content}</widget>`;
const color = (red, green, blue) => `<color red="${red}" green="${green}" blue="${blue}"/>`;
const box = (x, y, width, height, red, green, blue, more) =>
    widget("rectangle", { x, y, width, height, line_width: 0, background_color: color(red, green, blue), ...more });

const folder = mkdtempSync(join(tmpdir(), "tdm-shapes-"));
const save = (name, content) => {
    const fileName = join(folder, name);
    writeFileSync(fileName, `<?xml version="1.0" encoding="UTF-8"?><display version="2.0.0">${content}</display>`);
    return fileName;
};

const isColor = (red, green, blue) => (r, g, b) => Math.abs(r - red) < 12 && Math.abs(g - green) < 12 && Math.abs(b - blue) < 12;

runWithElectron("phoebus-shapes", async () => {
    const display = await HiddenDisplay.open({
        "ca://LED": { type: "LONG", value: 0 }, "ca://BITS": { type: "LONG", value: 0b0101 },
    }, { width: 800, height: 600 });
    display.allowed.add("read-embedded-display-tdl");

    async function show(content) {
        const fileName = save("main.bob", `<width>800</width><height>600</height>${content}`);
        const { tdl } = await FileReader.readTdlFile(fileName);
        await display.load(tdl, { fileName });
        await display.settle();
        return display.picture();
    }
    const clickTab = async name => {
        const { x, y, width, height } = (await display.find("div")).filter(({ text }) => text === name).at(-1);
        await display.click(x + width / 2, y + height / 2);
        await display.settle();
    };
    const assertColor = (picture, x, y, expected, what) => {
        const actual = picture.color(x, y);
        assert.ok(isColor(...expected)(...actual), `${what} at ${x}, ${y} is ${actual} instead of ${expected}`);
    };
    /** The place of everything that has this color, to a pixel: [left, top, right, bottom] */
    const findPlace = (picture, area, rgb) => {
        const [x, y, width, height] = area;
        const points = picture.find({ x, y, width, height }, isColor(...rgb));
        if (points.length === 0) return undefined;
        const [xs, ys] = [points.map(point => point[0]), points.map(point => point[1])];
        return [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys)), Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...ys))];
    };
    const [red, green, blue, gray] = [[255, 0, 0], [0, 160, 0], [0, 0, 255], [128, 128, 128]];

    try {
        // ---------------- lines, texts ----------------
        const lines = await show(
            box(10, 10, 100, 1, ...red, { line_width: 3, line_color: color(...blue) }) + box(10, 20, 100, 6, ...red, { line_width: 3, line_color: color(...blue) })
            + box(10, 40, 100, 20, ...red, { line_width: 3, line_color: color(...blue) })
            // the text is too long for one line, and there is space for one line only
            + widget("label", { x: 200, y: 100, width: 100, height: 20, text: "Vacuum pump number seven", foreground_color: color(...red) }));
        assert.equal(findPlace(lines, [0, 0, 150, 30], red), undefined, "a small rectangle has the color of its lines");
        assert.deepEqual([findPlace(lines, [0, 5, 150, 10], blue), findPlace(lines, [0, 18, 150, 12], blue)], [[10, 10, 110, 11], [10, 20, 110, 26]]);
        assert.deepEqual(findPlace(lines, [0, 35, 150, 40], red), [13, 43, 107, 57]);
        const [, textTop, , textBottom] = findPlace(lines, [150, 60, 400, 150], red);
        assert.ok(textTop >= 100 && textBottom <= 121, `the text is between ${textTop} and ${textBottom}`);

        // ---------------- groups ----------------
        const inside = box(0, 0, 20, 10, ...green), yellow = [255, 255, 160];
        const group = (style, x) =>
            widget("group", { name: "Pumps", style, x, y: 50, width: 150, height: 100, line_color: color(...blue), foreground_color: color(...blue), background_color: color(...yellow) }, inside);
        const groups = await show([0, 1, 2, 3].map(style => group(style, 20 + style * 180)).join(""));
        const placeInGroup = (style, rgb) => {
            const place = findPlace(groups, [15 + style * 180, 45, 160, 110], rgb);
            return place && place.map((value, index) => value - (index % 2 === 0 ? 20 + style * 180 : 50));
        };
        assert.deepEqual([0, 1, 2, 3].map(style => placeInGroup(style, green)), [[18, 18, 38, 28], [1, 19, 21, 29], [1, 1, 21, 11], [0, 0, 20, 10]]);
        // the lines of a group box are 9 pixels inside, the others at the sides
        assert.deepEqual([1, 2, 3].map(style => placeInGroup(style, blue)), [[0, 0, 150, 100], [0, 0, 150, 100], undefined]);
        const [boxLeft, , boxRight, boxBottom] = placeInGroup(0, blue);
        assert.deepEqual([boxLeft, boxRight, boxBottom], [9, 141, 91]);
        assertColor(groups, 200 + 140, 50 + 10, blue, "the title bar");
        assertColor(groups, 200 + 140, 50 + 50, yellow, "the group below its title bar");
        assert.deepEqual([0, 1, 2, 3].map(style => placeInGroup(style, yellow)), [[0, 0, 150, 100], [1, 19, 149, 99], [1, 1, 149, 99], [0, 0, 150, 100]]);
        // all parts of a group box move together
        await display.edit();
        await display.drag([[60, 135], [70, 335]]);
        await display.operate();
        const moved = await display.picture();
        assert.deepEqual([findPlace(moved, [0, 45, 190, 110], yellow), findPlace(moved, [0, 200, 190, 300], yellow)], [undefined, [30, 250, 180, 350]]);
        assert.deepEqual(findPlace(moved, [0, 200, 190, 300], green), [48, 268, 68, 278]);

        // ---------------- tabs ----------------
        const tab = (name, content) => `<tab><name>${name}</name><children>${content}</children></tab>`;
        const tabs = await show(widget("tabs", { x: 50, y: 60, width: 300, height: 200, tabs: tab("First", box(10, 10, 40, 40, ...red)) + tab("Second", box(100, 10, 40, 40, ...blue)) }));
        const [first, second] = [[62, 108, 102, 148], [152, 108, 192, 148]];
        assert.deepEqual([findPlace(tabs, [0, 90, 400, 200], red), findPlace(tabs, [0, 90, 400, 200], blue)], [first, undefined]);
        await clickTab("Second");
        const secondTab = await display.picture();
        assert.deepEqual([findPlace(secondTab, [0, 90, 400, 200], red), findPlace(secondTab, [0, 90, 400, 200], blue)], [undefined, second]);
        // a long name takes the space that the short ones leave, and its end is cut off if there is not enough
        const [short, long] = ["A", "Magnet power supplies"];
        const isCutOff = name => display.run(`(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)([...document.querySelectorAll("div")].filter(({ textContent }) => textContent === "${name}").at(-1))`);
        for (const [width, isLongCutOff] of [[300, false], [120, true]]) {
            await show(widget("tabs", { x: 50, y: 60, width, height: 200, tabs: [short, long, "B", "C"].map(name => tab(name, "")).join("") }));
            assert.deepEqual([await isCutOff(long), await isCutOff("B")], [isLongCutOff, false]);
        }
        // the names are complete as long as they fit without the lines in front of them
        const names = [short, long, "B", "C"], showNames = width => show(widget("tabs", { x: 50, y: 60, width, height: 200, tabs: names.map(name => tab(name, "")).join("") }));
        await showNames(600);
        const widths = await display.run(`${JSON.stringify(names)}.map(name => [...document.querySelectorAll("div")].filter(({ textContent }) => textContent === name).at(-1).getBoundingClientRect().width)`);
        await showNames(Math.ceil(widths.reduce((sum, width) => sum + width, 0)) + 2);
        assert.deepEqual(await Promise.all(names.map(isCutOff)), names.map(() => false));

        // ---------------- LEDs ----------------
        const colors = { off_color: color(...gray), on_color: color(...green) };
        const bits = { pv_name: "BITS", numBits: 4, square: true, ...colors, labels: "<text>a</text><text>b</text><text>c</text><text>d</text>" };
        await show(widget("led", { x: 20, y: 20, width: 40, height: 40, square: true, pv_name: "LED", ...colors })
            // 100 x 40 pixels for each bit
            + widget("byte_monitor", { x: 100, y: 20, width: 400, height: 40, ...bits })
            + widget("byte_monitor", { x: 100, y: 100, width: 40, height: 160, horizontal: false, ...bits })
            + box(100, 60, 400, 20, ...red));
        const assertBits = async (led, isOn) => {
            await display.settle();
            const picture = await display.picture();
            assertColor(picture, 26, 26, led, "the LED");
            isOn.forEach((on, index) => {
                assertColor(picture, 100 + index * 100 + 8, 26, on ? green : gray, `bit ${index} from the left`);
                assertColor(picture, 106, 100 + index * 40 + 6, on ? green : gray, `bit ${index} from the top`);
            });
            // nothing is drawn over the widget below
            assert.equal(picture.find({ x: 101, y: 63, width: 398, height: 16 }, (...rgb) => !isColor(...red)(...rgb)).length, 0);
        };
        await assertBits(gray, [false, true, false, true]);
        display.ioc.set("ca://LED", { value: 7 });
        display.ioc.set("ca://BITS", { value: 0b1000 });
        await assertBits(green, [true, false, false, false]);
        display.ioc.disconnect("ca://LED");
        // Phoebus DISCONNECTED (200, 0, 200, 200) over a white canvas.
        await assertBits([212, 55, 212], [true, false, false, false]);
        display.ioc.reconnect("ca://LED", { type: "LONG", value: 0 });
        await assertBits(gray, [true, false, false, false]);

        // ---------------- displays inside of the display ----------------
        save("part.bob", `<width>100</width><height>50</height>${box(0, 0, 100, 50, ...gray) + box(10, 5, 20, 10, ...red) + box(10, 30, 20, 10, ...blue)}`);
        const instances = '<instance><macros><N>1</N></macros></instance>'.repeat(3);
        save("outer.bob", `<width>300</width><height>180</height>${widget("embedded", { x: 10, y: 10, width: 100, height: 50, file: "part.bob" })
            + widget("template", { x: 120, y: 10, file: "part.bob", gap: 6, instances })}`);
        await show(widget("template", { x: 20, y: 30, file: "part.bob", gap: 10, instances, horizontal: true, wrap_count: 2 })
            + widget("embedded", { x: 300, y: 30, width: 200, height: 200, file: "part.bob", resize: 1 })
            + widget("embedded", { x: 550, y: 30, width: 200, height: 200, file: "part.opi", resize: 2 })
            // twice as large, with all displays inside
            + widget("embedded", { x: 20, y: 200, width: 600, height: 360, file: "outer.bob", resize: 1 }));
        const partsAt = (picture, places) => places.every(([left, top, scale]) =>
            `${findPlace(picture, [left, top, 100 * scale, 20 * scale], red)}` === `${[left + 10 * scale, top + 5 * scale, left + 30 * scale, top + 15 * scale]}`
            && `${findPlace(picture, [left, top + 25 * scale, 100 * scale, 20 * scale], blue)}` === `${[left + 10 * scale, top + 30 * scale, left + 30 * scale, top + 40 * scale]}`);
        const places = [[20, 30, 1], [130, 30, 1], [20, 90, 1], [300, 30, 2], [550, 30, 1],
            [40, 220, 2], [260, 220, 2], [260, 332, 2], [260, 444, 2]];
        await display.until("the embedded displays", async () => partsAt(await display.picture(), places));
        assert.equal(findPlace(await display.picture(), [130, 90, 100, 50], red), undefined, "there are only three instances");

        // ---------------- templates on tabs, at the same place ----------------
        const text = name => widget("label", { x: 0, y: 0, width: 60, height: 20, text: `$(N)${name}` });
        save("line.bob", `<width>100</width><height>20</height>${text("line")}`);
        save("block.bob", `<width>100</width><height>50</height>${text("upper") + widget("label", { x: 0, y: 25, width: 60, height: 20, text: "$(N)lower" })}`);
        const rows = (...names) => names.map(name => `<instance><macros><N>${name}</N></macros></instance>`).join("");
        const template = (file, x, names) => widget("template", { x, y: 5, file, instances: rows(...names) });
        await show(widget("tabs", { x: 50, y: 60, width: 400, height: 300, tabs: tab("Lines", template("line.bob", 10, ["a", "b", "c"]))
            + tab("Blocks", template("block.bob", 10, ["d", "e"])) + tab("Both", template("line.bob", 10, ["f"]) + template("block.bob", 150, ["g"])) }));
        const contents = {
            Lines: "aline bline cline", Blocks: "dlower dupper elower eupper", Both: "fline glower gupper",
        };
        const isShown = async name => (await display.text()).split(/\s+/).filter(word => /line$|lower$|upper$/.test(word)).sort().join(" ") === contents[name];
        const assertTabs = async () => {
            for (const name of Object.keys(contents)) {
                await clickTab(name);
                await display.until(`the templates on the tab ${name}`, () => isShown(name));
            }
        };
        await assertTabs();
        // another tab is selected while the display is edited
        await display.edit();
        await clickTab("Blocks");
        await display.operate();
        await assertTabs();

        assert.deepEqual(display.problems, []);
    } finally {
        display.close();
        removeFolder(folder);
    }
});
