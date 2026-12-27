const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mergePvaData } = require("../dist/common/mergePvaData");
const { pvaFieldType } = require("../dist/common/Epics");

test("only the fields of a structure can be used alone", () => {
    const int = { typeIndex: "0x22" };
    const fields = { code: int };
    const type = { typeIndex: "0x80", fields: { a: { typeIndex: "0x80", fields }, union: { typeIndex: "0x81", fields }, list: { typeIndex: "0x88", fields }, constructor: int } };
    assert.equal(pvaFieldType(type, ""), type);
    assert.equal(pvaFieldType(type, "a.code"), int);
    assert.equal(pvaFieldType(type, "constructor"), int);
    assert.equal(pvaFieldType(type, "union"), type.fields.union);
    for (const path of ["b", "union.code", "list.code", "a.code.x", "a.constructor", "toString", "__proto__", "b.c"]) {
        assert.equal(pvaFieldType(type, path), undefined, path);
    }
});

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
