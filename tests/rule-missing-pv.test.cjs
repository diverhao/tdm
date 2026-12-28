// A rule is false while one of the PVs in its condition is missing. Only a condition that asks for "undefined" is
// calculated then.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { Log } = require("./support/renderer.cjs");

const rule = (boolExpression, propertyValue = "777") => ({ id: boolExpression, boolExpression, propertyName: "X", propertyValue });

/** A display with one widget for each condition, and which of these are true */
async function open(t, pvs, conditions) {
    const labels = conditions.map((condition, index) => widgetTdl("Label", `Label_${index}`, { style: { left: 10, top: 20 * index }, rules: [].concat(condition).map(item => typeof item === "string" ? rule(item) : item) }));
    const display = await openLiveDisplay(t, pvs, labels);
    await display.settle();
    return {
        ...display,
        left: () => conditions.map((_, index) => display.get(`Label_${index}`).getAllStyle().left),
        areTrue: () => conditions.map((_, index) => display.get(`Label_${index}`).getAllStyle().left === 777),
    };
}

test("a condition is false until its PV has a value, and again when the PV is lost, unless it asks for this", async t => {
    const warn = t.mock.method(Log, "warn", () => {});
    for (const [pv, inRule] of [["ca://A", "A"], ["ca://A", "ca://A"], ["ca://A", "A.SEVR"], ["pva://A", "pva://A"], ["pva://A", "pva://A/value"]]) {
        const withPv = [`[${inRule}] != 99`, `not ([${inRule}] == 99)`, `[${inRule}] == 99 or true`, `[${inRule}] != undefined`];
        const withoutPv = [`[${inRule}] == undefined`, `equalText("[${inRule}]", "undefined")`, `[${inRule}] == 99 or [${inRule}] == undefined`];
        const { ioc, settle, areTrue, page, channels } = await open(t, { [pv]: { value: 5 } }, [...withPv, ...withoutPv]);
        const check = (isThere, label) => assert.deepEqual(areTrue(), [...withPv.map(() => isThere), ...withoutPv.map(() => !isThere)], `${inRule} ${label}`);
        const reconnect = async () => {
            ioc.reconnect(pv, { value: 6 });
            await settle();
            await settle();
        };
        check(true, "with a value");
        ioc.disconnect(pv);
        await settle();
        check(false, "lost");
        await reconnect();
        check(true, "back");
        page.act(() => channels.handleIpcLost());
        await settle();
        check(false, "without the main process");
    }
    // a PV that is away is no mistake of the author
    assert.equal(warn.mock.calls.filter(({ arguments: texts }) => /counts as false/.test(texts.join(" "))).length, 0);
});

test("a PV that was never there is missing, too", async t => {
    const conditions = ["[A] != 99", "[A] == undefined", "[$(NAME)] == undefined", "[$(NAME)] != 3"];
    assert.deepEqual((await open(t, {}, conditions)).areTrue(), [false, true, true, false]);
});

test("a PVA PV has no value until its first sample, also if it is a structure without the field value", async t => {
    const type = { fields: { a: { typeIndex: "0x43" }, b: { typeIndex: "0x43" } } };
    const conditions = ["[pva://A] != undefined", "true or [pva://A] == 1", 'not equalText("[pva://A]", "x")'];
    const { ioc, settle, page, channels, manager, root, areTrue } = await open(t, { "pva://A": { structure: { a: 1, b: 2 } } }, conditions);
    page.act(() => {
        const channel = channels.getChannel("pva://A");
        channel.handleDisconnected();
        channel.handlePvaGetMetaResult(type, "x");
        for (const key of manager.getBaseWidgets().keys()) manager.markForRedraw(key);
        root.flushWidgets(["GroupSelection2"]);
    });
    assert.deepEqual([channels.isWithoutSample("pva://A"), areTrue()], [true, conditions.map(() => false)]);
    ioc.set("pva://A", { structure: { a: 3, b: 4 } });
    await settle();
    assert.deepEqual([channels.isWithoutSample("pva://A"), areTrue()], [false, conditions.map(() => true)]);
});

test("an empty waveform is like a PV without a value, also for a formula", async t => {
    t.mock.method(Log, "warn", () => {});
    for (const name of ["ca://WF", "pva://WF"]) {
        const conditions = [`[${name}] != 5`, `not ([${name}] == 5)`, `[${name}] == 5 ? 0 : 1`, `[ca://B] == 7 and [${name}] != 5`, `[${name}] == undefined`];
        const pv = name.startsWith("pva") ? { type: "DOUBLE_ARRAY", value: [] } : { value: [] };
        const { ioc, settle, areTrue, get, channels } = await open(t, { [name]: pv, "ca://B": { value: 7 } }, conditions);
        const formula = get("Label_0");
        formula.getChannelNamesLevel0()[0] = `[${name}] != 5`;
        formula.processChannelNames();
        assert.deepEqual([channels.getWidgetValue(name), areTrue(), formula._getFirstChannelValue()], [[], [false, false, false, false, true], `<${name}>`]);
        ioc.set(name, { value: [3] });
        await settle();
        assert.deepEqual([areTrue(), formula._getFirstChannelValue()], [[true, true, true, true, false], 1]);
    }
});

test("one missing PV is enough, also if the others would make the condition true", async t => {
    const conditions = ["[A] == 1 or [B] == 1", "[B] == 1 or [A] == 1", "[A] == 1 ? true : [B] == 1", "[A] == 7 or [B] == undefined", "[A] == 1"];
    const { ioc, settle, areTrue } = await open(t, { "ca://A": { value: 1 }, "ca://B": { value: 0 } }, conditions);
    assert.deepEqual(areTrue(), [true, true, true, false, true]);
    ioc.disconnect("ca://B");
    await settle();
    assert.deepEqual(areTrue(), [false, false, false, true, true]);
    ioc.disconnect("ca://A");
    ioc.reconnect("ca://B", { value: 1 });
    await settle();
    await settle();
    assert.deepEqual(areTrue(), [false, false, false, false, false]);
    ioc.reconnect("ca://A", { value: 0 });
    await settle();
    await settle();
    assert.deepEqual(areTrue(), [true, true, true, false, false]);
});

test("the other rules of the widget go on, and conditions without a PV or with a local one are not concerned", async t => {
    const conditions = [["true", rule("[A] == 1", "500")], [rule("true", "500"), "[loc://X] == 0"], "[7] == 7", [rule("true", "500"), rule("true", "[A]")]];
    const { ioc, settle, left } = await open(t, { "ca://A": { value: 1 } }, conditions);
    assert.deepEqual(left(), [500, 777, 777, 1]);
    ioc.disconnect("ca://A");
    await settle();
    assert.deepEqual(left(), [777, 777, 777, 500]);
});
