// The rules and formulas of a display are calculated for each new value of their PVs. The expression is parsed only once
// where this is possible, the result must be the same as that of the text with the values in it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { evaluate } = require("mathjs");
const { appendPvValue, evaluatePvExpression, parsePvExpression } = require("../dist/rendererProcess/widgets/BaseWidget/PvExpression");

/** The result, or that there is none */
const resultOf = calculate => {
    try {
        return calculate();
    } catch {
        return "error";
    }
};

/** Compare both ways to calculate, the second time with the expression that is parsed already. */
function compare(text, values) {
    const { parts, pvNames } = parsePvExpression(text);
    const expected = resultOf(() => evaluate(parts.reduce((result, part) => typeof part === "string" ? result + part : appendPvValue(result, values[part]), "")));
    for (let i = 0; i < 2; i++) {
        let index = 0;
        const actual = resultOf(() => evaluatePvExpression(parts, pvNames, () => values[index++]));
        assert.deepEqual(actual, expected, `${text} with ${values.join()}`);
    }
}

test("expressions that need the text of the value", () => {
    const texts = [
        `"[a]" == "5"`, `'[a]'`, "[a] = 5", "x = [a]", "2[a]", "[a]2", "1.[a]", "[a][b]", "[a](3)", "[a] cm", "[a] cm to mm", "[a]e2", "[a]'", "([a])(2)",
        "[a] ? [b] : 0", "1 < [a] < 9", "-[a]^2", "[a]^2", "[a]!", "[a]%", "[a]%3", "[a] % 3", "[a] mod 3", "not [a]", "not[a]", "1 and[a]", "![a]", "[a] and [b]", "[a]and 1", "[a] xor [b]",
        "abs([a])", "max([a], [b], 3)", "[a] == undefined", "[a] != undefined and not ([a] == 5)", "bitAnd([a], 1) == 1", "[a] & 3 == 3", "([a] & 3) == 3", "[a] << 1", "~[a]",
        "[[a], [b]]", "[a", "a]", "", "[a]", " [a] ", "[a] +", "* [a]", "[a]; [b]", "[a] i", "sqrt([a])", "concat(\"a\", string([a]))", "[a] in 3", "[a] to 3",
    ];
    for (const text of texts) {
        for (const values of [[5, 7, 1], [-5, 0, 2], [0.5, 1e21, 3], [NaN, Infinity, 0], [undefined, 1, 1], ["OUT", 5, "1"], ["5", "5", "5"], [[1, 2], 3, 4], [true, false, 1]]) {
            compare(text, values);
        }
    }
    compare("[a]:[b]", [1, 4]);
});

test("many expressions with random operators", () => {
    let seed = 1;
    const random = count => (seed = seed * 16807 % 2147483647) % count;
    const pick = list => list[random(list.length)];
    const operators = [" + ", "-", " * ", "/", "^", " == ", "!=", " < ", ">=", " and ", " or ", " xor ", " & ", "|", " % ", " mod ", " = ", "", " ", ","];
    const part = depth => {
        const kind = random(depth > 0 ? 8 : 4);
        if (kind < 3) return pick(["[a]", "[b]"]);
        if (kind === 3) return pick(["3", "0.5", "-2", "1e3", "true", "\"[a]\"", "pi", "x"]);
        if (kind === 4) return `(${expression(depth - 1)})`;
        if (kind === 5) return `${pick(["not ", "-", "!", "abs"])}(${expression(depth - 1)})`;
        return expression(depth - 1);
    };
    const expression = depth => part(depth) + pick(operators) + part(depth);
    for (let i = 0; i < 3000; i++) compare(expression(2), Array.from({ length: 20 }, () => pick([0, 1, 5, -3, 0.25, 1e-7, 65535, undefined])));
});

test("an expression is parsed once for all values of its PV", t => {
    const { parts, pvNames } = parsePvExpression("[a] != undefined and not ([a] == 1)");
    const has = t.mock.method(WeakMap.prototype, "set");
    for (let value = 0; value < 5; value++) assert.equal(evaluatePvExpression(parts, pvNames, () => value), value !== 1);
    assert.equal(has.mock.calls.filter(({ arguments: [key] }) => key === parts).length, 1);
});

test("expressions that differ only in their PV names are parsed once", t => {
    const set = t.mock.method(Map.prototype, "set");
    // most rules of a large display look like these, and many of their PVs are not connected yet
    const results = Array.from({ length: 100 }, (_, i) => {
        const { parts, pvNames } = parsePvExpression(`[PV${i}] == undefined or [PV${i}:SECOND] > 7.25`);
        return evaluatePvExpression(parts, pvNames, name => i % 2 === 0 || name.endsWith("SECOND") ? 7 : undefined);
    });
    assert.deepEqual(results, results.map((_, i) => i % 2 !== 0));
    const texts = set.mock.calls.map(({ arguments: [key] }) => key).filter(key => typeof key === "string" && key.includes("7.25"));
    assert.equal(texts.length, 1);
});

const calculate = (text, ...values) => {
    const { parts, pvNames } = parsePvExpression(text);
    return resultOf(() => evaluatePvExpression(parts, pvNames, (_, index) => values[index]));
};

test("the value of a PV is an operand and never a part of the calculation", () => {
    for (const a of [-7, 0, 7, 0.5]) {
        for (const [text, expected] of [["2[a]", 2 * a], ["[a]2", 2 * a], ["[a][b]", 3 * a], ["[a]^2", a * a], ["[a] - 1", a - 1]]) {
            assert.equal(calculate(text, a, 3), expected, `${text} with ${a}`);
        }
    }
    assert.equal(calculate("1e[a]", 3), 1000);
    // texts: a number is a number, everything else is only a text
    assert.equal(calculate("[a]^2", "-3"), 9);
    assert.equal(calculate("[a] == true", "true"), true);
    assert.equal(calculate("[a] > 2", "pi"), "error");
    assert.equal(calculate("[a] == undefined", "undefined"), false);
    assert.equal(calculate("[a] == undefined", undefined), true);
    for (const text of ['A"B', "it's", "C:\\dir"]) {
        for (const quote of ['"', "'"]) assert.equal(calculate(`equalText(${quote}[a]${quote}, ${quote}[b]${quote})`, text, text), true, text);
        assert.equal(calculate('equalText("[a]", "[b]")', text, "x"), false);
    }
    assert.equal(calculate("max([a], 7)", [1, 99]), 99);
    assert.equal(calculate("[a]^2", [-3]), 9);
});

test("the only element of a waveform counts like the value of a scalar PV", () => {
    for (const element of ["OFF", "pi", "true", "23", "-3", "", "it's", 7, -3, 0]) {
        for (const text of ["[a]", "[a] * 1", "[a]^2", 'equalText([a], "OFF")', 'equalText("[a]", "pi")', "max([a], 5)", "[a] > 2", "[a] == undefined"]) {
            assert.deepEqual(calculate(text, [element]), calculate(text, element), `${text} with ${JSON.stringify(element)}`);
        }
    }
    assert.equal(calculate("[a]", ["pi"]), "pi");
    assert.equal(calculate('equalText([a], "OFF")', ["OFF"]), true);
});

test("an empty waveform is no number", () => {
    for (const text of ["[a] - 8", "[a] + 8", "-[a]", "[a] * 2", "2 [a]", "3 [a] - 8", "[a] > -1", "max([a])", "max([a], 7)", "max(7, [a])", "abs([a])", "[a] != 5", "not ([a] == 5)", "[a] ? 1 : 2", "true or [a] == 5"]) {
        assert.equal(calculate(text, []), "error", text);
    }
    assert.equal(calculate("[a] == undefined", []), true);
    assert.equal(calculate("[a] == undefined or [a] == 5", []), true);
    assert.equal(calculate('equalText("[a]", "")', []), true);
    assert.equal(calculate("[a] - 8", [0]), -8);
});

test("integers of 64 bits are compared and calculated with all their digits", () => {
    // the window gets an integer that a number cannot hold as text
    const [even, odd, next] = ["9007199254740992", "9007199254740993", "9007199254740994"];
    const highBit = `${2n ** 63n + 1n}`;
    for (const [text, values, expected] of [
        ["[a] - [b]", [odd, even], 1], ["[a] - [b] > 0", [odd, even], true], ["abs([b] - [a]) < 1", [odd, even], false],
        ["[a] == [b]", [odd, even], false], ["[a] != [b]", [odd, even], true], ["[a] == [b]", [odd, odd], true], ["[a] == 9007199254740992", [odd], false],
        ["[a] % 2 == 1", [odd], true], ["[a] % 2 == 1", [[odd]], true], ["[a] % 2 == 1", [next], false], ["mod([a], 2)", [odd], 1], ["-[a] % 2 == 1", [odd], true],
        ["[a] % 2 == 1 and [b] > 0.5", [odd, 0.75], true], ["[a] != undefined and [a] % 2 == 1", [odd, odd], true],
        ["bitAnd([a], 1) == 1", [highBit], true], ["([a] & 1) == 1", [highBit], true], ["([a] & 2) == 2", [highBit], false],
    ]) assert.deepEqual(calculate(text, ...values), expected, `${text} with ${values}`);
    // everything else is calculated with floating point numbers as before
    const large = Number(odd);
    for (const [text, values, expected] of [
        ["[a]", [odd], large], ["[a] / 1000", [odd], large / 1000], ["divide([a], 1000)", [odd], large / 1000], ["[a] / 1e9", ["1700000000123456789"], 1700000000.1234567],
        ["[a] * 0.5", [odd], large * 0.5], ["[a] - [b]", [odd, 0.5], large - 0.5], ["[a]^2", [odd], large ** 2], ["sqrt([a])", [odd], Math.sqrt(large)], ["[a] ? 1 : 2", [odd], 1],
        ["[a] > [b]", [odd, [1, 99]], "error"], [`equalText("[a]", "${odd}")`, [odd], true],
    ]) assert.deepEqual(calculate(text, ...values), expected, `${text} with ${values}`);
});

test("the brackets inside of a PV name belong to the name", () => {
    assert.deepEqual(parsePvExpression("[wf.VAL[2:5]] + [a]").pvNames, ["wf.VAL[2:5]", "a"]);
    for (const text of ["[a", "a]", "a] + [b", "[a[0]"]) assert.deepEqual(parsePvExpression(text), { pvNames: [], parts: [] }, text);
});
