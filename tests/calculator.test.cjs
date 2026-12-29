const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { editing, openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { evaluateExpression } = require("../dist/rendererProcess/widgets/Calculator/evaluateExpression");

const closeTo = (actual, expected, name) => assert.ok(Math.abs(actual - expected) < 1e-9, `${name}: ${actual}`);

test("the signs on the keys are calculated", () => {
    const { PI, E } = Math;
    const cases = {
        "6\u00F72\u00D73\u22121": 8,
        "2\u03C0": 2 * PI, "\u03C0e": PI * E, "e\u03C0": PI * E, "\u03C0\u03C0": PI * PI, "\u03C02": 2 * PI,
        "2\u03C0^2": 2 * PI * PI, "6\u00F72\u03C0": 6 / 2 * PI, "sin(\u03C0\u00F72)": 1,
        "arcsin(1)": PI / 2, "arccos(1)": 0, "arctan(1)": PI / 4,
        "log\u2091(e)": 1, "log\u2081\u2080(100)": 2, "log\u2082(8)": 3, "sqrt(4)": 2, "3!": 6,
    };
    for (const [expression, expected] of Object.entries(cases)) closeTo(evaluateExpression(expression), expected, expression);
});

test("only a real number is a result", () => {
    for (const expression of ["", "1+", "sqrt(\u22124)", "[1,2]", "1>0", "3 cm", "0÷0", "1÷0", "logₑ(0)"]) {
        assert.throws(() => evaluateExpression(expression), undefined, expression);
    }
});

test("the keys work on the selected text and place the cursor behind the change", async (t) => {
    const { get, setMode } = openDisplay([widgetTdl("Calculator", "Calculator_1")]);
    const calculator = get("Calculator_1");
    assert.equal(calculator.getSidebar(), undefined);

    const input = { value: "", selectionStart: 0, selectionEnd: 0, blur() { document.activeElement = null; } };
    input.setSelectionRange = (start, end) => Object.assign(input, { selectionStart: start, selectionEnd: end });
    const clipboard = { text: "" };
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { readText: async () => clipboard.text } } });
    t.after(() => {
        document.activeElement = null;
        Object.defineProperty(globalThis, "navigator", originalNavigator);
    });

    const context = {
        inputElementRef: { current: input },
        setHistoryLine() {},
        setInputLine(value) {
            input.value = value;
            // what the component does after it was drawn
            if (calculator.futureCursorPosition !== -1) {
                input.setSelectionRange(calculator.futureCursorPosition, calculator.futureCursorPosition);
                calculator.futureCursorPosition = -1;
            }
        },
    };
    const press = label => calculator.keyRows.flat().find(key => key.label === label).onClick(context);
    const select = (value, start, end) => {
        input.value = value;
        document.activeElement = input;
        input.setSelectionRange(start, end);
    };
    const state = () => [input.value, input.selectionStart, input.selectionEnd];

    select("1234", 1, 3);
    press("7");
    assert.deepEqual(state(), ["174", 2, 2]);
    press("CE");
    assert.deepEqual(state(), ["14", 1, 1]);
    select("1234", 1, 3);
    press("CE");
    assert.deepEqual(state(), ["14", 1, 1]);
    select("14", 0, 0);
    press("CE");
    assert.deepEqual(state(), ["14", 0, 0]);

    // without the focus the text is added at the end
    input.blur();
    press("5");
    assert.deepEqual(state(), ["145", 3, 3]);

    select("145", 0, 3);
    clipboard.text = "3.5\r\n";
    await press("PASTE");
    assert.deepEqual(state(), ["3.5", 3, 3]);
    press("+");
    press("1");
    press("=");
    assert.equal(input.value, "4.5");
    press("BACK");
    assert.equal(input.value, "3.5+1");
    select("1+", 2, 2);
    press("=");
    assert.equal(input.value, "Error");

    // no cursor position is left over for the next character
    press("AC");
    press("AC");
    assert.equal(input.value, "");
    assert.equal(calculator.futureCursorPosition, -1);

    setMode(editing);
    press("7");
    assert.equal(input.value, "");
    assert.notEqual(calculator.getSidebar(), undefined);
});

/** The keys of a Calculator with an input box that has the focus. `readText` is the clipboard. */
function openKeys(t, readText) {
    const calculator = openDisplay([widgetTdl("Calculator", "Calculator_1")]).get("Calculator_1");
    const input = { value: "", selectionStart: 0, selectionEnd: 0, blur() {}, setSelectionRange() {} };
    const type = value => Object.assign(input, { value, selectionStart: value.length, selectionEnd: value.length });
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { readText } } });
    document.activeElement = input;
    t.after(() => {
        document.activeElement = null;
        Object.defineProperty(globalThis, "navigator", originalNavigator);
    });
    const context = { inputElementRef: { current: input }, setHistoryLine() {}, setInputLine: type };
    const press = label => calculator.keyRows.flat().find(key => key.label === label).onClick(context);
    return { input, type, press };
}

test("the key e is the exponent between two numbers and Euler's number elsewhere, as if it was typed", t => {
    const { input, type, press } = openKeys(t);
    ["2", "e", "="].forEach(press);
    closeTo(Number(input.value), 2 * Math.E, "2 times e");
    for (const [keys, expected] of [[["2", "e", "\u2212", "7"], 2e-7], [["1", "e", "3"], 1000], [["6", "e", "2", "3"], 6e23]]) {
        ["AC", ...keys, "="].forEach(press);
        assert.equal(Number(input.value), expected, keys.join(""));
    }
    for (const [expression, expected] of [["2e+pi", 2 * Math.E + Math.PI], ["2e-(3)", 2 * Math.E - 3], ["3e+e", 4 * Math.E], ["2e", 2 * Math.E], ["2exp(1)", 2 * Math.E], ["0x1e", 30], ["1.5e2", 150], ["e^2", Math.E ** 2]]) {
        type(expression);
        press("=");
        closeTo(Number(input.value), expected, expression);
    }
    for (const expression of ["2e-3", "2e+3", "2E3"]) {
        type(expression);
        press("=");
        assert.equal(Number(input.value), Number(expression));
    }
});

test("FWD goes back to the result or to the text that was not finished", t => {
    const { input, type, press } = openKeys(t);
    const lineAfter = (...labels) => { labels.forEach(press); return input.value; };
    type("1+2");
    assert.equal(lineAfter("=", "BACK"), "1+2");
    assert.equal(lineAfter("FWD"), "3");
    type("4+4");
    assert.equal(lineAfter("="), "8");
    type("5+");
    assert.deepEqual([lineAfter("BACK"), lineAfter("BACK"), lineAfter("BACK")], ["4+4", "1+2", "1+2"]);
    assert.deepEqual([lineAfter("FWD"), lineAfter("FWD"), lineAfter("FWD")], ["4+4", "5+", "5+"]);
    assert.equal(lineAfter("BACK", "AC", "FWD"), "", "a cleared line stays empty");
    assert.equal(lineAfter("BACK", "AC", "9", "BACK"), "4+4", "AC restarts history at the latest line");
    assert.equal(lineAfter("FWD"), "9", "the new draft survives");
});

test("a late answer of the clipboard does not change what was typed since then", async t => {
    const answers = [];
    const { input, type, press } = openKeys(t, () => new Promise(resolve => answers.push(resolve)));
    type("1+");
    const late = press("PASTE");
    type("45");
    answers[0]("7");
    await late;
    assert.equal(input.value, "45");
    const next = press("PASTE");
    answers[1]("7");
    await next;
    assert.equal(input.value, "457");
});

test("a refused clipboard is not an unhandled error", async (t) => {
    const { get } = openDisplay([widgetTdl("Calculator", "Calculator_1")]);
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
    t.after(() => Object.defineProperty(globalThis, "navigator", originalNavigator));
    const keys = get("Calculator_1").keyRows.flat();
    const context = { inputElementRef: { current: { value: "1" } }, setInputLine() {}, setHistoryLine() {} };
    await keys.find(key => key.label === "PASTE").onClick(context);
    await keys.find(key => key.label === "COPY").onClick(context);
});

test("only the Calculator page of web mode has a fixed size", () => {
    const { root, get } = openDisplay([widgetTdl("Calculator", "Calculator_1")]);
    const size = (mode, isUtilityWindow) => {
        Object.assign(root.getDisplayWindowClient(), { getMainProcessMode: () => mode, getIsUtilityWindow: () => isUtilityWindow });
        const [, width, height] = renderToStaticMarkup(createElement(get("Calculator_1")._ElementCalculator)).match(/width:(\w+%?);height:(\w+%?)/);
        return [width, height];
    };
    assert.deepEqual(size("web", true), ["500px", "550px"]);
    assert.deepEqual(size("web", false), ["100%", "100%"]);
    assert.deepEqual(size("desktop", true), ["100%", "100%"]);
});
