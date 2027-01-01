// The widgets that show texts, lights, shapes and pictures, with rules and alarms, read back from the picture of the page:
// a rule does the same as the setting with its name, but only while its condition is true, every severity has its color
// and its outline, and of an invisible widget nothing is left.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

const svg = (color, otherColor) => "data:image/svg+xml;base64," + Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="40" height="40" fill="${color}"/><rect x="40" width="40" height="40" fill="${otherColor}"/></svg>`).toString("base64");
const [magenta, darkGreen] = ["rgba(255,0,200,1)", "rgba(0,120,0,0.5)"];

// name of the rule: [style or text, name of the setting, its value, what else the widget needs to show it]
const common = {
    X: ["style", "left", 7], Y: ["style", "top", 7], Width: ["style", "width", 50], Height: ["style", "height", 30], Angle: ["style", "transform", "rotate(90deg)"],
    "Background Color": ["style", "backgroundColor", darkGreen], "Alarm Border": ["text", "alarmBorder", false], "Invisible in Operation": ["text", "invisibleInOperation", true],
};
const border = { "Border Width": ["style", "borderWidth", 4], "Border Color": ["style", "borderColor", magenta, { style: { borderWidth: 3 } }] };
const font = { "Text Color": ["style", "color", magenta], "Font Size": ["style", "fontSize", 24] };
const wrap = { "Wrap Word": ["text", "wrapWord", true] };
const align = { "Horizontal Align": ["text", "horizontalAlign", "flex-end"], "Vertical Align": ["text", "verticalAlign", "flex-end"] };
const line = { "Line Width": ["text", "lineWidth", 7], "Line Color": ["text", "lineColor", darkGreen] };
const shape = fill => ({ ...line, "Line Style": ["text", "lineStyle", "dash-dot"], Fill: ["text", "fill", fill], "Fill Color": ["text", "fillColor", magenta, { text: { fill: true } }] });
const arrows = {
    "Show Arrow Head": ["text", "showArrowHead", true], "Show Arrow Tail": ["text", "showArrowTail", true],
    "Arrow Length": ["text", "arrowLength", 3, { text: { showArrowHead: true } }], "Arrow Width": ["text", "arrowWidth", 9, { text: { showArrowTail: true } }],
};
const withoutPv = { pvs: ["GONE"] };
const light = { ...line, "Fallback Color": ["text", "fallbackColor", magenta, withoutPv], Shape: ["text", "shape", "square"] };
const items = { "Item 0 Color": ["itemColors", 0, magenta, { pvs: ["ZERO"] }], "Item 1 Color": ["itemColors", 1, magenta] };
const image = { "Picture Opacity": ["text", "opacity", 0.4], "Pic Stretch to Fit": ["text", "stretchToFit", true] };
const showUnit = { "Show Unit": ["text", "showUnit", false] };
const { "Background Color": background, ...withoutBackground } = common;

const longText = "one long text";
const types = {
    TextUpdate: [{ pvs: ["ONE"] }, { ...common, ...border, ...font, "Wrap Word": ["text", "wrapWord", true, { pvs: ["TEXT"] }], ...align, ...showUnit }],
    TextEntry: [{ pvs: ["ONE"] }, { ...common, ...border, ...font, "Horizontal Align": align["Horizontal Align"], ...showUnit }],
    Label: [{ text: { text: longText, alarmBorder: true }, style: { backgroundColor: "rgba(255,255,0,1)" } }, { ...common, ...border, ...font, ...wrap, ...align, Text: ["text", "text", "Hi"] }],
    LED: [{ text: { useChannelItems: false }, itemNames: ["off", longText] }, {
        ...common, ...border, ...font, ...wrap, ...light, ...items, Bit: ["text", "bit", 1], "Use Channel Items": ["text", "useChannelItems", true, { pvs: ["STATE"] }],
    }],
    LEDMultiState: [{ itemNames: ["off", longText] }, { ...common, ...border, ...font, ...wrap, ...light, ...items, "Fallback Text": ["text", "fallbackText", "none", withoutPv] }],
    // its rule for the background colors the bits, see drawn-widgets.test.cjs
    ByteMonitor: [{ bitNames: ["zero", "one", "a b"], text: { bitLength: 3 } }, {
        ...withoutBackground, ...border, ...font, ...light, ...items, Direction: ["text", "direction", "vertical"], "Bit Start": ["text", "bitStart", 1],
        "Bit Length": ["text", "bitLength", 2], Sequence: ["text", "sequence", "reverse"],
    }],
    Symbol: [{ itemNames: [svg("red", "blue"), svg("green", "yellow")], itemValues: [0, 1] }, { ...common, ...border, ...image, "Default File Name": ["text", "fileName", svg("black", "gray"), withoutPv] }],
    TextSymbol: [{ itemNames: ["zero", longText], itemValues: [0, 1] }, { ...common, ...border, ...font, ...wrap, ...align, ...items }],
    // the other rules of these controls have tests of their own
    BooleanButton: [{}, items], CheckBox: [{}, items], SlideButton: [{}, items], RadioButton: [{}, items],
    Rectangle: [{ text: { fillColor: "rgba(0,0,255,0.3)", alarmBorder: true } }, {
        ...common, ...shape(false), "Corner Width": ["text", "cornerWidth", 15, { text: { cornerHeight: 10 } }], "Corner Height": ["text", "cornerHeight", 15, { text: { cornerWidth: 10 } }],
    }],
    Arc: [{}, { ...common, ...border, ...shape(false), ...arrows, "Angle Start": ["text", "angleStart", 90], "Angle Range": ["text", "angleRange", 270], "Show Radius": ["text", "showRadius", "secant"] }],
    // a line is as large as its points, so a display file cannot have another size
    Polyline: [{ pointsX: [0, 40, 80], pointsY: [0, 50, 10], text: { alarmBorder: true } }, {
        X: common.X, Y: common.Y, Angle: common.Angle, "Alarm Border": common["Alarm Border"], "Invisible in Operation": common["Invisible in Operation"],
        ...border, ...shape(true), ...arrows, Smootherize: ["text", "smootherize", true], Closed: ["text", "closed", true],
    }],
    Media: [{ text: { fileName: svg("red", "blue") } }, { ...common, ...border, ...image, "Default File Name": ["text", "fileName", svg("black", "gray")] }],
};

const merge = (fields, more = {}) => ({ ...fields, ...more, style: { ...fields.style, ...more.style }, text: { ...fields.text, ...more.text } });
const canvas = { width: 1140, height: 850 };
const [cellWidth, cellHeight, margin] = [188, 100, 12];
let display;

/** The part of a picture that belongs to one widget */
function crop(picture, x, y) {
    const { scale, data, width } = picture;
    const [left, top] = [(x - margin) * scale, (y - margin) * scale], rows = [];
    for (let row = top; row < top + (cellHeight - 14) * scale; row++) rows.push(data.subarray((row * width + left) * 4, (row * width + left + 150 * scale) * 4));
    return Buffer.concat(rows);
}

/** The number of pixels that are different, apart from the smoothing of edges */
function countChanges(picture, position, otherPicture, otherPosition, limit = 24) {
    const [a, b] = [crop(picture, ...position), crop(otherPicture, ...otherPosition)];
    let count = 0;
    for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].some(part => Math.abs(a[i + part] - b[i + part]) > limit)) count++;
    return count;
}

/** Without a graphics card the edge of a circle is smoothed differently at another place: about 60 pixels, each by up to 52. */
const isSame = (...places) => countChanges(...places) <= 80 && countChanges(...places, 64) <= 8;

const withItemColor = (type, index, color) => widget(type, "").itemColors.map((itemColor, i) => (i === index ? color : itemColor));

async function testRules() {
    for (const [type, [fields, rules]] of Object.entries(types)) {
        const cells = Object.entries(rules).map(([name, [group, setting, value, more]], i) => {
            const y = 15 + Math.floor(i / 3) * cellHeight, left = 15 + (i % 3) * 2 * cellWidth, right = left + cellWidth;
            const base = merge({ pvs: ["ONE"], ...fields }, more);
            const create = (key, x, fields) => widget(type, `${type}_${key}_${i}`, { place: [x, y, 80, 50], ...fields });
            // the rule has the position on the page
            const valueAt = x => setting === "left" ? x + value : setting === "top" ? y + value : value;
            const rule = { id: "1", boolExpression: "[SWITCH] == 1", propertyName: name, propertyValue: `${valueAt(left)}` };
            return {
                name, left: [left, y], right: [right, y], withRule: create("rule", left, { ...base, rules: [rule] }), without: create("other", right, base),
                withSetting: create("other", right, group === "itemColors" ? { ...base, itemColors: withItemColor(type, setting, value) } : merge(base, { [group]: { [setting]: valueAt(right) } })),
            };
        });
        display.ioc.set("ca://SWITCH", { value: 0 });
        await display.load(cells.flatMap(cell => [cell.withRule, cell.without]), { canvas });
        const off = await display.picture();
        display.ioc.set("ca://SWITCH", { value: 1 });
        await display.settle();
        const on = await display.picture();
        display.ioc.set("ca://SWITCH", { value: 0 });
        await display.settle();
        const offAgain = await display.picture();
        await display.load(cells.flatMap(cell => [cell.withRule, cell.withSetting]), { canvas });
        const setting = await display.picture();
        for (const { name, left, right } of cells) {
            const what = `${type}, ${name}`;
            assert.ok(isSame(off, left, off, right), `${what}: the rule is not active`);
            assert.ok(countChanges(on, left, off, left) > 20, `${what}: the rule changes something`);
            assert.ok(isSame(on, left, setting, right), `${what}: the rule does the same as the setting, ${countChanges(on, left, setting, right)}`);
            assert.ok(countChanges(offAgain, left, off, left) <= 8, `${what}: the rule is not active any more`);
        }
    }
}

const severities = ["NO_ALARM", "MINOR", "MAJOR", "INVALID", "disconnected"];
// what the widget shows in the color of the alarm, with a position in this part
const alarmParts = {
    TextUpdate: { alarmText: undefined, alarmBackground: [70, 45] }, TextEntry: { alarmText: undefined, alarmBackground: [70, 45] },
    Label: { alarmText: undefined, alarmBackground: [70, 45] }, TextSymbol: { alarmBackground: [70, 45] },
    Rectangle: { alarmShape: [2, 25], alarmFill: [40, 25] }, Arc: { alarmShape: [40, 2], alarmFill: [55, 15], alarmBackground: [40, 45] },
    Polyline: { alarmShape: [30, 1], alarmFill: [60, 20], alarmBackground: [10, 40] }, Symbol: { alarmBackground: [40, 2] }, Media: { alarmBackground: [40, 2] },
    Table: { alarmText: undefined, alarmBackground: [70, 45] }, SlideButton: { alarmText: undefined, alarmBackground: [70, 45] }, LED: {}, LEDMultiState: {}, ByteMonitor: {},
};
const alarmFields = {
    Label: { text: { text: "HHH" } }, TextSymbol: { itemColors: ["rgba(0,0,0,0)", "rgba(0,0,0,0)"] }, Polyline: { pointsX: [0, 80, 80], pointsY: [0, 0, 50], text: { fill: true } },
    Symbol: types.Symbol[0], Media: types.Media[0],
};

async function testAlarms() {
    // the colors of the texts and fillings, and those of the outline
    const [colors, outlines] = [["rgb(255,128,0)", "rgb(255,0,0)", "rgb(255,0,255)", "rgb(200,0,200)"], ["rgb(255,0,0)", "rgb(255,0,0)", "rgb(255,0,255)", "rgb(200,0,200)"]];
    const shown = [undefined, ...await display.shownColors(colors)], shownOutlines = [undefined, ...await display.shownColors(outlines)];
    const isLike = (color, other) => color.every((value, part) => Math.abs(value - other[part]) <= 4);
    for (const alarmLevel of ["MINOR", "MAJOR", "INVALID"]) {
        for (const isOn of [true, false]) {
            const entries = Object.entries(alarmParts);
            const place = (row, column) => [20 + 110 * column + 570 * (row % 2), 20 + 75 * Math.floor(row / 2), 80, 50];
            await display.load(entries.flatMap(([type, parts], row) => severities.map((_, column) => {
                const fields = merge({ pvs: [column === 4 ? "GONE" : `ALARM${column}`], ...alarmFields[type] }, { text: { ...Object.fromEntries(Object.keys(parts).map(part => [part, isOn])), alarmBorder: isOn } });
                if ("alarmLevel" in widget(type, "").text) fields.text.alarmLevel = alarmLevel;
                return widget(type, `${type}_${column}`, { place: place(row, column), ...fields });
            })), { canvas });
            const picture = await display.picture();
            entries.forEach(([type, parts], row) => severities.forEach((severity, column) => {
                const [x, y] = place(row, column), what = `${type}, ${severity}, from ${alarmLevel}, ${isOn ? "on" : "off"}`;
                // these widgets have no setting for the level
                const level = parts.alarmBackground || parts.alarmFill ? severities.indexOf(alarmLevel) : 1;
                const isAlarm = isOn && column >= level;
                for (const [part, position] of Object.entries(parts)) {
                    if (position !== undefined) {
                        const color = picture.color(x + position[0], y + position[1]);
                        assert.equal(isAlarm && isLike(color, shown[column]), isAlarm, `${what}: ${part} is ${color}`);
                        if (!isAlarm && column > 0) assert.ok(!isLike(color, shown[column]), `${what}: ${part}`);
                    }
                }
                // a disconnected PV has always its outline
                const hasOutline = isAlarm || column === 4;
                const outline = color => picture.find({ x: x - 3, y: y - 3, width: 3, height: 56 }, (...found) => isLike(found, color)).length;
                assert.equal(hasOutline ? outline(shownOutlines[column]) > 20 : shownOutlines.slice(1).every(color => outline(color) === 0), true, `${what}: the outline`);
            }));
        }
    }
    // the text has the color of the alarm on another background
    const textTypes = ["TextUpdate", "TextEntry", "Label", "TextSymbol", "Table", "SlideButton"];
    await display.load(textTypes.flatMap((type, row) => severities.map((_, column) => widget(type, `${type}_${column}`, merge(
        { place: [20 + 110 * column, 20 + 75 * row, 80, 50], pvs: [column === 4 ? "GONE" : `ALARM${column}`], ...alarmFields[type], itemNames: ["", "HHH"] },
        { style: { fontSize: 24 }, text: { alarmText: true, alarmBorder: false, fallbackText: "HHH" } })))), { canvas });
    const picture = await display.picture();
    for (let row = 0; row < textTypes.length; row++) {
        for (let column = 1; column < 5; column++) {
            const text = picture.find({ x: 22 + 110 * column, y: 22 + 75 * row, width: 76, height: 46 }, (...found) => isLike(found, shown[column]));
            assert.ok(text.length > 30, `the text of row ${row}, ${severities[column]}`);
        }
    }
}

async function testInvisible() {
    const entries = [...Object.entries(types), ["Table", [{}]]];
    for (const pvs of [["ALARM2"], ["GONE"]]) {
        await display.load(entries.map(([type, [fields]], i) => widget(type, `${type}_1`, merge(
            { place: [20 + 150 * (i % 5), 20 + 100 * Math.floor(i / 5), 80, 50], ...fields, pvs },
            { text: { invisibleInOperation: true, alarmBorder: true }, style: { borderWidth: 3 } }))), { canvas });
        const picture = await display.picture();
        const drawn = picture.find({ x: 0, y: 0, ...canvas }, (...color) => color.some(value => value < 250));
        assert.deepEqual(drawn.slice(0, 3), [], `${pvs}`);
    }
}

runWithElectron("Rules and alarms", async () => {
    const alarms = Object.fromEntries([0, 1, 2, 3].map(severity => [`ca://ALARM${severity}`, { value: 1, severity }]));
    display = await HiddenDisplay.open({
        "ca://SWITCH": { value: 0 }, "ca://ZERO": { value: 0 }, "ca://ONE": { value: 1, units: "mA", severity: 1 }, "ca://TEXT": { type: "STRING", value: longText, severity: 1 },
        "ca://STATE": { type: "ENUM", labels: ["Closed", "Open"], value: 1, severity: 1 }, ...alarms,
    }, canvas);
    try {
        for (const test of [testRules, testAlarms, testInvisible]) await test();
        assert.deepEqual(display.problems, []);
    } finally {
        display.close();
    }
});
