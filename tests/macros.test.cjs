const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Macros } = require("../dist/common/Macros");

test("macros inside macro values are resolved in both notations, for any order and text length", () => {
    const pairs = [["A", "${B}"], ["B", "$(C)"], ["C", "ok"]];
    for (const macros of [new Macros(pairs), new Macros(pairs.toReversed())]) {
        assert.equal(macros.apply("$(A):${B}"), "ok:ok");
        const longText = "x".repeat(200);
        assert.equal(macros.apply(`${longText}$(A)`), `${longText}ok`);
    }
    assert.equal(new Macros(pairs).apply("$(UNKNOWN) and $5"), "$(UNKNOWN) and $5");
    assert.equal(new Macros([["A", "first"], ["A", "second"]]).apply("$(A)"), "first");
});

test("macros that contain themselves end with a bounded text", () => {
    new Macros([["A", "${B}"], ["B", "${A}"]]).apply("${A}");
    assert.ok(new Macros([["A", "${A}${A}"]]).apply("${A}").length <= 4 * 1024);
    // each macro doubles the text, which would be more than a gigabyte after one pass
    const doubling = Array.from({ length: 30 }, (_, i) => [`M${i}`, `\${M${i + 1}}\${M${i + 1}}`]);
    assert.ok(new Macros(doubling).apply("${M0}").length < 300_000);
});

test("a macro value is inserted literally", () => {
    for (const value of ["a$$b", "$&", "$`", "$1"]) assert.equal(new Macros([["A", value]]).apply("<$(A)>"), `<${value}>`);
});

test("the text form keeps values with an equal sign", () => {
    const macros = Macros.fromStr("CH = loc://A = 1, SYS=RNG,EMPTY=, no value, = no name");
    assert.deepEqual(macros.getArr(), [["CH", "loc://A = 1"], ["SYS", "RNG"], ["EMPTY", ""]]);
    assert.equal(macros.getStr(), "CH = loc://A = 1, SYS = RNG, EMPTY = ");
    assert.deepEqual(Macros.fromStr(macros.getStr()).getArr(), macros.getArr());
    assert.equal(new Macros([]).getStr(), "");
});
