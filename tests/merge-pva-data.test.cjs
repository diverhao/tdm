const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mergePvaData } = require("../dist/common/mergePvaData");

test("a PVA update changes only the fields that it holds", () => {
    const type = {
        typeIndex: "0x80",
        fields: {
            value: { typeIndex: "0x4b" },
            alarm: { typeIndex: "0x80", fields: { severity: { typeIndex: "0x22" }, message: { typeIndex: "0x60" } } },
            choice: { typeIndex: "0x81", fields: { a: { typeIndex: "0x80" }, b: { typeIndex: "0x80" } } },
            any: { typeIndex: "0x82" },
        },
    };
    const data = { value: [1, 2, 3], alarm: { severity: 2, message: "high" }, choice: { index: 0, value: { a: 1 } }, any: { type: {}, value: { a: 1 } } };
    const copy = structuredClone(data);

    assert.deepEqual(mergePvaData(type, data, { value: [4], alarm: { severity: 0 } }), {
        ...data, value: [4], alarm: { severity: 0, message: "high" },
    });
    // the new selection of a union or "any" field replaces the old one
    const union = { index: 1, value: { b: 2 } }, any = { type: {}, value: { b: 2 } };
    assert.deepEqual(mergePvaData(type, data, { choice: union, any }), { ...data, choice: union, any });
    assert.deepEqual(mergePvaData(undefined, { a: { b: 1, c: 2 } }, { a: { b: 3 } }), { a: { b: 3, c: 2 } });
    assert.deepEqual(mergePvaData({}, {}, { a: 1 }), { a: 1 });
    assert.equal(mergePvaData({}, { a: 1 }, null), null);
    assert.deepEqual(data, copy, "the old data is not changed");
});
