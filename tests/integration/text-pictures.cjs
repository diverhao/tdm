// Texts, tables and pictures as the page draws them: TextUpdate, TextEntry, Label, TextSymbol, LED, Table, Symbol and Media.
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { nativeImage } = require("electron");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");

const [left, center, right] = ["flex-start", "center", "flex-end"];
const [width, height] = [120, 80];

let display, picture;
/** The number of a black text or a black part of a picture is below this */
const isDark = (red, green, blue) => red + green + blue < 200;

async function draw(widgets, options) {
    await display.load(widgets.map(([type, fields], index) => widget(type, `${type}_${index}`, fields)), { canvas: { width: 800, height: 600 }, ...options });
    picture = await display.picture();
}

/** The dark pixels in an area, relative to its upper left corner: the first and the last one in each direction, and their number */
function inkIn([x, y, w = width, h = height]) {
    const found = picture.find({ x, y, width: w, height: h }, isDark);
    const range = (axis, start) => found.reduce(([a, b], point) => [Math.min(a, point[axis] - start), Math.max(b, point[axis] - start)], [Infinity, -Infinity]);
    const [[x1, x2], [y1, y2]] = [range(0, x), range(1, y)];
    return { x1, x2, y1, y2, count: found.length };
}

/** The lines of the text in an area: the ink of each */
function linesIn([x, y, w = width, h = height], gap = 3) {
    const rows = [...new Set(picture.find({ x, y, width: w, height: h }, isDark).map(point => point[1]))].sort((a, b) => a - b);
    const starts = rows.filter((row, i) => i === 0 || row - rows[i - 1] > gap);
    return starts.map((start, i) => {
        const end = i + 1 < starts.length ? starts[i + 1] : y + h;
        return inkIn([x, start - 0.5, w, end - start]);
    });
}

const about = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} is not ${expected}`);

/** Widgets of all types that show a text, the PV has it too */
const textTypes = (text, fields) => [
    ["TextUpdate", { pvs: ["TEXT"], ...fields, text: { format: "string", ...fields.text } }],
    ["TextEntry", { pvs: ["TEXT"], ...fields, text: { format: "string", ...fields.text } }],
    ["Label", { ...fields, text: { text, ...fields.text } }],
    ["TextSymbol", { pvs: ["ONE"], itemNames: ["", text], itemValues: [0, 1], ...fields }],
];
const place = (column, row) => [20 + 150 * column, 20 + 110 * row, width, height];

function setText(text) {
    display.ioc.set("ca://TEXT", { value: [...Buffer.from(text), ...Array(80 - text.length).fill(0)] });
}

async function testAlignment() {
    const text = "HHH";
    setText(text);
    for (const verticalAlign of [left, center, right]) {
        const alignments = [left, center, right];
        await draw(alignments.flatMap((horizontalAlign, row) => textTypes(text, { text: { horizontalAlign, verticalAlign } })
            .map(([type, fields], column) => [type, { ...fields, place: place(column, row) }])));
        alignments.forEach((horizontalAlign, row) => textTypes(text, {}).forEach(([type], column) => {
            const { x1, x2, y1, y2 } = inkIn(place(column, row)), what = `${type}, ${horizontalAlign}, ${verticalAlign}`;
            const [before, after] = [x1, width - x2];
            if (horizontalAlign === left) about(before, 0, 3, what);
            else if (horizontalAlign === center) about(before, after, 1.5, what);
            else about(after, 0, 3, what);
            // the input box of a Text Entry has always the height of the widget
            const [above, below] = [y1, height - y2];
            if (type === "TextEntry" || verticalAlign === center) about(above, below, 2.5, what);
            else about(verticalAlign === left ? above : below, 0, 6, what);
        }));
    }
}

async function testSeveralLines() {
    const text = "HHHHHH H HHH";
    setText(text);
    for (const [horizontalAlign, isRight] of [[left, false], [center, false], [right, true]]) {
        await draw(textTypes(text, { style: { fontSize: 26 }, text: { horizontalAlign, wrapWord: true } })
            .map(([type, fields], column) => [type, { ...fields, place: place(column, 0) }]));
        for (const [column, type] of [[0, "TextUpdate"], [2, "Label"], [3, "TextSymbol"]]) {
            const lines = linesIn(place(column, 0)), what = `${type}, ${horizontalAlign}`;
            assert.equal(lines.length, 2, `${what}: the text is wrapped`);
            for (const { x1, x2 } of lines) {
                if (horizontalAlign === center) about(x1, width - x2, 2, what);
                else about(isRight ? width - x2 : x1, 0, 4, what);
            }
            // both lines would be at the same place on both sides otherwise
            assert.ok(Math.abs((lines[0].x2 - lines[0].x1) - (lines[1].x2 - lines[1].x1)) > 10, what);
        }
    }

    // line breaks in the text
    await draw([
        ["Label", { place: place(0, 0), text: { text: "HHHH\\nH\\nHH", horizontalAlign: center } }],
        ["TextUpdate", { place: place(1, 0), pvs: ["LINES"], text: { horizontalAlign: center } }],
    ]);
    for (const column of [0, 1]) {
        const lines = linesIn(place(column, 0));
        assert.equal(lines.length, 3, `column ${column}`);
        const widths = lines.map(({ x1, x2 }) => x2 - x1);
        assert.ok(widths[0] > widths[2] && widths[2] > widths[1], `${widths}`);
        lines.forEach(({ x1, x2 }) => about(x1, width - x2, 1.5, `column ${column}`));
    }
}

/** The first digits of a number tell the most, so they are visible for every alignment. */
async function testLongNumbers() {
    const fields = horizontalAlign => ({ pvs: ["LONG"], style: { fontSize: 20 }, text: { horizontalAlign } });
    await draw([left, center, right].map((align, column) => ["TextUpdate", { place: place(column, 0), ...fields(align) }]));
    const [expected, ...others] = [0, 1, 2].map(column => inkIn(place(column, 0)));
    about(expected.x2, width, 3, "the number does not fit");
    for (const other of others) assert.deepEqual(other, expected);
    assert.equal(inkIn([20 + 2 * 150 - 30, 20, 30, height]).count, 0, "nothing beside the widget");
}

/** Without a value the name of the PV is shown. The names of a display have the same beginning, so on the right side their ends are visible. */
async function testLongNames() {
    const names = ["Ring_Mag:PS_QH10a13:I", "Ring_Mag:PS_QH10a13:B_Set"];
    const show = horizontalAlign => draw(names.map((name, column) => ["TextUpdate", { place: place(column, 0), pvs: [name], style: { fontSize: 20 }, text: { horizontalAlign } }]));
    const isSame = () => JSON.stringify(inkIn(place(0, 0))) === JSON.stringify(inkIn(place(1, 0)));
    for (const [align, expected] of [[left, true], [right, false]]) {
        await show(align);
        assert.equal(isSame(), expected, `${align}, not connected`);
        await display.edit();
        picture = await display.picture();
        assert.equal(isSame(), expected, `${align}, while the display is edited`);
        await display.operate();
    }
}

/** The first lines of a long text and the first elements of an array are visible for every alignment, too. */
async function testLongTexts() {
    const alignments = [left, center, right];
    const show = (fields, height) => draw(alignments.map((verticalAlign, column) =>
        ["TextUpdate", { ...fields, place: [20 + 150 * column, 20, width, height], text: { verticalAlign, wrapWord: true, showUnit: false } }]));
    const read = height => alignments.map((_, column) => inkIn([20 + 150 * column, 20, width, height]));
    await show({ pvs: ["ARRAY"] }, 40);
    const [expected, ...others] = read(40);
    assert.ok(linesIn([20, 20, width, 40], 1).length >= 2);
    for (const other of others) assert.deepEqual(other, expected);

    // a single line in a widget that is too low for it stays in the middle, so that the digits can be read
    await show({ pvs: ["ONE"], style: { fontSize: 24 } }, 14);
    const [atTop, inMiddle] = read(14);
    about(atTop.y1 - inMiddle.y1, 5, 3, "the digits start above the widget");
    about(inMiddle.y2, 14, 1, "and end below it");
}

/** A long text of a Choice Button stays inside of its own item, whatever the direction and the look. */
async function testChoiceButtons() {
    const [left, top] = [200, 200];
    for (const appearance of ["contemporary", "traditional"]) {
        for (const [direction, text, wrapWord] of [["horizontal", "H".repeat(40), false], ["vertical", "H".repeat(40), false], ["horizontal", "H\n".repeat(12), false], ["vertical", "HHHHHH ".repeat(12), true]]) {
            for (const index of [0, 1]) {
                const itemNames = ["", ""].with(index, text);
                await draw([["ChoiceButton", { place: [left, top, width, height], pvs: ["ONE"], itemNames, text: { direction, appearance, wrapWord, useChannelItems: false } }]]);
                const { x1, x2, y1, y2, count } = inkIn([0, 0, 800, 600]);
                const isRow = direction === "horizontal";
                const [w, h] = isRow ? [width / 2, height] : [width, height / 2];
                const [x, y] = [left + (isRow ? index * w : 0), top + (isRow ? 0 : index * h)];
                const message = `${appearance}, ${direction}, item ${index}, ${JSON.stringify(text)}: ${[x1, x2, y1, y2]} is not in ${[x, x + w, y, y + h]}`;
                assert.ok(count > 20, message);
                assert.ok(x1 >= x && x2 <= x + w && y1 >= y && y2 <= y + h, message);
            }
        }
    }
}

const statusTexts = { READY: "READY", WRAPPED: "DEVICE NOT READY", BROKEN: "NOT\nREADY", FIRST_WRAPPED: "DEVICE NOT", FIRST_BROKEN: "NOT" };

/** A widget with the height of one line shows the first line of its text for every alignment: the last one alone can mean the opposite. */
async function testLowWidgets() {
    const names = Object.keys(statusTexts);
    const rows = [left, center, right].flatMap(verticalAlign => [12, 16, 18, 22].map(height => ({ verticalAlign, height })));
    const place = (column, row) => [20 + 150 * column, 20 + 40 * row, 125, rows[row].height];
    await draw(rows.flatMap(({ verticalAlign }, row) => names.map((name, column) => ["TextUpdate", {
        place: place(column, row), pvs: [name], style: { fontSize: 16 }, text: { verticalAlign, wrapWord: name === "WRAPPED" },
    }])));
    rows.forEach(({ verticalAlign, height }, row) => {
        // without the upper end of a second line
        const [ready, wrapped, broken, firstWrapped, firstBroken] = names.map((_, column) => inkIn([...place(column, row).slice(0, 3), Math.min(height, 16)]).x2);
        assert.ok(firstBroken < ready && ready < firstWrapped);
        assert.deepEqual([wrapped, broken], [firstWrapped, firstBroken], `${verticalAlign}, ${height} px`);
    });
}

async function testFonts() {
    // narrow letters, unless all of them have the same width
    const text = "Filling";
    setText(text);
    const styles = [{ fontSize: 14 }, { fontSize: 28 }, { fontSize: 14, fontWeight: "bold" }, { fontSize: 14, fontStyle: "italic" }, { fontSize: 14, fontFamily: "monospace" }, { fontSize: 14, color: "rgba(255,255,255,1)" }];
    await draw(styles.flatMap((style, row) => textTypes(text, { style, text: { verticalAlign: center } })
        .map(([type, fields], column) => [type, { ...fields, place: [20 + 150 * column, 10 + 90 * row, width, height] }])));
    textTypes(text, {}).forEach(([type], column) => {
        const [normal, large, bold, italic, monospace, white] = styles.map((_, row) => inkIn([20 + 150 * column, 10 + 90 * row, width, height]));
        about((large.x2 - large.x1) / (normal.x2 - normal.x1), 2, 0.2, `${type}, the size`);
        assert.ok(bold.count > 1.2 * normal.count, `${type}, bold`);
        assert.ok(italic.count > 0 && italic.x2 !== normal.x2, `${type}, italic`);
        assert.ok(monospace.x2 - monospace.x1 > normal.x2 - normal.x1 + 5, `${type}, the font family`);
        assert.equal(white.count, 0, `${type}, the color`);
    });
}

/** The text of an enum PV belongs to its value. A light that shows one bit of a larger value has its own texts. */
async function testEnumTexts() {
    const states = { itemNames: ["bit is 0", "bit is 1"], itemColors: ["rgba(255,0,0,1)", "rgba(0,255,0,1)"], itemValues: [0, 1] };
    for (const [value, bit, expected] of [[0, 0, "Closed"], [1, 0, "Open"], [2, 0, "bit is 0"], [3, 0, "bit is 1"], [2, 1, "bit is 1"], [2, -1, "Fault"], [3, -1, "Moving"]]) {
        display.ioc.set("ca://STATE", { value });
        await draw([["LED", { place: place(0, 0), pvs: ["STATE"], ...states, text: { bit, useChannelItems: true } }]]);
        assert.equal((await display.text()).trim(), expected, `value ${value}, bit ${bit}`);
    }
}

/** The text of a Combo Box that is lower than its text is in the middle, it is not only the upper part of the letters. */
async function testLowComboBoxes() {
    const heights = [16, 18, 24];
    await draw(heights.map((height, column) => ["ComboBox", {
        place: [20 + 150 * column, 20, width, height], pvs: ["CAPITALS"], style: { fontSize: 14, borderWidth: 0 }, text: { useChannelItems: true },
    }]));
    heights.forEach((height, column) => {
        const { y1, y2 } = inkIn([30 + 150 * column, 20, 80, height]);
        assert.ok(y2 - y1 >= 8.5, `only ${y2 - y1} pixels of the letters are shown with a height of ${height}`);
        // the frame around it is complete
        for (const y of [20, 20 + height - 4]) {
            const frame = picture.find({ x: 30 + 150 * column, y, width: 10, height: 4 }, (red, green, blue) => Math.max(red, green, blue) < 140);
            assert.ok(frame.length >= 10, `no line at ${y - 20} with a height of ${height}`);
        }
    });
}

/** What belongs to the PV of a widget: not the values of the PVs in its rules, and no unit without a value. */
async function testShownPv() {
    display.ioc.set("ca://STATE", { value: 0 });
    const rules = [{ id: "1", boolExpression: "[ONE] == 5", propertyName: "Text Color", propertyValue: "rgba(255,0,0,1)" }];
    const states = { itemNames: ["zero", "one"], itemValues: [0, 1], itemColors: ["rgba(0,0,0,0)", "rgba(0,0,0,0)"], text: { fallbackText: "none", useChannelItems: true, bit: -1 } };
    for (const [type, fields, expected] of [
        ["TextUpdate", { pvs: ["CURRENT"], rules }, "20.50 mA"], ["TextUpdate", { rules }, ""], ["TextUpdate", { pvs: ["GONE"], rules }, "<GONE>"],
        ["TextUpdate", { pvs: ["[CURRENT] * 2"] }, "41.00 mA"], ["TextUpdate", { pvs: ["[CURRENT] + [GONE]"] }, "<CURRENT>"],
        // the severity of a PV is a number, whatever the PV is
        ["TextUpdate", { pvs: ["CURRENT.SEVR"] }, "1"], ["LED", { pvs: ["STATE.SEVR"], ...states }, "one"], ["LED", { pvs: ["STATE"], ...states }, "Closed"],
        ["LED", { rules, ...states }, "none"], ["LEDMultiState", { rules, ...states }, "none"], ["TextSymbol", { rules, ...states }, "none"], ["TextSymbol", { pvs: ["ONE"], rules, ...states }, "one"],
    ]) {
        await draw([[type, { place: place(0, 0), ...fields }]]);
        assert.equal((await display.text()).trim(), expected, `${type}, ${JSON.stringify(fields.pvs)}`);
    }
}

async function testTables() {
    const place = [20, 20, 240, 200];
    const table = more => ["Table", { place, pvs: ["pva://TABLE"], ...more }];
    for (const wrapWord of [false, true]) {
        await draw([table({ text: { wrapWord } })]);
        const cells = Object.fromEntries((await display.find("div")).filter(({ text, height }) => text && height < 30 && !text.includes("\n")).map(cell => [cell.text, cell]));
        // the header and three rows
        const rows = [["Name", "X", "Y"], ["B1", "1.5", "-1"], ["B2", "2.5", "-2"], ["B3", "3.5", "-3"]].map(row => row.map(text => cells[text]));
        rows.forEach((row, i) => row.forEach((cell, column) => {
            assert.equal(cell.y, 20 + 21 * i, `${cell.text} is in line ${i}`);
            assert.equal(cell.width, 50, cell.text);
            about(cell.x, 20 + 50 * column, 4, cell.text);
        }));
        assert.equal(linesIn([20, 41, 150, 100], 5).length, 3, "all rows are visible");
    }

    // a large font has higher lines
    await draw([table({ style: { fontSize: 30 } })]);
    const lines = linesIn([20, 20, 40, 180], 5);
    assert.equal(lines.length, 4);
    about(lines[1].y2 - lines[1].y1, 22, 3, "the height of a capital letter");

    // the mouse selects lines, changes the width of a column, and scrolls
    await draw([table({ place: [20, 20, 240, 60] })]);
    const backgrounds = async () => { picture = await display.picture(); return [0, 1, 2].map(line => picture.color(200, 30 + 21 * line)); };
    const [header, first] = await backgrounds();
    assert.notDeepEqual(header, first);
    await display.click(30, 50);
    const [, selected] = await backgrounds();
    assert.notDeepEqual(selected, first, "the clicked line is marked");
    // 3 px of the header, and the handle at the end of the first column
    await display.drag([[71.5, 30], [131.5, 30]]);
    const position = (await display.find("div")).find(({ text }) => text === "1.5").x;
    about(position, 20 + 50 + 60, 2, "the second column has moved");
    await display.wheel(100, 60, 40);
    await display.until("the table to scroll", async () => (await display.find("div")).find(({ text }) => text === "B3").y < 60);

    // the color of a line goes to the last column
    await draw([table({ pvs: ["pva://WIDE"] })]);
    const cell = async name => (await display.find("div")).find(({ text }) => text === name);
    await display.click(30, 50);
    await display.sendMouse("mouseWheel", 100, 50, { deltaX: 1000 });
    await display.until("the last column", async () => (await cell("C8")).x < 210);
    await display.settle();
    const [marked, header2] = await backgrounds();
    picture = await display.picture();
    assert.deepEqual([header2, marked], [selected, header], "the clicked line and the header are complete");

    // a column whose name does not fit can be made wider
    await draw([table({ pvs: ["pva://WIDE"] })]);
    const { x, width: before } = await cell("A long name");
    await display.drag([[x + before - 2, 30], [x + before + 58, 30]]);
    assert.equal((await cell("A long name")).width, before + 60);

    // of a large table only the rows around the view are on the page
    await draw([table({ pvs: ["pva://LARGE"] })]);
    assert.ok((await cell("n0")).y < 60);
    assert.ok((await display.find("div")).length < 1000);
    for (const [line, name] of [[5001, "n4999"], [2500, "n2505"]]) {
        await display.run(top => { [...document.querySelectorAll("#root div")].find(({ style }) => style.display === "grid").scrollTop = top; }, line * 21);
        await display.until("a row far below", async () => { const y = (await cell(name))?.y; return y > 20 && y < 220; });
    }

    // the log of a PV Monitor goes on while its tab is closed
    const items = ["One", "Two"].map((name, i) => ({ name, backgroundColor: "rgba(255,255,255,1)", widgetKeys: i === 0 ? ["PvMonitor_1"] : [] }));
    await draw([["Group", { place: [20, 20, 700, 400], items }], ["PvMonitor", { place: [30, 60, 600, 300], pvs: ["N"], style: { fontSize: 14 } }]]);
    const add = async (first, last) => { for (let value = first; value <= last; value++) display.ioc.set("ca://N", { value }); await display.settle(); };
    const isShown = async value => (await cell(`${value}`))?.y > 60;
    await add(1001, 1200);
    await display.until("the last line", () => isShown(1200));
    const openTab = async name => { const { x, y } = await cell(name); await display.click(x + 5, y + 5); };
    await openTab("Two");
    await add(1201, 1210);
    await openTab("One");
    await display.until("the last line after the tab was closed", () => isShown(1210));
}

const svg = (color, otherColor) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="40" height="40" fill="${color}"/><rect x="40" width="40" height="40" fill="${otherColor}"/></svg>`;
const pictureOf = (color, otherColor) => "data:image/svg+xml;base64," + Buffer.from(svg(color, otherColor)).toString("base64");

async function testPictures() {
    const [red, green, blue, white, faintRed, faintGreen] = await display.shownColors(["red", "lime", "blue", "white", "rgba(255,0,0,0.25)", "rgba(0,255,0,0.25)"]);
    const symbol = { pvs: ["N"], itemNames: [pictureOf("red", "blue"), pictureOf("lime", "blue")], itemValues: [3, 5], style: { backgroundColor: "rgba(0,0,0,0)" } };
    const fallback = { fileName: pictureOf("blue", "red"), alarmBorder: false };
    const isLike = (color, other, message) => assert.ok(color.every((value, i) => Math.abs(value - other[i]) <= 4), `${message}: ${color} is not ${other}`);
    /** The left and the right half, and the space above a picture that keeps its shape */
    const check = (column, expected, message) => {
        const [x, y] = place(column, 0);
        [[30, 40], [90, 40], [60, 5]].forEach(([dx, dy], i) => isLike(picture.color(x + dx, y + dy), expected[i], `${message}, ${dx}, ${dy}`));
    };
    for (const [value, color, faint] of [[3, red, faintRed], [5, green, faintGreen], [4, blue], [undefined, blue]]) {
        if (value !== undefined) display.ioc.set("ca://N", { value });
        const pvs = [value === undefined ? "GONE" : "N"];
        await draw([
            ["Symbol", { place: place(0, 0), ...symbol, pvs, text: fallback }], ["Symbol", { place: place(1, 0), ...symbol, pvs, text: { ...fallback, stretchToFit: true } }],
            ["Symbol", { place: place(2, 0), ...symbol, pvs, text: { ...fallback, opacity: 0.25 } }],
        ]);
        const other = color === blue ? red : blue;
        check(0, [color, other, white], `value ${value}`);
        const [x, y] = place(1, 0);
        isLike(picture.color(x + 30, y + 5), color, `value ${value}, stretched`);
        if (faint) isLike(picture.color(place(2, 0)[0] + 30, 60), faint, `value ${value}, opacity`);
    }

    const media = { fileName: pictureOf("red", "blue") };
    await draw([
        ["Media", { place: place(0, 0), text: media }], ["Media", { place: place(1, 0), text: { ...media, stretchToFit: true } }], ["Media", { place: place(2, 0), text: { ...media, opacity: 0.25 } }],
        ["Media", { place: place(3, 0), text: media, style: { transform: "rotate(180deg)" } }],
    ]);
    check(0, [red, blue, white], "Media");
    isLike(picture.color(place(1, 0)[0] + 30, 25), red, "Media, stretched");
    isLike(picture.color(place(2, 0)[0] + 30, 60), faintRed, "Media, opacity");
    check(3, [blue, red, white], "Media, turned");
}

/** A document with one page in one color */
function pdfOf(color) {
    const contents = `${color} rg 0 0 200 200 re f`;
    const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<<>>>>", `<</Length ${contents.length}>>stream\n${contents}\nendstream`];
    let text = "%PDF-1.4\n", table = "0000000000 65535 f \n";
    objects.forEach((object, i) => {
        table += `${String(text.length).padStart(10, "0")} 00000 n \n`;
        text += `${i + 1} 0 obj${object}endobj\n`;
    });
    return `${text}xref\n0 5\n${table}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${text.length}\n%%EOF`;
}

/** Pictures and documents next to the display file, and the stream of a camera */
async function testFiles() {
    const [red, green, blue] = await display.shownColors(["red", "lime", "blue"]);
    const folder = mkdtempSync(join(tmpdir(), "tdm-"));
    const image = nativeImage.createFromBitmap(Buffer.alloc(80 * 40 * 4, Buffer.from([0, 255, 0, 255])), { width: 80, height: 40 }).toJPEG(100);
    const camera = createServer((_, response) => {
        response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=next" });
        const part = Buffer.concat([Buffer.from(`--next\r\nContent-Type: image/jpeg\r\nContent-Length: ${image.length}\r\n\r\n`), image, Buffer.from("\r\n")]);
        // the browser draws a picture when the next one starts
        for (let i = 0; i < 3; i++) response.write(part);
    }).listen(0, "127.0.0.1");
    try {
        await once(camera, "listening");
        for (const name of ["valve.svg", "valve #1.svg"]) writeFileSync(join(folder, name), svg("red", "blue"));
        writeFileSync(join(folder, "manual #1.pdf"), pdfOf("0 0 1"));
        const files = ["valve.svg", "valve #1.svg", join(folder, "valve #1.svg"), "manual #1.pdf", `http://127.0.0.1:${camera.address().port}/camera.mjpeg`];
        await draw([
            ...files.map((fileName, column) => ["Media", { place: place(column, 0), text: { fileName } }]),
            ...files.slice(0, 3).map((fileName, column) => ["Symbol", { place: place(column, 1), pvs: ["ONE"], itemNames: [fileName], itemValues: [1] }]),
        ], { fileName: join(folder, "display.tdl") });
        const expected = [[0, 0, red], [1, 0, red], [2, 0, red], [3, 0, blue], [4, 0, green], [0, 1, red], [1, 1, red], [2, 1, red]];
        let missing;
        await display.until("the files", async () => {
            await display.settle(1);
            picture = await display.picture();
            missing = expected.filter(([column, row, color]) => {
                const [x, y] = place(column, row), shown = picture.color(x + 30, y + 40);
                return color.some((value, i) => Math.abs(value - shown[i]) > 12);
            });
            return missing.length === 0;
        }).catch(() => assert.deepEqual(missing.map(([column, row]) => `${files[column]}, row ${row}`), []));
    } finally {
        camera.closeAllConnections();
        camera.close();
        removeFolder(folder);
    }
}

runWithElectron("Texts and pictures", async () => {
    const table = {
        type: "TABLE", labels: ["Name", "X", "Y"], columnTypes: { name: "STRING_ARRAY", x: "DOUBLE_ARRAY", y: "DOUBLE_ARRAY" },
        value: { name: ["B1", "B2", "B3"], x: [1.5, 2.5, 3.5], y: [-1, -2, -3] },
    };
    const names = ["C0", "A long name", "C2", "C3", "C4", "C5", "C6", "C7", "C8"];
    const wideTable = {
        type: "TABLE", labels: names, columnTypes: Object.fromEntries(names.map((_, i) => [`c${i}`, "DOUBLE_ARRAY"])),
        value: Object.fromEntries(names.map((_, i) => [`c${i}`, [i, i]])),
    };
    const largeTable = {
        type: "TABLE", labels: ["Name", "X"], columnTypes: { name: "STRING_ARRAY", x: "DOUBLE_ARRAY" },
        value: { name: Array.from({ length: 5000 }, (_, i) => `n${i}`), x: Array.from({ length: 5000 }, (_, i) => i) },
    };
    display = await HiddenDisplay.open({
        "ca://TEXT": { type: "CHAR", count: 80, value: Array(80).fill(0) }, "ca://ARRAY": { count: 20, value: Array.from({ length: 20 }, (_, i) => i) }, "ca://ONE": { value: 1 }, "ca://LINES": { type: "STRING", value: "HHHH\nH\nHH" },
        "ca://LONG": { value: -123456789.25 }, "ca://STATE": { type: "ENUM", labels: ["Closed", "Open", "Fault", "Moving"], value: 0, severity: 1 },
        "ca://CAPITALS": { type: "ENUM", labels: ["HHH"], value: 0 }, "ca://CURRENT": { value: 20.5, units: "mA", severity: 1 },
        "ca://N": { type: "LONG", value: 3 }, "pva://TABLE": table, "pva://WIDE": wideTable, "pva://LARGE": largeTable,
        ...Object.fromEntries(Object.entries(statusTexts).map(([name, value]) => [`ca://${name}`, { type: "STRING", value }])),
    }, { width: 800, height: 600 });
    try {
        for (const test of [testAlignment, testSeveralLines, testLongNumbers, testLongNames, testLongTexts, testChoiceButtons, testLowWidgets, testFonts, testEnumTexts, testLowComboBoxes, testShownPv, testTables, testPictures, testFiles]) await test();
        assert.deepEqual(display.problems, []);
    } finally {
        display.close();
    }
});
