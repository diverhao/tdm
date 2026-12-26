// Which widget is at a place of the running display, and which buttons still react while they are invisible.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { isHotSpot } = require("../dist/rendererProcess/widgets/isHotSpot");
const { isWidgetAt } = require("../dist/rendererProcess/widgets/isWidgetAt");

const rule = (boolExpression, propertyValue, propertyName = "Invisible in Operation") => ({ id: boolExpression + propertyValue, boolExpression, propertyName, propertyValue });
const open = (type, fields) => openDisplay([widgetTdl(type, `${type}_1`, fields)]).get(`${type}_1`);

test("only a button that is always invisible is a hidden place to click on", () => {
    const always = rule("true", "true"), hides = rule("[A] == 1", "true"), shows = rule("[A] == 1", "false"), other = rule("true", "true", "Alarm Border");
    for (const [invisibleInOperation, rules, expected] of [
        [true, [], true], [true, [hides], true], [true, [other], true], [false, [always], true],
        [false, [], false], [false, [hides], false], [false, [other], false], [true, [shows], false], [false, [always, shows], false], [true, [always, shows], false],
    ]) {
        for (const type of ["ActionButton", "BooleanButton"]) {
            const widget = open(type, { text: { invisibleInOperation }, rules });
            assert.equal(isHotSpot(widget), expected, `${type} ${invisibleInOperation} ${JSON.stringify(rules)}`);
            const phoebus = open(type, { text: { invisibleInOperation, phoebus: true }, rules });
            assert.equal(isHotSpot(phoebus), false, "Phoebus does not find an invisible button");
        }
    }
});

test("an invisible widget is hidden from the mouse, except for a hidden place to click on", () => {
    const visibility = (type, fields) => {
        const widget = open(type, fields);
        widget.updateAllStyleAndText();
        return widget.getElementBodyRawStyle().visibility;
    };
    const invisible = { text: { invisibleInOperation: true } };
    for (const type of ["ChoiceButton", "ComboBox", "CheckBox", "RadioButton", "SlideButton", "TextEntry", "Spinner", "ScaledSlider"]) {
        assert.equal(visibility(type, invisible), "hidden", type);
        assert.equal(visibility(type), undefined, type);
    }
    for (const type of ["ActionButton", "BooleanButton"]) {
        assert.equal(visibility(type, invisible), undefined, type);
        assert.equal(visibility(type, { text: { ...invisible.text, phoebus: true } }), "hidden", `${type} of a .bob file`);
    }
});

test("a widget is at the places where it is drawn", () => {
    const style = { left: 100, top: 200, width: 200, height: 20, borderWidth: 0 };
    const at = (fields, x, y) => {
        const widget = open("TextUpdate", fields);
        widget.updateAllStyleAndText();
        return isWidgetAt(widget, x, y);
    };
    assert.ok(at({ style }, 101, 201) && at({ style }, 299, 219) && !at({ style }, 99, 210) && !at({ style }, 150, 221));
    assert.ok(at({ style: { ...style, borderWidth: 5 } }, 96, 196) && !at({ style: { ...style, borderWidth: 5 } }, 94, 210));
    // its center stays at (200, 210)
    for (const [angle, inside, outside] of [["90deg", [200, 115], [120, 210]], ["45deg", [260, 270], [260, 150]], ["-45deg", [260, 150], [260, 270]], ["180deg", [101, 201], [99, 210]]]) {
        const turned = { style: { ...style, transform: `rotate(${angle})` } };
        assert.ok(at(turned, ...inside), angle);
        assert.ok(!at(turned, ...outside), angle);
    }
    assert.ok(!at({ style, text: { invisibleInOperation: true } }, 150, 210));
    const hidden = open("TextUpdate", { style });
    hidden.hide(false);
    assert.ok(!isWidgetAt(hidden, 150, 210), "on a tab that is not selected");
});
