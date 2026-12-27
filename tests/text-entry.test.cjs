// The Text Entry: which text it shows, and when it writes which text to which PV.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { openDisplay, widgetTdl, editing } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");

const { READ_ONLY, WRITE_ONLY, READ_WRITE } = Channel_ACCESS_RIGHTS;
const transparent = "rgba(0,0,0,0)";

/** A display with one Text Entry, whose input box is used the way a browser does */
function open(t, { channelNames = ["a"], text, rules = [], access = READ_WRITE, values = { a: 1.5, b: 7 }, unit = "", mode } = {}) {
    const { root, get } = openDisplay([widgetTdl("TextEntry", "TextEntry_1", { channelNames, text, rules })], { values, mode });
    const channels = root.getChannelsManager();
    const writes = [];
    channels.findChannel = name => name in values ? { isConnected: () => true, getEnumChoices: () => [], parseInput: input => input } : undefined;
    channels.getAccessRight = () => access;
    channels.getPrecision = () => 2;
    channels.getUnit = () => unit;
    channels.put = async (name, value) => writes.push([name, value]);
    const widget = get("TextEntry_1");
    const { find, type } = mount(t, widget._ValueInputForm);
    const input = () => find("input");
    const blur = () => input().onBlur();
    return {
        widget, values, writes, type, blur, input,
        shown: () => input().value,
        background: () => input().style.backgroundColor,
        focus: () => input().onFocus({ currentTarget: { select() { } } }),
        press: key => input().onKeyDown({ key, currentTarget: { blur } }),
        enter: () => input().onKeyDown({ key: "Enter", currentTarget: { blur } }),
        cursor: () => {
            const target = { style: {} };
            input().onMouseOver({ preventDefault() { }, target });
            return target.style.cursor;
        },
    };
}

test("the text follows the PV, but not while the user edits it", t => {
    const { values, writes, shown, focus, type, enter, press } = open(t);
    assert.equal(shown(), "1.50");
    values.a = 2;
    assert.equal(shown(), "2.00");

    focus();
    values.a = 3;
    assert.equal(shown(), "2.00", "the PV changes before the first key");
    type("");
    assert.equal(shown(), "");
    type("45");
    values.a = 4;
    assert.equal(shown(), "45");
    enter();
    assert.deepEqual(writes, [["a", "45"]]);
    assert.equal(shown(), "4.00", "the present value until the PV reports the new one");

    focus();
    type("46");
    press("a");
    assert.equal(shown(), "46");
    press("Escape");
    assert.equal(shown(), "4.00");
    assert.equal(writes.length, 1);
});

test("a new PV value is drawn in one pass, without listeners on the page", t => {
    const { values, input } = open(t);
    let updates = 0;
    const { useState } = React;
    t.mock.method(React, "useState", initial => {
        const [value, setValue] = useState(initial);
        return [value, newValue => { updates++; setValue(newValue); }];
    });
    const addListener = t.mock.method(document, "addEventListener");
    input();
    values.a = 9;
    assert.equal(input().value, "9.00");
    assert.equal(updates, 0);
    assert.equal(addListener.mock.callCount(), 0);
});

test("only the focused input has a background of its own", t => {
    const { focus, blur, background, enter } = open(t, { text: { alarmBackground: true, highlightBackgroundColor: "rgba(1,2,3,1)" } });
    assert.equal(background(), transparent);
    for (const leave of [blur, enter]) {
        focus();
        assert.equal(background(), "rgba(1,2,3,1)");
        leave();
        assert.equal(background(), transparent, "the alarm color of the element behind it is visible");
    }
});

test("the unit is shown unless it is switched off", t => {
    const show = text => open(t, { text, unit: "mm" }).shown();
    assert.equal(show(), "1.50 mm");
    assert.equal(show({ showUnit: false }), "1.50");
});

test("a Text Entry without a channel does not use the PV of its rules", t => {
    const rules = [{ id: "1", boolExpression: "[b] > 5", propertyName: "Text Color", propertyValue: "rgba(1,2,3,1)" }];
    for (const channelNames of [[], [""]]) {
        const { widget, writes, shown, focus, type, enter, cursor } = open(t, { channelNames, rules });
        assert.ok(widget.getChannelNames().includes("b"));
        assert.equal(shown(), "");
        assert.equal(cursor(), "not-allowed");
        focus();
        type("55");
        assert.equal(shown(), "");
        enter();
        assert.deepEqual(writes, []);
    }
    // the brackets contain no PV name, so the PV of the rule is the only one
    for (const channelName of ["[5] * 2", "wf[3]", "wf]["]) {
        const { writes, focus, type, enter, cursor } = open(t, { channelNames: [channelName], rules });
        assert.equal(cursor(), "not-allowed", channelName);
        focus();
        type("55");
        enter();
        assert.deepEqual(writes, [], channelName);
    }
    assert.equal(open(t, { channelNames: ["[5] * 2"] }).shown(), "10", "a formula with constants only");
    const { writes, shown, focus, type, enter } = open(t, { rules });
    assert.equal(shown(), "1.50");
    focus();
    type("55");
    enter();
    assert.deepEqual(writes, [["a", "55"]]);
});

test("typing, writing and the mouse cursor need the same access right", t => {
    for (const [access, allowed] of [[READ_ONLY, false], [WRITE_ONLY, true], [READ_WRITE, true]]) {
        const { writes, cursor, focus, type, shown, enter } = open(t, { access });
        assert.equal(cursor(), allowed ? "text" : "not-allowed");
        focus();
        type("55");
        assert.equal(shown(), allowed ? "55" : "1.50");
        enter();
        assert.deepEqual(writes, allowed ? [["a", "55"]] : []);
    }
});

test("the channel name is shown while the display is edited", t => {
    assert.equal(open(t, { mode: editing }).shown(), "a");
    assert.equal(open(t, { mode: editing, channelNames: [] }).shown(), "");
});
