// What the converter makes of the controls, the scales and the plots of Phoebus where one property is not simply another
// one in TDM. tests/integration/phoebus-controls.cjs operates the converted controls with the mouse.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { Log } = require("../dist/common/Log");
const { openDisplay } = require("./support/renderer.cjs");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");

const xml = properties => Object.entries(properties).map(([name, value]) => `<${name}>${value}</${name}>`).join("");

async function convertWidget(t, widget, outerMacros) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-phoebus-"));
    t.after(() => removeFolder(folder));
    const file = join(folder, "a.bob");
    writeFileSync(file, `<display version="2.0.0">${widget}</display>`);
    return Object.values((await FileReader.readTdlFile(file, undefined, undefined, false, [], outerMacros)).tdl)[1];
}

const convert = (t, type, properties = {}, content = "") => convertWidget(t, `<widget type="${type}" version="2.0.0">${xml(properties)}${content}</widget>`);
/** A widget of BOY, which came before Phoebus */
const convertOld = (t, type, properties = {}, content = "") => (
    convertWidget(t, `<widget typeId="org.csstudio.opibuilder.widgets.${type}" version="1.0.0">${xml(properties)}${content}</widget>`)
);

const items = (...names) => `<items_from_pv>false</items_from_pv><items>${names.map(name => `<item>${name}</item>`).join("")}</items>`;
const color = (red, green, blue) => `<color red="${red}" green="${green}" blue="${blue}"/>`;
const rulesOf = ({ rules }) => rules.map(({ boolExpression, propertyName, propertyValue }) => [boolExpression, propertyName, propertyValue]);
const warnings = t => t.mock.method(Log, "warn", () => {});

// ------------------------- buttons -------------------------

test("a widget that is disabled for ever writes nothing", async t => {
    const disabled = { pv_name: "SR:X", enabled: false };
    // nothing is written to a calculation
    for (const type of ["bool_button", "checkbox", "slide_button", "choice", "combo", "radio", "spinner", "scaledslider", "scrollbar"]) {
        assert.deepEqual((await convert(t, type, disabled)).channelNames, ["[SR:X]"], type);
        assert.deepEqual((await convert(t, type, { ...disabled, enabled: true })).channelNames, ["SR:X"], type);
    }
    const entry = await convert(t, "textentry", { ...disabled, precision: 3, horizontal_alignment: 2 });
    assert.deepEqual([entry.type, entry.channelNames, entry.text.scale, entry.text.horizontalAlign], ["TextUpdate", ["SR:X"], 3, "flex-end"]);
    const actions = '<actions><action type="write_pv"><description>Go</description><pv_name>A</pv_name><value>1</value></action></actions>';
    const button = await convert(t, "action_button", disabled, actions);
    assert.deepEqual([button.actions, button.text.text], [[], "Go"]);
});

test("a text entry and a spinner with binary numbers can be operated, with angles they only show the value", async t => {
    const warn = warnings(t);
    const open = async (type, format, enabled = true) => {
        const { type: tdlType, channelNames, text } = await convert(t, type, { pv_name: "SR:X", format, precision: 8, enabled });
        return [tdlType, channelNames[0], text.format, text.scale];
    };
    assert.deepEqual(await open("textentry", 10), ["TextEntry", "SR:X", "binary", 8]);
    assert.deepEqual(await open("spinner", 10), ["Spinner", "SR:X", "binary", 8]);
    assert.equal(warn.mock.callCount(), 0);
    // a disabled one still shows binary numbers
    assert.deepEqual(await open("textentry", 10, false), ["TextUpdate", "SR:X", "binary", 8]);
    assert.deepEqual(await open("spinner", 10, false), ["Spinner", "[SR:X]", "binary", 8]);
    for (const format of [8, 9]) {
        assert.deepEqual(await open("textentry", format), ["TextUpdate", "SR:X", "default", 8]);
        assert.match(warn.mock.calls.at(-1).arguments.join(" "), /TDM cannot read a number in this format/);
    }
});

const rule = (property, value) => `<rules><rule name="r" prop_id="${property}" out_exp="false"><exp bool_exp="pv0==1"><value>${value}</value></exp><pv_name>A</pv_name></rule></rules>`;

test("a rule that enables and disables a control becomes the rule Disabled", async t => {
    const warn = warnings(t);
    const actions = '<actions><action type="write_pv"><description>Go</description><pv_name>A</pv_name><value>1</value></action></actions>';
    const types = { bool_button: "BooleanButton", checkbox: "CheckBox", slide_button: "SlideButton", choice: "ChoiceButton", combo: "ComboBox", radio: "RadioButton", spinner: "Spinner", scaledslider: "ScaledSlider", textentry: "TextEntry", action_button: "ActionButton" };
    for (const [bobType, type] of Object.entries(types)) {
        const convertRule = async (enabled, content, properties = {}) => {
            const tdl = await convert(t, bobType, { pv_name: "SR:X", enabled, ...properties }, content + (type === "ActionButton" ? actions : ""));
            assert.equal(tdl.type, type);
            assert.equal(type === "ActionButton" ? tdl.actions[0].type : tdl.channelNames[0], type === "ActionButton" ? "WritePV" : "SR:X", type);
            return [tdl.text.disabled, rulesOf(tdl).filter(([, name]) => name === "Disabled")];
        };
        assert.deepEqual(await convertRule(true, rule("enabled", false)), [undefined, [["[A] == 1", "Disabled", "true"]]], type);
        assert.deepEqual(await convertRule(false, rule("enabled", true)), [true, [["[A] == 1", "Disabled", "false"]]], type);
        // a rule for something else does not touch it
        assert.deepEqual(await convertRule(false, rule("enabled", true).replace("</rules>", "") + rule("width", 77).replace("<rules>", "")), [true, [["[A] == 1", "Disabled", "false"]]], type);
        assert.equal(warn.mock.callCount(), 0, type);
    }
    // a menu of texts for a local PV is an action button
    const menu = await convert(t, "combo", { pv_name: 'loc://X("a")', enabled: false }, rule("enabled", true) + items("a", "b"));
    assert.deepEqual([menu.type, menu.actions.length, menu.text.disabled, rulesOf(menu).at(-1)], ["ActionButton", 2, true, ["[A] == 1", "Disabled", "false"]]);
    // a macro from outside is not known here
    assert.equal((await convert(t, "checkbox", { pv_name: "SR:X", enabled: "$(PERMIT)" })).channelNames[0], "SR:X");
    assert.match(warn.mock.calls[0].arguments.join(" "), /"enabled"/);
});

test("a rule can calculate whether a control is enabled, other numbers than 1 and 0 leave it as in the file", async t => {
    const warn = warnings(t);
    const convertRule = async (enabled, expression) => {
        const tdl = await convert(t, "checkbox", { pv_name: "SR:X", enabled }, rule("enabled", expression).replace('out_exp="false"', 'out_exp="true"').replace("value>", "expression>").replace("/value>", "/expression>"));
        return [tdl.text.disabled, ...rulesOf(tdl).map(([condition, , value]) => `${condition}: ${value}`)];
    };
    assert.deepEqual(await convertRule(false, "pvInt0"), [true, "[A] == 1 and fix([A]) == 1: false"]);
    assert.deepEqual(await convertRule(true, "0"), [undefined, "[A] == 1: true"]);
    assert.deepEqual(await convertRule(false, "5"), [true]);
    assert.equal(warn.mock.callCount(), 0);
    // these are neither true nor false, so the control stays as it is in the file
    for (const expression of ["pv0", "pvStr0"]) {
        assert.deepEqual(await convertRule(false, expression), [true], expression);
        assert.match(warn.mock.calls.at(-1)?.arguments.join(" ") ?? "", /neither true nor false/, expression);
    }
});

test("a control that is disabled in the file stays disabled if TDM cannot have the rule that enables it", async t => {
    const warn = warnings(t);
    const enable = condition => `<rule name="r" prop_id="enabled" out_exp="false"><exp bool_exp="${condition}"><value>true</value></exp><pv_name>A</pv_name></rule>`;
    const known = enable("pv0==1"), unknown = enable("pvStr0.startswith('RUN')");
    /** What the operator can write */
    const written = async (enabled, rules, A) => {
        const tdl = await convert(t, "textentry", { x: 10, y: 20, width: 100, height: 30, pv_name: "SET", enabled }, `<rules>${rules}</rules>`);
        const display = await openLiveDisplay(t, { "ca://SET": { type: "LONG" }, "ca://A": { type: "LONG", value: A } }, [tdl], { canvas: { phoebus: true } });
        await display.settle();
        display.operator.enter(display.find(tdl.widgetKey, "input"), "47");
        return (await display.writes()).map(([, value]) => Number(value));
    };
    assert.deepEqual(await written(false, unknown, 1), []);
    assert.match(warn.mock.calls.map(({ arguments: texts }) => texts.join(" ")).join(), /Skip converting rule "r"/);
    // the other rule still enables it
    assert.deepEqual(await written(false, known + unknown, 0), []);
    assert.deepEqual(await written(false, known + unknown, 1), [47]);
    assert.deepEqual(await written(true, unknown, 1), [47]);
});

test("the log names the rules that are missing beside the one for enabled", async t => {
    const warn = warnings(t);
    await convert(t, "checkbox", { pv_name: "SR:X", enabled: false }, rule("enabled", true).replace("</rules>", "") + rule("tooltip", "a").replace("<rules>", ""));
    assert.match(warn.mock.calls.map(({ arguments: texts }) => texts.join(" ")).join(), /"tooltip"/);
});

test("the buttons of a power supply are enabled as in Phoebus", async t => {
    const { type, text, rules: [ruleTdl, ...others] } = await convert(t, "action_button", {}, `<rules><rule name="r" prop_id="enabled" out_exp="false">
        <exp bool_exp="pvStr0==&quot;ON&quot;"><value>false</value></exp><exp bool_exp="pvStr0==&quot;STANDBY&quot;"><value>true</value></exp><pv_name>PS:state_rb</pv_name></rule></rules>`);
    assert.deepEqual([type, text.disabled, others, ruleTdl.propertyName, ruleTdl.propertyValue], ["ActionButton", undefined, [], "Disabled", "true"]);
    for (const [pv, isDisabled] of [
        [{ type: "ENUM", labels: ["OFF", "STANDBY", "ON"], value: 2 }, true], [{ type: "ENUM", labels: ["OFF", "STANDBY", "ON"], value: 1 }, false],
        [{ type: "STRING", value: "ON" }, true], [{ type: "STRING", value: "STANDBY" }, false],
    ]) {
        const display = await openLiveDisplay(t, { "ca://PS:state_rb": pv }, [widgetTdl("ActionButton", "Button", { text: { phoebus: true }, rules: [ruleTdl] })], { canvas: { phoebus: true } });
        await display.settle();
        assert.equal(display.get("Button").isDisabled(), isDisabled, `${pv.type} ${pv.value}`);
    }
});

test("no rule enables a control that would write something else than in Phoebus", async t => {
    warnings(t);
    const both = rule("pv_name", "loc://Y").replace("</rules>", "") + rule("enabled", true).replace("<rules>", "");
    const local = await convert(t, "checkbox", { pv_name: "loc://X(0)", enabled: false }, both);
    assert.deepEqual([local.text.disabled, rulesOf(local)], [true, []]);
    assert.equal((await convert(t, "checkbox", { pv_name: "SR:X", enabled: false }, both)).channelNames[0], "[SR:X]");
});

test("a control writes nothing if TDM cannot tell what it writes", async t => {
    const warn = warnings(t);
    const namesOf = async (type, properties, content) => (await convert(t, type, { pv_name: "SR:X", ...properties }, content)).channelNames[0];
    for (const [properties, content] of [[{}, rule("pv_name", "SR:Y")], [{ bit: "$(BIT=4)" }]]) {
        warn.mock.resetCalls();
        assert.equal(await namesOf("checkbox", properties, content), "[SR:X]");
        assert.match(warn.mock.calls[0].arguments.join(" "), /only shows its value/);
        assert.equal((await convert(t, "textentry", { pv_name: "SR:X", ...properties }, content)).type, "TextUpdate");
    }
    assert.equal(await namesOf("checkbox", {}, rule("bit", 3)), "SR:X");
    assert.equal(await namesOf("spinner", { increment: "$(STEP)" }), "[SR:X]");
    // the limits in the file do not matter if the PV has some
    for (const limits_from_pv of [true, false]) assert.equal(await namesOf("scaledslider", { maximum: "$(MAX=5)", limits_from_pv }), limits_from_pv ? "SR:X" : "[SR:X]");
    // hours and degrees
    for (const format of [7, 8, 9, 10]) {
        const isRadian = format === 8 || format === 9;
        assert.equal((await convert(t, "textentry", { pv_name: "SR:X", format })).type, isRadian ? "TextUpdate" : "TextEntry");
        assert.equal(await namesOf("spinner", { format }), isRadian ? "[SR:X]" : "SR:X");
    }
});

test("the macros of the display are filled in where TDM keeps a number or a switch", async t => {
    const convertWith = async (macros, type, properties, outerMacros) => {
        const widget = `<widget type="${type}" version="2.0.0">${xml({ pv_name: "SR:$(R)", ...properties })}</widget>`;
        return convertWidget(t, `<macros>${xml(macros)}</macros>${widget}`, outerMacros);
    };
    const macros = { R: "X", BIT: "3", PERMIT: "false", BASE: "$(BIT)", W: "$(W=77)", ASK: "0" };
    const box = await convertWith(macros, "checkbox", { bit: "$(BASE)", x: "$(LEFT=40)", width: "$(W)", height: "$(UNKNOWN)", show_confirm_dialog: "$(ASK)", label: "$(R)" });
    assert.deepEqual([box.channelNames, box.text.bit, box.style.left, box.style.width, box.style.height, box.text.confirmOnWrite], [["SR:$(R)"], 3, 40, 77, 20, false]);
    // the texts keep them
    assert.equal(box.text.text, "$(R)");
    assert.deepEqual((await convertWith(macros, "checkbox", { enabled: "$(PERMIT)" })).channelNames, ["[SR:$(R)]"]);
    warnings(t);
    // the display that opens this one can choose another bit, but the File Converter does not know it
    const bitOf = async (macros, bit, outerMacros) => {
        const { channelNames, text } = await convertWith(macros, "checkbox", { bit }, outerMacros);
        return [channelNames[0], text.bit];
    };
    assert.deepEqual(await bitOf({ BIT: "$(BIT=3)" }, "$(BIT)"), ["[SR:$(R)]", 3]);
    assert.deepEqual(await bitOf({ BIT: "$(BIT=3)" }, "$(BIT)", []), ["SR:$(R)", 3]);
    assert.deepEqual(await bitOf({ BIT: "$(BIT=3)" }, "$(BIT)", [["BIT", "5"]]), ["SR:$(R)", 5]);
    assert.deepEqual(await bitOf({ BIT: "3" }, "$(BIT)", [["BIT", "5"]]), ["SR:$(R)", 3]);
    assert.deepEqual(await bitOf({}, "$(BIT=4)", [["N", "5"], ["BIT", "$(N)"]]), ["SR:$(R)", 5]);
    // as in Phoebus, a macro that does not exist gives the default
    assert.deepEqual(await bitOf({}, "$(BIT)", []), ["SR:$(R)", 0]);
    assert.deepEqual((await convertWith({}, "checkbox", { enabled: "$(PERMIT)" }, [["PERMIT", "false"]])).channelNames, ["[SR:$(R)]"]);
});

test("the settings of a trace, an axis or a region can be macros, too", async t => {
    const values = { ON: "true", OFF: "false", LOW: "7", HIGH: "15" };
    const axis = "<autoscale>$(OFF)</autoscale><log_scale>$(ON)</log_scale><minimum>$(LOW)</minimum><maximum>$(HIGH)</maximum><show_grid>$(ON)</show_grid>";
    const trace = (name, visible) => `<trace><name>${name}</name><y_pv>$(P):${name}</y_pv><axis>0</axis><line_width>$(LOW)</line_width><point_size>$(HIGH)</point_size><visible>${visible}</visible></trace>`;
    const plot = `<widget type="xyplot" version="3.0.0"><x_axis>${axis}</x_axis><y_axes><y_axis>${axis}</y_axis></y_axes><traces>${trace("a", "$(ON)")}${trace("b", "$(OFF)")}</traces></widget>`;
    const region = visible => `<roi>${xml({ interactive: visible, x_pv: "$(P):X", y_pv: "Y", width_pv: "W", height_pv: "H" })}</roi>`;
    const image = `<widget type="image" version="2.0.0"><limits_from_pv>true</limits_from_pv><rois>${region("$(OFF)")}${region("$(ON)")}</rois></widget>`;
    for (const [widget, look] of [
        [plot, ({ xAxis, yAxes, channelNames }) => [xAxis, yAxes, channelNames]],
        [image, ({ regionsOfInterest }) => regionsOfInterest],
    ]) {
        const literal = look(await convertWidget(t, Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`$(${name})`, value), widget), []));
        assert.deepEqual(look(await convertWidget(t, `<macros>${xml(values)}</macros>${widget}`, [])), literal);
        assert.deepEqual(look(await convertWidget(t, widget, Object.entries(values))), literal);
        // the PV names keep them
        assert.match(JSON.stringify(literal), /\$\(P\):/);
    }
    assert.equal((await convertWidget(t, image, Object.entries(values))).regionsOfInterest.length, 1);
    // a macro for another display can have the name of a setting
    const opener = '<widget type="action_button" version="3.0.0"><actions><action type="open_display"><file>a.bob</file><macros><visible>$(P)</visible></macros></action></actions></widget>';
    assert.deepEqual((await convertWidget(t, opener, [])).actions[0].externalMacros, [["visible", "$(P)"]]);
});

test("the text of a button is wrapped if there is space for two lines", async t => {
    const wraps = async (properties, content) => (await convert(t, "action_button", properties, content)).text.wrapWord;
    assert.equal(await wraps({ text: "Open the valve", height: 40 }), true);
    assert.equal(await wraps({ text: "Open the valve", height: 30 }), false);
    assert.equal(await wraps({ text: "Open the valve", height: 30 }, '<font><font family="Sans" style="REGULAR" size="10"/></font>'), true);
    // line breaks in the text are kept
    assert.equal(await wraps({ text: "Open\nthe valve", height: 40 }), false);
    // turned to the side, the width is the height of the text
    assert.equal(await wraps({ text: "Open the valve", width: 20, height: 100, rotation_step: 1 }), false);
});

test("of a long text the start is shown", async t => {
    const align = async (type, properties) => (await convert(t, type, { width: 100, ...properties })).text.horizontalAlign;
    const long = "GevTimestampControlLatchReset";
    assert.equal(await align("action_button", { text: long }), "flex-start");
    assert.equal(await align("action_button", { text: `Reset\n${long}` }), "flex-start");
    assert.equal(await align("action_button", { text: "Reset" }), "center");
    assert.equal(await align("action_button", { text: long, width: 300 }), "center");
    // the width is that of the text, which is turned here
    assert.equal(await align("action_button", { text: long, height: 300, width: 30, rotation_step: 1 }), "center");
    // it is wrapped, or its length is not known
    assert.equal(await align("action_button", { text: "Open the first valve of all", height: 40 }), "center");
    assert.equal(await align("action_button", { text: `Open ${long}`, height: 40 }), "flex-start");
    assert.equal(await align("action_button", { text: "$(DEVICE)$(SUBDEVICE)$(SIGNAL)" }), "center");
    // the light stays in view
    assert.equal(await align("bool_button", { on_label: "Acquisition", show_led: false }), "center");
    assert.equal(await align("bool_button", { on_label: "Acquisition on", show_led: true }), "flex-start");
    // capital letters are wide
    assert.equal(await align("action_button", { text: "MMMMWWWW", width: 78 }), "flex-start");
    assert.equal(await align("action_button", { text: "illi till", width: 40 }), "center");
});

test("the arrow of a menu does not cover a text", async t => {
    const action = '<action type="write_pv"><pv_name>A</pv_name><value>1</value></action>';
    const align = async (properties, number) => (await convert(t, "action_button", properties, `<actions>${action.repeat(number)}</actions>`)).text.horizontalAlign;
    // there is only space for the text
    assert.deepEqual([await align({ text: "Timing", width: 50 }, 1), await align({ text: "Timing", width: 50 }, 2)], ["center", "flex-start"]);
    assert.equal(await align({ text: "Timing", width: 80 }, 2), "center");
    // a transparent button lies over the text of another widget
    assert.equal(await align({ text: "", transparent: true, width: 100 }, 2), "flex-end");
    assert.equal(await align({ text: "Timing", transparent: true, width: 100 }, 2), "center");
});

test("a disconnected Phoebus Boolean button shows the OFF label and 40% of the OFF color", async t => {
    const off = color(115, 223, 255);
    const tdl = await convert(t, "bool_button", { x: 192, y: 166, pv_name: "JOG", show_led: false, mode: 1, off_label: "JogR", on_label: "Running" },
        `<off_color>${off}</off_color><background_color>${off}</background_color><on_color>${color(92, 178, 204)}</on_color>`);
    const display = await openLiveDisplay(t, { "ca://JOG": { type: "LONG", value: 1 } }, [tdl], { canvas: { phoebus: true } });
    const button = display.get(tdl.widgetKey);
    const check = async (label, color) => {
        await display.settle();
        assert.equal(display.text(tdl.widgetKey), label);
        assert.equal(button.calcItemColor().replaceAll(" ", ""), color);
    };
    await check("Running", "rgba(92,178,204,1)");
    display.ioc.disconnect("ca://JOG");
    await check("JogR", "rgba(115,223,255,0.4)");
    assert.equal(display.element(tdl.widgetKey).style.backgroundColor, "transparent");
    display.ioc.reconnect("ca://JOG", { value: 0 });
    await check("JogR", "rgba(115,223,255,1)");
    assert.equal(display.element(tdl.widgetKey).style.backgroundColor, tdl.style.backgroundColor);
});

test("the text of Boolean and choice buttons can be read on their color", async t => {
    const [white, black, grey] = ["rgba(255, 255, 255, 1)", "rgba(0, 0, 0, 1)", "rgba(51, 51, 51, 1)"];
    // the color in the file has no effect in Phoebus
    const colors = (others) => Object.entries({ foreground_color: [0, 0, 255], ...others }).map(([name, rgb]) => `<${name}>${color(...rgb)}</${name}>`).join("");
    const [blue, red, green] = [[0, 0, 150], [255, 0, 0], [0, 200, 0]];
    const textOf = async (type, properties, others) => {
        const tdl = await convert(t, type, { pv_name: "SR:X", ...properties }, colors(others));
        return [tdl.style.color, rulesOf(tdl)];
    };
    assert.deepEqual(await textOf("bool_button", {}, { background_color: blue, off_color: green, on_color: green }), [white, []]);
    assert.deepEqual(await textOf("bool_button", { show_led: false }, { background_color: blue, off_color: green, on_color: green }), [black, []]);
    // off and on need different ones
    const text = ["Text Color", grey];
    assert.deepEqual(await textOf("bool_button", { show_led: false }, { off_color: red }), [white, [["bitAnd(fix([SR:X]), 1) != 0", ...text]]]);
    assert.deepEqual(await textOf("bool_button", { show_led: false, bit: 5 }, { off_color: red }), [white, [["bitAnd(fix([SR:X]), 32) != 0", ...text]]]);
    assert.deepEqual((await textOf("bool_button", { show_led: false, bit: -1 }, { off_color: red }))[1].at(-1), ["abs([SR:X]) >= 1", ...text]);

    assert.deepEqual(await textOf("choice", {}, { background_color: blue, selected_color: red }), [white, []]);
    // TDM has one text color for all buttons
    assert.deepEqual(await textOf("choice", {}, { background_color: blue }), ["rgba(0, 0, 255, 1)", []]);
});

test("a selected choice button is darker than another one with the same color", async t => {
    const { text } = await convert(t, "choice", {}, `<background_color>${color(100, 200, 0)}</background_color><selected_color>${color(100, 200, 0)}</selected_color>`);
    assert.deepEqual([text.unselectedBackgroundColor, text.selectedBackgroundColor], ["rgba(100, 200, 0, 1)", "rgba(87, 174, 0, 1)"]);
});

test("a button can show the value of its PV", async t => {
    const button = await convert(t, "action_button", { text: "$(pv_value)", pv_name: "loc://a(5)" });
    assert.deepEqual([button.text.text, rulesOf(button)], ["", [["true", "Text", "[loc://a]"]]]);
});

test("a button without a bit number is on for every value but 0", async t => {
    for (const type of ["bool_button", "slide_button"]) {
        const tdl = await convert(t, type, { pv_name: "SR:X", bit: -1, off_label: "Off", on_label: "On" }, `<off_color>${color(4, 5, 6)}</off_color><on_color>${color(1, 2, 3)}</on_color>`);
        assert.deepEqual(rulesOf(tdl), [], type);
        const [off, on, none] = ["rgba(4, 5, 6, 1)", "rgba(1, 2, 3, 1)", "rgba(4,5,6,0.4)"];
        for (const [value, expected] of [
            [0, off], [0.9, off], [1, on], [-2, on], [1e20, on], [Infinity, on], [-Infinity, on], [[3], on], [[0], off],
            // a 64-bit integer that is no exact number. Any other text is neither on nor off.
            ["1152921504606846976", on], ["-9223372036854775808", on], ["5", none], ["abc", none], [NaN, none], [[1, 2], none], [undefined, none],
        ]) {
            const button = openDisplay([structuredClone(tdl)], { values: { "SR:X": value } }).get(tdl.widgetKey);
            assert.equal(button.calcItemColor(), expected, `${type} ${value}`);
            if (type === "bool_button") assert.equal(button.calcItemText(), expected === on ? "On" : "Off", `${value}`);
        }
    }
});

test("actions of old files, and those that open or close something", async t => {
    const convertAction = async (type, properties) => (await convert(t, "action_button", {}, `<actions><action type="${type}">${xml(properties)}</action></actions>`)).actions[0];
    const display = await convertAction("OPEN_DISPLAY", { path: "a.bob", replace: 0, description: "Details" });
    assert.deepEqual([display.type, display.fileName, display.openInSameWindow, display.label], ["OpenDisplay", "a.bob", false, "Details"]);
    const write = await convertAction("WRITE_PV", { pv_name: 'loc://a&lt;VString&gt;("x")', value: " 1" });
    assert.deepEqual([write.type, write.channelName, write.channelValue], ["WritePV", "loc://a", " 1"]);
    assert.equal((await convertAction("EXECUTE_CMD", { command: "ls", command_directory: "/opt" })).command, "/opt/ls");
    assert.equal((await convertAction("EXECUTE_CMD", { command: "ls", command_directory: "$(user.home)" })).command, "ls");
    assert.equal((await convertAction("OPEN_WEBPAGE", { hyperlink: "http://localhost/" })).url, "http://localhost/");
    assert.deepEqual(await convertAction("close_display", {}), { type: "CloseDisplayWindow", label: "Close Display", quitTDM: false });
    const file = await convertAction("open_file", { file: "b.bob" });
    assert.deepEqual([file.type, file.fileName, file.label, file.openInSameWindow], ["OpenDisplay", "b.bob", "Open File", false]);
    assert.match((await convertAction("open_file", { file: "b.pdf" })).label, /not available/);
});

test("a button that runs several actions at once in Phoebus offers them in a menu, and this is reported", async t => {
    const warn = warnings(t);
    const write = '<action type="write_pv"><description>Set</description><pv_name>A</pv_name><value>1</value></action>', open = '<action type="open_display"><file>a.bob</file></action>';
    const convertActions = async attribute => (await convert(t, "action_button", {}, `<actions ${attribute}>${write}${open}${write}</actions>`)).actions.map(({ type, label }) => [type, label]);
    const menu = [["WritePV", "Set"], ["OpenDisplay", "Open Display"], ["WritePV", "Set"]];
    assert.deepEqual(await convertActions(""), menu);
    assert.equal(warn.mock.callCount(), 0);
    for (const attribute of ['execute_as_one="true"', 'hook_all="true"']) {
        assert.deepEqual(await convertActions(attribute), menu);
        assert.match(warn.mock.calls.at(-1).arguments.join(" "), /all its actions/);
    }
});

test("each action keeps its place in the menu", async t => {
    warnings(t);
    const write = '<action type="write_pv"><pv_name>A</pv_name><value>1</value></action>';
    for (const [type, expected] of [["OPEN_PHOEBUS", "OpenDisplay"], ["open_phoebus", "OpenDisplay"], ["PLAY_WAV", "ExecuteCommand"]]) {
        const { actions, text } = await convert(t, "action_button", {}, `<actions><action type="${type}"><file>child.bob</file></action>${write}</actions>`);
        assert.deepEqual([actions.map(action => action.type), text.text], [[expected, "WritePV"], "Choose 1 of 2"], type);
    }
});

test("the controls of old files, with other names for some properties", async t => {
    const names = await convertOld(t, "choiceButton", {}, "<items><s>Low</s><s>High</s></items>");
    assert.deepEqual([names.type, names.itemNames, names.itemValues], ["ChoiceButton", ["Low", "High"], [0, 1]]);
    for (const type of ["spinner", "scaledslider", "scrollbar"]) {
        assert.equal((await convertOld(t, type, { step_increment: 2.5 })).text.stepSize, 2.5, type);
    }
    // without the light it had its background color, and a darker one while it was pressed
    const background = `<background_color>${color(0, 100, 200)}</background_color>`;
    assert.deepEqual((await convertOld(t, "BoolButton", { show_led: false }, background)).itemColors, ["rgba(0, 100, 200, 1)", "rgba(0, 80, 160, 1)"]);
    assert.deepEqual((await convertOld(t, "BoolButton", { show_led: true }, background)).itemColors, ["rgba(60, 100, 60, 1)", "rgba(60, 255, 60, 1)"]);
    assert.match((await convertOld(t, "TextInput", { transparent: true })).style.backgroundColor, /, 0\)$/);
    const tank = await convertOld(t, "tank", { show_scale: false }, `<color_fillbackground>${color(1, 2, 3)}</color_fillbackground>`);
    assert.deepEqual([tank.text.containerColor, tank.text.showLabels], ["rgba(1, 2, 3, 1)", false]);
    assert.equal((await convertOld(t, "meter", { show_value_label: false })).text.showPvValue, false);
    const action = message => `<actions><action type="WRITE_PV"><pv_name>A</pv_name><value>1</value><confirm_message>${message}</confirm_message></action></actions>`;
    const asks = async message => (await convert(t, "action_button", {}, action(message))).actions[0].confirmOnWrite;
    assert.deepEqual([await asks("Really?"), await asks(" ")], [true, false]);
});

// ------------------------- choices -------------------------

test("the values of choices are the index of an item, or the numbers in the list of a combo box", async t => {
    const warn = warnings(t);
    for (const type of ["choice", "radio", "combo"]) {
        const tdl = await convert(t, type, {}, items("A", "B", "C", "D"));
        assert.deepEqual([tdl.itemNames, tdl.itemValues, tdl.itemColors.length], [["A", "B", "C", "D"], [0, 1, 2, 3], 4], type);
        assert.ok(tdl.itemColors.every(color => typeof color === "string"));
        // what they write is in phoebus-choices.test.cjs
        assert.equal(tdl.text.useChannelItems, false, type);
        assert.equal((await convert(t, type)).text.useChannelItems, true, type);
    }
    assert.equal(warn.mock.callCount(), 0);
    assert.deepEqual((await convert(t, "combo", {}, items("10", "20", " 2.5e1 "))).itemValues, [10, 20, 25]);
    assert.deepEqual((await convert(t, "combo", {}, items("0", "50", "n/a"))).itemValues, [0, 50, "n/a"]);
    assert.deepEqual((await convert(t, "combo", {}, items("$(LOW)", "50"))).itemValues, ["$(LOW)", 50]);
    assert.deepEqual((await convert(t, "radio", {}, items("10", "20", "50"))).itemValues, [0, 1, 2]);
    assert.deepEqual((await convert(t, "choice", {}, items("10", "20", "50"))).itemValues, [0, 1, 2]);
});

test("a choice for a local PV with a text becomes a menu that writes texts", async t => {
    const text = 'loc://zone$(P)&lt;VString&gt;("All")', confirm = { show_confirm_dialog: true, password: "x" };
    for (const type of ["combo", "choice", "radio"]) {
        const menu = await convert(t, type, { pv_name: text, x: 5, width: 130, ...confirm }, items("Ring", "All"));
        assert.deepEqual([menu.type, menu.style.left, menu.style.width, menu.channelNames], ["ActionButton", 5, 130, ['loc://zone$(P) = "All"']], type);
        assert.deepEqual(rulesOf(menu), [["true", "Text", "[loc://zone$(P)]"]], type);
        const action = value => ({
            type: "WritePV", label: value, channelName: "loc://zone$(P)", channelValue: value, confirmOnWrite: true, confirmOnWriteUsePassword: true, confirmOnWritePassword: "x",
        });
        assert.deepEqual(menu.actions, [action("Ring"), action("All")], type);
        const disabled = await convert(t, type, { pv_name: text, enabled: false }, items("Ring", "All"));
        assert.deepEqual([disabled.actions, rulesOf(disabled)], [[], rulesOf(menu)], type);
        // a number, or an enum
        warnings(t);
        for (const pv_name of ["loc://a(5)", "loc://a", 'loc://a&lt;VEnum&gt;(1, "Ring", "All")', "SR:X"]) {
            assert.notEqual((await convert(t, type, { pv_name }, items("Ring", "All"))).type, "ActionButton", type + pv_name);
        }
    }
});

test("radio buttons stand below each other if two do not fit in a row", async t => {
    const direction = async (width, properties, ...names) => (await convert(t, "radio", { width, ...properties }, items(...names))).text.direction;
    assert.equal(await direction(300, {}, "One", "Two"), "horizontal");
    assert.equal(await direction(90, {}, "Integral", "Proportional"), "vertical");
    assert.equal(await direction(300, { horizontal: false }, "One", "Two"), "vertical");
    assert.equal(await direction(40, {}, "Single"), "horizontal");
});

// ------------------------- scales -------------------------

test("meters, thermometers and check boxes have the proportions of Phoebus", async t => {
    const meter = await convert(t, "meter", {}, `<foreground_color>${color(9, 8, 7)}</foreground_color>`);
    assert.deepEqual([meter.text.angleRange, meter.text.dialColor, meter.style.color], [140, "rgba(9, 8, 7, 1)", "rgba(9, 8, 7, 1)"]);
    // the space below the dial: the value, and the thick end of the pointer
    const spaceBelow = async properties => (100 - (await convert(t, "meter", properties)).text.dialPercentage) / 100 * (properties.height ?? 120);
    assert.ok(await spaceBelow({}) > 14 + 5 && await spaceBelow({}) < 30);
    assert.ok(await spaceBelow({ height: 60 }) > 14 + 5);
    assert.ok(await spaceBelow({ show_value: false }) < 10);
    const thermometer = async (width, height) => {
        const { text, style } = await convert(t, "thermometer", { width, height });
        assert.match(style.backgroundColor, /, 0\)$/);
        return [text.bulbDiameter, text.tubeWidth];
    };
    assert.deepEqual([await thermometer(40, 160), await thermometer(20, 60), await thermometer(100, 100), await thermometer(80, 30)], [[40, 20], [20, 10], [40, 20], [30, 20]]);
    // the box grows with the font
    const font = size => `<font><font family="Sans" style="REGULAR" size="${size}"/></font>`;
    assert.deepEqual([(await convert(t, "checkbox")).text.size, (await convert(t, "checkbox", {}, font(21))).text.size], [17, 26]);
});

test("the labels of a slider have about the distance of Phoebus", async t => {
    const intervals = async properties => (await convert(t, "scaledslider", properties)).text.numTickIntervals;
    assert.equal(await intervals({}), 10);
    assert.equal(await intervals({ width: 200, major_tick_step_hint: 100 }), 2);
    assert.equal(await intervals({ width: 55, height: 200, horizontal: false }), 5);
    for (const major_tick_step_hint of [0, 5000, "$(M)"]) {
        const count = await intervals({ major_tick_step_hint });
        assert.ok(count >= 1 && Number.isFinite(count), `${major_tick_step_hint}`);
    }
});

test("limits that are no range are replaced like in Phoebus", async t => {
    const limits = async (type, minimum, maximum) => {
        const { minPvValue, maxPvValue } = (await convert(t, type, { limits_from_pv: false, minimum, maximum })).text;
        return [minPvValue, maxPvValue];
    };
    for (const type of ["scaledslider", "scrollbar"]) {
        assert.deepEqual([await limits(type, 50, -50), await limits(type, 5, 5), await limits(type, -50, 50)], [[0, 100], [0, 100], [-50, 50]], type);
    }
    assert.deepEqual([await limits("progressbar", 0, 0), await limits("progressbar", 5, 5), await limits("progressbar", 5, 6)], [[0, 100], [0, 100], [5, 6]]);
    assert.deepEqual([await limits("tank", 0, 0), await limits("tank", 5, 5), await limits("tank", -1, 1)], [[0, 10], [0, 10], [-1, 1]]);
    // without a useful increment a slider moves in steps of 1, a scroll bar does not move
    const step = async (type, increment) => (await convert(t, type, { increment })).text.stepSize;
    assert.deepEqual([await step("scaledslider", 0), await step("scrollbar", 0), await step("scrollbar", 0.5)], [1, 0, 0.5]);
});

// ------------------------- plots -------------------------

const trace = properties => `<trace>${xml({ x_pv: "", ...properties })}</trace>`;
const yAxis = title => `<y_axes><y_axis><title>${title}</title></y_axis></y_axes>`;

test("traces have the names of Phoebus", async t => {
    const traces = `<traces>${trace({ name: "$(traces[1].y_pv)", y_pv: "a" })}${trace({ y_pv: "loc://b(1, 2)" })}${trace({ name: "Orbit $(P)", y_pv: "c" })}${trace({ name: "", y_pv: "d" })}</traces>`;
    for (const type of ["xyplot", "stripchart"]) {
        const { yAxes, channelNames } = await convert(t, type, {}, yAxis("Current") + traces);
        // without a name there is only the title of the axis
        assert.deepEqual(yAxes.map(({ label }) => label), ["loc://b(1, 2)", "loc://b(1, 2)", "Orbit $(P)", "Current"], type);
        assert.deepEqual(channelNames.filter(name => name !== ""), ["a", "loc://b = [1, 2]", "c", "d"], type);
        assert.ok(yAxes.every(axis => !("channelName" in axis) && !("visible" in axis)));
    }
});

test("the types of a trace", async t => {
    const drawn = async properties => (await convert(t, "xyplot", {}, `<traces>${trace({ y_pv: "a", ...properties })}</traces>`)).yAxes.map(({ lineStyle, pointType, lineWidth }) => [lineStyle, pointType, lineWidth]);
    assert.deepEqual(await drawn({ trace_type: 0, point_type: 2 }), [["none", "circle", 1]]);
    assert.deepEqual(await drawn({ trace_type: 1, line_width: 0 }), [["solid", "none", 1]]);
    // only error bars, which TDM does not have
    assert.deepEqual(await drawn({ trace_type: 3 }), [["none", "x", 1]]);
    assert.deepEqual(await drawn({ trace_type: 3, point_type: 3 }), [["none", "diamond", 1]]);
    // a hidden trace is left out, unless a rule can show it
    assert.deepEqual(await drawn({ visible: false }), []);
    warnings(t);
    const rule = '<rules><rule name="Show" prop_id="traces[0].visible" out_exp="false"><exp bool_exp="pv0==1"><value>true</value></exp><pv_name>A</pv_name></rule></rules>';
    assert.equal((await convert(t, "xyplot", {}, `<traces>${trace({ y_pv: "a", visible: false })}</traces>${rule}`)).yAxes.length, 1);
});

test("the plots of old files, with numbered axes and traces", async t => {
    const convertGraph = (properties, colors) => convertOld(t, "xyGraph", {
        axis_count: 4, axis_0_axis_title: "Point", axis_0_minimum: 5, axis_0_maximum: 50, axis_0_time_format: 0, axis_1_axis_title: "mA", axis_1_maximum: 7, axis_1_auto_scale: true,
        axis_2_y_axis: false, axis_2_maximum: 8, axis_3_maximum: 9, trace_count: 2,
        trace_0_name: "$(trace_0_y_pv)", trace_0_y_pv: "A", trace_0_x_pv: "", trace_0_y_axis_index: 1, trace_0_trace_type: 0, trace_0_point_style: 6, trace_0_line_width: 3,
        trace_1_name: "Loss", trace_1_y_pv: "B", trace_1_x_pv: "X", trace_1_y_axis_index: 2, trace_1_trace_type: 2, trace_1_point_style: 3, trace_1_point_size: 4, ...properties,
    }, colors);
    const plot = await convertGraph({}, `<trace_0_trace_color>${color(1, 2, 3)}</trace_0_trace_color><plot_area_background_color>${color(4, 5, 6)}</plot_area_background_color>
        <background_color>${color(9, 9, 9)}</background_color><axis_0_axis_color>${color(7, 8, 9)}</axis_0_axis_color>
        <axis_1_scale_font><opifont.name fontName="Sans" height="9" style="1" pixels="true"/></axis_1_scale_font>`);
    assert.deepEqual([plot.type, plot.channelNames, plot.style.color, plot.style.backgroundColor, plot.style.fontSize], ["XYPlot", ["", "A", "X", "B"], "rgba(7, 8, 9, 1)", "rgba(4, 5, 6, 1)", 9]);
    assert.deepEqual([plot.xAxis.label, plot.xAxis.valMin, plot.xAxis.valMax], ["Point", 5, 50]);
    const traces = plot.yAxes.map(({ label, valMax, autoScale, lineStyle, lineWidth, pointType }) => [label, valMax, autoScale, lineStyle, lineWidth, pointType]);
    // the second axis for Y is the last one, because the one between them is for X
    assert.deepEqual(traces, [["A", 7, true, "solid", 3, "square"], ["Loss", 9, false, "none", 1, "triangle"]]);
    assert.equal(plot.yAxes[0].lineColor, "rgba(1, 2, 3, 1)");
    const strip = await convertGraph({ axis_0_time_format: 1, trace_1_x_pv: "" });
    assert.deepEqual([strip.type, strip.channelNames, strip.yAxes.map(({ label }) => label)], ["DataViewer", ["A", "B"], ["A", "Loss"]]);
});

test("a plot has the font of its scale", async t => {
    const font = size => `<scale_font><font family="Sans" style="REGULAR" size="${size}"/></scale_font>`;
    assert.equal((await convert(t, "xyplot")).style.fontSize, 14);
    assert.equal((await convert(t, "xyplot", {}, `<x_axis>${font(9)}</x_axis>`)).style.fontSize, 9);
    assert.equal((await convert(t, "xyplot", {}, `<x_axis>${font(9)}</x_axis><y_axes><y_axis>${font(11)}</y_axis></y_axes>`)).style.fontSize, 11);
});

test("a data browser looks like its file", async t => {
    const plot = "<databrowser><title>Beam</title><update_period>3.0</update_period><foreground><red>1</red><green>2</green><blue>3</blue></foreground>"
        + "<background><red>4</red><green>5</green><blue>6</blue></background><scale_font>Liberation Sans|11|3</scale_font>"
        + "<pvlist><pv><name>loc://a(5)</name></pv></pvlist></databrowser>";
    const look = { color: "rgba(1, 2, 3, 1)", backgroundColor: "rgba(4, 5, 6, 1)", fontFamily: "Liberation Sans", fontSize: 11, fontWeight: "bold", fontStyle: "italic" };
    const folder = mkdtempSync(join(tmpdir(), "tdm-phoebus-"));
    t.after(() => removeFolder(folder));
    writeFileSync(join(folder, "a.plt"), plot);
    const place = { x: 5, y: 6, width: 300, height: 200 };
    writeFileSync(join(folder, "a.bob"), `<display version="2.0.0"><widget type="databrowser" version="2.0.0">${xml({ file: "a.plt", ...place })}</widget></display>`);
    for (const name of ["a.plt", "a.bob"]) {
        const { style, text, channelNames } = Object.values((await FileReader.readTdlFile(join(folder, name))).tdl)[1];
        assert.deepEqual(Object.fromEntries(Object.keys(look).map(key => [key, style[key]])), look, name);
        assert.deepEqual([text.title, text.updatePeriod, text.singleWidget, channelNames], ["Beam", 3, name === "a.plt", ["loc://a = 5"]], name);
        if (name === "a.bob") assert.deepEqual([style.left, style.top, style.width, style.height, style.borderWidth], [5, 6, 300, 200, 0]);
    }
});

test("images keep their axis limits, direction and interactive regions", async t => {
    warnings(t);
    const roi = (properties, red = 1) => `<roi><color>${color(red, 2, 3)}</color>${xml({ x_pv: "loc://x(5)", y_pv: "Y", width_pv: "W", height_pv: "H", ...properties })}</roi>`;
    const axes = '<x_axis><title>s [m]</title><minimum>0</minimum><maximum>640</maximum></x_axis><y_axis><minimum>480</minimum><maximum>0</maximum></y_axis>';
    const region = { xPv: "loc://x = 5", yPv: "Y", widthPv: "W", heightPv: "H", color: "rgba(1, 2, 3, 1)" };
    const image = await convert(t, "image", { data_width: 640, data_height: 480 }, `${axes}<rois>${roi()}</rois>`);
    assert.deepEqual([image.text.xLabel, image.text.yLabel, image.regionsOfInterest], ["s [m]", "Y", [region]]);
    assert.deepEqual((await convert(t, "image", { limits_from_pv: true }, `<rois>${roi()}</rois>`)).regionsOfInterest, [region]);
    // in TDM moving a region writes its PVs, so one that cannot be moved in Phoebus is left out, like a hidden one
    const others = roi({ interactive: false }) + roi({ visible: false }) + roi({ x_pv: "", y_pv: "", width_pv: "", height_pv: "" }) + roi({}, 9);
    assert.deepEqual((await convert(t, "image", { limits_from_pv: true }, `<rois>${others}</rois>`)).regionsOfInterest, [{ ...region, color: "rgba(9, 2, 3, 1)" }]);
    const bounds = ({text}) => [text.axisMode, text.xMin, text.xMax, text.yMin, text.yMax];
    assert.deepEqual(bounds(image), ["fixed", 0, 640, 480, 0]);
    assert.equal((await convert(t, "image", { limits_from_pv: true }, axes)).text.axisMode, "pv");
    assert.equal((await convert(t, "image", {})).text.axisMode, "pv");
    const custom = await convert(t, "image", { data_width: 320, data_height: 240 }, axes + "<rois>" + roi() + "</rois>");
    assert.deepEqual(bounds(custom), bounds(image));
    assert.deepEqual(custom.regionsOfInterest, [region]);
    const reversed = await convert(t, "image", {}, '<x_axis><minimum>5</minimum><maximum>-3</maximum></x_axis><y_axis><minimum>-7</minimum><maximum>8</maximum></y_axis><rois>' + roi() + '</rois>');
    assert.deepEqual(bounds(reversed), ["fixed", 5, -3, -7, 8]);
    assert.deepEqual(reversed.regionsOfInterest, [region]);
    // Phoebus leaves out a limit with its default, 0 to 100 with Y upwards. The size of the data has no influence.
    const size = { data_width: 640, data_height: 480 }, y = "<y_axis><minimum>100</minimum><maximum>0</maximum></y_axis>";
    for (const [properties, content, expected] of [
        [{}, `<rois>${roi()}</rois>`, ["fixed", 0, 100, 0, 100]], [size, `<rois>${roi()}</rois>`, ["fixed", 0, 100, 0, 100]],
        [size, `${y}<rois>${roi()}</rois>`, ["fixed", 0, 100, 100, 0]], [size, "<x_axis><maximum>50</maximum></x_axis>", ["fixed", 0, 50, 0, 100]],
    ]) {
        const tdl = await convert(t, "image", properties, content);
        assert.deepEqual(bounds(tdl), expected, content);
        assert.equal(tdl.regionsOfInterest.length, content.includes("<roi>") ? 1 : 0);
    }
    // nothing tells the units, then the pixels are shown
    assert.equal((await convert(t, "image", size)).text.axisMode, "pv");
    assert.equal((await convert(t, "image", {}, "<x_axis><visible>false</visible><title>X</title></x_axis>")).text.xLabel, "");
});
