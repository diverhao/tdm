const assert = require("node:assert/strict");
const { mock, test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, operating } = require("./support/renderer.cjs");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");

/** The text of a TextUpdate with this channel name */
const show = (channelName, values, { text, rules = [] } = {}) => {
    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: [channelName], text, rules })], { values });
    return display.get("TextUpdate_1").getFormattedChannelValue();
};

test("a formula gets the value of each PV at each of its places", () => {
    const digits = { text: { scale: 3 } };
    assert.equal(show("[a]*[a]", { a: 7 }), "49");
    assert.equal(show("[a]+[b]+[a]", { a: 1, b: 5 }), "7");
    assert.equal(show("([a]-[b])/[a]", { a: 7, b: 3 }, digits), "0.571");
    assert.equal(show("=[a] / 2", { a: 7 }, digits), "3.500");
    // the PVs of the rules are channels of the same widget
    const rules = [{ id: "1", boolExpression: "[c] > 1000", propertyName: "X", propertyValue: "1" }];
    assert.equal(show("[a]*[a]", { a: 7, c: 100 }, { rules }), "49");
});

test("a PV name that starts with a digit is not a number, and a number in brackets is not a PV", () => {
    assert.equal(show("[32idc01:temp]*2", { "32idc01:temp": 7.5 }), "15");
    assert.equal(show("[13BMD:m1.RBV] + 1", { "13BMD:m1.RBV": 100 }), "101");
    assert.equal(show("[7]*[a] + [1e1]", { a: 2 }), "24");
    assert.equal(show("[-3]^2", {}), "9");

    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["[7]*[a]"] })], { values: { a: 2 } });
    assert.deepEqual(display.get("TextUpdate_1").getChannelNamesLevel3(), ["a"]);
});

test("a negative value keeps its sign in a formula", () => {
    assert.equal(show("[b]^2", { b: -3 }), "9");
    assert.equal(show("2[b]", { b: -3 }), "-6");
    assert.equal(show("5-[b]", { b: -3 }), "8");
    assert.equal(show('equalText("[b]", "-3")', { b: -3 }), "1");
});

test("a formula without a result shows the name of its PV", () => {
    assert.equal(show("[a]+1", {}), "<a>");
    // unbalanced brackets
    assert.equal(show("[a]+]", { a: 1 }), "");
});

test("the widget forgets a formula that is replaced by a plain PV", () => {
    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["[a]+1"] })], { values: { a: 1, b: 100 } });
    const widget = display.get("TextUpdate_1");
    assert.equal(widget.getFormattedChannelValue(), "2");
    display.setMode(editing);
    assert.equal(widget.getFormattedChannelValue(), "[a]+1");
    widget.getChannelNamesLevel0()[0] = "b";
    display.setMode(operating);
    assert.equal(widget.getFormattedChannelValue(), "100");
    assert.equal(widget.getChannelValueForMonitorWidget(), 100);
});

test("a formula is evaluated once for one value", () => {
    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["[a]+1"] })], { values: { a: 1 } });
    let reads = 0;
    display.root.getChannelsManager().getWidgetValue = () => { reads++; return 1; };
    assert.equal(display.get("TextUpdate_1").getChannelValueForMonitorWidget(), 2);
    assert.equal(reads, 1);
});

test("a part of a waveform is a PV name and no formula, and it can only be read", () => {
    const open = (channelName, options) => openDisplay([widgetTdl("TextEntry", "TextEntry_1", { channelNames: [channelName] })], options);
    for (const name of ["wf.VAL[2:5]", "ca://wf.VAL[0]", "$(P)[1:2:9]", 'ca://wf.VAL[2:5]{"dec":{"n":2}}', "pva://wf[-3:]", "wf[$(I)]"]) {
        const display = open(name, { canvas: { macros: [["P", "wf"], ["I", "3"]] } });
        const expected = name.replace("$(P)", "wf").replace("$(I)", "3");
        assert.deepEqual(display.get("TextEntry_1").getChannelNamesLevel4(), [expected]);
    }
    // the IOC ignores the range when it writes, the value would go to the first elements
    const { get, root } = open("wf[2]", { values: { "wf[2]": 7 } });
    const write = root.getChannelsManager().write = mock.fn(async () => undefined);
    root.getChannelsManager().getAccessRight = () => Channel_ACCESS_RIGHTS.READ_WRITE;
    assert.equal(get("TextEntry_1").getFormattedChannelValue(), "7");
    assert.equal(get("TextEntry_1")._getChannelAccessRight(), Channel_ACCESS_RIGHTS.READ_ONLY);
    get("TextEntry_1").putChannelValue("wf[2]", 5);
    assert.equal(write.mock.callCount(), 0);

    assert.deepEqual(open("[wf.VAL[2:5]] * 2").get("TextEntry_1").getChannelNamesLevel4(), ["wf.VAL[2:5]"]);
    for (const constant of ["[7]", "5*[7]", "2[7]", "5-[7]"]) assert.deepEqual(open(constant).get("TextEntry_1").getChannelNamesLevel4(), [], constant);
});

test("a formula without a PV shows nothing of the PVs of its rules", () => {
    const rules = [{ id: "1", boolExpression: "[x] > 0", propertyName: "X", propertyValue: "1" }];
    for (const [channelName, text] of [["[1] + [2]", "3"], ["[2:3]+]", ""], ["[1] / x", "<[1] / x>"]]) {
        const { get, root } = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: [channelName], text: { showUnit: true, usePvLimits: true }, rules })], { values: { x: 3 } });
        Object.assign(root.getChannelsManager(), { getUnit: () => "degC", getPrecision: () => 4, getWidgetSeverity: () => 2 });
        const widget = get("TextUpdate_1");
        assert.deepEqual([widget.getFormattedChannelValue(true), widget._getChannelUnit(), widget._getChannelPrecision(), widget._getChannelSeverity()], [text, "", undefined, 0]);
    }
});

test("all parts of a widget get the same result of a formula, until its PV changes", () => {
    const values = { a: 1 };
    const widget = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["random() + 0 * [a]"] })], { values }).get("TextUpdate_1");
    const result = widget._getChannelValue();
    assert.equal(widget._getChannelValue(), result);
    values.a = 2;
    assert.notEqual(widget._getChannelValue(), result);
});

test("a widget with a list of channels keeps their positions and has no formula", () => {
    const names = ["scan:x.VAL[0:99]", "scan:y", "scan:x.VAL[0:99]", "scan:z"];
    const yAxis = definitions.defaultXYPlotYAxis;
    const display = openDisplay([widgetTdl("XYPlot", "XYPlot_1", { channelNames: names, yAxes: [yAxis, yAxis] })]);
    assert.deepEqual(display.get("XYPlot_1").getChannelNamesLevel4(), names);
});

test("a precision that toFixed() refuses does not break the widget", () => {
    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["a"] })], { values: { a: 1.5 } });
    const widget = display.get("TextUpdate_1");
    for (const [precision, text] of [[2, "1.50"], [0, "2"], [-1, "2"], [101, `1.5${"0".repeat(99)}`], [NaN, "2"]]) {
        display.root.getChannelsManager().getPrecision = () => precision;
        assert.equal(widget.getFormattedChannelValue(), text, `precision ${precision}`);
    }
    assert.equal(show("a", { a: 1.5 }, { text: { scale: 200 } }), `1.5${"0".repeat(99)}`);
    assert.equal(show("a", { a: 1500 }, { text: { scale: 1, format: "exponential" } }), "1.5e+3");
    assert.equal(show("a", { a: 255 }, { text: { format: "hexadecimal" } }), "0xff");
});

test("a PV without a precision shows integers without decimals and other numbers with 2", () => {
    const { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE: DBR } = require("../dist/common/Epics");
    /** How a TextUpdate shows a number of a real channel, connect plays the server */
    const showLive = (channelName, connect, text) => {
        const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: [channelName], text })]);
        const channels = display.root.getChannelsManager();
        delete channels.getWidgetValue;
        channels.connectAllChannels();
        const widget = display.get("TextUpdate_1");
        connect(channels.findChannel(widget.getChannelNames()[0]));
        return widget.getFormattedChannelValue();
    };
    const ca = (value, type, precision) => channel => {
        channel.handleGetMetaResult({ value, ...precision !== undefined && { precision } }, "", type, 1, Channel_ACCESS_RIGHTS.READ_WRITE);
    };
    const pva = (value, display) => channel => {
        channel.handlePvaGetMetaResult({ fields: { value: { typeIndex: "0x43" } } }, "");
        channel.handlePvaGetResult({ value, ...display && { display } });
    };
    const loc = value => channel => channel.handleGetResult(0, 0, [], value);

    assert.equal(showLive("a", ca(12, DBR.DBR_LONG)), "12");
    assert.equal(showLive("[a] / 5", ca(12, DBR.DBR_LONG)), "2.40");
    assert.equal(showLive("pva://a", pva(12)), "12");
    assert.equal(showLive("pva://a", pva(1.239)), "1.24");
    assert.equal(showLive("pva://a/value", pva(1.239, { precision: 1 })), "1.24", "this channel has no display field");
    assert.equal(showLive("loc://a", loc(1.239)), "1.24");
    assert.equal(showLive("loc://a", loc(-3)), "-3");
    assert.equal(showLive("loc://a", loc([1, 2.5])), "1, 2.50");
    assert.equal(showLive("loc://a", loc(1234.5), { format: "exponential" }), "1.23e+3");
    // a precision of the PV or of the widget counts, also 0
    assert.equal(showLive("a", ca(1.239, DBR.DBR_DOUBLE, 0)), "1");
    assert.equal(showLive("a", ca(12, DBR.DBR_DOUBLE, 3)), "12.000");
    assert.equal(showLive("a", ca(1.239, DBR.DBR_DOUBLE, -1)), "1");
    assert.equal(showLive("pva://a", pva(1.239, { precision: 0 })), "1");
    assert.equal(showLive("loc://a", loc(12), { scale: 1 }), "12.0");
    assert.equal(showLive("loc://a", loc(1.239), { scale: 0 }), "1");
});

test("special values are readable", () => {
    for (const format of ["default", "decimal", "exponential", "hexadecimal"]) {
        assert.equal(show("a", { a: NaN }, { text: { format } }), "NaN");
        assert.equal(show("a", { a: -Infinity }, { text: { format } }), "-Infinity");
    }
    assert.equal(show("a", {}), "<a>");
    // without a channel
    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: [] })]);
    assert.equal(display.get("TextUpdate_1").getFormattedChannelValue(true), "");
    display.setMode(editing);
    assert.equal(display.get("TextUpdate_1").getFormattedChannelValue(true), "");
});

test("an array is formatted element by element, and a character array ends at the first 0", () => {
    assert.equal(show("a", { a: [1.234, 5, NaN] }, { text: { scale: 1 } }), "1.2, 5.0, NaN");
    assert.equal(show("a", { a: ["on", "off"] }), "on, off");
    const string = { text: { format: "string" } };
    assert.equal(show("a", { a: [114, 117, 110, 50, 0, 48, 48] }, string), "run2");
    assert.equal(show("a", { a: [114, 10, 117] }, string), "ru");
    // UTF-8, also as signed bytes; a byte that is no character is left out
    assert.equal(show("a", { a: [53, 194, 181, 109, 0] }, string), "5\u00b5m");
    assert.equal(show("a", { a: [53, -62, -75, 109, 0] }, string), "5\u00b5m");
    assert.equal(show("a", { a: [53, 181, 109, 127] }, string), "5m");
    // numbers that are no bytes, 321 is not the "A" with the number 65
    assert.equal(show("a", { a: [72, 321, NaN, -200, 105, 1e300] }, string), "Hi");
    assert.equal(show("a", { a: ["on", "off"] }, string), "onoff");
    assert.equal(show("a", { a: [] }, string), "");
    assert.equal(show("a", { a: 0 }, string), "");

    const display = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["a"] })], { values: { a: Array(1000).fill(1) } });
    let lookups = 0;
    display.root.getChannelsManager().getPrecision = () => { lookups++; return 0; };
    display.get("TextUpdate_1").getFormattedChannelValue();
    assert.equal(lookups, 1);
});

test("a widget with a bit number shows this bit of negative and large values", () => {
    const bitOf = (value, bit) => {
        const text = { bit };
        const display = openDisplay([widgetTdl("LED", "LED_1", { channelNames: ["a"], text })], { values: { a: value } });
        return display.get("LED_1").calcItemIndex();
    };
    assert.deepEqual([0, 1, 2, 3, 31].map(bit => bitOf(-5, bit)), [1, 1, 0, 1, 1]);
    assert.deepEqual([0, 1, 2, 3].map(bit => bitOf(6, bit)), [0, 1, 1, 0]);
    assert.deepEqual([1, 33].map(bit => bitOf(2 ** 33, bit)), [0, 1]);
    assert.equal(bitOf(2 ** 31, 31), 1);
    assert.equal(bitOf(NaN, 0), undefined);
    assert.equal(bitOf("text", 0), undefined);
    // the whole value
    assert.deepEqual([0, 1, 2].map(value => bitOf(value, -1)), [0, 1, undefined]);

    const text = { bitStart: 0, bitLength: 40, sequence: "reverse" };
    const display = openDisplay([widgetTdl("ByteMonitor", "ByteMonitor_1", { channelNames: ["a"], text })], { values: { a: 2 ** 35 + 1 } });
    const bits = display.get("ByteMonitor_1").calcBitValues();
    assert.deepEqual(bits.flatMap((value, bit) => value ? [bit] : []), [0, 35]);
});

test("the macros in a math formula of a label are filled in", () => {
    const html = (text, macros) => {
        const label = openDisplay([widgetTdl("Label", "Label_1", { text: { text } })], { canvas: { macros } }).get("Label_1");
        return label.getTextText().props?.dangerouslySetInnerHTML.__html;
    };
    const expected = html("latex://x^{2}", []);
    assert.match(expected, /katex/);
    assert.equal(html("latex://x^{$(USER)}", [["USER", "2"]]), expected);
    assert.equal(html("$(ALL)", [["ALL", "latex://x^{2}"]]), expected);
    assert.equal(html("$(USER)", [["USER", "2"]]), undefined);
});
