// Numbers with the format "hexadecimal": what the widgets show can be typed back and gives the same value.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { formatHexadecimal, parseHexadecimal } = require("../dist/common/hexadecimal");
const { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE: DBR } = require("../dist/common/Epics");

/** An operating widget with this format for the PV "a". The channel is real, its server is played by the test. */
function open(type, name, connect, text = {}) {
    const display = openDisplay([widgetTdl(type, `${type}_1`, { channelNames: [name], text: { format: "hexadecimal", ...text } })]);
    const channels = display.root.getChannelsManager();
    delete channels.getWidgetValue;
    channels.connectAllChannels();
    const channel = channels.findChannel(name);
    connect(channel);
    return { ...display, channels, channel, widget: display.get(`${type}_1`) };
}

const caChannel = (value, type, units) => channel => {
    channel.handleGetMetaResult({ value, units }, "", type, Array.isArray(value) ? value.length : 1, Channel_ACCESS_RIGHTS.READ_WRITE);
};
const pvaChannel = (value, typeIndex, units) => channel => {
    channel.handlePvaGetMetaResult({ fields: { value: { typeIndex } } }, "");
    channel.handlePvaGetResult({ value, ...(units === undefined ? {} : { display: { units } }) });
};

test("a number loses its fraction, and only an integer PV shows the bits of a negative number", () => {
    for (const [value, size, text] of [
        [0, undefined, "0x0"], [31, undefined, "0x1f"], [31.9, undefined, "0x1f"], [-0.5, undefined, "0x0"], [0.1, undefined, "0x0"],
        [4294967295, undefined, "0xffffffff"], [-1, undefined, "-0x1"], [-10.8, undefined, "-0xa"],
        [-1, 8, "0xffffffff"], [-1, 16, "0xffffffff"], [-32768, 16, "0xffff8000"], [-1, 32, "0xffffffff"], [-2147483648, 32, "0x80000000"],
        [-5, 64, "0xfffffffffffffffb"], [2147483647, 32, "0x7fffffff"],
        // more than the type can hold, for example the result of a formula
        [-2147483649, 32, "-0x80000001"],
        [NaN, 32, "NaN"], [-Infinity, undefined, "-Infinity"],
    ]) {
        assert.equal(formatHexadecimal(value, size), text, `${value} with ${size} bits`);
    }
});

test("each shown number is read as the same number", () => {
    const values = [0, 1, 31, 0x7fff, -1, -5, -0x8000, 2 ** 31 - 1, -(2 ** 31), 2 ** 53 - 1, -(2 ** 53 - 1)];
    for (const size of [undefined, 16, 32, 64]) {
        for (const value of values.filter(value => size === undefined || Math.abs(value) < 2 ** (size - 1) || value === -(2 ** (size - 1)))) {
            const text = formatHexadecimal(value, size);
            assert.deepEqual(parseHexadecimal(`${text} V`, size), { value, length: text.length }, `${text} with ${size} bits`);
        }
    }
    for (const text of ["", "1f", "0x", "0xg", "x1f", "-0x-1"]) assert.equal(parseHexadecimal(text, 32), undefined, text);
    // these forms were shown by older versions
    assert.equal(parseHexadecimal("0x-1f").value, -31);
    assert.equal(parseHexadecimal("0x1.8").value, 1.5);
    assert.equal(parseHexadecimal("0x-1f", 32).value, -31);
});

test("pressing Enter on the shown text of a TextEntry or Spinner writes the present value", async () => {
    const cases = [
        ["a", -1, caChannel(-1, DBR.DBR_LONG), "0xffffffff"], ["a", -2147483648, caChannel(-2147483648, DBR.DBR_LONG), "0x80000000"],
        ["a", -300, caChannel(-300, DBR.DBR_INT), "0xfffffed4"], ["a", -56, caChannel(-56, DBR.DBR_CHAR), "0xffffffc8"], ["a", 100, caChannel(100, DBR.DBR_CHAR), "0x64"],
        ["a", 4294967295, caChannel(4294967295, DBR.DBR_DOUBLE), "0xffffffff"], ["a", -1, caChannel(-1, DBR.DBR_DOUBLE), "-0x1"],
        ["pva://a", -1, pvaChannel(-1, "0x20"), "0xffffffff"], ["pva://a", -5, pvaChannel(-5, "0x23"), "0xfffffffffffffffb"],
        ["pva://a", 4294967295, pvaChannel(4294967295, "0x26"), "0xffffffff"],
    ];
    for (const type of ["TextEntry", "Spinner"]) {
        for (const [name, value, connect, text] of cases) {
            const { widget, channel, channels } = open(type, name, connect);
            assert.equal(widget.getFormattedChannelValue(), text);
            const sent = [];
            channels.request = async (_, timeout, send) => {
                send({ sendFromRendererProcess: (event, data) => sent.push(data.dbrData?.value ?? data.value) }, 1);
                return true;
            };
            widget.putChannelValue(widget.getChannelNames()[0], text);
            await new Promise(setImmediate);
            assert.deepEqual(sent, [value], `${type} ${name} ${text}`);
            assert.equal(channel.isConnected(), true);
        }
    }
});

test("TextUpdate Scale counts the hexadecimal digits after 0x without hiding higher bits", () => {
    const show = (value, scale, type = DBR.DBR_LONG) =>
        open("TextUpdate", "a", caChannel(value, type), { scale }).widget.getFormattedChannelValue();
    assert.equal(show(0, 8), "0x00000000");
    assert.equal(show(42, 8), "0x0000002a");
    assert.equal(show(0x1234, 2), "0x1234");
    assert.equal(show(42, 0), "0x2a");
    assert.equal(show(1, -1), "0x1");
    assert.equal(show(-10.5, 4, DBR.DBR_DOUBLE), "-0x000a");
    assert.equal(show([-1, 0, 42], 4), "0xffffffff, 0x0000, 0x002a");
    assert.equal(open("TextUpdate", "pva://a", pvaChannel(42, "0x22", "V"), { scale: 4 }).widget.getFormattedChannelValue(true), "0x002a V");
    for (const type of ["TextEntry", "Spinner"]) {
        assert.equal(open(type, "a", caChannel(42, DBR.DBR_LONG), { scale: 8 }).widget.getFormattedChannelValue(), "0x2a");
    }
});

test("each element of an integer array is shown with its bits", () => {
    assert.equal(open("TextUpdate", "a", caChannel([-1, 16], DBR.DBR_LONG)).widget.getFormattedChannelValue(), "0xffffffff, 0x10");
    assert.equal(open("TextUpdate", "pva://a", pvaChannel([-2, 16], "0x29")).widget.getFormattedChannelValue(), "0xfffffffe, 0x10");
    assert.equal(open("TextUpdate", "a", caChannel([-1.5, 16.5], DBR.DBR_DOUBLE)).widget.getFormattedChannelValue(), "-0x1, 0x10");
});

test("a typed number is hexadecimal with and without 0x in a TextEntry or Spinner that shows hexadecimal numbers", async () => {
    const REFUSED = [];
    const integer = [
        ["10", [16]], ["1A", [26]], ["1a mm", [26]], ["-10", [-16]], ["+f", [15]], ["1e3", [483]], ["0", [0]], ["ffffffff", [-1]],
        ["0x10", [16]], ["0x1A mm", [26]], ["0x-1f", [-31]], ["-0x1f", [-31]], ["0xffffffff", [-1]],
        ["1G", REFUSED], ["1.5", REFUSED], ["1e-3", REFUSED], ["10mm", REFUSED], ["10 cm", REFUSED], ["1 0", REFUSED], ["0x1G", REFUSED], ["", REFUSED], ["x10", REFUSED],
        ["1ffffffff", REFUSED],
    ];
    const cases = [
        ["a", caChannel(0, DBR.DBR_LONG, "mm"), integer], ["pva://a", pvaChannel(0, "0x22", "mm"), integer],
        ["a", caChannel(0, DBR.DBR_DOUBLE), [["10", [16]], ["1A", [26]], ["ffffffff", [4294967295]], ["0x1.8", [1.5]], ["20000000000001", REFUSED], ["20000000000002", [9007199254740994]]]],
        ["a", caChannel([1, 2], DBR.DBR_LONG), [["10, 1A", [[16, 26]]], ["0x10, 11", [[16, 17]]], ["10, 1G", REFUSED]]],
        // a text and the name of a state stay what they are
        ["a", caChannel("", DBR.DBR_STRING), [["10", ["10"]], ["1A", ["1A"]]]],
        ["a", channel => caChannel(0, DBR.DBR_ENUM)(channel) ?? channel.handleGetResult({ value: 0, strings: ["Off", "AA", "10"], number_of_string_used: 3 }), [["AA", [1]], ["10", [2]], ["a", [10]]]],
        ["loc://a", channel => channel.handleGetResult(0, 0, [], 0), [["10", [16]], ["1A", [26]], ["0x10", [16]], ["1G", REFUSED]]],
    ];
    const enter = async (type, name, connect, input, text) => {
        const { widget, channels, root } = open(type, name, connect, text);
        const sent = [], messages = [];
        channels.request = async (_, timeout, send) => {
            send({ sendFromRendererProcess: (event, data) => sent.push(data.dbrData?.value ?? data.value) }, 1);
            return true;
        };
        root.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox = ({ info }) => messages.push(info.humanReadableMessages[0]);
        widget.putChannelValue(widget.getChannelNames()[0], input);
        await new Promise(setImmediate);
        assert.equal(messages.length, sent.length === 0 ? 1 : 0, `${type} ${name} ${input}: ${messages}`);
        return sent;
    };
    for (const type of ["TextEntry", "Spinner"]) {
        for (const [name, connect, inputs] of cases) {
            for (const [input, expected] of inputs) assert.deepEqual(await enter(type, name, connect, input), expected, `${type} ${name} ${input}`);
        }
        // in the other formats a number is decimal
        for (const format of ["default", "decimal", "exponential"]) {
            assert.deepEqual(await enter(type, "a", caChannel(0, DBR.DBR_LONG), "10", { format }), [10]);
            assert.deepEqual(await enter(type, "a", caChannel(0, DBR.DBR_LONG), "0x10", { format }), [16]);
            assert.deepEqual(await enter(type, "a", caChannel(0, DBR.DBR_LONG), "1A", { format }), []);
        }
    }
});

test("the arrows of a Spinner count in the same steps when it shows hexadecimal numbers", async () => {
    const { widget, channels } = open("Spinner", "a", caChannel(9, DBR.DBR_LONG), { stepSize: 1 });
    const sent = [];
    channels.request = async (_, timeout, send) => {
        send({ sendFromRendererProcess: (event, data) => sent.push(data.dbrData.value) }, 1);
        return true;
    };
    widget.changeChannelValue("positive");
    widget.changeChannelValue("negative");
    await new Promise(setImmediate);
    // the PV has not answered, the second step takes the first one back
    assert.deepEqual(sent, [10, 9]);
});
