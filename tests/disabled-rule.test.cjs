// The rule "Disabled": while it is true, a control is pale and the user cannot operate it. It still shows its PV.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { fire, openDisplay } = require("./support/renderer.cjs");

const rules = [{ boolExpression: "[ca://GATE] == 1", propertyName: "Disabled", propertyValue: "true", id: "1" }];
const twoStates = { itemNames: ["Off", "On"], itemValues: [0, 1], text: { useChannelItems: false } };
const writeAction = more => ({ type: "WritePV", label: "Go", channelName: "ca://A", channelValue: "1", confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "", ...more });

/** How a person changes the PV to 1 with each control */
const controls = {
    ActionButton: { fields: { actions: [writeAction()] }, operate: ({ operator, find, key }) => operator.click(find(key, "div", ({ style }) => style.overflow === "hidden")) },
    BooleanButton: { fields: twoStates, operate: ({ operator, find, key }) => operator.click(find(key, "div", ({ style }) => style.overflow === "hidden")) },
    CheckBox: { fields: twoStates, operate: ({ operator, find, key }) => operator.click(find(key, "input")) },
    SlideButton: { fields: twoStates, operate: ({ operator, find, key }) => operator.click(find(key, "div", ({ style }) => style.flexDirection === "row")) },
    ChoiceButton: { fields: twoStates, operate: ({ operator, find, page, key }) => operator.click(find(key, "div", node => page.text(node) === "On")) },
    ComboBox: { fields: twoStates, operate: ({ operator, find, key }) => operator.choose(find(key, "select"), "On") },
    RadioButton: { fields: twoStates, operate: ({ operator, find, key }) => operator.click(find(key, "input", ({ id }) => id.includes("-On-"))) },
    TextEntry: { fields: {}, operate: ({ operator, find, key }) => operator.enter(find(key, "input"), "1") },
    Spinner: { fields: {}, operate: ({ operator, find, key }) => operator.enter(find(key, "input"), "1") },
    ScaledSlider: { fields: {}, operate: ({ get, key }) => get(key).putChannelValue("ca://A", 1) },
};

async function open(t, type, fields = controls[type].fields, gate = 0) {
    const channelNames = type === "ActionButton" ? [] : ["ca://A"];
    const display = await openLiveDisplay(t, { "ca://A": { type: "LONG", value: 0 }, "ca://GATE": { type: "LONG", value: gate } }, [
        widgetTdl(type, type, { channelNames, rules, ...fields, style: { left: 10, top: 10, width: 124, height: 30, ...fields.style } }),
    ]);
    await display.settle();
    return {
        ...display, key: type,
        operate: () => controls[type].operate({ ...display, key: type }),
        setGate: async value => {
            display.ioc.set("ca://GATE", { value });
            await display.settle();
        },
        written: async () => (await display.writes()).map(write => write.at(-1)),
        messages: () => display.dialogs.splice(0).map(({ humanReadableMessages }) => humanReadableMessages[0]),
        opacity: () => display.element(type).style.opacity,
    };
}

test("a control writes only while the rule does not disable it", async t => {
    for (const type of Object.keys(controls)) {
        const display = await open(t, type, undefined, 1);
        assert.equal(`${display.opacity()}`, "0.4", type);
        display.operate();
        await display.settle();
        assert.deepEqual([await display.written(), display.messages()], [[], []], type);

        await display.setGate(0);
        assert.equal(`${display.opacity()}`, "1", type);
        display.operate();
        await display.settle();
        assert.deepEqual([(await display.written()).map(Number), display.messages()], [[1], []], type);

        // it goes on showing the PV
        await display.setGate(1);
        display.ioc.set("ca://A", { value: 7 });
        await display.settle();
        if (type !== "ActionButton") assert.equal(display.get(type)._getChannelValue(true), 7, type);
        assert.equal(`${display.opacity()}`, "0.4", type);
    }
});

test("without a PV of the rule the control is as in the file", async t => {
    for (const type of ["CheckBox", "ActionButton", "TextEntry"]) {
        // the rule disables the control, or only the rule enables it
        for (const enables of [false, true]) {
            const fields = { ...controls[type].fields, rules: [{ ...rules[0], propertyValue: `${!enables}` }] };
            const display = await open(t, type, { ...fields, text: { ...fields.text, ...(enables ? { disabled: true } : {}) } }, 1);
            const { ioc, settle } = display;
            const check = async (isDisabled, label) => {
                assert.equal(`${display.opacity()}`, isDisabled ? "0.4" : "1", `${type} ${label}`);
                display.operate();
                await settle();
                assert.deepEqual([(await display.written()).length, display.messages()], [isDisabled ? 0 : 1, []], `${type} ${label}`);
            };
            await check(!enables, "with the PV");
            ioc.disconnect("ca://GATE");
            await settle();
            await check(enables, "without the PV");
            ioc.reconnect("ca://GATE", { value: 1 });
            await settle();
            await settle();
            await check(!enables, "with the PV again");
        }
    }
});

test("a rule can disable the control while the PV is missing", async t => {
    const display = await open(t, "CheckBox", { ...controls.CheckBox.fields, rules: [{ ...rules[0], boolExpression: "[ca://GATE] == 1 or [ca://GATE] == undefined" }] });
    const isDisabled = () => display.get("CheckBox").isDisabled();
    assert.equal(isDisabled(), false);
    display.ioc.disconnect("ca://GATE");
    await display.settle();
    assert.equal(isDisabled(), true);
});

test("a rule knows an odd number from an even one, also if it is a large 64-bit integer", async t => {
    const [odd, even] = [2n ** 53n + 1n, 2n ** 53n + 2n];
    const oddRule = [{ ...rules[0], boolExpression: "[pva://COUNT] % 2 == 1" }];
    const { ActionButton: { fields, operate } } = controls;
    const display = await openLiveDisplay(t, { "ca://A": { value: 0 }, "pva://COUNT": { type: "INT64", value: odd } }, [
        widgetTdl("ActionButton", "ActionButton", { channelNames: [], rules: oddRule, ...fields, style: { left: 10, top: 10, width: 124, height: 30 } }),
    ]);
    operate({ ...display, key: "ActionButton" });
    assert.deepEqual(await display.writes(), []);
    display.ioc.set("pva://COUNT", { value: even });
    await display.settle();
    operate({ ...display, key: "ActionButton" });
    assert.deepEqual(await display.writes(), [["ca://A", 1]]);
});

test("nothing is written if the control was disabled before the user answered", async t => {
    const confirm = { confirmOnWrite: true };
    for (const [type, fields] of [["CheckBox", { ...twoStates, text: { ...twoStates.text, ...confirm } }], ["ActionButton", { actions: [writeAction(confirm)] }]]) {
        for (const isDisabled of [true, false]) {
            const display = await open(t, type, fields);
            display.operate();
            const [question] = display.dialogs.splice(0);
            if (isDisabled) await display.setGate(1);
            display.page.act(() => question.buttons.find(({ text }) => text === "Yes").handleClick());
            await display.settle();
            assert.deepEqual((await display.written()).map(Number), isDisabled ? [] : [1], type);
            const messages = display.messages();
            assert.equal(messages.length, isDisabled ? 1 : 0, type);
            if (isDisabled) assert.match(messages[0], /disabled now/, type);
        }
    }
});

test("a push button that is disabled while it is held down still writes its release value", async t => {
    const display = await open(t, "BooleanButton", { ...twoStates, text: { ...twoStates.text, mode: "Push" } });
    const button = display.find("BooleanButton", "div", ({ style }) => style.overflow === "hidden");
    display.page.send(button, "mousedown", { button: 0, buttons: 1 });
    await display.settle();
    await display.setGate(1);
    display.page.act(() => fire("mouseup", { button: 0, buttons: 0 }));
    await display.settle();
    assert.deepEqual(await display.written(), [1, 0]);
});

test("a button with several actions has no menu while it is disabled, and nothing else happens", async t => {
    const command = { type: "ExecuteCommand", label: "Run", command: "ls", confirmOnWrite: false };
    const page = { type: "OpenWebPage", label: "Web", url: "https://example.org" };
    const display = await open(t, "ActionButton", { actions: [writeAction(), command, page] }, 1);
    const widget = display.get("ActionButton");
    display.page.act(() => widget.activateDropDown());
    const menu = () => display.find("ActionButton", "select");
    assert.equal(menu().disabled, true);
    display.requests.length = 0;
    // for example a menu that was already open
    for (const index of [0, 1, 2]) widget.executeAction(index);
    await display.settle();
    assert.deepEqual([await display.written(), display.requests], [[], []]);

    await display.setGate(0);
    assert.equal(menu().disabled, false);
    display.operator.choose(menu(), "Go");
    await display.settle();
    assert.deepEqual((await display.written()).map(Number), [1]);
});

test("a disabled control looks as usual in the editor, and the file keeps the rule only", async t => {
    const display = await open(t, "CheckBox", undefined, 1);
    await display.setMode(display.editing ?? "editing");
    assert.notEqual(`${display.opacity()}`, "0.4");
    const tdl = display.get("CheckBox").getTdlCopy(false);
    assert.equal(tdl.text.disabled, undefined);
    assert.equal(tdl.rules[0].propertyName, "Disabled");
});

test("a new rule Disabled can be chosen in the editor, it begins with not disabled", () => {
    for (const type of Object.keys(controls)) {
        const rulesOfWidget = openDisplay([widgetTdl(type, type)], { mode: "editing" }).get(type).getRules();
        rulesOfWidget.addRule();
        const [rule] = rulesOfWidget.getRules();
        assert.ok(rule.getRuleComponentTypes().includes("Disabled"), type);
        rule.setPropertyName("Disabled");
        rule.renewRuleComponent(true);
        assert.equal(rule.getRuleTdl().propertyValue, "false", type);
    }
});
