// A widget that shows only the results of its rules is not drawn again while these stay the same.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { widgetTdl } = require("./support/renderer.cjs");

const place = index => ({ left: 10, top: 10 + 40 * index, width: 60, height: 30 });
const red = "rgba(255,0,0,1)";

test("a shape with a rule is drawn when the result of the rule or the severity changes", async t => {
    const types = ["Rectangle", "Arc", "Polyline", "Label", "ActionButton", "Media"];
    const widgets = types.map((type, index) => widgetTdl(type, `${type}_1`, {
        style: place(index), text: { alarmBorder: true },
        rules: [{ id: "1", boolExpression: "[ca://A] > 50", propertyName: "Invisible in Operation", propertyValue: "true" }],
    }));
    const display = await openLiveDisplay(t, { "ca://A": { value: 1 } }, [...widgets,
        widgetTdl("TextUpdate", "TextUpdate_1", { style: place(7), channelNames: ["ca://A"] })]);
    const { ioc, manager, settle, element, text } = display;

    let drawn = [];
    for (const type of [...types, "TextUpdate"]) {
        const widget = manager.getBaseWidget(`${type}_1`), update = widget.updateAllStyleAndText;
        widget.updateAllStyleAndText = () => { drawn.push(type); update(); };
    }
    const change = async fields => {
        drawn = [];
        ioc.set("ca://A", fields);
        await settle();
        return [...new Set(drawn)].sort();
    };
    const all = [...types, "TextUpdate"].sort();
    const isHidden = type => element(`${type}_1`).style.opacity === "0" || element(`${type}_1`).style.opacity === 0;

    assert.deepEqual(await change({ value: 2 }), ["TextUpdate"]);
    assert.deepEqual(await change({ value: 49 }), ["TextUpdate"]);
    assert.match(text("TextUpdate_1"), /49/);
    assert.deepEqual(types.filter(isHidden), []);

    assert.deepEqual(await change({ value: 51 }), all);
    assert.deepEqual(types.filter(isHidden), types);
    assert.deepEqual(await change({ value: 99 }), ["TextUpdate"]);
    assert.deepEqual(await change({ value: 3 }), all);
    assert.deepEqual(types.filter(isHidden), []);

    // the outline shows the severity of the PV
    assert.deepEqual(await change({ value: 4, severity: 2 }), all);
    assert.deepEqual(await change({ value: 5 }), ["TextUpdate"]);
    drawn = [];
    ioc.disconnect("ca://A");
    await settle();
    assert.deepEqual([...new Set(drawn)].sort(), all);
    ioc.reconnect("ca://A", { value: 6, severity: 0 });
    await settle();
    assert.deepEqual(await change({ value: 7 }), ["TextUpdate"]);
});

test("a PV in the value of a rule is followed", async t => {
    const { ioc, settle, element } = await openLiveDisplay(t, { "ca://A": { value: 10 }, "ca://B": { value: 1 } }, [widgetTdl("Rectangle", "Rectangle_1", {
        style: place(0),
        rules: [
            { id: "1", boolExpression: "[ca://B] == 1", propertyName: "Width", propertyValue: "[ca://A]" },
            { id: "2", boolExpression: "[ca://B] == 2", propertyName: "Background Color", propertyValue: red },
        ],
    })]);
    const widget = () => element("Rectangle_1").style;
    assert.equal(widget().width, "10px");
    ioc.set("ca://A", { value: 25 });
    await settle();
    assert.equal(widget().width, "25px");
    ioc.set("ca://B", { value: 2 });
    await settle();
    assert.equal(widget().width, "60px");
});

test("a single read or write of a PV does not leave a mark for a widget that does not exist", async t => {
    const { ioc, manager, settle } = await openLiveDisplay(t, { "ca://A": { value: 1 } }, [widgetTdl("TextUpdate", "TextUpdate_1", { style: place(0), channelNames: ["ca://A"] })]);
    const channels = manager.getRoot().getChannelsManager(), marks = manager.getWidgetsToRedraw();
    const finish = async promise => {
        let result;
        promise.then(value => { result = { value }; });
        while (result === undefined) await settle();
        return result.value;
    };
    assert.equal(await finish(channels.readChannel("ca://A", "TextUpdate_1")), 1);
    assert.equal(await finish(channels.writeOnce("ca://A", 5, "TextUpdate_1")), undefined);
    ioc.set("ca://A", { value: 6 });
    await settle();
    assert.deepEqual([...marks].filter(key => key.startsWith("TextUpdate_1:")), []);
});
