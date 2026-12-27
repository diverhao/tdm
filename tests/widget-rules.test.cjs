const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, operating, Log } = require("./support/renderer.cjs");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");
const { ruleComponentCreators } = require("../dist/rendererProcess/widgets/BaseWidget/ruleComponentCreators");

const rule = (boolExpression, propertyName = "X", propertyValue = "1") => ({ id: propertyName, boolExpression, propertyName, propertyValue });

/** A display in editing mode with one widget that has these rules */
const edit = rules => {
    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { rules, style: { left: 120 } })], { mode: editing });
    const widget = display.get("TextUpdate_1");
    return { ...display, widget, rules: widget.getRules(), saved: () => widget.getTdlCopy(false).rules };
};

test("the condition of a rule is calculated from the PV values", () => {
    const values = { a: 5, n: -3, zero: 0, s: "abc", nan: NaN, "12IDA:m1": 99 };
    for (const [condition, expected] of [
        ["[a] > 3", true], ["[a] > 9", false], ["true", true], ["", false],
        ["[12IDA:m1] > 50", true], ["[7] == 7", true], ["[7] == [a]", false],
        ["[n]^2 > 5", true], ["[n]*[n] == 9", true], ["2 - [n] == 5", true],
        // a condition is false without one of its PVs
        ["[missing] > 3", false], ["[missing] != 3", false], ["[a] == 5 or [missing] == 1", false], ["[missing] == 1 or [a] == 5", false],
        ["not ([missing] == 1)", false], ["[a] == 5 ? true : [missing] == 1", false], ['equalText("[undefined]", "")', false], ["[undefined] != 3", false],
        // unless it asks for this
        ["[missing] == undefined", true], ["[a] == undefined", false], ["[missing] != undefined", false], ['equalText("[missing]", "undefined")', true],
        ["[missing] == undefined or [a] == 5", true], ["[a] == 5 and [missing] == undefined", true], ["[a] == 6 or [missing] == undefined", true],
        ["[missing] == undefined and [missing] > 3", false], ["not ([missing] == undefined)", false],
        ['"[missing]" != "[a]"', false], ["[missing.SEVR] == 3", false], ["[a] == 5 or [zero] == 1", true], ["[a] != undefined", true],
        ['equalText("[s]", "abc")', true], ['equalText("[n]", "-3")', true], ['"[s]" == "abc"', false],
        ["[nan] > 3", false], ["[a", false],
        // a number other than 0 counts as true
        ["[a]", true], ["[n]", true], ["[zero]", false], ["bitAnd([a], 4)", true], ["bitAnd([a], 2)", false],
        ["[nan]", false], ["1 / [zero]", false], ["[s]", false], ['"[s]"', false], ["[missing]", false],
    ]) {
        const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { rules: [rule(condition, "X", "777")] })], { values });
        const { left } = display.get("TextUpdate_1").getAllStyle();
        assert.equal(left === 777, expected, condition);
        display.setMode(editing);
        assert.notEqual(display.get("TextUpdate_1").getAllStyle().left, 777, "a rule does nothing in editing mode");
    }
});

test("a condition without a usable result is reported once, but not while a PV is missing", t => {
    const warnings = [];
    t.mock.method(Log, "warn", (...args) => warnings.push(args.join(" ")));
    const values = {};
    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { rules: [rule('"[a]"'), rule("[b] > 1"), rule("[b]"), rule("[b] != undefined and [b] > 1"), rule("[b] > 1 or [b] == undefined")] })], { values });
    const widget = display.get("TextUpdate_1");
    assert.deepEqual(warnings, []);
    for (let value = 0; value < 4; value++) {
        Object.assign(values, { a: value, b: value });
        widget.updateAllStyleAndText();
    }
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Rule 1 of TextUpdate_1 .*""\[a\]""/);
});

test("a widget that is drawn before its rules are active reports nothing, and a wrong condition is still reported later", t => {
    const warnings = [];
    t.mock.method(Log, "warn", (...args) => warnings.push(args.join(" ")));
    const rules = [rule("true", "X", "777"), rule("[a] == undefined"), rule('"[a]"')];
    const { root, get } = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { rules })], { mode: editing, values: { a: 1 } });
    const widget = get("TextUpdate_1");
    // a page that opens in operating mode is drawn once before the widgets begin their work
    root.getWindowState().setState(operating);
    widget.updateAllStyleAndText();
    assert.deepEqual(warnings, []);
    widget.jobsAsOperatingModeBegins();
    widget.updateAllStyleAndText();
    assert.equal(widget.getAllStyle().left, 777);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Rule 3 of TextUpdate_1/);
});

test("the value of a rule is inserted as it is", () => {
    const valueOf = (type, propertyName, propertyValue, values = {}) => {
        const display = openDisplay([widgetTdl(type, `${type}_1`, { rules: [rule("true", propertyName, propertyValue)] })], { values });
        const widget = display.get(`${type}_1`);
        return { ...widget.getAllStyle(), ...widget.getAllText() };
    };
    assert.equal(valueOf("Label", "Text", "T = [t] K", { t: -4 }).text, "T = -4 K");
    assert.equal(valueOf("Label", "Text", "T = [t] K").text, definitions.defaultLabelTdl.text.text, "ignored without a value");
    assert.equal(valueOf("Label", "Text", "[t]^2", { t: -4 }).text, "-4^2");
    assert.equal(valueOf("TextUpdate", "X", "[x]", { x: -4 }).left, -4);
    assert.equal(valueOf("TextUpdate", "X", "[x]px", { x: -4 }).left, -4);
    assert.equal(valueOf("Rectangle", "Angle", "rotate([x]deg)", { x: -4 }).transform, "rotate(-4deg)");
    for (const type of ["LED", "LEDMultiState", "ByteMonitor"]) assert.equal(valueOf(type, "Shape", "square").shape, "square", type);
    assert.equal(valueOf("Tank", "Tank Color", "rgba(1,2,3,1)").containerColor, "rgba(1,2,3,1)");
    assert.equal(valueOf("Thermometer", "Tube Color", "rgba(1,2,3,1)").containerColor, "rgba(1,2,3,1)");
});

test("a negative PV value keeps its sign in a calculated rule value", () => {
    const valueOf = (propertyName, propertyValue) => {
        const rules = [rule("true", propertyName, propertyValue)];
        const widget = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { rules })], { values: { n: -3, p: 4 } }).get("TextUpdate_1");
        return { ...widget.getAllStyle(), ...widget.getAllText() };
    };
    for (const [propertyValue, expected] of [["[n]^2", 9], ["100 + 2[n]", 94], ["100-[n]", 103], ["[p]^2 - [p]", 12], ["1e[n]", 0.001]]) {
        assert.equal(valueOf("X", propertyValue).left, expected, propertyValue);
    }
    assert.equal(valueOf("Wrap Word", "[n]^2 > 5").wrapWord, true);
});

test("each property that a rule can change is a property of the widget", () => {
    // only older files have these, they are not offered for a new rule
    const unread = new Set(["SlideButton Selected BG Color", "SlideButton Unselected BG Color", "SlideButton Box Ratio",
        "Thermometer Show Channel Value"]);
    const unknown = [];
    for (const type of Object.keys(definitions.type_widget_tdl_schema_registry)) {
        if (["Canvas", "GroupSelection2", "MouseSelectionRegion", "ErrorBox", "Talhk"].includes(type)) continue;
        const widget = openDisplay([widgetTdl(type, `${type}_1`)], { mode: editing }).get(`${type}_1`);
        const rules = widget.getRules();
        if (rules === undefined) continue;
        rules.addRule();
        const [newRule] = rules.getRules();
        for (const [name, internalName] of Object.entries(newRule.getRuleComponentTypesMap())) {
            const component = ruleComponentCreators[internalName]?.(newRule);
            if (component?.getWidgetValue() === undefined) unknown.push(`${type} ${name}`);
        }
        widget.dispose();
    }
    assert.deepEqual(unknown.filter(name => !unread.has(name)), []);
});

test("a new rule can be saved and loaded", () => {
    const { rules, saved, widget, history } = edit([]);
    rules.addRule();
    assert.deepEqual(saved().map(({ propertyName, propertyValue }) => [propertyName, propertyValue]), [["X", "120"]]);
    definitions.verifyWidgetTdl(normalizeWidgetTdl(widget.getTdlCopy(false)));
    assert.equal(history.getModified(), true);
    assert.deepEqual(history.popTdl().TextUpdate_1.rules, []);
    assert.equal(history.popTdl(), undefined, "one undo step");
});

test("a new rule is recorded also when the widget has the value of the template", () => {
    const { rules, widget, history } = edit([]);
    widget.getStyle().left = 42;
    history.registerAction(true);
    rules.addRule();
    assert.equal(history.getModified(), true);
});

test("an edit of a rule can be undone", () => {
    const { rules, history } = edit([rule("[a] > 1", "X", "1")]);
    const [first] = rules.getRules();
    first.setPropertyValue("1");
    assert.equal(history.getModified(), false, "nothing has changed");
    first.setPropertyValue("99");
    first.setBoolExpression("[a] > 9");
    history.registerAction();
    const undone = [history.popTdl(), history.popTdl()].map(tdl => tdl.TextUpdate_1.rules[0]);
    assert.deepEqual(undone.map(({ boolExpression, propertyValue }) => [boolExpression, propertyValue]), [["[a] > 1", "99"], ["[a] > 1", "1"]]);
});

test("removing and moving rules is recorded and can be undone", () => {
    const names = tdl => tdl.map(({ propertyName }) => propertyName).join(" ");
    const { rules, saved, history } = edit([rule("true", "X"), rule("true", "Y"), rule("true", "Width")]);
    rules.moveUpRule(0);
    rules.moveDownRule(2);
    assert.equal(history.getModified(), false, "the first and the last rule stay where they are");

    rules.moveDownRule(0);
    assert.equal(names(saved()), "Y X Width");
    rules.moveUpRule(2);
    assert.equal(names(saved()), "Y Width X");
    rules.removeRule(0);
    assert.equal(names(saved()), "Width X");
    assert.deepEqual(rules.getRules().map(item => [item.getIndex(), item.getPropertyName()]), [[0, "Width"], [1, "X"]]);
    assert.equal(history.getModified(), true);
    assert.deepEqual([1, 2, 3].map(() => names(history.popTdl().TextUpdate_1.rules)), ["Y Width X", "Y X Width", "X Y Width"]);
});

test("a property that is true or false takes a number like a condition does", () => {
    const rules = value => [rule("true", "Wrap Word", value), rule("true", "Invisible in Operation", value)];
    const shown = (value, a) => {
        const text = openDisplay([widgetTdl("Label", "Label_1", { text: { wrapWord: false }, rules: rules(value) })], { values: { a } }).get("Label_1").getAllText();
        return [text.wrapWord, text.invisibleInOperation];
    };
    for (const [value, a] of [["true"], ["1"], ["[a]", 1], ["[a] > 0.5", 1], ["[a]", "true"]]) assert.deepEqual(shown(value, a), [true, true], value);
    // no usable result leaves the property as it is
    for (const [value, a] of [["false"], ["0"], ["2 / 0"], ["sqrt(-1)"], ["[a]", "abc"]]) assert.deepEqual(shown(value, a), [false, false], value);
});

test("a rule for a text without a usable value leaves the text as it is", () => {
    const text = (...values) => {
        const rules = values.map(propertyValue => ({ ...rule("true", "Text"), propertyValue }));
        return openDisplay([widgetTdl("Label", "Label_1", { text: { text: "Original" }, rules })], { values: { x: 5 } }).get("Label_1").getAllText().text;
    };
    assert.deepEqual([text("[A"), text(undefined), text("before", "[A"), text("")], ["Original", "Original", "before", ""]);
    assert.deepEqual([text("x = [x]"), text("[7] of [x]")], ["x = 5", "7 of 5"]);
});
