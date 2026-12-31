// Options that no widget uses are not offered any more. Files that contain them still load, and keep them.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { openDisplay, widgetTdl, definitions, editing } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { normalizeWidgetTdl } = require("../dist/rendererProcess/widgets/WidgetTdl");

const removedRules = {
    BooleanButton: ["Show Unit", "Off Color", "On Color"], ByteMonitor: ["Show Unit"], CheckBox: ["Show Unit"], ChoiceButton: ["Show Unit"], LED: ["Show Unit"],
    LEDMultiState: ["Show Unit"], Symbol: ["Text Color", "Show Unit", "Show Channel Value"], TextSymbol: ["Show Unit"],
    TextEntry: ["Vertical Align", "Wrap Word"], EmbeddedDisplay: ["Angle"],
    SlideButton: ["Show Unit", "Selected BG Color", "Unselected BG Color", "Box Ratio"],
    Thermometer: ["Show Unit", "Wrap Word", "Show Channel Value"],
};
const savedValues = { "Box Ratio": "0.7", "Vertical Align": "flex-end", Angle: "rotate(30deg)" };
const rule = (propertyName, propertyValue = "true") => ({ id: propertyName, boolExpression: "true", propertyName, propertyValue });

/** A display with one widget in editing mode */
const edit = (type, fields) => openDisplay([widgetTdl(type, `${type}_1`, fields)], { mode: editing }).get(`${type}_1`);
/** The rule types that the select element of a rule offers */
const offered = (t, baseRule) => {
    const elements = mount(t, baseRule.ElementSelectComponent, { forceUpdate() {} }).render();
    return elements.filter(({ type }) => type === "option").map(({ props }) => props.children);
};

test("a new rule does not offer types that do nothing", t => {
    for (const [type, names] of Object.entries(removedRules)) {
        const rules = edit(type).getRules();
        rules.addRule();
        const types = offered(t, rules.getRules()[0]);
        assert.ok(types.includes("Width"), type);
        assert.deepEqual(types.filter(name => names.includes(name)), [], type);
    }
    // these widgets show a unit
    for (const type of ["TextUpdate", "TextEntry", "Spinner", "ScaledSlider", "Meter"]) {
        const rules = edit(type).getRules();
        rules.addRule();
        assert.ok(offered(t, rules.getRules()[0]).includes("Show Unit"), type);
    }
});

test("a saved rule of such a type still loads, is shown with its name, and is saved again", t => {
    for (const [type, names] of Object.entries(removedRules)) {
        const saved = names.map(name => rule(name, name.includes("Color") ? "rgba(1,2,3,1)" : savedValues[name]));
        const tdl = widgetTdl(type, `${type}_1`, { rules: [...saved, rule("X", "777")] });
        definitions.verifyWidgetTdl(normalizeWidgetTdl(structuredClone(tdl)));

        const widget = edit(type, { rules: tdl.rules });
        const rules = widget.getRules().getRules();
        names.forEach((name, index) => {
            assert.ok(rules[index].getRuleComponent() !== undefined, `${type} ${name}`);
            const types = offered(t, rules[index]);
            assert.deepEqual(types.filter(other => names.includes(other)), [name], `${type} ${name}: its own type and no other one`);
        });
        assert.deepEqual(widget.getTdlCopy(false).rules, tdl.rules, type);
        // it does not disturb the other rules
        const operated = openDisplay([widgetTdl(type, `${type}_1`, { rules: tdl.rules })]).get(`${type}_1`);
        assert.equal(operated.getAllStyle().left, 777, type);
    }
});

test("the sidebar does not offer options that do nothing, and the file keeps their values", t => {
    t.mock.method(React, "useCallback", callback => callback);
    for (const [type, saved, kept] of [
        ["Table", { text: { format: "exponential", scale: 3, showUnit: false } }, "alarmBorder"],
        ["TextSymbol", { text: { showUnit: true, showPvValue: true } }, "alarmBorder"],
        ["Image", { text: { initialAutoXY: false, alarmBorder: true, alarmLevel: "MAJOR" } }, "xMin"],
        ["Symbol", { text: { showUnit: true, showPvValue: true }, style: { color: "rgba(1,2,3,1)" } }, "alarmBorder"],
        ["FileBrowser", { style: { backgroundColor: "rgba(1,2,3,1)" } }, "invisibleInOperation"],
        ["ChoiceButton", { text: { showUnit: true } }, "alarmBorder"],
        ["TextEntry", { text: { wrapWord: true, verticalAlign: "flex-end" } }, "horizontalAlign"],
        ["Tank", { text: { format: "exponential" } }, "showLabels"],
        ["EmbeddedDisplay", { style: { transform: "rotate(30deg)", backgroundColor: "rgba(1,2,3,1)" } }, "transparent"],
    ]) {
        const widget = edit(type, saved);
        widget.createSidebar();
        const sidebar = widget.getSidebar();
        const controls = Object.values(sidebar).filter(control => typeof control?.getElement === "function" && (typeof control._propertyName === "string" || control === sidebar.getSidebarAngle()));
        const shown = new Set(mount(t, sidebar._Element).render().map(({ type: component }) => component));
        const names = controls.filter(control => shown.has(control._Element)).map(control => control._propertyName ?? "transform");
        assert.ok(names.includes(kept), `${type}: ${names}`);
        assert.deepEqual(names.filter(name => name in (saved.text ?? {}) || name in (saved.style ?? {})), [], type);
        const tdl = widget.getTdlCopy(false);
        for (const part of ["style", "text"]) {
            for (const [name, value] of Object.entries(saved[part] ?? {})) assert.equal(tdl[part][name], value, `${type} ${name}`);
        }
    }
});
