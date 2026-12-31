// How controls and pictures show the state of their PV, above all when it has no value.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");

const rule = (propertyName, propertyValue, boolExpression = "true") => ({ id: propertyName, boolExpression, propertyName, propertyValue });

/** A display with one widget. A PV that is not in the values is disconnected. */
function open(type, { channelNames = ["a"], values = {}, mode, ...fields } = {}) {
    const display = openDisplay([widgetTdl(type, `${type}_1`, { channelNames, ...fields })], { values, mode });
    display.root.getChannelsManager().getNumerOfStringsUsed = () => undefined;
    return { ...display, widget: display.get(`${type}_1`) };
}

/** The style of the button, and of its LED if it has one */
function buttonStyles(t, widget) {
    const [button, led] = mount(t, widget._ElementBooleanButton).render().map(({ props }) => props.style);
    return { button, led };
}
// the shadow of a pressed button is at the top
const isPressed = style => style.borderTop.includes("rgba(100,100,100,1)");

test("a check box is unchecked and a button released while the PV has no value", t => {
    const cases = [
        // [PV names, values, checked]
        [["a"], {}, false], [[], {}, false], [[""], {}, false],
        [["[a] + 1"], {}, false], [["[a] + [b]"], { a: 1 }, false],
        // real values
        [["a"], { a: 0 }, false], [["a"], { a: 1 }, true], [["a"], { a: 5 }, true], [["a"], { a: "text" }, true],
        [["a"], { a: "" }, true], [["a"], { a: NaN }, true], [["a"], { a: [0, 0] }, true],
        [["[a] + 1"], { a: -1 }, false], [["[a] + 1"], { a: 4 }, true], [["[5] - 5"], {}, false], [["[5] - 1"], {}, true],
    ];
    for (const [channelNames, values, checked] of cases) {
        const name = `${channelNames} ${JSON.stringify(values)}`;
        const checkBox = open("CheckBox", { channelNames, values, text: { bit: -1 } }).widget;
        assert.equal(checkBox.calcCheckState(), checked, name);
        const button = open("BooleanButton", { channelNames, values, text: { bit: -1, appearance: "traditional" } }).widget;
        assert.equal(isPressed(buttonStyles(t, button).button), checked, name);
    }
    // a PV of a rule is not the PV of the widget
    const rules = [rule("X", "1", "[b] > 0")];
    const text = { bit: -1, appearance: "traditional" };
    assert.equal(open("CheckBox", { channelNames: [], values: { b: 5 }, rules, text: { bit: -1 } }).widget.calcCheckState(), false);
    assert.equal(isPressed(buttonStyles(t, open("BooleanButton", { channelNames: [], values: { b: 5 }, rules, text }).widget).button), false);
});

test("a lost connection releases the button and unchecks the box, the next value brings them back", t => {
    const { widget, values } = open("CheckBox", { values: { a: 1 } });
    const button = open("BooleanButton", { values, text: { appearance: "traditional" } }).widget;
    const shown = () => [widget.calcCheckState(), isPressed(buttonStyles(t, button).button)];
    assert.deepEqual(shown(), [true, true]);
    delete values.a;
    assert.deepEqual(shown(), [false, false]);
    values.a = 1;
    assert.deepEqual(shown(), [true, true]);
    // after a click the button is drawn pressed once
    delete values.a;
    button.buttonPressed = true;
    assert.deepEqual([shown(), shown()], [[false, true], [false, false]]);
});

test("without its LED a Boolean Button has the color of its state", t => {
    const [off, on, fallback] = ["rgba(1,2,3,1)", "rgba(100,110,120,1)", "rgba(200,0,200,1)"];
    const show = (value, appearance, showLED, rules = []) => {
        const values = value === undefined ? {} : { a: value };
        const { widget } = open("BooleanButton", { values, rules, itemColors: [off, on], text: { bit: -1, appearance, showLED, fallbackColor: fallback } });
        return { ...buttonStyles(t, widget), widget };
    };
    const { backgroundColor } = definitions.defaultBooleanButtonTdl.style;
    for (const [value, color] of [[0, off], [1, on], [7, fallback], [undefined, fallback]]) {
        const flat = show(value, "traditional", false);
        assert.equal(flat.button.backgroundColor, color, `${value}`);
        assert.equal(flat.led, undefined);
        const gradient = show(value, "contemporary", false);
        assert.equal(gradient.button.background, gradient.widget.get3dButtonStyle(false, color).background, `${value}`);

        // with the LED the button keeps its own color
        const traditional = show(value, "traditional", true), contemporary = show(value, "contemporary", true);
        assert.equal(traditional.button.backgroundColor, undefined);
        assert.equal(contemporary.button.background, contemporary.widget.get3dButtonStyle(false, backgroundColor).background);
        assert.deepEqual([traditional.led.backgroundColor, contemporary.led.backgroundColor], [color, color]);
    }
});

test("the rules On Color and Off Color of older files change the color of one state", t => {
    const blue = "rgba(0,0,255,1)", rules = [rule("On Color", blue, "[b] > 0")];
    const colors = (value, b, itemRules = rules) => [true, false].map(showLED => {
        const { widget } = open("BooleanButton", { values: { a: value, b }, rules: itemRules, text: { appearance: "traditional", showLED } });
        const { button, led } = buttonStyles(t, widget);
        // the rule must not get into the file
        assert.deepEqual(widget.getTdlCopy(false).itemColors, definitions.defaultBooleanButtonTdl.itemColors);
        return (led ?? button).backgroundColor;
    });
    const [offColor, onColor] = definitions.defaultBooleanButtonTdl.itemColors;
    assert.deepEqual(colors(1, 1), [blue, blue]);
    assert.deepEqual(colors(1, 0), [onColor, onColor]);
    assert.deepEqual(colors(0, 1), [offColor, offColor]);
    assert.deepEqual(colors(0, 1, [rule("Off Color", "red")]), ["red", "red"]);
    assert.deepEqual(colors(1, 1, [rule("Off Color", "red")]), [onColor, onColor]);
});

test("a new rule for the color of a state starts with the present color, and can be saved", () => {
    const itemColors = ["rgba(1,2,3,1)", "rgba(4,5,6,1)"];
    const { widget } = open("BooleanButton", { mode: editing, itemColors });
    const rules = widget.getRules();
    rules.addRule();
    const [newRule] = rules.getRules();
    for (const [name, color] of [["Item 0 Color", itemColors[0]], ["Item 1 Color", itemColors[1]]]) {
        newRule.setPropertyName(name);
        newRule.renewRuleComponent(true);
        assert.equal(newRule.getPropertyValue(), color, name);
        assert.doesNotThrow(() => definitions.verifyWidgetTdl(JSON.parse(JSON.stringify(widget.getTdlCopy(false)))), name);
    }
});

test("a Symbol shows its fallback picture when the PV has no number", t => {
    const pictures = { itemNames: ["data:first", "data:second"], itemValues: [0, 1], text: { fileName: "data:fallback" } };
    const shown = options => mount(t, open("Symbol", { ...pictures, ...options }).widget._ElementSymbol).render()[0].props.src;
    for (const [channelNames, values, picture] of [
        [["a"], {}, "data:fallback"], [["a"], { a: "text" }, "data:fallback"], [["a"], { a: [0, 1] }, "data:fallback"], [["a"], { a: 9 }, "data:fallback"],
        [["[a] + 1"], {}, "data:fallback"], [["[a] + 1"], { a: 0 }, "data:second"],
        [["a"], { a: 0 }, "data:first"], [["a"], { a: 1 }, "data:second"],
        // a picture without a PV stays as it is
        [[], {}, "data:first"], [[""], {}, "data:first"],
    ]) {
        assert.equal(shown({ channelNames, values }), picture, `${channelNames} ${JSON.stringify(values)}`);
        assert.equal(shown({ channelNames, values, mode: editing }), "data:first");
    }
    // a rule can choose the fallback picture
    assert.equal(shown({ rules: [rule("Default File Name", "data:other")] }), "data:other");
});

test("a Binary Image draws a picture only when it has one", t => {
    const { widget, values } = open("BinaryImage", { rules: [rule("X", "1", "[b] > 0")], values: { b: 1 } });
    const image = mount(t, widget._ElementImage);
    const pictures = () => widget._ElementImage() === null ? [] : image.render().map(({ props }) => props.src);
    assert.deepEqual(pictures(), []);
    values.a = "";
    assert.deepEqual(pictures(), []);
    values.a = [];
    assert.deepEqual(pictures(), []);
    for (const number of [0, 137, [137, 80, 78, 71]]) {
        values.a = number;
        assert.deepEqual(pictures(), []);
    }
    values.a = "iVBORw0KGgo=";
    assert.deepEqual(pictures(), ["data:image/png;base64,iVBORw0KGgo="]);
    delete values.a;
    assert.deepEqual(pictures(), []);
    assert.equal(open("BinaryImage", { channelNames: [], rules: [rule("X", "1", "[b] > 0")], values: { b: 1 } }).widget._ElementImage(), null);
    const edited = mount(t, open("BinaryImage", { mode: editing }).widget._ElementImage).find("img");
    assert.match(edited.src, /trend\.svg$/);
});

test("a slider that is invisible in operation is invisible in both looks", () => {
    for (const appearance of ["traditional", "contemporary"]) {
        const opacity = options => open("ScaledSlider", { values: { a: 5 }, ...options }).widget.getElementBodyRawStyle().opacity;
        assert.equal(opacity({ text: { appearance } }), 1, appearance);
        assert.equal(opacity({ text: { appearance, invisibleInOperation: true } }), 0, appearance);
        assert.equal(opacity({ text: { appearance }, rules: [rule("Invisible in Operation", "true")] }), 0, appearance);
        assert.equal(opacity({ text: { appearance, invisibleInOperation: true }, mode: editing }), 1, appearance);
    }
});
