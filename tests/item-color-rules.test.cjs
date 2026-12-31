// The rules "Item 0 Color" and "Item 1 Color" change the first two item colors of all widgets that show them.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { renderToStaticMarkup } = require("react-dom/server");
const { openDisplay, widgetTdl, definitions, editing, operating } = require("./support/renderer.cjs");

const names = ["Item 0 Color", "Item 1 Color"];
const types = ["BooleanButton", "ByteMonitor", "CheckBox", "LED", "LEDMultiState", "RadioButton", "SlideButton", "TextSymbol"];
const itemColors = ["rgba(11,12,13,1)", "rgba(21,22,23,1)", "rgba(31,32,33,1)"], ruleColors = ["rgba(41,42,43,1)", "rgba(51,52,53,1)"];
const fallbackColor = "rgba(61,62,63,1)", background = "rgba(71,72,73,1)";
const rule = (propertyName, propertyValue, boolExpression = "[b] > 0") => ({ id: propertyName, boolExpression, propertyName, propertyValue });

/** Which of these colors the widget shows */
function shownColors(type, { mode = operating, values = {}, rules = [], numItems = 2, text } = {}) {
    const items = type === "ByteMonitor" ? {} : { itemNames: ["zero", "one", "two"].slice(0, numItems), itemValues: [0, 1, 2].slice(0, numItems) };
    const bits = type === "ByteMonitor" ? { bitStart: 0, bitLength: 1 } : {};
    const fields = { channelNames: ["a"], ...items, itemColors: itemColors.slice(0, numItems), rules, text: { fallbackColor, appearance: "traditional", ...bits, ...text } };
    const display = openDisplay([widgetTdl(type, `${type}_1`, fields)], { values, mode });
    display.root.getChannelsManager().getNumerOfStringsUsed = () => undefined;
    const widget = display.get(`${type}_1`);
    const html = renderToStaticMarkup(widget.getElement()).replaceAll(", ", ",");
    // the rule must not get into the file
    assert.deepEqual(widget.getTdlCopy(false).itemColors, itemColors.slice(0, numItems), type);
    return [...itemColors, ...ruleColors, fallbackColor, background].filter(color => html.includes(color));
}

test("a rule changes the color of its item only, as long as it is true", () => {
    const rules = names.map((name, index) => rule(name, ruleColors[index]));
    for (const type of types) {
        for (const a of [0, 1]) {
            assert.deepEqual(shownColors(type, { values: { a, b: 0 }, rules }), [itemColors[a]], `${type} ${a}, not active`);
            assert.deepEqual(shownColors(type, { values: { a }, rules }), [itemColors[a]], `${type} ${a}, no value for the rule`);
            assert.deepEqual(shownColors(type, { values: { a, b: 1 }, rules }), [ruleColors[a]], `${type} ${a}, active`);
            assert.deepEqual(shownColors(type, { values: { a, b: 1 }, rules: [rules[1 - a]] }), [itemColors[a]], `${type} ${a}, rule for the other item`);
        }
        assert.deepEqual(shownColors(type, { values: { b: 1 }, rules }), [fallbackColor], `${type} without a value`);
        assert.ok(!shownColors(type, { mode: editing, values: { a: 1, b: 1 }, rules }).some(color => ruleColors.includes(color)), `${type} in the editor`);
    }
    // the other items keep their colors
    for (const type of ["LEDMultiState", "RadioButton", "TextSymbol"]) assert.deepEqual(shownColors(type, { values: { a: 2, b: 1 }, rules, numItems: 3 }), [itemColors[2]], type);
    // the light of a button, too
    assert.deepEqual(shownColors("BooleanButton", { values: { a: 1, b: 1 }, rules, text: { showLED: true } }), [ruleColors[1]]);
});

test("the last rule that is true wins, also together with the old names", () => {
    const [first, second] = ruleColors;
    const show = (...rules) => shownColors("BooleanButton", { values: { a: 0, b: 1 }, rules });
    assert.deepEqual([show(rule("Off Color", first)), show(rule("On Color", first))], [[first], [itemColors[0]]]);
    assert.deepEqual([show(rule("Off Color", first), rule(names[0], second)), show(rule(names[0], second), rule("Off Color", first))], [[second], [first]]);
    // the rule for one state of the bits comes before the one for all of them
    const both = [rule("Background Color", background), rule(names[1], first)];
    assert.deepEqual([0, 1].map(a => shownColors("ByteMonitor", { values: { a, b: 1 }, rules: both }).filter(color => color !== background || a === 0)), [[background], [first]]);
});

test("a new rule offers these names where they do something, and starts with the present color", () => {
    const edit = (type, fields) => {
        const rules = openDisplay([widgetTdl(type, `${type}_1`, fields)], { mode: editing }).get(`${type}_1`).getRules();
        rules.addRule();
        return rules.getRules()[0];
    };
    const withItemColors = Object.keys(definitions.type_widget_tdl_schema_registry).filter(type => "itemColors" in (definitions[`default${type}Tdl`] ?? {}));
    // these two keep the colors in the file, but never show them
    assert.deepEqual(withItemColors.sort(), [...types, "ChoiceButton", "ComboBox"].sort());
    for (const type of withItemColors) {
        const newRule = edit(type, { itemColors: itemColors.slice(0, 2) });
        assert.deepEqual(newRule.getRuleComponentTypes().filter(name => names.includes(name)), types.includes(type) ? names : [], type);
        for (const [index, name] of types.includes(type) ? names.entries() : []) {
            newRule.setPropertyName(name);
            newRule.renewRuleComponent(true);
            assert.equal(newRule.getPropertyValue(), itemColors[index], `${type} ${name}`);
        }
    }
    // there is no second item
    const newRule = edit("LEDMultiState", { itemNames: ["zero"], itemValues: [0], itemColors: [itemColors[0]], text: { fallbackColor } });
    newRule.setPropertyName(names[1]);
    newRule.renewRuleComponent(true);
    assert.equal(newRule.getPropertyValue(), fallbackColor);
});
