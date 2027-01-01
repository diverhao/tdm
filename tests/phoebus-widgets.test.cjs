// Each Phoebus widget with all its properties, none of them at its default, and without any property. What the TDL
// must contain comes from the widget models of Phoebus (org.csstudio.display.builder.model.widgets).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { renderToStaticMarkup } = require("react-dom/server");
const { openDisplay, definitions, editing, operating, Log } = require("./support/renderer.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
const { removeFolder } = require("./support/remove-folder.cjs");

// ------------------------- parts of a .bob file -------------------------

const xml = properties => Object.entries(properties).map(([name, value]) => `<${name}>${typeof value === "object" ? xml(value) : value}</${name}>`).join("");
/** A color of Phoebus, whose parts are different for each number. An opacity of 51 is 20 %. */
const color = red => `<color name="Mine" red="${red}" green="${red + 1}" blue="${red + 2}" alpha="51"></color>`;
const rgba = (red, opacity = 0.2) => `rgba(${red},${red + 1},${red + 2},${opacity})`;
const place = { name: "Widget 1", x: 11, y: 22, width: 134, height: 44, visible: false, tooltip: "Tip" };
const font = { font: '<font name="Mine" family="Sans" style="BOLD_ITALIC" size="16.6"></font>' };
const pv = { ...place, pv_name: "SR:X", border_alarm_sensitive: false };
const write = { enabled: true, show_confirm_dialog: true, confirm_message: "Sure?", password: "secret" };
const border = { border_width: 5, border_color: color(50) };

// ---------------------- the same parts of a TDL ----------------------

const placed = { left: 11, top: 22, width: 134, height: 44 };
/** Phoebus gives the size after the rotation, TDM the one before, around the same center. */
const turned = { left: 56, top: -23, width: 44, height: 134 };
// TDM brings Liberation Sans, the default font of Phoebus, and takes it for "Sans" too
const withFont = { fontFamily: "Liberation Sans", fontWeight: "bold", fontStyle: "italic", fontSize: 17 };
const withBorder = { borderWidth: 5, borderColor: rgba(50) };
const hidden = { invisibleInOperation: true }, noAlarm = { ...hidden, alarmBorder: false };
const confirm = { confirmOnWrite: true, confirmOnWriteUsePassword: true, confirmOnWritePassword: "secret" };
const channelNames = ["SR:X"];

const black = "rgba(0,0,0,1)", white = "rgba(255,255,255,1)", darkGrey = "rgba(51,51,51,1)";
const at = (width, height) => ({ left: 0, top: 0, width, height });
const plain = { fontFamily: "Liberation Sans", fontWeight: "normal", fontStyle: "normal", fontSize: 14 };
const shown = { invisibleInOperation: false }, alarm = { ...shown, alarmBorder: true };
const noConfirm = { confirmOnWrite: false, confirmOnWriteUsePassword: false };

const widgets = {
    textupdate: {
        all: {
            ...pv, ...font, ...border, foreground_color: color(10), background_color: color(20), transparent: false, format: 4, precision: 3, show_units: false,
            horizontal_alignment: 2, vertical_alignment: 1, wrap_words: false, rotation_step: 1, interactive: true,
        },
        tdl: {
            type: "TextUpdate", channelNames, style: { ...turned, transform: "rotate(270deg)", ...withFont, ...withBorder, color: rgba(10), backgroundColor: rgba(20) },
            text: { ...noAlarm, format: "hexadecimal", scale: 3, showUnit: false, horizontalAlign: "flex-end", verticalAlign: "center", wrapWord: false },
        },
        defaults: {
            channelNames: [], style: { ...at(100, 20), ...plain, borderWidth: 0, borderColor: black, color: black, backgroundColor: "rgba(240,240,240,1)", transform: "rotate(0deg)" },
            // there is space for one line only
            text: { ...alarm, format: "default", scale: -1, showUnit: true, horizontalAlign: "flex-start", verticalAlign: "flex-start", wrapWord: true },
        },
    },
    textentry: {
        all: {
            ...pv, ...font, ...border, foreground_color: color(10), background_color: color(20), format: 2, precision: 4, show_units: false,
            horizontal_alignment: 1, vertical_alignment: 2, enabled: true, wrap_words: true, multi_line: true,
        },
        tdl: {
            type: "TextEntry", channelNames, style: { ...placed, ...withFont, ...withBorder, color: rgba(10), backgroundColor: rgba(20) },
            text: { ...noAlarm, format: "exponential", scale: 4, showUnit: false, horizontalAlign: "center", verticalAlign: "flex-end" },
        },
        defaults: {
            channelNames: [], style: { ...at(100, 20), ...plain, borderStyle: "solid", borderWidth: 1, borderColor: black, color: black, backgroundColor: "rgba(128,255,255,1)" },
            text: { ...alarm, format: "default", scale: -1, showUnit: true, horizontalAlign: "flex-start", verticalAlign: "center", ...noConfirm },
        },
    },
    label: {
        all: {
            ...place, ...font, ...border, text: "Beam &lt; 5 mA", foreground_color: color(10), background_color: color(20), transparent: false,
            horizontal_alignment: 1, vertical_alignment: 2, rotation_step: 3, auto_size: false, wrap_words: false,
        },
        tdl: {
            type: "Label", style: { ...turned, transform: "rotate(90deg)", ...withFont, ...withBorder, color: rgba(10), backgroundColor: rgba(20) },
            text: { ...hidden, text: "Beam < 5 mA", horizontalAlign: "center", verticalAlign: "flex-end", wrapWord: false },
        },
        defaults: {
            style: { ...at(100, 20), ...plain, borderWidth: 0, color: black, backgroundColor: "rgba(255,255,255,0)" },
            text: { ...shown, text: "Label text", horizontalAlign: "flex-start", verticalAlign: "flex-start", wrapWord: true },
        },
    },
    bool_button: {
        all: {
            ...pv, ...font, ...write, show_confirm_dialog: 2, bit: 3, off_label: "Closed", off_color: color(30), on_label: "Open", on_color: color(40), show_led: false,
            foreground_color: color(10), background_color: color(20), horizontal_alignment: 0, vertical_alignment: 2, labels_from_pv: true, mode: 2,
        },
        tdl: {
            type: "BooleanButton", channelNames, style: { ...placed, ...withFont, color: white, backgroundColor: rgba(20) },
            text: { ...noAlarm, ...confirm, bit: 3, fallbackText: "Closed", fallbackColor: rgba(30, 0.08), showLED: false, usePictures: false, horizontalAlign: "flex-start", verticalAlign: "flex-end", useChannelItems: true, mode: "Push (inverted)" },
            itemNames: ["Closed", "Open"], itemColors: [rgba(30), rgba(40)], itemValues: [0, 1],
        },
        defaults: {
            channelNames: [], style: { ...at(100, 30), ...plain, color: darkGrey, backgroundColor: "rgba(210,210,210,1)" },
            text: { ...alarm, ...noConfirm, bit: 0, fallbackText: "Off", fallbackColor: "rgba(60,100,60,0.4)", showLED: true, usePictures: false, horizontalAlign: "center", verticalAlign: "center", useChannelItems: false, mode: "Toggle" },
            itemNames: ["Off", "On"], itemColors: ["rgba(60,100,60,1)", "rgba(60,255,60,1)"], itemValues: [0, 1],
        },
    },
    action_button: {
        all: {
            ...pv, ...font, ...write, text: "Pumps", foreground_color: color(10), background_color: color(20), transparent: true, rotation_step: 2, horizontal_alignment: 0, vertical_alignment: 2,
            actions: `<action type="open_display"><description>Details</description><file>a.bob</file><macros><P>SR</P><Q></Q></macros><target>replace</target></action>
                <action type="write_pv"><description>Start</description><pv_name>$(P):Cmd</pv_name><value>1</value></action>
                <action type="command"><description>List</description><command>ls -l</command></action>
                <action type="open_webpage"><description>Manual</description><url>http://localhost/a?b=1&amp;c=2</url></action>`,
        },
        tdl: {
            type: "ActionButton", channelNames, style: { ...placed, transform: "rotate(180deg)", ...withFont, borderWidth: 0, color: rgba(10), backgroundColor: rgba(20, 0) },
            text: { ...noAlarm, text: "Pumps", horizontalAlign: "flex-start", verticalAlign: "flex-end", wrapWord: true },
            actions: [
                { type: "OpenDisplay", label: "Details", fileName: "a.bob", externalMacros: [["P", "SR"], ["Q", ""]], useParentMacros: true, openInSameWindow: true },
                { type: "WritePV", label: "Start", channelName: "$(P):Cmd", channelValue: "1", ...confirm },
                { type: "ExecuteCommand", label: "List", command: "ls -l", ...confirm },
                { type: "OpenWebPage", label: "Manual", url: "http://localhost/a?b=1&c=2" },
            ],
        },
        defaults: {
            channelNames: [], actions: [], style: { ...at(100, 30), ...plain, borderWidth: 0, color: black, backgroundColor: "rgba(210,210,210,1)", transform: "rotate(0deg)" },
            // there is space for one line
            text: { ...alarm, text: "EMPTY", horizontalAlign: "center", verticalAlign: "center", wrapWord: false },
        },
    },
    combo: {
        all: { ...pv, ...font, ...write, foreground_color: color(10), background_color: color(20), items: "<item>5</item><item>7.5</item><item>-1</item>", items_from_pv: false, editable: true },
        tdl: {
            type: "ComboBox", channelNames, style: { ...placed, ...withFont, color: rgba(10), backgroundColor: rgba(20) },
            // an enum PV shows its own states
            text: { ...noAlarm, ...confirm, useChannelItems: false, horizontalAlign: "flex-start" }, itemNames: ["5", "7.5", "-1"], itemValues: [5, 7.5, -1],
        },
        defaults: {
            channelNames: [], style: { ...at(100, 30), ...plain, color: black, backgroundColor: "rgba(210,210,210,1)" },
            text: { ...alarm, ...noConfirm, useChannelItems: true, horizontalAlign: "flex-start" }, itemNames: ["item 0"], itemValues: [0],
        },
    },
    choice: {
        all: {
            ...pv, ...font, ...write, foreground_color: color(10), background_color: color(20), selected_color: color(30), items: "<item>Low</item><item>Mid</item><item>High</item>",
            items_from_pv: false, horizontal: false, horizontal_alignment: 0, vertical_alignment: 0,
        },
        tdl: {
            type: "ChoiceButton", channelNames, style: { ...placed, ...withFont, color: white },
            text: { ...noAlarm, ...confirm, useChannelItems: false, unselectedBackgroundColor: rgba(20), selectedBackgroundColor: "rgba(26,27,28,0.2)", direction: "vertical" },
            itemNames: ["Low", "Mid", "High"], itemValues: [0, 1, 2],
        },
        defaults: {
            channelNames: [], style: { ...at(100, 43), ...plain, color: darkGrey },
            text: { ...alarm, ...noConfirm, useChannelItems: true, unselectedBackgroundColor: "rgba(210,210,210,1)", selectedBackgroundColor: "rgba(174,174,174,1)", direction: "horizontal" },
            itemNames: ["Item 1", "Item 2"], itemValues: [0, 1],
        },
    },
    polyline: {
        all: { ...place, points: '<point x="0.0" y="1.5"></point><point x="100.0" y="44.0"></point><point x="134.0" y="0.0"></point>', line_width: 4, line_color: color(10), line_style: 3, arrows: 1, arrow_length: 40 },
        tdl: {
            type: "Polyline", style: placed, pointsX: [0, 100, 134], pointsY: [1.5, 44, 0],
            // the arrow is given in pixels, in TDM in units of the line width with 2.56 of them below the line
            text: { ...hidden, lineWidth: 4, lineColor: rgba(10), lineStyle: "dash-dot", showArrowHead: false, showArrowTail: true, arrowLength: 12.56, arrowWidth: 6.28, fill: false, closed: false },
        },
        defaults: {
            style: at(100, 20), pointsX: [], pointsY: [],
            text: { ...shown, lineWidth: 3, lineColor: "rgba(0,0,255,1)", lineStyle: "solid", showArrowHead: false, showArrowTail: false, arrowLength: 20 / 3 + 2.56, fill: false, closed: false },
        },
    },
    polygon: {
        all: { ...place, points: '<point x="0.0" y="1.5"></point><point x="134.0" y="44.0"></point>', line_width: 1, line_color: color(10), line_style: 4, background_color: color(20), transparent: true },
        tdl: {
            type: "Polyline", style: placed, pointsX: [0, 134], pointsY: [1.5, 44],
            text: { ...hidden, lineWidth: 1, lineColor: rgba(10), lineStyle: "dash-dot-dot", fillColor: rgba(20), fill: false, closed: true, showArrowHead: false, showArrowTail: false },
        },
        defaults: {
            style: at(100, 20), text: { ...shown, lineWidth: 3, lineColor: "rgba(0,0,255,1)", lineStyle: "solid", fillColor: "rgba(50,50,255,1)", fill: true, closed: true },
        },
    },
    embedded: {
        all: { ...place, ...border, macros: { P: "SR", Q: "1 &amp; 2" }, file: "sub/a.bob", resize: 4, group_name: "Pumps", transparent: true },
        tdl: {
            type: "EmbeddedDisplay", style: { ...placed, ...withBorder }, text: { resize: "crop", transparent: true },
            displays: [{ tdlFileName: "sub/a.bob", name: "", isWebpage: false, macros: [["P", "SR"], ["Q", "1 & 2"]] }],
        },
        defaults: { style: { ...at(400, 300), borderWidth: 0, borderColor: black }, text: { resize: "none", transparent: false }, displays: [] },
    },
    navtabs: {
        all: {
            ...place, ...font, height: 144, direction: 0, tab_width: 120, tab_height: 40, tab_spacing: 5, selected_color: color(10), deselected_color: color(20), active: 1,
            tabs: "<tab><name>A</name><file>a.bob</file><macros><P>1</P></macros><group_name></group_name></tab><tab><name>B</name><file>b.bob</file><macros></macros><group_name></group_name></tab>",
        },
        tdl: {
            // Phoebus has the tabs and a frame of 6 pixels inside of the widget, TDM has the tabs outside of it
            type: "EmbeddedDisplay", style: { left: 17, top: 68, width: 122, height: 92, ...withFont },
            text: { showTab: true, tabPosition: "top", tabWidth: 111, tabHeight: 32, tabSelectedColor: rgba(10), tabDefaultColor: rgba(20) },
            displays: [{ tdlFileName: "a.bob", name: "A", isWebpage: false, macros: [["P", "1"]] }, { tdlFileName: "b.bob", name: "B", isWebpage: false, macros: [] }],
        },
        defaults: {
            style: { left: 106, top: 6, width: 388, height: 288, ...plain },
            text: { showTab: true, resize: "none", tabPosition: "left", tabWidth: 100, tabHeight: 18, tabSelectedColor: "rgba(236,236,236,1)", tabDefaultColor: "rgba(200,200,200,1)" },
        },
    },
    webbrowser: {
        all: { ...place, url: "http://localhost/$(P)?a=1&amp;b=2", show_toolbar: false },
        tdl: { type: "EmbeddedDisplay", style: placed, text: { showTab: false }, displays: [{ tdlFileName: "http://localhost/$(P)?a=1&b=2", name: "", isWebpage: true, macros: [] }] },
        defaults: { style: at(800, 600), text: { showTab: false }, displays: [] },
    },
    scaledslider: {
        all: {
            ...pv, ...font, horizontal: false, increment: 2.5, foreground_color: color(10), background_color: color(20), transparent: false, minimum: -5.5, maximum: 50,
            limits_from_pv: false, enabled: true, show_scale: false, scale_format: "0.00", major_tick_step_hint: 80,
        },
        tdl: {
            type: "ScaledSlider", channelNames, style: { ...turned, transform: "rotate(270deg)", ...withFont, color: rgba(10), backgroundColor: rgba(20) },
            text: { ...noAlarm, stepSize: 2.5, minPvValue: -5.5, maxPvValue: 50, usePvLimits: false, showLabels: false, numTickIntervals: 1 },
        },
        defaults: {
            channelNames: [], style: { ...at(400, 55), ...plain, color: black, backgroundColor: "rgba(255,255,255,0)", transform: "rotate(0deg)" },
            text: { ...alarm, stepSize: 1, minPvValue: 0, maxPvValue: 100, usePvLimits: true, showLabels: true, numTickIntervals: 10 },
        },
    },
    scrollbar: {
        all: { ...pv, minimum: 5, maximum: 50, limits_from_pv: false, horizontal: false, show_value_tip: false, bar_length: 20, increment: 0.5, enabled: true },
        tdl: {
            // its minimum is at the top
            type: "ScaledSlider", channelNames, style: { ...turned, transform: "rotate(90deg)" }, text: { ...noAlarm, stepSize: 0.5, minPvValue: 5, maxPvValue: 50, usePvLimits: false, showLabels: false },
        },
        defaults: { channelNames: [], style: { ...at(100, 20), transform: "rotate(0deg)" }, text: { ...alarm, stepSize: 1, minPvValue: 0, maxPvValue: 100, usePvLimits: true, showLabels: false } },
    },
    led: {
        all: { ...pv, ...font, bit: 2, off_label: "0", off_color: color(30), on_label: "1", on_color: color(40), foreground_color: color(10), line_color: color(20), square: true, labels_from_pv: true },
        tdl: {
            // the color of the text would not be visible on this LED
            type: "LED", channelNames, style: { ...placed, ...withFont, color: white }, text: { ...noAlarm, bit: 2, lineColor: rgba(20), shape: "square", useChannelItems: true },
            itemNames: ["0", "1"], itemColors: [rgba(30), rgba(40)], itemValues: [0, 1],
        },
        defaults: {
            // an opacity of 178 of 255
            channelNames: [], style: { ...at(20, 20), ...plain, color: black }, text: { ...alarm, bit: -1, lineColor: "rgba(50,50,50,0.698)", shape: "round", useChannelItems: false },
            itemNames: ["", ""], itemColors: ["rgba(60,100,60,1)", "rgba(0,255,0,1)"], itemValues: [0, 1],
        },
    },
    byte_monitor: {
        all: {
            ...pv, ...font, startBit: 2, numBits: 4, bitReverse: true, horizontal: false, square: false, off_color: color(30), on_color: color(40), foreground_color: color(10),
            labels: "<text>Ready</text><text>Fault</text>",
        },
        tdl: {
            type: "ByteMonitor", channelNames, style: { ...placed, ...withFont, color: rgba(10) },
            text: { ...noAlarm, bitStart: 2, bitLength: 4, sequence: "reverse", direction: "vertical", shape: "round" }, itemColors: [rgba(30), rgba(40)], bitNames: ["Ready", "Fault"],
        },
        defaults: {
            channelNames: [], style: { ...at(160, 20), ...plain, color: black }, text: { ...alarm, bitStart: 0, bitLength: 8, sequence: "positive", direction: "horizontal", shape: "round" },
            itemColors: ["rgba(60,100,60,1)", "rgba(60,255,60,1)"], bitNames: [],
        },
    },
    tank: {
        all: {
            ...pv, ...font, foreground_color: color(10), background_color: color(20), fill_color: color(30), empty_color: color(40), scale_visible: false, log_scale: true, horizontal: true,
            limits_from_pv: false, minimum: 0.1, maximum: 1000,
        },
        tdl: {
            type: "Tank", channelNames, style: { ...turned, transform: "rotate(90deg)", ...withFont, color: rgba(10), backgroundColor: rgba(20) },
            text: { ...noAlarm, fillColor: rgba(30), containerColor: rgba(40), showLabels: false, scalePosition: "left", displayScale: "Log10", usePvLimits: false, minPvValue: 0.1, maxPvValue: 1000 },
        },
        defaults: {
            channelNames: [], style: { ...at(150, 200), ...plain, color: black, backgroundColor: "rgba(240,240,240,1)", transform: "rotate(0deg)" },
            text: { ...alarm, fillColor: "rgba(0,0,255,1)", containerColor: "rgba(192,192,192,1)", showLabels: true, scalePosition: "left", displayScale: "Linear", usePvLimits: true, minPvValue: 0, maxPvValue: 100 },
        },
    },
    progressbar: {
        all: { ...pv, fill_color: color(30), background_color: color(20), limits_from_pv: false, minimum: 1, maximum: 5, log_scale: true, horizontal: false },
        tdl: {
            // the border is outside of the size
            type: "Tank", channelNames, style: { left: 12, top: 23, width: 132, height: 42, borderWidth: 1, transform: "rotate(0deg)" },
            text: { ...noAlarm, fillColor: rgba(30), containerColor: rgba(20), showLabels: false, displayScale: "Log10", usePvLimits: false, minPvValue: 1, maxPvValue: 5 },
        },
        defaults: {
            channelNames: [], style: { left: 41, top: -39, width: 18, height: 98, borderWidth: 1, transform: "rotate(90deg)" },
            text: { ...alarm, fillColor: "rgba(60,255,60,1)", containerColor: "rgba(250,250,250,1)", showLabels: false, displayScale: "Linear", usePvLimits: true, minPvValue: 0, maxPvValue: 100 },
        },
    },
    rectangle: {
        all: { ...place, line_width: 1, line_color: color(10), line_style: 2, background_color: color(20), transparent: true, corner_width: 7, corner_height: 9 },
        tdl: { type: "Rectangle", style: placed, text: { ...hidden, lineWidth: 1, lineColor: rgba(10), lineStyle: "dotted", fillColor: rgba(20), fill: false, cornerWidth: 7, cornerHeight: 9 } },
        defaults: { style: at(100, 20), text: { ...shown, lineWidth: 3, lineColor: "rgba(0,0,255,1)", lineStyle: "solid", fillColor: "rgba(30,144,255,1)", fill: true, cornerWidth: 0, cornerHeight: 0 } },
    },
    arc: {
        all: { ...place, start_angle: 30.5, total_angle: 200, line_width: 1, line_color: color(10), line_style: 1, background_color: color(20), transparent: true },
        tdl: { type: "Arc", style: placed, text: { ...hidden, angleStart: 30.5, angleRange: 200, lineWidth: 1, lineColor: rgba(10), lineStyle: "dashed", fillColor: rgba(20), fill: false, showRadius: "none" } },
        defaults: {
            style: at(100, 100), text: { ...shown, angleStart: 0, angleRange: 90, lineWidth: 3, lineColor: "rgba(0,0,255,1)", lineStyle: "solid", fillColor: "rgba(30,144,255,1)", fill: true, showRadius: "radius" },
        },
    },
    ellipse: {
        all: { ...place, line_width: 1, line_color: color(10), line_style: 1, background_color: color(20), transparent: true },
        tdl: { type: "Arc", style: placed, text: { ...hidden, angleRange: 360, lineWidth: 1, lineColor: rgba(10), lineStyle: "dashed", fillColor: rgba(20), fill: false, showRadius: "none" } },
        defaults: { style: at(100, 50), text: { ...shown, angleRange: 360, lineWidth: 3, lineColor: "rgba(0,0,255,1)", fillColor: "rgba(30,144,255,1)", fill: true, showRadius: "none" } },
    },
    xyplot: {
        all: {
            ...place, foreground_color: color(10), background_color: color(20), title: "Orbit", show_toolbar: true, show_legend: false,
            x_axis: { title: "Position", autoscale: true, log_scale: false, minimum: -5, maximum: 5.5, show_grid: true, visible: true },
            y_axes: `<y_axis>${xml({ title: "X", autoscale: false, log_scale: true, minimum: 0.1, maximum: 10, show_grid: false, on_right: false, visible: true })}</y_axis>`
                + `<y_axis>${xml({ title: "Y", autoscale: true, log_scale: false, minimum: -1, maximum: 1, show_grid: true, on_right: true, visible: true })}</y_axis>`,
            traces: `<trace>${xml({ name: "First", x_pv: "SR:S", y_pv: "SR:X", err_pv: "", axis: 1, trace_type: 1, color: color(30), line_width: 2, line_style: 1, point_type: 3, point_size: 7, visible: true })}</trace>`
                + `<trace>${xml({ name: "Second", x_pv: "", y_pv: "SR:Y", err_pv: "", axis: 0, trace_type: 0, color: color(40), line_width: 1, line_style: 0, point_type: 2, point_size: 9, visible: true })}</trace>`,
        },
        tdl: {
            type: "XYPlot", channelNames: ["SR:S", "SR:X", "", "SR:Y"], style: { ...placed, color: rgba(10), backgroundColor: rgba(20) }, text: { ...hidden, showLegend: false },
            xAxis: { label: "Position", autoScale: true, displayScale: "Linear", valMin: -5, valMax: 5.5, showGrid: true },
            yAxes: [
                { label: "First", valMin: -1, valMax: 1, autoScale: true, showGrid: true, displayScale: "Linear", lineColor: rgba(30), lineWidth: 2, lineStyle: "dashed", pointType: "diamond", pointSize: 7 },
                // a trace of the type "none" has points only
                { label: "Second", valMin: 0.1, valMax: 10, autoScale: false, showGrid: false, displayScale: "Log10", lineColor: rgba(40), lineWidth: 1, lineStyle: "none", pointType: "circle", pointSize: 9 },
            ],
        },
        defaults: {
            channelNames: [], style: { ...at(400, 300), backgroundColor: white, color: black }, text: { ...shown, showLegend: true },
            xAxis: { label: "X", autoScale: false, displayScale: "Linear", valMin: 0, valMax: 100, showGrid: false }, yAxes: [],
        },
    },
};

// ------------------------------ the tests ------------------------------

async function convert(t, type, content) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-phoebus-"));
    t.after(() => removeFolder(folder));
    const file = join(folder, "a.bob");
    writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?><display version="2.0.0"><widget type="${type}" version="2.0.0">${content}</widget></display>`);
    const [, ...found] = Object.values((await FileReader.readTdlFile(file)).tdl);
    assert.equal(found.length, 1);
    return JSON.parse(JSON.stringify(found[0]));
}

/** The part of the TDL that is expected, so that a difference shows all wrong values at once. */
function partOf(value, expected) {
    if (typeof value === "string") return /^rgba\(/.test(value) ? value.replaceAll(" ", "") : value;
    if (typeof value === "number") return Math.round(value * 1e6) / 1e6;
    if (Array.isArray(value)) return value.map((item, i) => partOf(item, Array.isArray(expected) ? expected[i] : undefined));
    if (typeof value !== "object" || value === null) return value;
    const names = typeof expected === "object" && expected !== null ? Object.keys(expected) : Object.keys(value);
    return Object.fromEntries(names.map(name => [name, partOf(value[name], expected?.[name])]));
}

/** The widget is valid, and React draws it in both modes. */
function checkWidget(tdl) {
    definitions.verifyWidgetTdl(normalizeWidgetTdl(tdl));
    const display = openDisplay([tdl], { mode: editing });
    const client = display.root.getDisplayWindowClient();
    const file = new DisplayWindowFile(client);
    Object.assign(client, { getDisplayWindowFile: () => file, getTdlFolder: () => "/displays" });
    const widget = display.get(tdl.widgetKey);
    assert.equal(widget.getType(), tdl.type);
    // a line without points has no size
    const width = tdl.pointsX?.length === 0 ? 5 : tdl.style.width;
    for (const mode of [editing, operating]) {
        display.setMode(mode);
        const drawn = renderToStaticMarkup(widget.getElement());
        assert.ok(drawn.includes(`width:${width}px`), drawn.slice(0, 300));
        // a Combo Box without a value has an entry of its own
        assert.doesNotMatch(drawn.replace('<option value="undefined"', ""), /NaN|undefined/);
    }
    display.setMode(editing);
}

for (const [type, { all, tdl, defaults }] of Object.entries(widgets)) {
    test(`${type}: all properties are converted, and missing ones get the default of Phoebus`, async t => {
        t.mock.method(Log, "warn", () => {});
        for (const [content, expected] of [[xml(all), tdl], ["", { type: tdl.type, ...defaults }]]) {
            const converted = await convert(t, type, content);
            assert.deepEqual(partOf(converted, expected), partOf(expected));
            checkWidget(converted);
        }
    });
}

test("a Text Entry can explicitly turn off its default border", async t => {
    const entry = await convert(t, "textentry", "<border_width>0</border_width>");
    assert.equal(entry.style.borderWidth, 0);
});

test("the default border of a Text Entry is black, Phoebus only uses the color with a width", async t => {
    const blue = '<border_color><color red="0" green="128" blue="255"/></border_color>';
    const border = async (type, content) => {
        const { style } = await convert(t, type, content);
        return [style.borderWidth, style.borderColor.replaceAll(" ", "")];
    };
    assert.deepEqual(await border("textentry", blue), [1, black]);
    assert.deepEqual(await border("textentry", `${blue}<enabled>false</enabled>`), [1, black]);
    assert.deepEqual(await border("textentry", `${blue}<border_width>2</border_width>`), [2, "rgba(0,128,255,1)"]);
});

test("a Boolean Button keeps its texts, also with the pictures that TDM cannot show", async t => {
    const button = await convert(t, "bool_button", "<off_label>A</off_label><on_label>B</on_label><off_image>off.svg</off_image><on_image>on.svg</on_image>");
    assert.deepEqual([button.itemNames, button.text.usePictures], [["A", "B"], false]);
});

test("each choice of a list property is converted", async t => {
    const choices = async (type, property, read, numChoices) => {
        const result = [];
        for (let i = 0; i < numChoices; i++) result.push(read(await convert(t, type, `<${property}>${i}</${property}>`)));
        return result;
    };
    // default, decimal, exponential, engineering, hexadecimal, compact, string, three for hours and degrees, binary, significant
    const formats = ["default", "decimal", "exponential", "exponential", "hexadecimal", "exponential", "string", "default", "default", "default"];
    for (const type of ["textupdate", "textentry", "spinner"]) {
        assert.deepEqual(await choices(type, "format", ({ text }) => text.format, 12), [...formats, "binary", "default"], type);
    }
    assert.deepEqual(await choices("meter", "format", ({ text }) => text.format, 12), [...formats, "default", "default"]);
    assert.deepEqual(await choices("label", "horizontal_alignment", ({ text }) => text.horizontalAlign, 3), ["flex-start", "center", "flex-end"]);
    assert.deepEqual(await choices("label", "vertical_alignment", ({ text }) => text.verticalAlign, 3), ["flex-start", "center", "flex-end"]);
    // Phoebus turns to the left, TDM to the right
    assert.deepEqual(await choices("label", "rotation_step", ({ style }) => style.transform, 4), ["rotate(0deg)", "rotate(270deg)", "rotate(180deg)", "rotate(90deg)"]);
    assert.deepEqual(await choices("rectangle", "line_style", ({ text }) => text.lineStyle, 5), ["solid", "dashed", "dotted", "dash-dot", "dash-dot-dot"]);
    // none, from the first point, to the last point, both
    assert.deepEqual(await choices("polyline", "arrows", ({ text }) => [text.showArrowTail, text.showArrowHead], 4), [[false, false], [true, false], [false, true], [true, true]]);
    assert.deepEqual(await choices("bool_button", "mode", ({ text }) => text.mode, 3), ["Toggle", "Push", "Push (inverted)"]);
    // none, resize the content, resize the container, stretch, crop
    assert.deepEqual(await choices("embedded", "resize", ({ text }) => text.resize, 5), ["none", "fit", "none", "fit", "crop"]);
    const trace = property => i => convert(t, "xyplot", `<traces><trace><x_pv>x</x_pv><y_pv>y</y_pv><color>${color(1)}</color><${property}>${i}</${property}></trace></traces>`);
    const points = await Promise.all([0, 1, 2, 3, 4, 5].map(trace("point_type")));
    assert.deepEqual(points.map(({ yAxes }) => yAxes[0].pointType), ["none", "square", "circle", "diamond", "x", "triangle"]);
});

test("the border shows the alarm unless the file or a rule says no, for each widget of Phoebus with a PV", async t => {
    const setting = value => `<border_alarm_sensitive>${value}</border_alarm_sensitive>`;
    const rule = '<rules><rule name="r" prop_id="border_alarm_sensitive" out_exp="false"><exp bool_exp="pv0==1"><value>false</value></exp><pv_name>B</pv_name></rule></rules>';
    // the ones with the base class PVWidget in Phoebus that TDM has
    const types = ["action_button", "bool_button", "byte_monitor", "checkbox", "choice", "combo", "image", "led", "meter", "multi_state_led", "progressbar", "radio",
        "scaledslider", "scrollbar", "slide_button", "spinner", "symbol", "tank", "text-symbol", "textentry", "textupdate", "thermometer"];
    for (const type of types) {
        const isShown = async content => (await convert(t, type, `<pv_name>A</pv_name>${content}`)).text.alarmBorder;
        assert.deepEqual([await isShown(""), await isShown(setting(true)), await isShown(setting(false))], [true, true, false], type);
        // an Image of TDM has no rules
        if (type === "image") continue;
        const { rules } = await convert(t, type, `<pv_name>A</pv_name>${rule}`);
        assert.deepEqual(rules.filter(({ propertyName }) => propertyName === "Alarm Border").map(({ propertyValue }) => propertyValue), ["false"], type);
    }
});

test("a Thermometer draws the border of an alarm only if it is sensitive to alarms", async t => {
    for (const isSensitive of [true, false]) {
        const tdl = await convert(t, "thermometer", `<pv_name>A</pv_name><border_alarm_sensitive>${isSensitive}</border_alarm_sensitive>`);
        const display = await openLiveDisplay(t, { "ca://A": { value: 5, severity: 0 } }, [tdl]);
        const outlineWith = async severity => {
            display.ioc.set("ca://A", { value: 5, severity });
            await display.settle();
            return /[";]outline:([^;"]*)/.exec(renderToStaticMarkup(display.get(tdl.widgetKey).getElement()))[1];
        };
        const normal = await outlineWith(0);
        for (const severity of [1, 2, 3]) assert.equal(await outlineWith(severity) !== normal, isSensitive, `${isSensitive}, severity ${severity}`);
    }
});
