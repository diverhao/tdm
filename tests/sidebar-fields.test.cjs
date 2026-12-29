// The fields of the sidebar of each widget: what they show, which part of the display file they change, undo and saving.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl, definitions } = require("./support/renderer.cjs");
const { openDisplayPage, valueAt, preset } = require("./support/display-page.cjs");

/** The fields below one title of the sidebar, and the place of each value in the file. */
const group = (section, prefix, fields) => Object.fromEntries(Object.entries(fields).map(([label, path]) => [`${section}/${label}`, `${prefix}.${path}`]));

// ---------------- groups of fields that many widgets have ----------------

const position = group("Position", "style", { X: "left", Y: "top", Width: "width", Height: "height", Angle: "transform" });
const font = group("Font", "style", { Family: "fontFamily", Size: "fontSize", Style: "fontStyle", Weight: "fontWeight" });
const border = group("Border", "style", { Width: "borderWidth", Color: "borderColor" });
const background = { "Background/Color": "style.backgroundColor" };
const textColor = { "Text/Color": "style.color" }, fontColor = { "Font/Color": "style.color" };
const channel = { "Channel/Name": "channelNames.0" };
const alarm = (...names) => Object.fromEntries(names.map(name => [`Channel/Alarm ${name}`, `text.alarm${name[0].toUpperCase()}${name.slice(1)}`]));
const invisible = section => ({ [`${section}/Invisible in operation`]: "text.invisibleInOperation" });
const align = group("Text", "text", { "X align": "horizontalAlign", "Y align": "verticalAlign" });
const wrapWord = { "Text/Wrap word": "text.wrapWord" };
const unit = { "Channel/Show unit": "text.showUnit" };
const number = group("Channel", "text", { Scale: "scale", Format: "format" });
const line = group("Line", "text", { Width: "lineWidth", Color: "lineColor" });
const filling = group("Filling", "text", { Fill: "fill", Color: "fillColor" });
const arrow = section => group(section, "text", { "Show head": "showArrowHead", "Show tail": "showArrowTail", Length: "arrowLength", Width: "arrowWidth" });
const look = { "Background/Style": "text.appearance" };
const confirm = group("Change confirmation", "text", { "Confirm change": "confirmOnWrite", "Use password": "confirmOnWriteUsePassword", Password: "confirmOnWritePassword" });
const fallback = (section, ...labels) => group(section, "text", Object.fromEntries(labels.map(label => [label, label === "Text" ? "fallbackText" : "fallbackColor"])));
const states = { "# 0/Name": "itemNames.0", "# 0/Value": "itemValues.0", "# 1/Name": "itemNames.1", "# 1/Value": "itemValues.1", "# 1/Use channel items": "text.useChannelItems" };
const stateColors = { "# 0/Color": "itemColors.0", "# 1/Color": "itemColors.1" };
const ticks = group("Ticks", "text", {
    "Show labels": "showLabels", "Compact scale": "compactScale", "# intervals": "numTickIntervals", Min: "minPvValue", Max: "maxPvValue", "Use PV limits": "usePvLimits",
});
const picture = section => group(section, "text", { "Stretch to fit": "stretchToFit", Opacity: "opacity" });
const overflow = { "Border/Overflow visible": "text.overflowVisible" };
const frame = { ...position, ...border };
const withFont = { ...frame, ...font };
const { "Position/Angle": _, ...notTurned } = withFont;

// ------------------------- all fields of a widget -------------------------

const sidebars = {
    Label: {
        ...withFont, ...background, ...textColor, ...align, ...wrapWord, ...channel, ...alarm("text", "background", "border", "level"), ...invisible("Background"), "Text/Text": "text.text",
    },
    TextUpdate: { ...withFont, ...background, ...textColor, ...align, ...wrapWord, ...channel, ...unit, ...number, ...alarm("text", "background", "border", "level"), ...invisible("Background") },
    TextEntry: {
        ...withFont, ...background, ...textColor, "Text/X align": "text.horizontalAlign", ...channel, ...unit, ...number, ...look, ...confirm,
        ...alarm("text", "background", "border", "level"), ...invisible("Background"), "Background/Highlight color": "text.highlightBackgroundColor",
    },
    LED: {
        ...withFont, ...background, ...fontColor, ...channel, ...alarm("border"), ...line, ...states, ...stateColors, ...fallback("Fallback", "Fallback color", "Text"),
        ...invisible("Background"), "Channel/Bit": "text.bit", "Background/Shape": "text.shape",
    },
    LEDMultiState: {
        ...withFont, ...background, ...fontColor, ...channel, ...alarm("border"), ...line, ...states, ...stateColors, ...fallback("Fallback Color", "Fallback color", "Text"),
        ...invisible("Background"), "Background/Shape": "text.shape",
    },
    ByteMonitor: {
        ...withFont, ...background, ...fontColor, ...channel, ...alarm("border"), ...line, ...fallback("Appearance", "Fallback color"), ...invisible("Background"),
        ...group("Appearance", "text", { Direction: "direction", Sequence: "sequence", Shape: "shape" }), ...group("Bits", "text", { Start: "bitStart", Length: "bitLength" }),
        "Bits/Value 0 Color": "itemColors.0", "Bits/Value 1 Color": "itemColors.1",
    },
    Polyline: {
        ...frame, ...background, ...channel, ...alarm("shape", "fill", "background", "border", "level"), ...line, ...filling, ...arrow("Arrow"), ...invisible("Background"),
        ...group("Line", "text", { Smootherize: "smootherize", Closed: "closed", Style: "lineStyle" }),
    },
    Rectangle: {
        ...position, ...channel, ...alarm("shape", "fill", "background", "border", "level"), ...line, ...filling, ...invisible("Filling"),
        "Line/Style": "text.lineStyle", ...group("Corner", "text", { Width: "cornerWidth", Height: "cornerHeight" }),
    },
    Arc: {
        ...frame, ...background, ...channel, ...alarm("shape", "fill", "background", "border", "level"), ...line, ...filling, ...arrow("Filling"), ...invisible("Background"),
        ...group("Line", "text", { Style: "lineStyle", Show: "showRadius" }), ...group("Angle", "text", { Start: "angleStart", Range: "angleRange" }),
    },
    Meter: {
        ...withFont, ...background, ...fontColor, ...channel, ...alarm("text", "pointer", "dial", "background", "border", "level"), ...invisible("Channel"),
        ...group("Value", "text", {
            "Show channel value": "showPvValue", Min: "minPvValue", Max: "maxPvValue", "Use PV limits": "usePvLimits", "Show unit": "showUnit", Scale: "scale", Format: "format",
        }),
        ...group("Dial", "text", {
            Range: "angleRange", "Height [%]": "dialPercentage", Thick: "dialThickness", Color: "dialColor", "Size [%]": "labelPositionPercentage", "# intervals": "numTickIntervals",
        }),
        ...group("Pointer", "text", { "Size [%]": "pointerLengthPercentage", Thick: "pointerThickness", Color: "pointerColor" }),
    },
    Tank: {
        ...withFont, ...background, ...fontColor, ...channel, ...alarm("text", "container", "fill", "background", "border", "level"), ...invisible("Channel"), ...ticks,
        "Ticks/Scale": "text.displayScale", "Ticks/Scale position": "text.scalePosition", "Tank/Container color": "text.containerColor", "Water/Color": "text.fillColor",
    },
    Thermometer: {
        ...withFont, ...background, ...fontColor, ...channel, ...alarm("text", "container", "fill", "background", "border", "level"), ...invisible("Channel"), ...ticks,
        "Channel/Format": "text.format", "Ticks/Scale": "text.displayScale", "Mercury/Color": "text.fillColor", ...group("Container", "text", { "Tube width": "tubeWidth", "Bulb size": "bulbDiameter" }),
    },
    ScaledSlider: {
        ...withFont, ...background, ...fontColor, ...channel, ...number, ...alarm("text", "fill", "background", "border", "level"), ...invisible("Channel"), ...ticks,
        "Ticks/Style": "text.appearance", "Fill/Color": "text.fillColor", ...group("Value", "text", { "Show channel value": "showPvValue", "Show unit": "showUnit", "Step size": "stepSize" }),
    },
    Spinner: {
        ...withFont, ...background, ...textColor, ...align, ...channel, ...unit, ...number, ...confirm, ...alarm("text", "background", "border", "level"), ...invisible("Background"),
        "Channel/Step size": "text.stepSize",
    },
    CheckBox: {
        ...withFont, ...background, ...textColor, ...align, ...wrapWord, ...channel, ...confirm, ...states, ...stateColors, ...alarm("border"), ...invisible("Background"),
        ...fallback("Fallback", "Fallback color", "Text"), "Text/Text": "text.text", "Channel/Bit": "text.bit", ...group("Box", "text", { Size: "size", "Show labels": "showLabels" }),
    },
    SlideButton: {
        ...withFont, ...background, ...textColor, ...align, ...channel, ...confirm, ...states, ...stateColors, ...alarm("text", "background", "border", "level"), ...invisible("Background"),
        ...fallback("Box", "Fallback color", "Text"), ...group("Box", "text", { "Box width": "boxWidth", Bit: "bit" }),
    },
    RadioButton: {
        ...withFont, ...background, ...textColor, ...align, ...wrapWord, ...channel, ...confirm, ...states, ...stateColors, ...alarm("text", "background", "border", "level"), ...invisible("Background"),
        ...fallback("Fallback", "Fallback color"), "Text/Direction": "text.direction", "Box/Box width": "text.boxWidth",
    },
    ComboBox: {
        ...withFont, ...background, ...textColor, ...channel, ...confirm, ...states, ...alarm("text", "background", "border", "level"), ...invisible("Background"), ...fallback("Fallback", "Text"),
        "Text/X align": "text.horizontalAlign",
    },
    TextSymbol: {
        ...withFont, ...background, ...textColor, ...align, ...wrapWord, ...channel, ...states, ...stateColors, ...alarm("text", "background", "border", "level"), ...invisible("Background"),
        ...fallback("Fallback", "Fallback color", "Text"),
    },
    BinaryImage: { ...frame, ...channel, ...picture("Image") },
    ActionButton: { ...withFont, ...background, ...textColor, ...align, ...wrapWord, ...channel, ...look, ...alarm("text", "background", "border", "level"), ...invisible("Background"), "Text/Text": "text.text" },
    ChoiceButton: {
        ...withFont, ...textColor, ...channel, ...look, ...confirm, ...states, ...alarm("text", "background", "border", "level"), ...invisible("Background"),
        ...group("Background", "text", { "Selected color": "selectedBackgroundColor", "Unselected color": "unselectedBackgroundColor", Direction: "direction" }),
    },
    BooleanButton: {
        ...withFont, ...background, ...textColor, ...align, ...wrapWord, ...channel, ...look, ...confirm, ...states, ...stateColors, ...fallback("LED Indicator", "Fallback color", "Text"),
        ...alarm("border"), ...invisible("Background"), ...group("LED Indicator", "text", { Bit: "bit", "Show LED": "showLED", Mode: "mode" }), "# 1/Use pictures": "text.usePictures",
    },
    EmbeddedDisplay: {
        ...notTurned, ...textColor, ...channel, ...unit, ...alarm("border"), "Text/X align": "text.horizontalAlign",
        "Background/Transparent": "text.transparent",
        ...group("Tabs", "text", {
            Position: "tabPosition", "Default color": "tabDefaultColor", "Selected color": "tabSelectedColor", Width: "tabWidth", Height: "tabHeight", "Show tab": "showTab", Match: "resize",
        }),
    },
    Group: { ...withFont, ...textColor, "# 0/Name": "items.0.name", "# 0/Color": "items.0.backgroundColor" },
    Image: {
        ...withFont, ...background, ...textColor, ...channel, ...invisible("Background"),
        ...group("XY Area", "text", { "X min": "xMin", "X max": "xMax", "Y min": "yMin", "Y max": "yMax", Axes: "axisMode" }),
        ...group("Color Map", "text", { Style: "colorMap", "Auto range": "autoZ", "Z min": "zMin", "Z max": "zMax" }), ...group("Text", "text", { "X label": "xLabel", "Y label": "yLabel" }),
    },
    Media: { ...frame, ...background, ...channel, ...alarm("background", "border", "level"), ...invisible("Background"), ...picture("Background"), "File/Name": "text.fileName" },
};

/** The points of a line are stored in pixels, so they follow the size. */
const follows = {
    "Polyline Position/Width": ["pointsX.1", "pointsX.2"], "Polyline Position/Height": ["pointsY.1", "pointsY.2"],
    // a push button cannot ask for a confirmation
    "BooleanButton LED Indicator/Mode": ["text.confirmOnWrite"],
};

/** The sidebar of the Slide Button has these settings, but its schema does not. */
const missingDefaults = { SlideButton: { alarmText: false, alarmBackground: false, alarmLevel: "MINOR" } };

/** Leaves out the choice of a new action, the coordinates of a line and the button of the list of widgets */
const isSetting = ({ name }) => !/^Actions|^Y\/|Widgets$/.test(name);
const shownBy = ({ kind, node }) => kind === "color" ? node.childNodes[1].style.background : kind === "checkbox" ? node.checked : node.value;
/** How the sidebar shows a value of the file. */
function toShown(kind, value) {
    if (kind === "color") return `rgb(${value.match(/\d+(\.\d+)?/g).slice(0, 3).join(", ")})`;
    if (kind === "checkbox") return value;
    return /^rotate\(/.test(value) ? `${parseFloat(value.slice(7))}` : `${value ?? ""}`;
}
/** What the user enters, and what must be in the file then. */
function newValue({ kind, node }, path, old) {
    if (kind === "color") return [undefined, preset];
    if (kind === "checkbox") return [undefined, !old];
    if (kind === "select") {
        const choice = node.options.map(({ value }) => value).find(value => value !== `${old}`);
        return [choice, typeof old === "number" ? Number(choice) : choice];
    }
    if (path === "text.opacity") return ["0.25", 0.25];
    if (path === "style.transform") return ["30", "rotate(30deg)"];
    return typeof old === "number" ? [`${old + 3}`, old + 3] : [`${old ?? ""}-new`, `${old ?? ""}-new`];
}

for (const [type, expected] of Object.entries(sidebars)) {
    test(`${type}: each field of the sidebar changes its own part of the file, can be undone and is saved`, t => {
        const key = `${type}_1`;
        const options = "useChannelItems" in definitions[`default${type}Tdl`].text ? { text: { useChannelItems: false, ...missingDefaults[type] } }
            : type === "Polyline" ? { pointsX: [0, 40, 100], pointsY: [0, 100, 50] } : {};
        const display = openDisplayPage(t, [widgetTdl(type, key, options)]);
        display.select(key);
        assert.deepEqual(display.fields().filter(isSetting).map(({ name }) => name).sort(), Object.keys(expected).sort());

        for (const [name, path] of Object.entries(expected)) {
            const what = `${name} (${path})`;
            const field = display.field(name), old = valueAt(display.tdl()[key], path);
            assert.equal(shownBy(field), toShown(field.kind, old), `${what} shows the stored value`);
            const [entered, stored] = newValue(field, path, old);
            const changed = display.step(() => display.edit(name, entered));
            assert.deepEqual(changed, [path, ...follows[`${type} ${name}`] ?? []].map(path => `${key}.${path}`), what);
            assert.strictEqual(valueAt(display.tdl()[key], path), stored, what);
            assert.equal(shownBy(display.field(name)), toShown(field.kind, stored), `${what} shows the new value`);
        }
        display.checkUndo();
        display.checkSaved();
    });
}

test("a sidebar that was opened before the fonts of the computer were found offers them, too", t => {
    const { FontsData } = require("../dist/rendererProcess/global/FontsData");
    t.after(() => { FontsData.g_localFonts = []; });
    const display = openDisplayPage(t, [widgetTdl("Label", "Label_1")]);
    const choices = () => display.field("Font/Family").node.options.map(({ value }) => value);
    display.select("Label_1");
    const own = choices();
    FontsData.g_localFonts = ["Zeta Sans"];
    display.edit("Font/Style", "italic");
    assert.deepEqual(choices(), [...own, "Zeta Sans"]);
});

test("the buttons of a Choice Button keep their colors when another style is chosen", t => {
    const color = "rgba(4,5,6,1)";
    const display = openDisplayPage(t, [widgetTdl("ChoiceButton", "ChoiceButton_1", { itemNames: ["A", "B"], text: { unselectedBackgroundColor: color, useChannelItems: false, appearance: "contemporary" } })]);
    display.select("ChoiceButton_1");
    const buttons = () => ["A", "B"].map(name => display.page.find(name).style);
    // the browser removes the color together with the gradient, so React must see a new color in the next style
    for (const { background, backgroundColor } of buttons()) assert.deepEqual([background.startsWith("linear-gradient"), backgroundColor ?? ""], [true, ""]);
    display.edit("Background/Style", "traditional");
    assert.deepEqual(buttons().map(({ background, backgroundColor }) => [background, backgroundColor]), [["", color], ["", color]]);
});

test("a push button cannot be set to ask for a confirmation, an old one that asks can be repaired", t => {
    const names = ["LED Indicator/Mode", "Change confirmation/Confirm change"];
    const shown = display => names.map(name => display.fields().find(field => field.name === name)).map(field => field && shownBy(field));
    const open = text => {
        const display = openDisplayPage(t, [widgetTdl("BooleanButton", "BooleanButton_1", { text })]);
        display.select("BooleanButton_1");
        return display;
    };
    const display = open({ mode: "Toggle", confirmOnWrite: true });
    assert.deepEqual(shown(display), ["Toggle", true]);
    for (const mode of ["Push", "Push (inverted)"]) {
        display.edit(names[0], mode);
        assert.deepEqual(shown(display), [mode, undefined]);
    }
    display.edit(names[0], "Toggle");
    assert.deepEqual(shown(display), ["Toggle", false]);

    const old = open({ mode: "Push", confirmOnWrite: true });
    assert.deepEqual(shown(old), ["Push", true]);
    old.edit(names[1]);
    assert.deepEqual(shown(old), ["Push", undefined]);
    assert.deepEqual(old.tdl().BooleanButton_1.text.confirmOnWrite, false);
});
