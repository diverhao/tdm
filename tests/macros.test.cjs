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

test("both notations of a macro give the same name, and a value never means itself", () => {
    for (const text of ["$(P):v", "${P}:v"]) {
        for (const value of ["$(P)1", "${P}1"]) {
            assert.equal(new Macros([["P", value], ["P", "SYS"]]).apply(text), "SYS1:v");
            assert.equal(new Macros([["P", value], ["P", value], ["P", "SYS"]]).apply(text), "SYS11:v");
        }
    }
    assert.equal(new Macros([["P", "$(P)1"]]).apply("$(P) $(P"), "$(P)1 $(P");
    assert.equal(new Macros([["P", "$(Q)"], ["Q", "$(P)1"], ["P", "SYS"]]).apply("$(P) $(Q)"), "SYS1 SYS1");
    assert.equal(new Macros([["N", "1"], ["DEV1", "a"]]).apply("$(DEV$(N)) `$(cat $(N))`"), "a `$(cat 1)`");
});

test("a chain of macros of any length is resolved in both orders", () => {
    const chain = Array.from({ length: 40 }, (_, i) => [`K${i}`, i === 39 ? "OK" : `$(K${i + 1})`]);
    for (const pairs of [chain, chain.toReversed()]) assert.equal(new Macros(pairs).apply("$(K0)"), "OK");
    const doubling = Array.from({ length: 40 }, (_, i) => [`M${i}`, i === 39 ? "" : `$(M${i + 1})$(M${i + 1})`]);
    assert.ok(new Macros(doubling).apply("$(M0)").length < 300_000);
});

test("a macro of the caller hides the one of the display also inside of the caller's values", () => {
    const display = new Macros([["Q", "QUARK"], ["DEV", "$(Q):BPM"]]);
    const caller = [["Q", "X"], ["P", "$(Q)1"]];
    for (const pairs of [caller, caller.toReversed()]) {
        assert.equal(Macros.fromMacros(new Macros(pairs), display).apply("$(Q) $(P) $(DEV)"), "X X1 X:BPM");
    }
    assert.equal(Macros.fromMacros(new Macros([["Q", "$(Q)1"], ["P", "$(Q)2"]]), display).apply("$(Q) $(P)"), "QUARK1 QUARK12");
});

test("a value in the text form can have commas", () => {
    const pairs = [["NAME", "Vacuum, west"], ["PV", 'loc://status:["OFF", "ON"] = 1'], ["LIST", "loc://a = [1, 2, 3]"], ["N", "1"]];
    assert.deepEqual(Macros.fromStr(new Macros(pairs).getStr()).getArr(), pairs);
    assert.deepEqual(Macros.fromStr("A = 1, , B = 2,").getArr(), [["A", "1"], ["B", "2"]]);
});
