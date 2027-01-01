const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { renderToStaticMarkup } = require("react-dom/server");
const { openDisplay, widgetTdl, editing, operating, Log } = require("./support/renderer.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { bobRuleNames } = require("../dist/mainProcess/file/bobRuleNames");
// what Jython calculates for these expressions, after the changes that Phoebus makes in them
const { values: samples, results } = require("./support/phoebus-expressions.json");
const { removeFolder } = require("./support/remove-folder.cjs");

const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const pvName = name => `<pv_name>${escape(name)}</pv_name>`;
const color = (red, green, blue) => `<color red="${red}" green="${green}" blue="${blue}"/>`;

/** @param cases [expression, value] in the order of the file. The value is an expression if `isCalculated`. */
const rule = (property, cases, pvNames = ["A"], { isCalculated = false, name = "r" } = {}) => {
    const tag = isCalculated ? "expression" : "value";
    return `<rule name="${name}" prop_id="${property}" out_exp="${isCalculated}">${cases.map(([expression, value]) => (
        `<exp bool_exp="${escape(expression)}"><${tag}>${isCalculated ? escape(value) : value}</${tag}></exp>`)).join("")}${pvNames.map(pvName).join("")}</rule>`;
};
const widget = (type, content = "", rules = []) => `<widget type="${type}" version="3.0.0"><name>${type}</name>${content}<rules>${rules.join("")}</rules></widget>`;
const group = (content, rules = [], place = "") => widget("group", `<style>3</style><transparent>true</transparent>${place}${content}`, rules);

async function convert(t, content, { version = "2.0.0", template } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "tdm-phoebus-rules-"));
    t.after(() => removeFolder(dir));
    writeFileSync(join(dir, "main.bob"), `<display version="${version}">${content}</display>`);
    if (template !== undefined) writeFileSync(join(dir, "template.bob"), `<display version="2.0.0">${template}</display>`);
    return Object.values((await FileReader.readTdlFile(join(dir, "main.bob"))).tdl);
}

/** Convert a display, and return what its widgets look like with some PV values. */
async function open(t, content, options) {
    const tdls = await convert(t, content, options);
    return values => {
        const display = openDisplay(structuredClone(tdls.slice(1)), { values, canvas: structuredClone(tdls[0]) });
        return tdls.slice(1).map(({ widgetKey }) => {
            const widget = display.get(widgetKey);
            return { type: widget.getType?.(), style: widget.getAllStyle(), text: widget.getAllText() };
        });
    };
}

const isShown = ({ text }) => text.invisibleInOperation !== true;

test("an expression gives the same as in Phoebus, and nothing happens without a PV value", async t => {
    const expressions = Object.keys(results);
    const look = await open(t, expressions.map(expression => widget("label", "", [rule("x", [[expression, "777"]], ["A", "B", "T"])])).join(""));
    const calculate = values => look(values).map(({ style }) => style.left === 777 ? "1" : "0");
    const all = samples.map(([A, B, T]) => calculate({ A: Number(A), B: Number(B), T, "A.SEVR": 0 }));
    expressions.forEach((expression, index) => {
        // NaN as a whole number is 0 in Java, but not a number in mathjs
        const isComparable = ([A]) => A !== "NaN" || !expression.includes("pvInt");
        const select = result => [...result].filter((_, row) => isComparable(samples[row])).join("");
        assert.equal(select(all.map(result => result[index])), select(results[expression]), expression);
    });
    for (const missing of ["A", "B", "T"]) {
        const values = { A: 1, B: 2, T: "ON", "A.SEVR": 1 };
        delete values[missing];
        expressions.forEach((expression, index) => assert.equal(calculate(values)[index], "0", `${expression} without ${missing}`));
    }
});

test("rules that Phoebus cannot run, or TDM cannot calculate, are reported and do nothing", async t => {
    const warnings = [];
    t.mock.method(Log, "warn", (...args) => warnings.push(args.join(" ")));
    const cases = [
        ["pv0&gt;2", /";" is not allowed/], ["a>1", /"a" is not known/], ["pv0==", /"the end" is not expected/], ["(pv0==1", /"the end"/], ["", /"the end"/],
        ["pv1==1", /"pv1" is not known/], ["pv0 & 1", /pvInt0 instead of pv0/], ["pv0==1 2", /"2" is not expected/], ["pv0<==2", /"=" is not allowed/],
        ["pvInt0 & 0x10000000000000000", /64 bits/], ["pv0/0", /division by 0/], ['pvStr0.startswith("a")', /not allowed/], ["foo(pv0)", /"foo\(number\)" is not known/],
        ['pvStr0=="$(M)"', /macro/],
    ];
    for (const [expression, reason] of cases) {
        const [, label] = await convert(t, widget("label", "", [rule("x", [[expression, "777"]], ["A"], { name: "my rule" })]));
        assert.deepEqual(label.rules, [], expression);
        assert.equal(warnings.length, 1, expression);
        assert.match(warnings[0], /Skip converting rule "my rule" of Phoebus widget label "label":/);
        assert.match(warnings.pop(), reason, expression);
    }
    for (const [type, rules, reason] of [
        ["textentry", [rule("tooltip", [["pv0==1", "a"]])], /does not have the property "tooltip"/],
        ["xyplot", [rule("traces[0].visible", [["pv0==1", "false"]])], /does not have the property/],
        ["label", [rule("x", [["pv0==1", "5"]], [])], /no PV/],
        ["label", [rule("x", [["pv0==1", "5"]], ["X.VAL[0:3]"])], /"X\.VAL\[0:3\]" cannot be used/],
        ["label", [rule("text", [["true", "pvStr0 + pv0"]], ["A"], { isCalculated: true })], /needs numbers/],
        ["group", [rule("line_color", [["pv0==1", color(1, 2, 3)]])], /TDM has no rule for "line_color"/],
    ]) {
        await convert(t, widget(type, "", rules));
        assert.match(warnings.pop() ?? "", reason, type);
        assert.deepEqual(warnings, []);
    }
    // these change nothing, that is no reason for a message
    await convert(t, widget("label", "", [rule("visible", [["pv0==1", "true"]]), rule("x", [["false", "5"], ["pv0==3", "0"]])]));
    assert.deepEqual(warnings, []);
});

test("the first expression that is true gives the value, otherwise it is the one in the file", async t => {
    const look = await open(t, widget("label", "<text>file</text>", [rule("text", [["pv0>10", "big"], ["pv0>3", "file"], ["pv0>1", "small"], ["pv0==0", "none"]])]));
    for (const [A, text] of [[11, "big"], [5, "file"], [2, "small"], [1, "file"], [0, "none"], [undefined, "file"]]) assert.equal(look({ A })[0].text.text, text, `${A}`);
    // with an expression that is always true
    const other = await open(t, widget("label", "<text>file</text>", [rule("text", [["pv0==1", "one"], ["true", "other"], ["pv0==2", "never"]])]));
    for (const [A, text] of [[1, "one"], [2, "other"], [undefined, "file"]]) assert.equal(other({ A })[0].text.text, text, `${A}`);
    // two rules for the same property, the second one is stronger
    const two = await open(t, widget("label", "<text>file</text>", [rule("text", [["pv0==1", "first"]]), rule("text", [["pv0==1", "second"]], ["B"])]));
    for (const [values, text] of [[{ A: 1, B: 0 }, "first"], [{ A: 0, B: 1 }, "second"], [{ A: 1, B: 1 }, "second"], [{ A: 1 }, "first"]]) assert.equal(two(values)[0].text.text, text);
});

test("a rule changes the settings that belong to a property", async t => {
    const cases = [
        ["rectangle", "background_color", color(255, 0, 0), ({ text }) => text.fillColor, "rgba(255, 0, 0, 1)"],
        ["rectangle", "transparent", "true", ({ text }) => text.fill, false],
        ["rectangle", "line_width", "7", ({ text }) => text.lineWidth, 7],
        ["rectangle", "visible", "false", isShown, false],
        ["ellipse", "background_color", color(255, 0, 0), ({ text }) => text.fillColor, "rgba(255, 0, 0, 1)"],
        ["polyline", "line_color", color(255, 0, 0), ({ text }) => text.lineColor, "rgba(255, 0, 0, 1)"],
        ["polyline", "background_color", color(255, 0, 0), ({ text }) => text.lineColor, "rgba(255, 0, 0, 1)"],
        ["label", "horizontal_alignment", "2", ({ text }) => text.horizontalAlign, "flex-end"],
        ["label", "foreground_color", color(1, 2, 3), ({ style }) => style.color, "rgba(1, 2, 3, 1)"],
        ["textupdate", "background_color", color(1, 2, 3), ({ style }) => style.backgroundColor, "rgba(1, 2, 3, 1)"],
        ["textupdate", "enabled", "false", isShown, false],
        ["action_button", "text", "Go", ({ text }) => text.text, "Go"],
        ["bool_button", "visible", "no", isShown, false],
        ["progressbar", "maximum", "33", ({ text }) => text.maxPvValue, 33],
    ];
    for (const [type, property, value, get, expected] of cases) {
        const look = await open(t, widget(type, "<pv_name>PV</pv_name><limits_from_pv>false</limits_from_pv><points><point x=\"0\" y=\"0\"/><point x=\"9\" y=\"9\"/></points>", [rule(property, [["pv0==1", value]])]));
        assert.equal(get(look({ A: 1, PV: 5 })[0]), expected, `${type} ${property}`);
        assert.notEqual(get(look({ A: 0, PV: 5 })[0]), expected, `${type} ${property}`);
        assert.notEqual(get(look({ PV: 5 })[0]), expected, `${type} ${property}`);
    }
});

test("the value of a rule can be calculated", async t => {
    const calculated = (type, property, expression, content = "", pvNames = ["A"]) => open(t, widget(type, content, [rule(property, [["true", expression]], pvNames, { isCalculated: true })]));
    assert.equal((await calculated("rectangle", "x", "130+pv0*20", "<x>5</x>"))({ A: -2 })[0].style.left, 90);
    assert.equal((await calculated("rectangle", "x", "130+pv0*20", "<x>5</x>"))({})[0].style.left, 5);
    assert.equal((await calculated("label", "text", "pvStr0", "<text>file</text>"))({ A: "desc" })[0].text.text, "desc");
    assert.equal((await calculated("label", "text", "pvStr0", "<text>file</text>"))({})[0].text.text, "file");
    assert.equal((await calculated("label", "text", '"T " + pvStr0 + "!"'))({ A: "x" })[0].text.text, "T x!");
    assert.equal((await calculated("label", "visible", "pv0>3"))({ A: 3 })[0].text.invisibleInOperation, true);
    assert.equal((await calculated("label", "visible", "pv0>3"))({ A: 4 })[0].text.invisibleInOperation, false);
    // the macro $(pv_name) is the PV of the widget
    const checkBox = await calculated("checkbox", "label", "pvStr0", "<pv_name>X</pv_name><label>file</label>", ["$(pv_name).DESC"]);
    assert.equal(checkBox({ X: 1, "X.DESC": "the description" })[0].text.text, "the description");
});

test("a calculated picture width or height fits like that size in the file, also when both rules apply", async t => {
    const width = rule("width", [["pv0 > 0", "pv0"]], ["W"], { isCalculated: true });
    const height = rule("height", [["pv0 == 1", "72"]], ["H"]);
    const picture = (angle, w, h, rules = []) => widget("picture",
        `<x>135</x><y>135</y><width>${w}</width><height>${h}</height><rotation>${angle}</rotation><stretch_image>true</stretch_image>`, rules);
    const angles = [45, -30, 90, 180, 270];
    const look = await open(t, angles.map(angle => picture(angle, 90, 90, [height, width])).join(""));
    for (const values of [{ W: 54 }, { H: 1 }, { W: 54, H: 1 }, { W: 0, H: 1 }, {}]) {
        const w = values.W || 90, h = values.H ? 72 : 90;
        const fixed = await open(t, angles.map(angle => picture(angle, w, h)).join(""));
        const places = rows => rows.map(({ style }) => [style.left, style.top, style.width, style.height].map(n => +n.toFixed(6)));
        assert.deepEqual(places(look(values)), places(fixed({})), JSON.stringify(values));
    }
    const [, , quarter, half, threeQuarters] = look({ W: 54, H: 1 });
    for (const { style } of [quarter, threeQuarters]) {
        assert.deepEqual([style.left, style.top, style.width, style.height], [126, 144, 72, 54]);
    }
    assert.deepEqual([half.style.left, half.style.top, half.style.width, half.style.height], [135, 135, 54, 72]);
});

test("a 180 degree picture width rule does not write a second height", async t => {
    const [, picture] = await convert(t, widget("picture", "<rotation>180</rotation><width>30</width><height>30</height>", [
        rule("height", [["pv0 == 1", "24"]]),
        rule("width", [["pv0 > 0", "30 - pv0"]], ["B"], { isCalculated: true }),
    ]));
    assert.deepEqual(picture.rules.map(r => r.propertyName), ["Height", "Width"]);
    const display = openDisplay([picture], { values: { A: 1, B: 12 } });
    const { width, height } = display.get(picture.widgetKey).getAllStyle();
    assert.deepEqual([width, height], [18, 24]);
});

test("a rotated picture in a group keeps its center when it moves and resizes", async t => {
    const look = await open(t, group(widget("picture", "<x>12</x><y>10</y><width>30</width><height>30</height><rotation>45</rotation>", [
        rule("x", [["pv0 > 0", "40"]], ["X"]),
        rule("width", [["pv0 > 0", "30 - pv0"]], ["B"], { isCalculated: true }),
    ]), [], "<x>100</x><y>200</y>"));
    const { style } = look({ B: 12, X: 1 }).find(w => w.type === "Media");
    assert.ok(Math.abs(style.left + style.width / 2 - 149) < 1e-6);
    assert.ok(Math.abs(style.top + style.height / 2 - 225) < 1e-6);
    assert.ok(Math.abs(style.width / style.height - 18 / 30) < 1e-6);
    assert.ok(Math.abs((style.width + style.height) / Math.SQRT2 - 18) < 1e-6);
});

test("picture rotation and calculated height use the current size even when one input is missing", async t => {
    const look = await open(t, widget("picture", "<width>90</width><height>90</height>", [
        rule("rotation", [["pv0 == 1", "45"], ["pv0 == 2", "270"]], ["A"]),
        rule("height", [["pv0 > 0", "pv0"]], ["H"], { isCalculated: true }),
    ]));
    const geometry = values => {
        const [{ style: { left, top, width, height, transform } }] = look(values);
        return [transform, ...[left, top, width, height].map(Math.round)];
    };
    assert.deepEqual(geometry({ H: 54 }), ["rotate(0deg)", 0, 0, 90, 54]);
    assert.deepEqual(geometry({ A: 1 }), ["rotate(45deg)", 13, 13, 64, 64]);
    assert.deepEqual(geometry({ A: 1, H: 54 }), ["rotate(45deg)", 21, 13, 48, 29]);
    assert.deepEqual(geometry({ A: 2, H: 54 }), ["rotate(270deg)", 18, -18, 54, 90]);
});

test("a number of a rule can be a macro, which is written in brackets", async t => {
    const macros = "<macros><LIMIT>2</LIMIT><VALUE>300</VALUE></macros>";
    // as in the example 09_rules.bob of Phoebus
    const [canvas, label] = await convert(t, macros + widget("label", "<x>70</x>", [rule("x", [["pv0 > $(LIMIT)", "$(VALUE)"]])]));
    assert.deepEqual(label.rules.map(({ boolExpression, propertyName, propertyValue }) => [boolExpression, propertyName, propertyValue]),
        [["compareNumbers([A], [$(LIMIT)]) > 0", "X", "[$(VALUE)]"]]);
    const left = A => openDisplay([structuredClone(label)], { canvas, values: { A } }).get(label.widgetKey).getAllStyle().left;
    assert.deepEqual([left(1), left(3), left(undefined)], [70, 300, 70]);

    // the macro is only known when the display is open, or has a default value
    for (const [type, property, content, get] of [
        ["label", "width", "<width>100</width>", ({ style }) => style.width],
        ["rectangle", "line_width", "<width>100</width><height>50</height><line_width>3</line_width>", ({ text }) => text.lineWidth],
        ["scaledslider", "minimum", "<maximum>50</maximum>", ({ text }) => text.minPvValue],
        ["scaledslider", "maximum", "<maximum>50</maximum>", ({ text }) => text.maxPvValue],
        ["led", "bit", "<pv_name>A</pv_name>", ({ text }) => text.bit],
    ]) {
        for (const value of ["${ABC}", "$(ABC=7)"]) {
            const [canvas, tdl] = await convert(t, widget(type, content, [rule(property, [["pv0==1", value]])]));
            assert.deepEqual(tdl.rules.map(({ propertyValue }) => propertyValue), [`[${value}]`], `${type} ${property}`);
            const look = (A, externalMacros) => {
                const opened = openDisplay([structuredClone(tdl)], { canvas: structuredClone(canvas), values: { A }, externalMacros }).get(tdl.widgetKey);
                return get({ style: opened.getAllStyle(), text: opened.getAllText() });
            };
            assert.equal(look(1, [["ABC", "12"]]), 12, `${type} ${property}`);
            assert.equal(look(1, []), value.includes("=") ? 7 : look(0, []), `${type} ${property}`);
            assert.notEqual(look(0, [["ABC", "12"]]), 12, `${type} ${property}`);
        }
    }
    // the position in a group follows the group
    const inGroup = await open(t, macros + group(widget("rectangle", "<x>5</x>", [rule("x", [["pv0==1", "$(VALUE)"]])]), [], "<x>100</x><y>200</y>"));
    assert.deepEqual([0, 1].map(A => inGroup({ A }).at(-1).style.left), [105, 400]);
});

test("a rule sets the text color of an LED as it is, or a color that can be read if it looks at the PV of the LED", async t => {
    const [white, black, red] = ["rgba(255, 255, 255, 1)", "rgba(0, 0, 0, 1)", "rgba(255, 0, 0, 1)"];
    const [dark, bright] = [color(60, 100, 60), color(60, 255, 60)];
    const state = (value, rgb) => `<state><value>${value}</value><label>${value}</label><color>${rgb}</color></state>`;
    const colors = `<pv_name>S</pv_name><foreground_color>${color(255, 255, 255)}</foreground_color>`;
    const multi = `${colors}<states>${state(0, dark)}${state(1, bright)}</states><fallback_label>other</fallback_label><fallback_color>${color(255, 0, 0)}</fallback_color>`;
    const led = `${colors}<off_label>Off</off_label><on_label>On</on_label><off_color>${bright}</off_color><on_color>${color(255, 0, 0)}</on_color>`;
    const toRed = rule("foreground_color", [["pv0 > 0", color(255, 0, 0)]]);
    // the colors that Phoebus has without the rule, and as soon as another PV makes it true
    for (const [type, content, expected] of [
        ["multi_state_led", multi, [[0, white, red], [1, black, red], [5, white, red]]],
        ["led", led, [[0, black, red], [1, white, red]]],
    ]) {
        const look = await open(t, widget(type, content, [toRed]));
        for (const [S, before, after] of expected) {
            const colorWith = A => look({ S, A })[0].style.color;
            assert.deepEqual([colorWith(0), colorWith(1), colorWith(undefined)], [before, after, before], `${type} ${S}`);
        }
    }
    // the PV of the LED itself: Phoebus adjusts the color to the new state. The first expression that is true counts.
    const look = await open(t, widget("multi_state_led", multi, [rule("foreground_color", [["pv0 == 1", color(255, 0, 0)], ["pv0 >= 0", color(0, 0, 0)]], ["S"])]));
    assert.deepEqual([0, 1, 5].map(S => look({ S })[0].style.color), [white, red, white]);
    const ownLed = await open(t, widget("led", led, [rule("foreground_color", [["pv0 >= 0", color(255, 0, 0)]], ["S"])]));
    assert.deepEqual([0, 1].map(S => ownLed({ S })[0].style.color), [red, white]);

    // its name in the rule can have another form, for example with the initial value of a local PV
    for (const [own, inRule] of [["loc://S(0)", "loc://S(0)"], ["loc://S&lt;VLong&gt;(0)", "loc://S"], ["ca://S", "S"]]) {
        const xml = led.replace("<pv_name>S</pv_name>", `<pv_name>${own}</pv_name>`);
        const [, tdl] = await convert(t, widget("led", xml, [rule("foreground_color", [["pv0 >= 0", color(255, 0, 0)]], [inRule.replace("&lt;", "<").replace("&gt;", ">")])]));
        const last = tdl.rules.filter(({ propertyName }) => propertyName === "Text Color").at(-1);
        assert.match(last.boolExpression, /and/, own);
        assert.deepEqual([last.propertyValue, tdl.rules.at(-2).propertyValue], [red, white], own);
    }

    // a rule for the fallback color leaves the text of the other states as it is
    const fallback = await open(t, widget("multi_state_led", multi, [rule("fallback_color", [["pv0 > 0", color(250, 250, 250)]])]));
    assert.deepEqual([0, 1, 5].map(S => fallback({ S, A: 1 })[0].style.color), [white, black, black]);

    // A color that cannot be read in any state changes nothing. This is no reason for a warning.
    const messages = [];
    t.mock.method(Log, "warn", (...args) => messages.push(args.join(" ")));
    const [, tdl] = await convert(t, widget("multi_state_led", `${colors}<states>${state(0, dark)}</states><fallback_color>${color(255, 0, 0)}</fallback_color>`,
        [rule("foreground_color", [["pv0 > 0", color(255, 0, 0)]], ["S"])]));
    assert.deepEqual([tdl.rules, messages], [[], []]);
});

test("a setting that does not simply follow from a number has the look of the known value of the macro", async t => {
    const macros = "<macros><M>25</M><HIGH>90</HIGH></macros>";
    // the text of a button is wrapped if it is high enough, a small thermometer has a thin tube, and the text of an LED follows its bit
    const led = `<pv_name>S</pv_name><off_label>off</off_label><on_label>on</on_label><off_color>${color(0, 0, 60)}</off_color><on_color>${color(250, 250, 200)}</on_color>`;
    for (const [type, content, property, macro, value, ruleValue] of [
        ["bool_button", "<pv_name>S</pv_name>", "height", "$(HIGH)", 90, "[$(HIGH)]"],
        ["action_button", "<text>a b</text>", "height", "$(HIGH)", 90, "[$(HIGH)]"],
        ["thermometer", "<pv_name>S</pv_name>", "width", "$(M)", 25, "[$(M)]"],
        ["led", led + "<bit>0</bit>", "bit", "$(B=1)", 1, "[$(B=1)]"],
    ]) {
        const isKnown = !macro.includes("=");
        const [canvas, tdl] = await convert(t, macros + widget(type, content, [rule(property, [["pv0==1", macro]])]));
        const [, fixed] = await convert(t, macros + widget(type, content.replace("<bit>0</bit>", "") + `<${property}>${value}</${property}>`));
        assert.ok(tdl.rules.some(({ propertyValue }) => propertyValue === ruleValue), `${type}: ${JSON.stringify(tdl.rules)}`);
        const look = (other, values) => {
            const opened = openDisplay([structuredClone(other)], { canvas: structuredClone(canvas), values }).get(other.widgetKey);
            const { wrapWord, tubeWidth, bulbDiameter, bit } = opened.getAllText();
            return [opened.getAllStyle().height, opened.getAllStyle().width, wrapWord, tubeWidth, bulbDiameter, bit];
        };
        if (isKnown) assert.deepEqual(look(tdl, { A: 1, S: 1 }), look(fixed, { S: 1 }), type);
    }
    // the value from outside is only known if the display is opened with it, so this rule cannot be converted
    const messages = [];
    t.mock.method(Log, "warn", (...args) => messages.push(args.join(" ")));
    await convert(t, widget("bool_button", "", [rule("height", [["pv0==1", "$(OUTSIDE)"]])]));
    assert.match(messages.join(), /"text.wrapWord" cannot be calculated/);
});

test("the macro of a rule for the label of a control is filled in when the display is open", async t => {
    for (const [type, property] of [["checkbox", "label"], ["slide_button", "label"], ["action_button", "text"], ["bool_button", "off_label"], ["led", "off_label"]]) {
        const [canvas, tdl] = await convert(t, "<macros><M>Pump</M></macros>" + widget(type, `<pv_name>S</pv_name><${property}>file $(M)</${property}>`, [rule(property, [["pv0==1", "rule $(M)"]])]));
        const text = A => renderToStaticMarkup(openDisplay([structuredClone(tdl)], { canvas: structuredClone(canvas), values: { S: 0, A } }).get(tdl.widgetKey).getElement()).replace(/<[^>]*>/g, "");
        assert.deepEqual([text(0), text(1)], ["file Pump", "rule Pump"], type);
    }
});

test("the macro of a rule for a text stays as it is, and one for a switch or a choice is filled in", async t => {
    const messages = [];
    t.mock.method(Log, "warn", (...args) => messages.push(args.join(" ")));
    // in brackets the text would be the name of a PV
    const [canvas, label] = await convert(t, widget("label", "<text>file</text>", [rule("text", [["pv0==1", "${ABC}"]])]));
    assert.equal(label.rules[0].propertyValue, "${ABC}");
    const shown = openDisplay([label], { canvas, values: { A: 1 }, externalMacros: [["ABC", "Pump"]] }).get(label.widgetKey);
    assert.equal(shown.getAllMacros().apply(shown.getAllText().text), "Pump");

    const macros = "<macros><SHOW>false</SHOW><STYLE>1</STYLE></macros>";
    const rules = async (type, property, value) => (await convert(t, macros + widget(type, "", [rule(property, [["pv0==1", value]])])))[1]
        .rules.map(({ propertyName, propertyValue }) => [propertyName, propertyValue]);
    for (const [type, property, macro, value] of [["label", "visible", "$(SHOW)", "false"], ["textentry", "enabled", "$(SHOW)", "false"], ["rectangle", "line_style", "$(STYLE)", "1"]]) {
        const expected = await rules(type, property, value);
        assert.equal(expected.length, 1);
        assert.deepEqual(await rules(type, property, macro), expected, property);
    }
    assert.deepEqual(messages, []);
    // a macro from outside is not known here
    assert.deepEqual(await rules("label", "visible", "$(OUTSIDE)"), []);
    assert.match(messages.pop(), /rule "r" of widget "label" has the default for "visible", it depends on a macro from outside/);
    assert.deepEqual(await rules("label", "visible", "$(OUTSIDE=false)"), [["Invisible in Operation", "true"]]);
});

test("LED label rules apply only to their own state and preserve first-match order and empty text", async t => {
    const content = "<pv_name>STATE</pv_name><off_label>Off</off_label><on_label>On</on_label>";
    const off = rule("off_label", [["pv0 > 3", ""], ["pv0 > 0", "Ready"]], ["A"]);
    const on = rule("on_label", [["pv0 == 1", "Running"]], ["B"]);
    const [canvas, led] = await convert(t, widget("led", content, [on, off]));
    const shown = values => openDisplay([structuredClone(led)], { canvas, values }).get(led.widgetKey)._ElementText().props.children;
    assert.equal(shown({ STATE: 0, A: 1, B: 1 }), "Ready");
    assert.equal(shown({ STATE: 0, A: 4 }), "");
    assert.equal(shown({ STATE: 0, B: 1 }), "Off");
    assert.equal(shown({ STATE: 1, A: 1 }), "On");
    assert.equal(shown({ STATE: 1, A: 1, B: 0 }), "On");
    assert.equal(shown({ STATE: -2, A: 1, B: 1 }), "Running");
    assert.equal(shown({ STATE: 0.75, A: 1, B: 1 }), "Ready");
    assert.equal(shown({ A: 1, B: 1 }), "");
});

test("an LED label follows the selected bit, a calculated PV, or the off state without a PV", async t => {
    const off = rule("off_label", [["true", "Low"]]);
    const on = rule("on_label", [["true", "High"]]);
    const led = (name, rules) => widget("led", name + "<off_label>Off</off_label><on_label>On</on_label>", rules);
    const [canvas, ...widgets] = await convert(t, led("<pv_name>S</pv_name><bit>3</bit>", [on])
        + led("<pv_name>=`S` - 7</pv_name>", [off, on]) + led("", [off, on]));
    const shown = S => {
        const display = openDisplay(structuredClone(widgets), { canvas, values: { S, A: 1 } });
        return widgets.map(w => display.get(w.widgetKey)._ElementText().props.children);
    };
    assert.deepEqual(shown(7), ["Off", "Low", "Low"]);
    assert.deepEqual(shown(8), ["High", "High", "Low"]);
});

test("the label of a rule belongs to the state that the widget shows, whatever bit or PV name it has", async t => {
    const labels = [rule("off_label", [["true", "Low"]]), rule("on_label", [["true", "High"]])];
    const content = (name, bit) => `<x>20</x><y>10</y><pv_name>${name}</pv_name><bit>${bit}</bit><off_label>Off</off_label><on_label>On</on_label>`;
    for (const type of ["led", "bool_button"]) {
        /** The text and the state for the values of S, or of the PV with the name 1, and of A and B */
        const show = async (content, rules, steps, externalMacros = []) => {
            const [canvas, tdl] = await convert(t, widget(type, content, rules));
            const names = ["S", "1", "A", "B"].map(name => `ca://${name}`);
            const display = await openLiveDisplay(t, Object.fromEntries(names.map(name => [name, { type: "LONG", value: 0 }])), [tdl], { canvas, externalMacros });
            const result = [];
            for (const step of steps) {
                for (const [name, value] of Object.entries(step)) {
                    if (value === undefined) display.ioc.disconnect(`ca://${name}`);
                    else display.ioc.set(`ca://${name}`, { value });
                }
                await display.settle();
                result.push([display.text(tdl.widgetKey), display.get(tdl.widgetKey).calcItemIndex()]);
            }
            return result;
        };
        // a rule selects bit 3 instead of bit 0
        assert.deepEqual(await show(content("S", 0), [...labels, rule("bit", [["pv0==1", "3"]], ["B"])], [{ S: 8, B: 1 }, { S: 1 }, { B: 0 }, { S: 8 }]),
            [["High", 1], ["Low", 0], ["High", 1], ["Low", 0]], type);
        // in a rule [1] is a number, but here it is a PV. A disconnected button of Phoebus is off, an LED has no label then.
        for (const bit of [-1, 0]) {
            assert.deepEqual(await show(content("$(N)", bit), labels, [{ 1: 0 }, { 1: 1 }, { 1: undefined }], [["N", "1"]]),
                [["Low", 0], ["High", 1], [type === "led" ? "" : "Low", undefined]], `${type}, bit ${bit}`);
        }
        // the label can have macros, as the one in the file
        assert.deepEqual((await show(content("S", 0), [rule("off_label", [["pv0==1", "$(M) stopped"]])], [{ A: 1 }, { A: 0 }], [["M", "Pump"]])).map(([text]) => text), ["Pump stopped", "Off"], type);
    }
});

test("a label with brackets is reported, one with a line break keeps it", async t => {
    const messages = [];
    t.mock.method(Log, "warn", (...args) => messages.push(args.join(" ")));
    const content = "<pv_name>S</pv_name><off_label>Off</off_label>";
    const tdls = await convert(t, widget("led", content, [rule("off_label", [["pv0==1", "[idle]"]])]) + widget("bool_button", content, [rule("on_label", [["pv0==1", "Line 1\nLine 2"]])])
        + widget("led", content, [rule("off_label", [["true", '"[" + pvStr0 + "]"']], ["A"], { isCalculated: true })]));
    assert.deepEqual(tdls[1].rules.filter(({ propertyName }) => / ?Text$/.test(propertyName) && propertyName !== "Text Color"), []);
    assert.ok(messages.some(text => /led "led": TDM takes a text in brackets for a PV/.test(text)), messages.join());
    assert.equal(tdls[2].text.wrapWord, false);
});

test("a label from a rule has the name of a state, and its spaces and line breaks", async t => {
    const content = "<x>20</x><y>10</y><height>30</height><pv_name>S</pv_name><off_label>Off</off_label><on_label>On</on_label>";
    for (const type of ["led", "bool_button"]) {
        const show = async rules => {
            const [canvas, tdl] = await convert(t, widget(type, content, rules));
            const display = await openLiveDisplay(t, { "ca://S": { type: "LONG", value: 0 }, "ca://A": { type: "ENUM", value: 1, labels: ["Idle", "Running"] } }, [tdl], { canvas });
            return display.text(tdl.widgetKey);
        };
        for (const [expression, expected] of [["pvStr0", "Running"], ['"On: " + pvStr0', "On: Running"]]) {
            assert.equal(await show([rule("off_label", [["true", expression]], ["A"], { isCalculated: true })]), expected, `${type} ${expression}`);
        }
        const [, spaced] = await convert(t, widget(type, content, [rule("off_label", [["pv0==1", "   Open"]])]));
        assert.equal(spaced.rules.find(({ propertyName }) => propertyName === "Off Text").propertyValue, "   Open", type);
    }
    // a higher button has space for a text in two lines, but this label has its own ones
    const [, button] = await convert(t, widget("bool_button", content, [rule("off_label", [["pv0==1", "Line1\nLine2"]]), rule("height", [["pv0==1", "80"]])]));
    assert.deepEqual([button.text.wrapWord, button.rules.map(({ propertyName }) => propertyName)], [false, ["Height", "Off Text"]]);
});

test("an LED without a PV gets no text color from rules for other properties", async t => {
    const messages = [];
    t.mock.method(Log, "warn", (...args) => messages.push(args.join(" ")));
    const colors = `<off_color>${color(0, 0, 0)}</off_color><on_color>${color(255, 255, 255)}</on_color>`;
    const others = [rule("width", [["pv0==1", "100"]]), rule("tooltip", [["pv0==1", "a"]])];
    const [, led] = await convert(t, widget("led", colors, [rule("off_label", [["true", "Low"]]), ...others]));
    assert.deepEqual(led.rules.map(({ propertyName }) => propertyName), ["Width", "Text"]);
    assert.equal(led.style.color, "rgba(255, 255, 255, 1)");
    assert.deepEqual(messages.map(text => /does not have the property "tooltip"/.test(text)), [true]);
});

test("an LED with only a rule for the off label still adjusts its text color", async t => {
    const off = rule("off_label", [["true", '"Idle " + pvStr0']], ["DEVICE"], { isCalculated: true });
    const look = await open(t, widget("led", "<pv_name>STATE</pv_name>", [off]));
    const [idle] = look({ STATE: 0, DEVICE: "pump" });
    assert.equal(idle.text.offText, "Idle pump");
    assert.equal(idle.style.color, "rgba(255, 255, 255, 1)");
    assert.equal(look({ STATE: 1, DEVICE: "pump" })[0].style.color, "rgba(0,0,0,1)");
});

test("Boolean button labels follow the selected bit without changing what a click writes", async t => {
    const off = rule("off_label", [["pv0 == 2", ""], ["pv0 > 0", "Idle"]]);
    const on = rule("on_label", [["pv0 > 0", "Running"]]);
    // The default is bit 0. A push writes the selected bit twice, ending in the original state.
    for (const [mode, bit, initial, writes, before, after] of [
        [0, "", 2, [3], "Idle", "Running"],
        [1, "<bit>3</bit>", 7, [15, 7], "Idle", "Idle"],
        [2, "<bit>3</bit>", 15, [7, 15], "Running", "Running"],
    ]) {
        const content = `<x>20</x><y>10</y><pv_name>S</pv_name><mode>${mode}</mode>${bit}`;
        const [canvas, button] = await convert(t, widget("bool_button", content, [off, on]));
        const { widgetKey } = button;
        const display = await openLiveDisplay(t, { "ca://S": { type: "LONG", value: initial }, "ca://A": { value: 1 } }, [button], { canvas });
        assert.equal(display.text(widgetKey), before);
        display.operator.click(display.find(widgetKey, "div", ({ style }) => style.overflow === "hidden"));
        await display.settle();
        assert.deepEqual((await display.writes()).map(write => write.at(-1)), writes);
        assert.equal(display.text(widgetKey), after);
        display.ioc.set("ca://A", { value: 2 });
        await display.settle();
        assert.equal(display.text(widgetKey), after === "Idle" ? "" : "Running");
        display.ioc.disconnect("ca://A");
        await display.settle();
        assert.equal(display.text(widgetKey), after === "Idle" ? "Off" : "On");
    }
});

test("a shared on/off label follows the description independently of the LED or Boolean button PV", async t => {
    const description = name => rule(name, [["true", "pvStr0"]], ["$(pv_name).DESC"], { isCalculated: true });
    const withDescription = (type, x) => widget(type,
        `<x>${x}</x><y>10</y><pv_name>S</pv_name><off_label>Off</off_label><on_label>On</on_label>`,
        [description("off_label"), description("on_label")]);
    const [canvas, ...widgets] = await convert(t, withDescription("led", 20) + withDescription("bool_button", 80));
    for (const widget of widgets) {
        const texts = widget.rules.filter(r => r.propertyName === "Text");
        assert.deepEqual(texts.map(r => r.propertyValue), ["[S.DESC]"]);
    }
    const display = await openLiveDisplay(t, { "ca://S": { value: 0 }, "ca://S.DESC": { type: "STRING", value: "Pump" } }, widgets, { canvas });
    const check = async expected => {
        await display.settle();
        for (const widget of widgets) assert.equal(display.text(widget.widgetKey), expected, widget.type);
    };
    await check("Pump");
    display.ioc.set("ca://S", { value: 1 });
    display.ioc.set("ca://S.DESC", { value: "Fan" });
    await check("Fan");
    display.ioc.disconnect("ca://S");
    await check("Fan");
    display.ioc.reconnect("ca://S", { value: 1 });
    display.ioc.disconnect("ca://S.DESC");
    await check("On");
    display.ioc.set("ca://S", { value: 0 });
    await check("Off");
});

test("a rule for the visibility of a group hides all its widgets, together with their own rules", async t => {
    const inside = widget("rectangle") + widget("rectangle", "", [rule("visible", [["pv0==1", "false"]], ["B"])])
        + widget("rectangle", "<visible>false</visible>") + widget("rectangle", "<visible>false</visible>", [rule("visible", [["pv0==1", "true"]], ["B"])]);
    const cases = [
        // rules of the group, visible in the file, values, shown
        [[], "true", { B: 0 }, "1100"], [[], "true", { B: 1 }, "1001"], [[], "true", {}, "1100"], [[], "false", { B: 1 }, "0000"],
        [[["pv0==1", "false"]], "true", { A: 1, B: 1 }, "0000"], [[["pv0==1", "false"]], "true", { A: 0, B: 1 }, "1001"], [[["pv0==1", "false"]], "true", { B: 1 }, "1001"],
        [[["pv0==1", "true"], ["true", "false"]], "true", { A: 1, B: 1 }, "1001"], [[["pv0==1", "true"], ["true", "false"]], "true", { A: 2, B: 1 }, "0000"],
        [[["pv0==1", "true"]], "false", { A: 1, B: 0 }, "1100"], [[["pv0==1", "true"]], "false", { A: 1, B: 1 }, "1001"], [[["pv0==1", "true"]], "false", { A: 0, B: 1 }, "0000"],
        [[["pv0==1", "true"]], "false", { B: 1 }, "0000"],
    ];
    for (const [ruleCases, visible, values, expected] of cases) {
        const rules = ruleCases.length === 0 ? [] : [rule("visible", ruleCases)];
        const shown = async content => (await open(t, content))(values).filter(({ text }) => text.fill !== undefined).map(widget => isShown(widget) ? "1" : "0").join("");
        const name = JSON.stringify([ruleCases, visible, values]);
        assert.equal(await shown(group(inside, rules, `<visible>${visible}</visible>`)), expected, name);
        assert.equal(await shown(group(group(inside, rules, `<visible>${visible}</visible>`))), expected, name);
        assert.equal(await shown(group(group(inside), rules, `<visible>${visible}</visible>`)), expected, name);
        assert.equal(await shown(group(group(inside, rules, `<visible>${visible}</visible>`), [rule("visible", [["pv0==1", "false"]], ["C"])])), expected, name);
        assert.equal(await shown(group(group(inside, rules, `<visible>${visible}</visible>`), [rule("visible", [["true", "false"]], ["B"])])), values.B === undefined ? expected : "0000", name);
    }
});

test("two rules for the visibility do not need the PVs of each other", async t => {
    for (const visible of [true, false]) {
        const rules = ["A", "B"].map(pv => rule("visible", [["pv0==1", `${!visible}`]], [pv]));
        // the rule of the widget inside applies while the group is shown
        const inside = widget("rectangle", "", [rule("visible", [["pv0==1", "false"]], ["C"])]);
        const look = await open(t, widget("label", `<visible>${visible}</visible>`, rules) + group(`<visible>${visible}</visible>${widget("rectangle")}${inside}`, rules));
        const isOpposite = values => look(values).filter(({ type }) => type !== "Group").map(widget => isShown(widget) !== visible);
        for (const [values, expected] of [[{ A: 1 }, true], [{ B: 1 }, true], [{ A: 1, B: 0 }, true], [{ A: 0, B: 1 }, true], [{ A: 0 }, false], [{}, false]]) {
            assert.deepEqual([...new Set(isOpposite({ ...values, C: 0 }))], [expected], `${visible} ${JSON.stringify(values)}`);
        }
        for (const values of [{ A: 1 }, { B: 1 }, { A: 1, B: 1 }, {}]) assert.equal(isOpposite({ ...values, C: 1 }).at(-1), visible, `${visible} ${JSON.stringify(values)}`);
    }
});

test("rules for the position follow when a group moves its widgets", async t => {
    const look = await open(t, group(group(widget("rectangle", "<x>5</x><y>6</y>", [rule("x", [["pv0==1", "50"]]), rule("y", [["true", "pv0*10"]], ["A"], { isCalculated: true })]), [], "<x>10</x><y>20</y>"), [], "<x>100</x><y>200</y>"));
    const place = values => look(values).filter(({ text }) => text.fill !== undefined).map(({ style }) => [style.left, style.top]);
    assert.deepEqual(place({}), [[115, 226]]);
    assert.deepEqual(place({ A: 1 }), [[160, 230]]);
});

test("a rule for the vertical position keeps the rows of a template apart", async t => {
    const template = property => `<width>100</width><height>30</height>${widget("label", "<height>20</height>", [rule(property, [["pv0==1", "5"]])])}`;
    const types = async property => (await convert(t, widget("template", "<file>template.bob</file>"), { template: template(property) })).slice(1).map(({ type }) => type);
    assert.deepEqual(await types("x"), ["Repeater", "Label"]);
    // each row shows the template in a display of its own, where the position of the rule refers to
    assert.deepEqual(await types("y"), ["Repeater", "EmbeddedDisplay"]);
});

test("a severity in the first version of the files has the old number", async t => {
    // 1 is major, 2 is minor
    const content = widget("label", "<text>file</text>", [rule("text", [["pvSev0==1", "major"], ["pvSev0==2", "minor"], ["pvSev0<0", "invalid"]])]);
    const texts = async version => {
        const look = await open(t, content, { version });
        return [0, 1, 2, 3].map(severity => look({ A: 7, "A.SEVR": severity })[0].text.text);
    };
    assert.deepEqual(await texts("1.0.0"), ["file", "minor", "major", "invalid"]);
    assert.deepEqual(await texts("2.0.0"), ["file", "major", "minor", "file"]);
    // PVA also has 4 for "undefined", which is no better than invalid. A structure can be without an alarm.
    const pva = widget("label", "<text>file</text>", [rule("text", [["pvSev0==0", "fine"], ["pvSev0==-1", "invalid"]], ["pva://A"])]);
    const look = await open(t, pva, { version: "1.0.0" });
    const textOf = severity => look({ "pva://A": 7, "pva://A/alarm.severity": severity })[0].text.text;
    assert.deepEqual([0, 1, 3, 4, undefined].map(textOf), ["fine", "file", "invalid", "invalid", "fine"]);
});

test("a rule can show the alarm severity as a number, or the text of the field .SEVR", async t => {
    const show = (property, expression, pvName) => widget("label", "<text>file</text><x>9</x>", [rule(property, [["True", expression]], [pvName], { isCalculated: true })]);
    const [canvas, ...labels] = await convert(t, show("text", "pvSev0", "A") + show("text", "pvSev0", "pva://B") + show("x", "pvSev0", "A") + show("text", "pvStr0", "A.SEVR"));
    const display = await openLiveDisplay(t, { "ca://A": { value: 7 }, "pva://B": { value: 7 } }, labels, { canvas });
    const look = async severity => {
        for (const name of ["ca://A", "pva://B"]) display.ioc.set(name, { severity });
        await display.settle();
        const [number, pvaNumber, place, text] = labels.map(({ widgetKey }) => display.get(widgetKey));
        return [number.getAllText().text, pvaNumber.getAllText().text, place.getAllStyle().left, text.getAllText().text];
    };
    assert.deepEqual(await look(0), ["0", "0", 0, "NO_ALARM"]);
    assert.deepEqual(await look(2), ["2", "2", 2, "MAJOR"]);
    display.ioc.disconnect("ca://A");
    assert.deepEqual(await look(1), ["file", "1", 9, "file"]);
});

test("a rule finds each bit, also with a mask that is calculated", async t => {
    const bits = [0, 6, 30, 31, 32, 40];
    const isSet = (value, bit) => ((BigInt(value) >> BigInt(bit)) & 1n) === 1n;
    const cases = [
        ...bits.flatMap(bit => [`(pvInt0 & (1 << ${bit})) > 0`, `(pvInt0 & ${2 ** bit}) != 0`, `((pvInt0 >> ${bit}) & 1) == 1`].map(expression => [expression, value => isSet(value, bit)])),
        ["(pvInt0 & (1 << pvInt1)) > 0", value => isSet(value, 31)], ["(pvInt0 & ~1) == pvInt0", value => !isSet(value, 0)],
        ["(pvInt0 | 1) > 0", value => value >= 0], ["(pvInt0 ^ 1) > 0", value => value >= 0 && value !== 1],
    ];
    const look = await open(t, cases.map(([expression]) => widget("label", "", [rule("x", [[expression, "777"]], ["A", "B"])])).join(""));
    const results = values => look(values).map(({ style }) => style.left === 777);
    const expressions = cases.map(([expression]) => expression);
    for (const A of [0, 1, 2 ** 31 - 1, 2 ** 31, 2 ** 32 - 1, 2 ** 32, 2 ** 40 + 5, -1, -2, -(2 ** 31)]) {
        const expected = cases.map(([, calculate]) => calculate(A));
        assert.deepEqual(expressions.filter((_, index) => results({ A, B: 31 })[index] !== expected[index]), [], `${A}`);
    }
    for (const values of [{ A: 1 }, { B: 31 }]) assert.ok(!results(values).includes(true), JSON.stringify(values));
});

test("an embedded display of an old version is transparent, as in Phoebus", async t => {
    const embedded = (attributes, content = "") => `<widget ${attributes}><name>a</name><file>a.bob</file>${content}</widget>`;
    const boy = 'typeId="org.csstudio.opibuilder.widgets.linkingContainer" version="1.0.0"';
    const tdls = await convert(t, embedded('type="embedded" version="1.0.0"') + embedded('type="embedded" version="2.0.0"') + embedded('type="embedded"')
        + embedded('type="embedded" version="2.0.0"', "<transparent>true</transparent>") + embedded(boy) + embedded(boy, "<border_style>14</border_style>"));
    assert.deepEqual(tdls.slice(1).map(({ text }) => text.transparent), [true, false, false, true, true, false]);
});

test("an embedded display can switch its canvas transparency in either direction", async t => {
    const content = (initial, value) => widget("embedded", `<file>a.bob</file>${initial}`, [rule("transparent", [["pv0==1", value]])]);
    const [canvas, ...frames] = await convert(t, content("", "true") + content("<transparent>true</transparent>", "false"));
    const { root, setMode, get, values } = openDisplay(frames, { canvas, mode: editing });
    root.getDisplayWindowClient().getTdlFolder = () => "/a";
    setMode(operating);
    for (const A of [undefined, 1, 0]) {
        values.A = A;
        const transparent = frames.map(({ widgetKey }) => {
            const frame = get(widgetKey);
            frame.updateAllStyleAndText();
            return frame.getAllText().transparent;
        });
        assert.deepEqual(transparent, [A === 1, A !== 1]);
    }
});

test("an embedded display selects its file and disappears with rules", async t => {
    const embedded = async (content, ...rules) => (await convert(t, widget("embedded", content, rules)))[1];
    const file = "<file>a.bob</file><x>30</x>";
    const rules = tdl => tdl.rules.map(({ propertyName, propertyValue, boolExpression }) => [propertyName, propertyValue, boolExpression]);
    const files = tdl => tdl.displays.map(({ tdlFileName }) => tdlFileName);

    const several = await embedded(`${file}<macros><M>1</M></macros>`, rule("file", [["pv0==1", "b.bob"], ["pv0==2", "a.bob"], ["pv0==3", "c.bob"]]));
    assert.equal(several.text.showTab, false);
    assert.ok(several.displays.every(({ macros }) => macros[0].join() === "M,1"));
    const mathjs = require("mathjs");
    assert.deepEqual(rules(several).map(([name, , condition]) => [name, condition]), [["Select Tab Index", "true"]]);
    const selected = value => files(several)[mathjs.evaluate(rules(several)[0][1].replaceAll("[A]", value))];
    assert.deepEqual([0, 1, 2, 3].map(selected), ["a.bob", "b.bob", "a.bob", "c.bob"]);

    // a rule that always gives the same file, as many old displays have it to load the file again
    const same = await embedded(file, rule("opi_file", [["false", ""], ["true", ""]]), rule("opi_file", [["true", "a.bob"]]));
    assert.deepEqual([files(same), rules(same)], [["a.bob"], []]);
    // no file at all: it is out of sight
    assert.deepEqual(rules(await embedded(file, rule("file", [["pv0==1", ""]]))), [["X", "-100000", "[A] == 1"]]);
    assert.deepEqual(rules(await embedded(file, rule("visible", [["pv0==1", "false"]]))), [["X", "-100000", "[A] == 1"]]);
    assert.deepEqual(rules(await embedded(`${file}<visible>false</visible>`)), [["X", "-100000", "true"]]);
    assert.deepEqual(rules(await embedded(`${file}<visible>false</visible>`, rule("visible", [["pv0==1", "true"]]))), [["X", "-100000", "true"], ["X", "30", "[A] == 1"]]);
});

test("the name of a state or of a severity selects the file of an embedded display and calculates a number", async t => {
    const embedded = (expression, pvName) => widget("embedded", "<file>a.bob</file>", [rule("file", [[expression, "b.bob"]], [pvName])]);
    const [canvas, ...widgets] = await convert(t, embedded("pvStr0 == 'On'", "A") + embedded("pvStr0 != 'On'", "A") + embedded("pvStr0 != 'MAJOR'", "A.SEVR") + embedded("pvStr0 != 'true'", "pva://B")
        + widget("label", "", [rule("x", [["True", "100 if pvStr0 == 'On' else 200"]], ["A"], { isCalculated: true })]));
    const display = await openLiveDisplay(t, { "ca://A": { type: "ENUM", labels: ["Off", "On"], value: 0 }, "pva://B": { type: "BOOLEAN", value: false } }, widgets, { canvas });
    const look = async () => {
        await display.settle();
        return widgets.map(({ widgetKey, displays }) => displays?.[display.get(widgetKey).getRulesText().selectedTab].tdlFileName ?? display.get(widgetKey).getAllStyle().left);
    };
    assert.deepEqual(await look(), ["a.bob", "b.bob", "b.bob", "b.bob", 200]);
    display.ioc.set("ca://A", { value: 1, severity: 2 });
    display.ioc.set("pva://B", { value: true });
    assert.deepEqual(await look(), ["b.bob", "a.bob", "a.bob", "a.bob", 100]);
    // the file in the .bob file while the PV is away
    display.ioc.disconnect("ca://A");
    assert.deepEqual((await look()).slice(0, 3), ["a.bob", "a.bob", "a.bob"]);
});

test("a rule for the background of a display gets a rectangle behind the widgets", async t => {
    const look = await open(t, `<width>300</width><height>200</height><background_color>${color(1, 2, 3)}</background_color><rules>${rule("background_color", [["pv0==1", color(9, 9, 9)]])}</rules>${widget("label")}`);
    const [background, label] = look({ A: 1 });
    assert.deepEqual([background.style.width, background.style.height, background.text.lineWidth, background.text.fillColor], [300, 200, 0, "rgba(9, 9, 9, 1)"]);
    assert.equal(look({})[0].text.fillColor, "rgba(1, 2, 3, 1)");
    assert.notEqual(label, undefined);
    assert.equal((await convert(t, widget("label"))).length, 2);
});

test("the names of the rules are those of the widgets", () => {
    for (const [type, names] of Object.entries(bobRuleNames)) {
        const rules = Object.values(names).map((propertyName, index) => ({ id: `${index}`, boolExpression: "true", propertyName, propertyValue: "1" }));
        const display = openDisplay([widgetTdl(type, `${type}_1`, { rules })], { values: {} });
        const ruleObjects = display.get(`${type}_1`).getRules().getRules();
        Object.entries(names).forEach(([setting, name], index) => {
            const component = ruleObjects[index].getRuleComponent();
            assert.notEqual(component, undefined, `${type} has no rule ${name}`);
            const changed = component.evaluatePropertyValue("1", () => 1);
            const settings = Object.entries(changed).flatMap(([part, values]) => Object.keys(values).map(key => `${part}.${key}`));
            const expected = { "itemColors.0": "text.item0Color", "itemColors.1": "text.item1Color" }[setting] ?? setting;
            assert.deepEqual(settings, [expected], `${type} ${name}`);
        });
    }
});

test("an expression that cannot be calculated only matters if none before it is true", async t => {
    t.mock.method(Log, "warn", () => {});
    const look = await open(t, widget("label", "<text>file</text>", [rule("text", [["pv0>=pv1", "not allowed"], ["(pv0<pv1)&pv0>0", "allowed"], ["true", "never"]], ["A", "B"])]));
    assert.equal(look({ A: 3, B: 2 })[0].text.text, "not allowed");
    assert.equal(look({ A: 1, B: 2 })[0].text.text, "file");
});

test("the lines, the title and the background of a group are hidden together with it", async t => {
    const hide = [rule("visible", [["pv0==1", "false"]])];
    const create = (type, rules, place = "") => widget("group", `<style>${type}</style>${place}<width>200</width><height>100</height>${widget("rectangle", "<x>3</x><y>4</y>")}`, rules);
    for (const style of [0, 1, 2, 3]) {
        for (const content of [create(style, hide, "<x>50</x><y>60</y>"), group(create(style, []), hide, "<x>50</x><y>60</y>")]) {
            const [, ...widgets] = await convert(t, content);
            const groups = widgets.filter(({ type }) => type === "Group");
            const others = widgets.filter(({ type }) => type !== "Group");
            for (const { style, text, items } of groups) {
                assert.deepEqual([text.showBox, style.borderWidth], [false, 0]);
                assert.match(items[0].backgroundColor, /, ?0\)$/, "nothing is left to see of the group itself");
            }
            assert.ok(others.every(({ rules }) => rules.at(-1).boolExpression === "[A] == 1" && rules.at(-1).propertyName === "Invisible in Operation"));
            const titles = others.filter(({ type }) => type === "Label").map(({ text }) => text.text);
            assert.deepEqual(titles, style < 2 ? ["group"] : [], `style ${style}`);
            const [first, last] = [others[0], others.at(-1)];
            assert.deepEqual([first.style.left, first.style.top, first.style.width, first.style.height, first.text.lineWidth], [50, 60, 200, 100, 0], "the background");
            const inset = [[18, 18], [1, 19], [1, 1], [0, 0]][style];
            assert.deepEqual([last.style.left, last.style.top], [53 + inset[0], 64 + inset[1]], "the widget inside");
        }
    }
    // without a rule a group keeps its look
    const normal = (await convert(t, create(0, []))).find(({ type }) => type === "Group");
    assert.equal(normal.text.showBox, true);
});

test("a group of the first version hides the lines of the groups inside, too", async t => {
    const old = (content, rules = "") => `<widget typeId="org.csstudio.opibuilder.widgets.groupingContainer" version="1.0.0"><border_style>1</border_style><width>200</width><height>100</height>${rules}${content}</widget>`;
    const widgets = (await convert(t, old(old(widget("rectangle")), `<rules>${rule("visible", [["pv0==1", "false"]])}</rules>`), { version: "1.0.0" })).slice(1);
    // the background and the line of each group, and the rectangle inside
    assert.equal(widgets.filter(({ type }) => type === "Rectangle").length, 5);
    for (const { type, style, text, rules } of widgets) {
        if (type === "Group") assert.deepEqual([text.showBox, style.borderWidth], [false, 0]);
        else assert.equal(rules.at(-1).propertyName, "Invisible in Operation");
    }
});

test("the title bar of a group has the same colors with and without a rule, also in old files", async t => {
    const colors = `<foreground_color>${color(1, 2, 3)}</foreground_color><background_color>${color(4, 5, 6)}</background_color><line_color>${color(7, 8, 9)}</line_color>`;
    for (const [version, expected] of [["3.0.0", ["rgba(1, 2, 3, 1)", "rgba(7, 8, 9, 1)"]], ["2.0.0", ["rgba(4, 5, 6, 1)", "rgba(1, 2, 3, 1)"]]]) {
        for (const rules of [[], [rule("visible", [["pv0==1", "false"]])]]) {
            const content = widget("group", `<style>1</style>${colors}`, rules).replace("3.0.0", version);
            const { style } = (await convert(t, content)).find(({ type }) => type === "Label");
            assert.deepEqual([style.color, style.backgroundColor], expected, `version ${version}, ${rules.length} rules`);
        }
    }
});

test("a rule compares the text of a local Boolean PV", async t => {
    const expressions = ["pvStr0 == 'true'", "pvStr0 != 'true'", "pvStr0 == 'false'", "pvStr0 != 'false' and pv0 == 1"];
    for (const name of ["loc://b<VBoolean>(true)", "loc://$(P)b<VBoolean>(true)"]) {
        const [canvas, ...labels] = await convert(t, "<macros><P>x</P></macros>" + expressions.map(expression => widget("label", "", [rule("x", [[expression, "777"]], [name])])).join(""));
        const display = await openLiveDisplay(t, {}, labels, { canvas });
        const look = async value => {
            await display.channels.put(name.replace("$(P)", "x").replace(/<.*/, ""), value);
            await display.settle();
            return labels.map(({ widgetKey }) => display.get(widgetKey).getAllStyle().left === 777);
        };
        assert.deepEqual(await look(1), [true, false, false, true], name);
        assert.deepEqual(await look(0), [false, true, true, false], name);
    }
});

test("a rule can use a calculated PV", async t => {
    const look = await open(t, widget("label", "", [rule("visible", [["pv0==0", "false"]], ["=`A`+`B`==0?0:1"])]));
    for (const [values, expected] of [[{ A: 0, B: 0 }, false], [{ A: 0, B: 3 }, true], [{ A: 0 }, true], [{}, true]]) {
        assert.equal(isShown(look(values)[0]), expected, JSON.stringify(values));
    }
    const several = await open(t, widget("label", "", [rule("visible", [["!(pv0>pv1)", "false"]], ["=`A`*2", "B"])]));
    for (const [values, expected] of [[{ A: 1, B: 1 }, true], [{ A: 1, B: 2 }, false], [{ B: 2 }, true], [{ A: 1 }, true]]) assert.equal(isShown(several(values)[0]), expected, JSON.stringify(values));
});

test("a text can be joined to a choice between two texts", async t => {
    const expressions = [
        "(('RUN' if pv0 else 'IDLE') + '!') == 'RUN!'", "('!' + ('RUN' if pv0 else 'IDLE')) == '!RUN'",
        "'<' + ('RUN' if pv0 else 'IDLE') + ' ' + pvStr1 + '>' == '<RUN ON>'",
    ];
    const label = expression => widget("label", "", [rule("x", [[expression, "777"]], ["A", "B"])]);
    const look = await open(t, expressions.map(label).join(""));
    const results = values => look(values).map(({ style }) => style.left === 777);
    assert.deepEqual(results({ A: 1, B: "ON" }), [true, true, true]);
    assert.deepEqual(results({ A: 0, B: "ON" }), [false, false, false]);
    // Phoebus waits for all PVs of a rule
    assert.deepEqual(results({ B: "ON" }), [false, false, false]);
    assert.deepEqual(results({ A: 1 }), [false, false, false]);
});

test("a rule compares the text of any PV, a number is its own text", async t => {
    const label = expression => widget("label", "", [rule("x", [[expression, "777"]])]);
    const expressions = ['pvStr0=="ON"', 'pvStr0!="ON"', '!(pvStr0=="ON")', '!(pvStr0!="ON")', '"OUT" != pvStr0'];
    const look = await open(t, expressions.map(label).join(""));
    const isApplied = values => look(values).map(({ style }) => style.left === 777);
    for (const A of [1, "1"]) assert.deepEqual(isApplied({ A }), [false, true, true, false, true]);
    assert.deepEqual(isApplied({}), [false, false, false, false, false]);
    assert.deepEqual(isApplied({ A: "ON" }), [true, false, false, true, true]);
    assert.deepEqual(isApplied({ A: "OUT" }), [false, true, true, false, false]);
    // also not the expressions after the one with the text
    const several = await open(t, widget("label", "<text>file</text>", [rule("text", [['pvStr0=="ON"', "on"], ["true", "other"]])]));
    for (const [A, text] of [["ON", "on"], ["OUT", "other"], [1, "other"], [0, "other"], [undefined, "file"]]) assert.equal(several({ A })[0].text.text, text, `${A}`);
});

test("a rule that compares a text waits for the name of a state, but takes a number that is a text", async t => {
    const openLive = async (expression, pv, pvName = "A") => {
        const [canvas, tdl] = await convert(t, widget("label", "<text>file</text>", [rule("text", [[expression, "yes"]], [pvName])]));
        const display = await openLiveDisplay(t, { "ca://A": pv }, [tdl], { canvas });
        await display.settle();
        const isTrue = () => display.get(tdl.widgetKey).getAllText().text === "yes";
        return { isTrue, settle: display.settle, set: async fields => { display.ioc.set("ca://A", fields); await display.settle(); return isTrue(); } };
    };
    const text = await openLive("pvStr0 != 'OK'", { type: "STRING", value: "1" });
    assert.deepEqual([text.isTrue(), await text.set({ value: "OK" }), await text.set({ value: "10" })], [true, false, true]);
    const number = await openLive("pvStr0 != 'OK'", { type: "LONG", value: 7 });
    assert.equal(number.isTrue(), true);
    // the names of the states can be numbers, and a state can be without a name
    const state = await openLive("pvStr0 != 'All'", { type: "ENUM", labels: ["1", "2", "All"], value: 0 });
    assert.deepEqual([state.isTrue(), await state.set({ value: 2 }), await state.set({ value: 1 }), await state.set({ value: 3 })], [true, false, true, false]);
    // the alarm severity has the names of the field .SEVR
    const severity = await openLive("pvStr0 != 'MAJOR'", { type: "DOUBLE", value: 7, severity: 2 }, "A.SEVR");
    assert.deepEqual([severity.isTrue(), await severity.set({ severity: 1 })], [false, true]);

    for (const [expression, expected] of [["pvStr0 != 'OK'", true], ["pvStr0 != 'OK' and pvInt0 == 0", true], ["pvStr0 == '0'", false]]) {
        // the first sample comes before the names
        const names = Promise.withResolvers();
        const display = await openLive(expression, { type: "ENUM", value: 0, metadata: () => names.promise });
        assert.equal(display.isTrue(), false, expression);
        names.resolve({ value: 0, severity: 0, status: 0, strings: ["OPEN", "OK"], number_of_string_used: 2 });
        await display.settle();
        assert.equal(display.isTrue(), expected, expression);
    }
});

test("the text of a Boolean PV is true or false, as in Phoebus", async t => {
    // the PV "true" locks this control
    const enable = rule("enabled", [["pvStr0 != 'true'", "true"]], ["pva://LOCK"]);
    const [canvas, entry, ...labels] = await convert(t, widget("textentry", "<pv_name>A</pv_name><enabled>false</enabled>", [enable])
        + ["pvStr0 == 'true'", "pvStr0 == 'false'", "pv0 == 1"].map(expression => widget("label", "<text>no</text>", [rule("text", [[expression, "yes"]], ["pva://LOCK"])])).join(""));
    const display = await openLiveDisplay(t, { "ca://A": {}, "pva://LOCK": { type: "BOOLEAN", value: true } }, [entry, ...labels], { canvas });
    const look = async () => {
        await display.settle();
        return [display.get(entry.widgetKey).getAllText().disabled, ...labels.map(({ widgetKey }) => display.get(widgetKey).getAllText().text)];
    };
    assert.deepEqual(await look(), [true, "yes", "no", "yes"]);
    display.ioc.set("pva://LOCK", { value: false });
    assert.deepEqual(await look(), [false, "no", "yes", "no"]);
    display.ioc.disconnect("pva://LOCK");
    assert.deepEqual(await look(), [true, "no", "no", "no"]);
});

test("a rule takes the name of the state from an enum PV, and its number for a calculation", async t => {
    const label = (...rules) => widget("label", "<text>file</text>", rules);
    const calculated = (property, expression) => rule(property, [["True", expression]], ["A"], { isCalculated: true });
    const tdls = await convert(t, label(rule("text", [['pvStr0=="OPEN"', "alarm"]])) + label(calculated("text", "pvStr0")) + label(calculated("text", '"is " + pvStr0')) + label(calculated("x", "pv0"))
        + label(rule("x", [["pv0==1", "777"]])) + label(rule("text", [['pvStr0 in ["CLOSED", "OPEN"] and pvInt0 == 0', "both"]])));
    const pv = { value: 1, states: ["CLOSED", "OPEN"] };
    const look = (canvas) => {
        const display = openDisplay(structuredClone(tdls.slice(1)), { canvas });
        display.root.getChannelsManager().getWidgetValue = (_name, raw) => raw ? pv.value : pv.states[pv.value] ?? pv.value;
        const shown = tdls.slice(1).map(({ widgetKey }) => display.get(widgetKey).updateAllStyleAndText() ?? [display.get(widgetKey).getAllText().text, display.get(widgetKey).getAllStyle().left]);
        return [shown[0][0], shown[1][0], shown[2][0], shown[3][1], shown[4][1], shown[5][0]];
    };
    assert.deepEqual(look(structuredClone(tdls[0])), ["alarm", "OPEN", "is OPEN", 1, 777, "file"]);
    pv.value = 0;
    assert.deepEqual(look(structuredClone(tdls[0])), ["file", "CLOSED", "is CLOSED", 0, 0, "both"]);
    // in a TDL the same rules get the number
    pv.value = 1;
    assert.deepEqual(look({}), ["file", "1", "is 1", 1, 777, "file"]);
});

test("a calculated position moves a widget wherever it is in the file", async t => {
    for (const property of ["x", "y"]) {
        for (const place of [1000, 1001, 3003]) {
            const look = await open(t, widget("label", `<${property}>${place}</${property}>`, [rule(property, [["True", "pvInt0"]], ["A"], { isCalculated: true })]));
            const [{ style }] = look({ A: 50 });
            assert.equal(property === "x" ? style.left : style.top, 50, `${property} = ${place}`);
        }
    }
});

test("the integers 1 and 0 show and hide a widget", async t => {
    for (const visible of [true, false]) {
        const hide = rule("visible", [["True", "pvInt0"]], ["A"], { isCalculated: true });
        const look = await open(t, widget("label", `<visible>${visible}</visible>`, [hide]) + group(`<visible>${visible}</visible>${widget("rectangle")}`, [hide]));
        const isShown = A => look({ A }).filter(({ type }) => type !== "Group").map(({ text }) => !text.invisibleInOperation);
        assert.ok(isShown(0).every(shown => !shown) && isShown(0).length >= 2);
        assert.ok(isShown(1).every(shown => shown));
        // Phoebus keeps the setting of the file for any other number, and without a value
        for (const A of [2, undefined]) assert.ok(isShown(A).every(shown => shown === visible), `${A}`);
    }
});

test("an embedded display shows the file of the display while the PV of its rule has no value", async t => {
    const [, tdl] = await convert(t, widget("embedded", "<file>a.bob</file>", [rule("file", [["pv0!=1", "b.bob"]])]));
    const tabOf = value => require("mathjs").evaluate(tdl.rules[0].propertyValue.replaceAll("[A]", value));
    assert.deepEqual([undefined, 0, 1].map(tabOf), [0, 1, 0]);
});

test("a numeric PV name in an LED macro cannot turn a disconnected LED on", async t => {
    const [canvas, led] = await convert(t, widget("led", "<pv_name>$(dev_bin)</pv_name>"));
    const disconnected = "rgba(200, 0, 200, 0.7843137254901961)";
    assert.equal(led.text.fallbackColor, disconnected);
    const [off, on] = led.itemColors;
    for (const name of ["1", "0", "STATUS"]) {
        for (const [value, fill] of [[undefined, disconnected], [0, off], [0.5, off], [1, on], [3, on], [-2, on], ["3", on], ["-9223372036854775808", on], [[3], on], ["", disconnected], ["unknown", disconnected]]) {
            const display = openDisplay([structuredClone(led)], { canvas, externalMacros: [["dev_bin", name]], values: { [name]: value } });
            const indicator = display.get(led.widgetKey);
            assert.equal(indicator.getAllText().fallbackColor, disconnected);
            assert.equal(indicator.calcItemColor(), fill, `${name} = ${value}`);
        }
    }
});

test("a rule for the color of off also changes the color of a button without a value", async t => {
    const colors = `<off_color>${color(1, 1, 1)}</off_color><on_color>${color(2, 2, 2)}</on_color>`;
    const offColor = rule("off_color", [["pv0==1", color(3, 3, 3)]]);
    for (const bit of [-1, 0]) {
        const content = `<pv_name>S</pv_name><bit>${bit}</bit>${colors}`;
        const [canvas, ...buttons] = await convert(t, widget("bool_button", content, [offColor]) + widget("slide_button", content, [offColor]));
        assert.equal(buttons.length, 2);
        for (const button of buttons) {
            const shown = values => {
                const widget = openDisplay([structuredClone(button)], { canvas, values }).get(button.widgetKey);
                widget.updateAllStyleAndText();
                return [widget.calcItemIndex(), widget.calcItemColor().replaceAll(" ", ""), widget.getAllText().fallbackColor];
            };
            assert.deepEqual(shown({ S: 0, A: 1 }), [0, "rgba(3,3,3,1)", "rgba(3,3,3,0.4)"], button.type);
            assert.deepEqual(shown({ A: 1 }), [undefined, "rgba(3,3,3,0.4)", "rgba(3,3,3,0.4)"], button.type);
            assert.deepEqual([shown({ S: 3 }), shown({})], [[1, "rgba(2,2,2,1)", "rgba(1,1,1,0.4)"], [undefined, "rgba(1,1,1,0.4)", "rgba(1,1,1,0.4)"]], button.type);
        }
    }
});

test("a rule for the color of on or off, or of a state, also changes the color of the text", async t => {
    const [white, black] = ["rgba(255, 255, 255, 1)", "rgba(0, 0, 0, 1)"];
    const [off, on, light, blue] = [[60, 100, 60], [60, 255, 60], [250, 250, 250], [0, 0, 90]].map(rgb => ({ xml: color(...rgb), css: `rgba(${rgb.join(", ")}, 1)` }));
    const text = `<pv_name>S</pv_name><foreground_color>${color(255, 255, 255)}</foreground_color>`;
    const led = `${text}<off_label>off</off_label><on_label>on</on_label><off_color>${off.xml}</off_color><on_color>${on.xml}</on_color>`;
    const states = [off, on].map(({ xml }, value) => `<state><value>${value}</value><label>${value}</label><color>${xml}</color></state>`).join("");
    const multi = `${text}<states>${states}</states>`;
    // what Phoebus shows: the color of the LED and of its text for S = 0 and for S = 1
    for (const [type, content, property, ruleColor, expected] of [
        ["led", led, "off_color", light, [[light.css, black], [on.css, black]]],
        ["led", led, "on_color", blue, [[off.css, white], [blue.css, white]]],
        ["multi_state_led", multi, "states[0].color", light, [[light.css, black], [on.css, black]]],
        ["multi_state_led", multi, "states[1].color", blue, [[off.css, white], [blue.css, white]]],
    ]) {
        const [canvas, tdl] = await convert(t, widget(type, content, [rule(property, [["pv0 > 0", ruleColor.xml]])]));
        const look = values => {
            const opened = openDisplay([structuredClone(tdl)], { canvas: structuredClone(canvas), values }).get(tdl.widgetKey);
            return [opened.calcItemColor(), opened.getAllStyle().color];
        };
        assert.deepEqual([0, 1].map(S => look({ S, A: 1 })), expected, property);
        for (const A of [0, undefined]) assert.deepEqual([0, 1].map(S => look({ S, A })), [[off.css, white], [on.css, black]], `${property}, not active`);
    }

    // both rules at once, and a rule for the color of the text, which is shown as it is
    const both = [rule("off_color", [["pv0 > 0", light.xml]]), rule("on_color", [["pv0 > 0", blue.xml]], ["B"])];
    const lookAt = await open(t, widget("led", led, both));
    const textWith = values => [0, 1].map(S => lookAt({ S, ...values })[0].style.color);
    assert.deepEqual([textWith({ A: 1, B: 1 }), textWith({ A: 1, B: 0 }), textWith({ A: 0, B: 1 }), textWith({ B: 1 }), textWith({})],
        [[black, white], [black, black], [white, white], [white, white], [white, black]]);
    const grey = [128, 128, 128];
    for (const order of [[0, 1], [1, 0]]) {
        const rules = [both[0], rule("foreground_color", [["pv0 > 0", color(...grey)]], ["C"])];
        const withText = await open(t, widget("led", led, order.map(index => rules[index])));
        assert.deepEqual([0, 1].map(S => withText({ S, A: 1, C: 1 })[0].style.color), Array(2).fill(`rgba(${grey.join(", ")}, 1)`));
        assert.deepEqual([0, 1].map(S => withText({ S, A: 1, C: 0 })[0].style.color), [black, black]);
    }
    // each rule alone leaves the text white, both together do not
    const dark = [color(9, 9, 60), color(0, 0, 0)].map((xml, value) => `<state><value>${value}</value><label>${value}</label><color>${xml}</color></state>`).join("");
    const lookAtFallback = await open(t, widget("multi_state_led", `${text}<states>${dark}</states><fallback_label>other</fallback_label><fallback_color>${color(9, 9, 60)}</fallback_color>`,
        [rule("foreground_color", [["pv0 >= 1", color(255, 0, 0)]], ["S"]), rule("fallback_color", [["pv0 > 0", color(...grey)]])]));
    assert.deepEqual([[2, 0], [2, 1], [1, 1]].map(([S, A]) => lookAtFallback({ S, A })[0].style.color), [white, black, white]);

    // TDM has rules for the first two states only
    const messages = [];
    t.mock.method(Log, "warn", (...args) => messages.push(args.join(" ")));
    const third = `<state><value>2</value><label>2</label><color>${on.xml}</color></state>`;
    // also if the text would be white on the new color, which the LED does not get
    for (const { xml } of [light, blue]) {
        const [, tdl] = await convert(t, widget("multi_state_led", `${text}<states>${states}${third}</states>`, [rule("states[2].color", [["pv0 > 0", xml]])]));
        assert.match(messages.pop() ?? "", /TDM has no rule for "states\[2\]\.color"/);
        assert.equal(tdl.rules.some(({ boolExpression }) => boolExpression.includes("[A]")), false);
    }
});

test("an embedded display goes back to the file of the display when the PV of its rule has no value any more", async t => {
    const selected = async (rules, steps) => {
        const [canvas, tdl] = await convert(t, widget("embedded", "<file>base.bob</file>", rules));
        const values = {};
        const { root, setMode, get } = openDisplay([tdl], { values, canvas, mode: editing });
        root.getDisplayWindowClient().getTdlFolder = () => "/a";
        setMode(operating);
        const display = get(tdl.widgetKey);
        return steps.map(step => {
            Object.assign(values, { A: undefined, B: undefined }, step);
            display.updateAllStyleAndText();
            return display.getDisplay(display.getRulesText().selectedTab).tdlFileName;
        });
    };
    assert.deepEqual(await selected([rule("file", [["pv0!=1", "alternate.bob"]])], [{}, { A: 2 }, {}, { A: 1 }, { A: 2 }]),
        ["base.bob", "alternate.bob", "base.bob", "base.bob", "alternate.bob"]);
    // two PVs are compared by a function of the converter
    assert.deepEqual(await selected([rule("file", [["pv0>pv1", "alternate.bob"]], ["A", "B"])], [{ A: 2, B: 1 }, { A: 1, B: 2 }, { A: 2 }, { B: 1 }]),
        ["alternate.bob", "base.bob", "base.bob", "base.bob"]);
});

test("two rules for the file of an embedded display do not need the PVs of each other", async t => {
    const file = (value, pv, more = []) => rule("file", [["pv0==1", value], ...more], [pv]);
    // where it is, or "hidden", and its file
    const open = async (base, rules, more = "") => {
        const tdls = await convert(t, widget("embedded", `${base}<x>30</x>${more}`, rules));
        return values => {
            const { root, setMode, get } = openDisplay([structuredClone(tdls[1])], { values, canvas: structuredClone(tdls[0]), mode: editing });
            root.getDisplayWindowClient().getTdlFolder = () => "/a";
            setMode(operating);
            const display = get(tdls[1].widgetKey), { left } = display.getAllStyle();
            return left < -9999 ? "hidden" : `${display.getDisplay(display.getRulesText().selectedTab ?? 0).tdlFileName} ${left}`;
        };
    };
    const states = [{}, { A: 1 }, { B: 1 }, { A: 1, B: 0 }, { A: 0, B: 1 }, { A: 1, B: 1 }];
    const base = "<file>base.bob</file>";
    for (const [label, look, expected] of [
        ["no file", await open("", [file("a.bob", "A"), file("b.bob", "B")]), ["hidden", "a.bob 30", "b.bob 30", "a.bob 30", "b.bob 30", "b.bob 30"]],
        ["the first rule hides", await open(base, [file("", "A"), file("b.bob", "B")]), ["base.bob 30", "hidden", "b.bob 30", "hidden", "b.bob 30", "b.bob 30"]],
        ["the second rule hides", await open(base, [file("a.bob", "A"), file("", "B")]), ["base.bob 30", "a.bob 30", "hidden", "a.bob 30", "hidden", "hidden"]],
        ["no file, the second rule hides", await open("", [file("a.bob", "A"), file("", "B")]), ["hidden", "a.bob 30", "hidden", "a.bob 30", "hidden", "hidden"]],
        ["with a place", await open(base, [rule("x", [["true", "70"]], ["B"]), file("", "A"), file("b.bob", "B")]), ["base.bob 30", "hidden", "b.bob 70", "hidden", "b.bob 70", "b.bob 70"]],
        ["with the visibility", await open("", [file("a.bob", "A"), rule("visible", [["pv0==1", "true"]], ["B"])], "<visible>false</visible>"), ["hidden", "hidden", "hidden", "hidden", "hidden", "a.bob 30"]],
    ]) assert.deepEqual(states.map(look), expected, label);
});

test("a calculated value can compare two PVs", async t => {
    const look = await open(t, widget("label", "<x>27</x>", [rule("x", [["True", "100 if pv0 > pv1 else 2"]], ["A", "B"], { isCalculated: true })]));
    const left = values => look(values)[0].style.left;
    assert.deepEqual([left({ A: 2, B: 1 }), left({ A: 1, B: 2 }), left({ A: 2 })], [100, 2, 27]);
});
