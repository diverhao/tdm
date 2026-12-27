const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isDbrValue, isIaValue, isInternalChannelData, parseChannelData, stringifyChannelData, verifyDbrData } = require("../dist/common/Epics");
const { verifyIpcDispWinToMainProcEvent, verifyIpcMainProcToDispWinEvent } = require("../dist/common/types/IpcEventArgType");

test("NaN and Infinity survive the way to a window", () => {
    const samples = {
        "ca://A": [{ value: NaN, severity: 3 }, { value: [1, NaN, -Infinity, 2.5] }, { value: Infinity }],
        "pva://B": [{ value: [NaN, 1], alarm: { severity: 0 } }, NaN, [Infinity, -Infinity], { nested: { limit: NaN }, text: "NaN" }],
    };
    const original = structuredClone(samples);
    const text = stringifyChannelData({ newDbrData: samples });
    assert.deepEqual(parseChannelData(text), { newDbrData: samples });
    assert.deepEqual(samples, original, "the source is not changed");
    verifyIpcMainProcToDispWinEvent("new-channel-data", parseChannelData(text));
});

test("clients that expect plain JSON get null", () => {
    assert.equal(stringifyChannelData({ value: [1, NaN, Infinity] }, { nonFinite: "null" }), '{"value":[1,null,null]}');
    assert.equal(stringifyChannelData(NaN, { nonFinite: "null" }), "null");
});

test("other values are written as JSON.stringify writes them", () => {
    for (const value of [null, true, "x", 1.5, -0, [], {}, [undefined, null], { a: undefined, b: [[1, 2], ["x"]] },
        { when: new Date(0) }, { bytes: Buffer.from("ab") }, new Float64Array([1.5, 2])]) {
        assert.equal(stringifyChannelData(value), JSON.stringify(value));
        assert.deepEqual(parseChannelData(stringifyChannelData(value)), JSON.parse(JSON.stringify(value)));
    }
    assert.equal(stringifyChannelData({ a: [1] }, { space: 4 }), JSON.stringify({ a: [1] }, null, 4));
});

test("64-bit integers are exact with and without the BigInt.toJSON that epics-tca installs", t => {
    const data = { value: [12n, 9007199254740993n, -5n], single: 2n ** 63n };
    const expected = '{"value":[12,"9007199254740993",-5],"single":"9223372036854775808"}';
    assert.equal(stringifyChannelData(data), expected);
    const present = Object.getOwnPropertyDescriptor(BigInt.prototype, "toJSON");
    t.after(() => present ? Object.defineProperty(BigInt.prototype, "toJSON", present) : delete BigInt.prototype.toJSON);
    Object.defineProperty(BigInt.prototype, "toJSON", { value() { return Number(this); }, configurable: true });
    assert.equal(stringifyChannelData(data), expected);
});

test("a PVA field with the name toJSON does not change the other fields", () => {
    const text = stringifyChannelData({ toJSON: 7, value: 9007199254740993n, code: NaN });
    assert.deepEqual(parseChannelData(text), { toJSON: 7, value: "9007199254740993", code: NaN });
});

test("a text that only looks like the tag stays a text", () => {
    const data = { value: '{"~num":"NaN"}', other: "~num", list: [{ "~num": 1, more: 2 }] };
    assert.deepEqual(parseChannelData(stringifyChannelData(data)), data);
});

test("a sample of an IOC may hold NaN, a written or internal value may not", () => {
    for (const value of [NaN, Infinity, [1, NaN]]) {
        assert.ok(isDbrValue(value));
        assert.ok(verifyDbrData({ value }));
        assert.ok(!isIaValue(value));
        assert.ok(!isInternalChannelData({ value, enumChoices: [], secondsSinceEpoch: 1, nanoSeconds: 0 }));
        assert.throws(() => verifyIpcDispWinToMainProcEvent("ca-put", { channelName: "A", dbrData: { value } }));
        assert.throws(() => verifyIpcDispWinToMainProcEvent("local-channel-put", { channelName: "A", value }));
    }
    // what comes from the page has no element where it wrote NaN
    for (const value of [[1, , 2], [, ,], ["a", , "b"]]) {
        assert.ok(!isIaValue(value));
        assert.throws(() => verifyIpcDispWinToMainProcEvent("ca-put", { channelName: "A", dbrData: { value } }));
        assert.throws(() => verifyIpcDispWinToMainProcEvent("local-channel-put", { channelName: "A", value }));
        assert.throws(() => verifyIpcDispWinToMainProcEvent("pva-put", { channelName: "A", value, valuePvRequest: "value" }));
    }
    for (const value of [null, undefined, [1, "a"], [1, null], {}]) assert.ok(!isDbrValue(value));
    for (const value of ["", 0, [], ["a"], [1, 2]]) assert.ok(isDbrValue(value) && isIaValue(value));
    const meta = { channelName: "ca://A", ioId: 1, newDbrGrData: { value: NaN }, dataType: 6, dataCount: 1, serverAddr: "", accessRight: 3 };
    verifyIpcMainProcToDispWinEvent("ca-get-meta-result", parseChannelData(stringifyChannelData(meta)));
});
