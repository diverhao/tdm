const { test } = require("node:test");
const assert = require("node:assert/strict");
const { network } = require("./support/network.cjs");
const { createDisplay } = require("./support/display.cjs");
const { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE: DBR } = require("../dist/common/Epics");
const { parseNumberText, parseNumberWithUnit } = require("../dist/rendererProcess/channel/parseNumberText");
const { parseCaInput } = require("../dist/rendererProcess/channel/parseCaInput");
const { parsePvaInput } = require("../dist/rendererProcess/channel/parsePvaInput");
const { parseInternalInput } = require("../dist/rendererProcess/channel/parseInternalInput");

const REFUSED = Symbol("refused");
const attempt = parse => {
    try {
        return parse();
    } catch {
        return REFUSED;
    }
};

test("a number text is understood as a whole or not at all", () => {
    const numbers = [
        ["5", 5], [" -1.50 ", -1.5], ["+.5", 0.5], ["5.", 5], ["1.00e+3", 1000], ["1e-3", 0.001],
        ["0x1f", 31], ["0X2F", 47], ["-0x1f", -31], ["0x-1f", -31], ["0x1.8", 1.5], ["0x-1.8", -1.5],
        ["", REFUSED], ["   ", REFUSED], ["mm", REFUSED], ["abc", REFUSED], ["0x", REFUSED], ["0xg", REFUSED], ["0b101", REFUSED], ["0o17", REFUSED],
        ["0x1fg", REFUSED], ["0x1f,2", REFUSED], ["-0x-5", REFUSED], ["1 000", REFUSED], ["1'000", REFUSED], ["1_000", REFUSED], ["1.2.3", REFUSED], ["1,5", REFUSED],
        ["NaN", REFUSED], ["Infinity", REFUSED], ["1e999", REFUSED], ["0xNaN", REFUSED],
        // unfinished or more than one number
        ["3e-", REFUSED], ["3E+", REFUSED], ["3e", REFUSED], ["3e -2", REFUSED], ["4-8", REFUSED], ["2+3", REFUSED], ["21;22", REFUSED], ["5 - 3", REFUSED],
        // the number would become another one
        ["1e-999", REFUSED], ["-0.1e-999", REFUSED], ["0e-999", 0], ["-0.00", -0], ["1e-300", 1e-300],
        ["9007199254740991", 9007199254740991], ["9007199254740993", REFUSED], ["-9007199254740993.0", REFUSED], ["9007199254740992", 9007199254740992],
        ["0x20000000000001", REFUSED], ["0x-20000000000001", REFUSED], ["0x20000000000002", 9007199254740994],
        ["100000000000000000000.00", 1e20], ["1.23456789012345678901", 1.2345678901234568],
        ["9007199254740993e0", REFUSED], ["-9.007199254740993e15", REFUSED], ["90071992547409930e-1", REFUSED], ["9007199254740992e0", 9007199254740992],
        ["9007199254740993e-1", 900719925474099.3], ["1e23", 1e23], ["6.02214076e23", 6.02214076e23], ["-1.7976931348623157e308", -Number.MAX_VALUE],
        ["12345678901234567890e-3", 12345678901234568], ["12345678901234567e3", 12345678901234567000], ["123456789012345678e1", REFUSED],
        [`0x0.${"0".repeat(300)}1`, REFUSED], ["0x0.0", 0], ["0x0.08", 0.03125],
    ];
    for (const [text, expected] of numbers) {
        assert.equal(attempt(() => parseNumberText(text)), expected, JSON.stringify(text));
        assert.equal(attempt(() => parseNumberWithUnit(text, "mm")), expected, JSON.stringify(text));
    }
    const withUnit = [
        ["0x1f mm", 31], ["5.00 mm", 5], ["5mm", 5], ["5 mm ", 5], ["-1.5e3 mm", -1500], ["3e-2 mm", 0.03],
        ["5 000 mm", REFUSED], ["5,3 mm", REFUSED], ["5 1/s", REFUSED], ["3e- mm", REFUSED], ["4-8 mm", REFUSED],
        // another unit
        ["5 cm", REFUSED], ["5 MM", REFUSED], ["5 V", REFUSED], ["5 m", REFUSED], ["5 mm2", REFUSED], ["0bar", REFUSED],
    ];
    for (const [text, expected] of withUnit) {
        assert.equal(attempt(() => parseNumberText(text)), REFUSED, JSON.stringify(text));
        assert.equal(attempt(() => parseNumberWithUnit(text, "mm")), expected, JSON.stringify(text));
    }
    // a unit may look like a part of a number
    assert.equal(parseNumberWithUnit("5 1/s", "1/s"), 5);
    assert.equal(parseNumberWithUnit("5.00 eV", "eV"), 5);
    assert.equal(parseNumberWithUnit("15", "5"), 15);
    assert.equal(parseNumberWithUnit("5.00 1/s", " 1/s "), 5);
});

test("CA input keeps the chosen value or is refused", () => {
    const labels = ["Off", "On", "Off, safe", "1 Hz ", "10 Hz "];
    const numbers = ["1", "2", "5", "10"];
    const channel = (type, options) => ({ type, count: 1, labels: [], unit: "", ...options });
    const cases = [
        // enum: a number is an index, a text is a label first
        [channel(DBR.DBR_ENUM, { labels: numbers }), [[1, 1], ["1", 0], ["2", 1], ["10", 3], ["3", 3], [0, 0], ["0", 0]]],
        [channel(DBR.DBR_ENUM, { labels }), [
            ["On", 1], [" On ", 1], ["Off, safe", 2], ["1 Hz ", 3], ["1 Hz", 3], ["10 Hz", 4], ["1", 1], ["1.00", 1], ["0x4", 4],
            // an mbbo may have states without a label
            [7, 7], ["7", 7],
            ["", REFUSED], ["  ", REFUSED], ["off", REFUSED], ["2 Hz", REFUSED], ["10 kHz", REFUSED], ["1,2", REFUSED],
            ["-1", REFUSED], [-1, REFUSED], [1.5, REFUSED], ["1.5", REFUSED], [NaN, REFUSED],
            // the index has 16 bits without a sign
            [40000, 40000], ["65535", 65535], [65536, REFUSED], ["65536", REFUSED],
            [[1], 1], [[1, 2], REFUSED], [["On"], 1], [[], REFUSED],
        ]],
        // unused states without a name can only be chosen by their number
        [channel(DBR.DBR_ENUM, { labels: ["Off", "", "On"] }), [["", REFUSED], [" ", REFUSED], ["On", 2], ["1", 1]]],
        [channel(DBR.DBR_TIME_ENUM, { count: 3, labels: ["Off", "On"] }), [["On, Off, 1", [1, 0, 1]], [[1, 0], [1, 0]], ["On,,Off", REFUSED]]],
        [channel(DBR.DBR_LONG, { unit: "mm" }), [
            ["0x1f", 31], ["0x1f mm", 31], ["31.00 mm", 31], ["-5.7", -5], [5.7, 5], ["2147483648", REFUSED],
            // the bit pattern of a negative number, as the widgets show it
            ["0xffffffff", -1], ["0xFFFFFFFB mm", -5], ["0x80000000", -2147483648], ["-0x1", -1], ["0x1ffffffff", REFUSED], ["-0xffffffff", REFUSED],
            ["5 V", REFUSED], ["", REFUSED], ["1,2", REFUSED], ["1 000", REFUSED], [NaN, REFUSED], [Infinity, REFUSED], [[1, 2], REFUSED],
        ]],
        [channel(DBR.DBR_INT), [["32767", 32767], ["32768", REFUSED], ["-32768", -32768], [-32769, REFUSED],
            ["0xffff8000", -32768], ["0xffff7fff", REFUSED], ["0xffff", REFUSED]]],
        [channel(DBR.DBR_CHAR), [["200", 200], ["-56", -56], [255, 255], ["0xff", 255], ["0xffffffc8", -56], ["256", REFUSED], ["-129", REFUSED], ["A", REFUSED]]],
        [channel(DBR.DBR_FLOAT), [["1.5", 1.5], ["1e39", REFUSED], ["1e-55", REFUSED], ["1e-45", 1e-45], ["0", 0],
            [1e-55, REFUSED], [0, 0], [`0x0.${"0".repeat(38)}1`, REFUSED]]],
        // an int64 record is a DOUBLE over CA
        [channel(DBR.DBR_DOUBLE), [["1e-55", 1e-55], ["1e-999", REFUSED], ["9007199254740991", 9007199254740991], ["9007199254740993", REFUSED], ["5 V", REFUSED]]],
        [channel(DBR.DBR_DOUBLE, { count: 3 }), [
            ["1, 2.5, 0x3", [1, 2.5, 3]], ["7", 7], [[1, 2], [1, 2]], [[4], 4], ["1,2,3,4", REFUSED], ["1,,3", REFUSED], ["", REFUSED],
            [[], REFUSED], [[1, NaN], REFUSED], ["1, x", REFUSED],
            // one wrong element refuses all
            ["1, 2e-, 3", REFUSED], ["21;22;23", REFUSED], ["7, 9007199254740993", REFUSED], ["1, 1e-999, 3", REFUSED],
        ]],
        [channel(DBR.DBR_DOUBLE, { count: 3, unit: "V" }), [["1.00, 2.00 V", [1, 2]], ["1 V, 2 V", [1, 2]], ["1 mm, 2 V", REFUSED]]],
        [channel(DBR.DBR_STRING), [
            ["a, b", "a, b"], ["", ""], [5, "5"], [["x"], "x"], [["x", "y"], REFUSED],
            // there is space for 39 bytes
            ["x".repeat(39), "x".repeat(39)], ["a" + "µ".repeat(19), "a" + "µ".repeat(19)], ["x".repeat(40), REFUSED], ["µ".repeat(20), REFUSED],
        ]],
        // a program gets what fits, without a half character at the end
        [channel(DBR.DBR_STRING, { mayCutText: true }), [
            ["x".repeat(50), "x".repeat(39)], ["a" + "µ".repeat(30), "a" + "µ".repeat(19)], ["µ".repeat(30), "µ".repeat(19)],
        ]],
        // an array of strings is shown with commas, it must not become its first element
        [channel(DBR.DBR_STRING, { count: 5 }), [["one", "one"], ["one, two", REFUSED]]],
        [channel(DBR.NOT_AVAILABLE), [["1", REFUSED], [1, REFUSED]]],
    ];
    for (const [target, inputs] of cases) {
        for (const [input, expected] of inputs) {
            assert.deepEqual(attempt(() => parseCaInput(input, target)), expected, `${DBR[target.type]} ${JSON.stringify(input)}`);
        }
    }
});

test("PVA input keeps the chosen value or is refused", () => {
    const cases = {
        "0x0": [["true", true], [" False ", false], ["1", true], ["0", false], ["1.00", true], [0, false], [1, true], ["on", REFUSED], ["", REFUSED], [NaN, REFUSED], [true, true]],
        "0x20": [["-128", -128], ["200", REFUSED]],
        "0x21": [["0x7fff", 32767], ["32768", REFUSED]],
        "0x22": [["0x1f", 31], ["31.00 mm", 31], ["5.7", 5], [5.7, 5], ["1,2", REFUSED], ["", REFUSED], ["1 000", REFUSED], [[1, 2], REFUSED]],
        "0x23": [["7 mm", 7], ["7.00 mm", 7], ["0x-1f", -31], ["0xffffffff", 4294967295], ["0xfffffffffffffffb", -5], ["0x8000000000000000", REFUSED], ["7.5", REFUSED], ["1 000", REFUSED], ["9007199254740993", REFUSED], ["0x20000000000001", REFUSED]],
        "0x24": [["255", 255], ["-1", REFUSED], ["256", REFUSED]],
        "0x25": [["65535", 65535], [65536, REFUSED]],
        "0x26": [["4294967295", 4294967295], ["4294967296", REFUSED]],
        "0x27": [["7 mm", 7], ["-1", REFUSED]],
        "0x42": [["1.5", 1.5], ["1e39", REFUSED], ["1e-55", REFUSED], [1e-55, REFUSED], [0, 0], [1e-30, 1e-30]],
        "0x43": [["0x1f mm", 31], ["0xffffffff", 4294967295], ["-1.5e3", -1500], ["5 V", REFUSED], ["3e-", REFUSED], ["1e-999", REFUSED], ["9007199254740993", REFUSED], ["1,5", REFUSED], [Infinity, REFUSED]],
        "0x60": [["any, text ", "any, text "], ["", ""], [5, "5"], [["a", "b"], REFUSED]],
        "0x4b": [["1, 2.5, 0x3 mm", [1, 2.5, 3]], ["", []], [[1, 2], [1, 2]], [5, [5]], ["1,,3", REFUSED], ["1, 2e-, 3", REFUSED], [[1, NaN], REFUSED]],
        "0x2a": [["0xffffffff, 0x2", [-1, 2]]],
        "0x2b": [["1, 2 mm", [1, 2]], ["1.5", REFUSED]],
        "0x8": [["true, 0, 1", [true, false, true]], [[1, 0], [true, false]]],
        "0x68": [["a", REFUSED], [["a"], REFUSED]],
        "0x80": [["1", REFUSED]],
        "0x81": [["1", REFUSED]],
        "0x82": [["1", REFUSED]],
        "0x89a": [["1", REFUSED]],
    };
    for (const [typeIndex, inputs] of Object.entries(cases)) {
        for (const [input, expected] of inputs) {
            assert.deepEqual(attempt(() => parsePvaInput(input, { typeIndex }, "mm")), expected, `${typeIndex} ${JSON.stringify(input)}`);
        }
    }
    const sized = (typeIndex, size) => input => attempt(() => parsePvaInput(input, { typeIndex, size }, ""));
    const fixed = sized("0x5b", 2), bounded = sized("0x53", 2), boundedText = sized("0x83", 3);
    assert.deepEqual([fixed("1,2"), fixed("1"), fixed([1, 2, 3])], [[1, 2], REFUSED, REFUSED]);
    assert.deepEqual([bounded("1,2"), bounded("1"), bounded("1,2,3")], [[1, 2], [1], REFUSED]);
    assert.deepEqual([boundedText("abc"), boundedText("abcd"), boundedText("µµ")], ["abc", REFUSED, REFUSED]);
    assert.equal(sized("0x53", undefined)("1"), REFUSED);
});

test("text for loc:// and glb:// channels accepts what the widgets show", () => {
    const enumeration = ["1", "2", "5", " Safe, slow "];
    assert.equal(parseInternalInput("2", 0, enumeration), 1);
    assert.equal(parseInternalInput("3", 0, enumeration), 3);
    assert.equal(parseInternalInput("Safe, slow", 0, enumeration), 3);
    assert.equal(parseInternalInput("0x-1f", 0, []), -31);
    assert.deepEqual(parseInternalInput("0x1f, 2", [0], []), [31, 2]);
    for (const text of ["", "1.5", "4", "2 V"]) assert.throws(() => parseInternalInput(text, 0, enumeration), text);
    assert.throws(() => parseInternalInput(" ", 0, ["Off", ""]), "a state without a name");
    for (const text of ["", " ", "1 000", "abc", "1,2", "5 V"]) assert.throws(() => parseInternalInput(text, 0, []), text);
});

test("the numbers of a list in brackets are read like a single number", () => {
    for (const [text, expected, isHexadecimal] of [
        ["[1, 2.5, -3e2]", [1, 2.5, -300]], [" [ ] ", []], ['["1", "0x10"]', [1, 16]], ["[9007199254740992]", [9007199254740992]],
        ["[10, 1A]", [16, 26], true], ["[1e2]", [482], true], ["10, 1e2", [16, 482], true],
    ]) {
        assert.deepEqual(parseInternalInput(text, [0], [], { isHexadecimal }), expected, text);
    }
    for (const [text, message] of [
        ["[9007199254740993]", "9007199254740993 has too many digits, it would become 9007199254740992"],
        ["[1, 1e-999]", "1e-999 is too small for the PV, it would become 0"], ["[3e-]", '"3e-" is not a number'],
        ["[1, 2", '"[1" is not a number'], ["[1, [2]]", '"[2]" is not a number'], ["[1,,2]", '"" is not a number'], ["[true]", '"true" is not a number'],
    ]) {
        assert.throws(() => parseInternalInput(text, [0], []), { message }, text);
    }
    for (const text of ["[Amber]", '["Amber", 1]', '["Amber"', "{}]"]) {
        assert.throws(() => parseInternalInput(text, ["Red"], []), { message: 'the text is not an array of texts, such as ["a", "b"]' }, text);
    }
});

test("buttons select the state by its number over CA, PVA, loc and glb, typed text selects it by its label", async t => {
    const n = network();
    const create = n.context.createChannel;
    const labels = ["1", "2", "5", "10"];
    n.context.createChannel = async (...args) => {
        const channel = await create(...args);
        channel.dbr.strings = [...labels, ...Array(12).fill("")];
        channel.dbr.number_of_string_used = 4;
        channel.pva.value.choices = labels;
        return channel;
    };
    const w = createDisplay(t, n);
    const c = w.renderer;
    const loc = `loc://STATE:${JSON.stringify(labels)}`, glb = `glb://STATE:${JSON.stringify(labels)}`;
    for (const name of ["ca://STATE", "pva://STATE", loc, glb]) {
        c.connectChannel(name, "widget");
        await w.flush();
        for (const [input, index] of [[3, 3], [1, 1], ["1", 0], ["10", 3], [0, 0], ["2", 1]]) {
            assert.equal(await c.put(name, input), true, `${name} ${JSON.stringify(input)}`);
            await w.flush();
            assert.equal(c.getValue(name), index, `${name} ${JSON.stringify(input)}`);
            assert.equal(c.getWidgetValue(name), labels[index]);
        }
        const count = n.writes.length;
        for (const input of ["", " ", "7 V", -1, 1.5]) {
            assert.equal(await c.put(name, input), false, `${name} ${JSON.stringify(input)}`);
        }
        assert.equal(n.writes.length, count);
        assert.equal(c.getValue(name), 1);
    }
});

test("clearing the text of a bo that is off writes nothing, and a state without a label is shown as its number", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    c.connectChannel("STATE", "entry");
    await w.flush();
    assert.equal(await c.put("STATE", ""), false);
    assert.deepEqual(n.writes, []);
    const ca = n.connections.get("ca://STATE");
    ca.dbr.value = 2;
    ca.monitors.get("")();
    await w.flush();
    assert.equal(c.getWidgetValue("STATE"), 2);
});

test("a single write to a PVA enum without a widget learns its choices first", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    assert.equal(await c.writeAndReadChannel("pva://STATE", "Open", "terminal"), 1);
    assert.equal(await c.readChannel("pva://STATE", "terminal"), 0, "the index, not the structure");
    assert.equal(await c.writeOnce("pva://STATE", "Closed", "button"), undefined);
    assert.match(await c.writeOnce("pva://STATE", "Ajar", "button"), /did not accept the value/);
    assert.deepEqual(n.writes.map(write => write.value), [1, 0]);
    assert.equal(c.getChannels().size, 0);
});

test("a write learns the type of a PV that another request has only read", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    for (const [name, text] of [["ca://PV", "7 V"], ["pva://PV", "7 m"]]) {
        // a read that goes on, for example of the Terminal, shares the channel
        const reader = c.createChannel(name, "reader");
        assert.notEqual(await reader.get(), undefined);
        assert.equal(reader.isConnected(), true);
        assert.equal(await c.writeOnce(name, text, "button"), undefined, name);
        assert.equal(await c.writeAndReadChannel(name, "0x10", "terminal"), 16, name);
        reader.destroy("reader");
    }
    assert.deepEqual(n.writes.map(write => write.value), [7, 16, 7, 16]);
});

test("PVA fields are writable according to their type", async t => {
    const n = network();
    const w = createDisplay(t, n);
    const c = w.renderer;
    for (const [name, right] of [["pva://PV", "READ_WRITE"], ["pva://STATE", "READ_WRITE"], ["pva://CUSTOM/display/precision", "READ_WRITE"],
        ["pva://PV/display/precision", "READ_ONLY"], ["pva://PV/display", "READ_ONLY"]]) {
        c.connectChannel(name, "widget");
        assert.equal(c.getAccessRight(name), Channel_ACCESS_RIGHTS.NOT_AVAILABLE);
        await w.flush();
        assert.equal(Channel_ACCESS_RIGHTS[c.getAccessRight(name)], right, name);
    }
    n.profile.disablePut = "Yes";
    assert.equal(c.getAccessRight("pva://PV"), Channel_ACCESS_RIGHTS.READ_ONLY);
    assert.equal(await c.put("pva://PV", 5), false);
    assert.deepEqual(n.writes, []);
});
