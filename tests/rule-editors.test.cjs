const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");

const rule = (propertyName, propertyValue, boolExpression = "true") => ({ id: propertyName, boolExpression, propertyName, propertyValue });

test("the number of a rule can be calculated from PV values", () => {
    const values = { "tdm:demo:02": 3, negative: -3, nan: NaN, text: "abc", 7: 99, "ca://7": 99, wf: [5, 6] };
    for (const [propertyValue, expected] of [
        ["200 + [tdm:demo:02] * 8", 224], ["[tdm:demo:02] * 15", 45], ["100 - [negative]", 103], ["[tdm:demo:02]", 3],
        ["12", 12], [" -1.5e1 ", -15], ["12px", 12],
        // the rule is ignored if there is no number to place the widget
        ["200 + [nan] * 8", 77], ["[nan]", 77], ["[text]", 77], ["", 77], ["1/0", 77], ["[missing] + 5", 77],
        ["100 + [text]", 77], ["200 +", 77], ["200 + sqrt(-1)", 77], ["[missing", 77], ["12 cm", 12], ["[wf]", 5],
        // a number in brackets is a constant, also if there is a PV with this name
        ["[7] + 1", 8], ["[ca://7] + 1", 100],
        ["2[tdm:demo:02]", 6], ["compareNumbers([tdm:demo:02], [negative])", 1],
    ]) {
        const display = openDisplay([widgetTdl("Rectangle", "Rectangle_1", { style: { left: 77 }, rules: [rule("X", propertyValue)] })], { values });
        assert.equal(display.get("Rectangle_1").getAllStyle().left, expected, propertyValue);
    }
});

/** The element that edits the value of the only rule of a widget. */
function editRule(t, type, propertyName, propertyValue) {
    const { history, get } = openDisplay([widgetTdl(type, `${type}_1`, { rules: [rule(propertyName, propertyValue, "[a] > 1")] })], { mode: editing });
    const [baseRule] = get(`${type}_1`).getRules().getRules();
    const component = baseRule.getRuleComponent();
    return {
        component, stored: () => baseRule.getPropertyValue(), condition: () => baseRule.getBoolExpression(),
        steps: () => history.getCurrentTdlIndex(), modified: () => history.getModified(),
        value: mount(t, component.ElementPropertyValue),
    };
}

test("one edit of a rule value is one undo step, and the enter key without a change is none", t => {
    for (const [type, propertyName, old, text, stored] of [
        ["Label", "X", "10", "[a] * 2", "[a] * 2"], ["Label", "Text", "old", "new", "new"],
        ["Label", "Angle", "rotate(10deg)", "45", "rotate(45deg)"], ["EmbeddedDisplay", "Select Tab Index", "0", "2", "2"],
    ]) {
        const edit = editRule(t, type, propertyName, old);
        assert.ok(edit.value.enter(), propertyName);
        assert.deepEqual([edit.stored(), edit.steps(), edit.modified()], [old, 0, false], propertyName);
        edit.value.type(text);
        assert.ok(edit.value.enter(), propertyName);
        assert.deepEqual([edit.stored(), edit.steps(), edit.modified()], [stored, 1, true], propertyName);
        t.mock.restoreAll();
    }

    const choices = editRule(t, "Label", "Horizontal Align", "center");
    choices.value.find("select").onChange({ target: { value: "flex-end" }, preventDefault() { } });
    assert.deepEqual([choices.stored(), choices.steps()], ["flex-end", 1]);
    t.mock.restoreAll();

    const checkBox = editRule(t, "Label", "Invisible in Operation", "false");
    checkBox.value.find("input").onChange({});
    assert.deepEqual([checkBox.stored(), checkBox.steps()], ["true", 1]);
});

test("a new angle can be typed into an empty field", t => {
    const { value, stored, steps } = editRule(t, "Label", "Angle", "rotate(10deg)");
    for (const text of ["", "4", "45"]) {
        value.type(text);
        assert.equal(value.shown(), text);
    }
    value.enter();
    assert.equal(stored(), "rotate(45deg)");
    for (const [text, expected] of [["", 45], ["abc", 45], ["400", 360], ["-5", 0]]) {
        value.type(text);
        value.enter();
        assert.deepEqual([value.shown(), stored()], [`${expected}`, `rotate(${expected}deg)`], text);
    }
    value.type("90");
    value.find("input").onBlur({});
    assert.equal(value.shown(), "0", "the enter key is needed");
    assert.equal(steps(), 3);
});

test("choosing the color of a rule leaves the undo step to the color picker", t => {
    const { value, component, stored, steps } = editRule(t, "Label", "Text Color", "rgba(1,2,3,1)");
    const [collapsible] = value.render();
    collapsible.props.updateFromSidebar(undefined, "color", [10, 20, 30, 50]);
    assert.equal(stored().replaceAll(" ", ""), "rgba(10,20,30,0.5)");
    assert.equal(steps(), 0);
    for (const color of ["red", "rgb(1,2,3)"]) assert.deepEqual(component.evaluatePropertyValue(color), { style: { color } });
});

test("the condition of a rule goes back to the stored text when its field is left", t => {
    const { component, condition, steps } = editRule(t, "Label", "X", "10");
    const field = mount(t, component.ElementBoolExpression);
    field.type("[a] > 50");
    field.find("input").onBlur({});
    assert.deepEqual([field.shown(), condition(), steps()], ["[a] > 1", "[a] > 1", 0]);
    field.type("[a] > 50");
    assert.ok(field.enter());
    assert.deepEqual([field.shown(), condition(), steps()], ["[a] > 50", "[a] > 50", 1]);
});
