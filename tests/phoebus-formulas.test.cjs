// The formulas and rules of .bob files give the same numbers as in Phoebus. The expected values come from its classes in
// org.csstudio.apputil.formula: Java calculates with doubles, and with integers of 64 bits for bits.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { convertBobPvName } = require("../dist/mainProcess/file/convertBobPvName");
const { BobExpressionParser } = require("../dist/mainProcess/file/BobExpressionParser");
const { truthOf } = require("../dist/mainProcess/file/bobTerms");

/** What a Text Update with this PV name of Phoebus shows */
function show(formula, values = {}) {
    const widget = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: [convertBobPvName(formula)] })], { values }).get("TextUpdate_1");
    return widget._getFirstChannelValue(true);
}
const check = (cases) => {
    for (const [formula, X, Y, expected] of cases) assert.equal(show(formula, { X, Y }), expected, `${formula} with ${X}, ${Y}`);
};

test("a formula without a PV is calculated", () => {
    check([
        ["=1+2", , , 3], ["=cos(PI)", , , -1], ["=PI", , , Math.PI], ["=3", , , 3], ["=1==1", , , 1], ["=1>2", , , 0], ["=X || 1", 0, , 1], ["=X && 0", 5, , 0],
        ['="On"', , , "On"], ['=1>2 ? "On" : "Off"', , , "Off"], ["=2*(1+2)?4:5", , , 4], ["=bitLeftShift(1,4)", , , 16], ["=X+2", 1, , 3],
    ]);
});

test("round goes up at a half, also for negative numbers", () => {
    check([[-1.5, -1], [-0.5, 0], [0.5, 1], [1.5, 2], [2.5, 3], [-1.6, -2], [-1.4, -1], [2.4999999999999996, 2], [7, 7], [NaN, NaN]].map(([x, result]) => ["=round(X)+0", x, , result]));
});

test("degrees and radians", () => {
    check([["=toDegrees(X)", 0, , 0], ["=round(toDegrees(X))", Math.PI, , 180], ["=round(1000 * toRadians(X))", 180, , 3142], ["=round(1000 * toRadians(X))", -180, , -3142]]);
});

test("a condition that is NaN or infinite is the result", () => {
    check([
        ["=X ? 1 : 9", 2, , 1], ["=X ? 1 : 9", -1, , 1], ["=X ? 1 : 9", 0, , 9], ["=X ? 1 : 9", NaN, , NaN], ["=sqrt(X) ? 1 : 9", -1, , NaN], ["=sqrt(X) ? 1 : 9", 4, , 1],
        ["=X / 0 ? 1 : 9", 2, , Infinity], ["=X / 0 ? 1 : 9", -2, , -Infinity], ['=X ? "On" : "Off"', NaN, , NaN], ['=X ? "On" : "Off"', 3, , "On"], ["=(X ? 1 : 9) + 1", 0, , 10],
        // a comparison is always true or false
        ["=X > 1 ? 1 : 9", NaN, , 9],
    ]);
});

test("min and max skip a number that is NaN, unless it is the first one", () => {
    check([
        ["=min(X, sqrt(Y))", 5, -1, 5], ["=max(X, sqrt(Y))", 5, -1, 5], ["=min(sqrt(Y), X)", 5, -1, NaN], ["=max(sqrt(Y), X)", 5, -1, NaN], ["=min(X, sqrt(Y), 2)", 5, -1, 2], ["=max(X, sqrt(Y), 7)", 5, -1, 7],
        ["=min(X, Y)", 5, 3, 3], ["=max(X, Y)", 5, 3, 5],
    ]);
});

test("bits are calculated with 64 bits", () => {
    const high = 2 ** 32;
    check([
        ["=bitNOT(X)", 2, , -3], ["=bitNOT(X)", -1, , 0], ["=bitNOT(X)", high, , -high - 1], ["=bitNOT(bitNOT(X))", 5, , 5], ["=bitNOT(X)", 1.5, , NaN],
        ["=bitOR(X,Y)", high, 1, high + 1], ["=bitAND(X,Y)", high + 1, high, high], ["=bitXOR(X,Y)", high + 1, 1, high], ["=bitAND(X,Y)", 2 ** 31, 2 ** 31, 2 ** 31],
        ["=bitAND(X,Y)", -1, 255, 255], ["=bitOR(X,Y)", -8, 1, -7], ["=bitAND(X,Y)", 7, 3, 3], ["=bitOR(X, 6)", 9, , 15],
        ["=bitLeftShift(X,Y)", 1, 63, -(2 ** 63)], ["=bitLeftShift(X,Y)", 1, 40, 2 ** 40], ["=bitLeftShift(X,Y)", 3, 2, 12], ["=bitLeftShift(X,Y)", 5, 64, 5],
        ["=bitRightShift(X,Y)", 64, 64, 64], ["=bitRightShift(X,Y)", 4096, 12, 1], ["=bitRightShift(X,Y)", -8, 1, -4], ["=bitRightShift(X,Y)", 2 ** 40, 38, 4],
        ["=bitAND(bitRightShift(X,6),63)", 0b101010_111111, , 0b101010],
    ]);
});

test("a number with decimals has no bits", () => {
    check([
        ["=bitAND(X,Y)", 1.5, 1, NaN], ["=bitOR(X,Y)", 1, 1.5, NaN], ["=bitLeftShift(X,Y)", 3, 1.5, NaN], ["=bitRightShift(X,Y)", 3.5, 1, NaN], ["=bitAND(X,Y)", NaN, 1, NaN],
        ["=bitAND(X,Y)", Infinity, 1, NaN], ["=bitAND(X,Y)", 2 ** 70, 1, NaN],
    ]);
});

test("numbers that differ by one are different, however large they are", () => {
    const large = 1e13;
    check([
        ["=X == Y", large, large + 1, 0], ["=X != Y", large, large + 1, 1], ["=X < Y", large, large + 1, 1], ["=X >= Y", large, large + 1, 0], ["=X <= Y", large + 1, large, 0], ["=X > Y", large + 1, large, 1],
        ["=X == Y", large, large, 1], ["=X < Y", large, large, 0], ["=X >= Y", large, large, 1], ["=X == Y", 100, 101, 0], ["=X == 10000000000001", large, , 0], ["=X == 10000000000001", large + 1, , 1],
        ["=X == 5", 5, , 1], ["=X == Y", Infinity, Infinity, 1], ["=X == Y", NaN, NaN, 0], ["=X != Y", NaN, 1, 1], ["=X < Y", NaN, 1, 0], ["=X == Y", 0, -0, 1],
    ]);
    const isTrue = (expression, ...values) => {
        const { text } = truthOf(BobExpressionParser.parse(expression, ["X", "Y"]));
        const rule = { id: "1", boolExpression: text, propertyName: "Invisible in Operation", propertyValue: "true" };
        const widget = openDisplay([widgetTdl("Label", "Label_1", { rules: [rule] })], { values: { X: values[0], Y: values[1] } }).get("Label_1");
        return widget.getAllText().invisibleInOperation;
    };
    for (const [expression, x, y, expected] of [
        ["pv0 == pv1", large, large + 1, false], ["pv0 == pv1", large, large, true], ["not (pv0 == pv1)", large, large + 1, true], ["pv0 < pv1", large, large + 1, true], ["pvInt0 != pvInt1", large, large + 1, true],
        ["pv0 == pv1", 100, 101, false], ["pv0 > 0 and pv0 >= pv1", 5, 5, true], ["pv0 == pv1", 5, undefined, false],
    ]) assert.equal(isTrue(expression, x, y), expected, `${expression} with ${x}, ${y}`);
});

test("a comparison takes a text for the number that it shows, and any other text for NaN", () => {
    check([
        ['=X == "1" ? 7 : 9', 1, , 7], ['=X == "1" ? 7 : 9', 6, , 9], ['=X < "5"', 1, , 1], ['=X < "5"', 6, , 0], ['="5" > X', 1, , 1], ['=X >= " 2.5 "', 2.5, , 1], ['="2" < "10"', , , 1],
        ['=X == "ON"', 1, , 0], ['=X != "ON"', 1, , 1], ['=X < "ON"', 1, , 0], ['=X == ""', 0, , 0], ['="a" == "a"', , , 0],
        // one that is chosen
        ['=(X ? "1" : "2") == Y', 1, 1, 1], ['=(X ? "1" : "2") == Y', 0, 1, 0], ['=(X ? "1" : "2") == "2"', 0, , 1], ['=(X ? "On" : "Off") == "On"', 1, , 0],
    ]);
});

test("a function without a real result gives NaN, as in Java", () => {
    check([
        ["=sqrt(X)", -1, , NaN], ["=sqrt(X)", 4, , 2], ["=acos(X)", 2, , NaN], ["=acos(X)", 1, , 0], ["=asin(X)", -2, , NaN], ["=log(X)", -1, , NaN], ["=log(X)", 0, , -Infinity], ["=log10(X)", 1000, , 3],
        ["=X^0.5", -4, , NaN], ["=pow(X, Y)", -8, 1 / 3, NaN], ["=pow(X, Y)", -8, 3, -512], ["=X^2", -3, , 9],
        // it stays NaN in the rest of the formula
        ["=sqrt(X) > 0", -1, , 0], ["=sqrt(X) * sqrt(X)", -1, , NaN],
    ]);
    // a formula of a TDL file, too
    const own = (formula, X) => openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: [formula] })], { values: { X } }).get("TextUpdate_1")._getFirstChannelValue(true);
    assert.deepEqual([own("sqrt([X])", -1), own("sqrt([X])", 9), own("log([X])", -1), own("bitAnd([X], 1)", 3)], [NaN, 3, NaN, 1]);
});

test("a formula has no result while a PV has no value, or a waveform instead of a number", () => {
    assert.equal(show("=min(X, 3)", {}), "<X>");
    for (const formula of ["=bitAND(X,1)", "=round(X)", "=X == Y", '=X == "1" ? 7 : 9', "=sqrt(X)", "=X ? 1 : 2"]) {
        // the name of the PV is shown instead
        for (const X of [undefined, [1, 2]]) assert.equal(show(formula, { X, Y: 1 }), "<X>", `${formula} with ${X}`);
    }
});

test("the largest element of a waveform is not what Phoebus calculates", () => {
    const value = (formula, X, phoebus) => {
        const channelNames = [convertBobPvName(formula)];
        const widget = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames })], { values: { X }, canvas: { phoebus } }).get("TextUpdate_1");
        return widget._getFirstChannelValue(true);
    };
    assert.deepEqual([value("=max(X, 7)", [1, 99], true), value("=max(X, 7)", [1], true), value("=max(X, 7)", 99, true)], ["<X>", 7, 99]);
    const own = openDisplay([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["max([X], 7)"] })], { values: { X: [1, 99] } });
    assert.equal(own.get("TextUpdate_1")._getFirstChannelValue(true), 99);
});
