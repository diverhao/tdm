// Browser behavior of the Calculator's input, keypad and clipboard.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

runWithElectron("Calculator", async () => {
    const display = await HiddenDisplay.open();
    await display.load([
        widget("Calculator", "Calculator_1"),
        widget("Calculator", "Calculator_2", { place: [520, 0, 500, 500] }),
    ], { canvas: { width: 1100, height: 600 } });
    const points = await display.run(() => {
        const center = element => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return [x + width / 2, y + height / 2];
        };
        const [first, second] = document.querySelectorAll("form input");
        const keypad = first.form.parentElement.parentElement.nextElementSibling;
        const keys = { first: center(first), second: center(second) };
        for (const row of keypad.children) {
            for (const key of row.children) keys[key.innerText.trim().split("\n").at(-1)] = center(key);
        }
        return keys;
    });
    const press = async (...labels) => {
        for (const label of labels) await display.click(...points[label]);
    };
    const values = async () => (await display.find("form input")).map(input => input.value);

    // The keypad works without taking focus. The end must follow the new digits even then.
    await press(..."1+".repeat(16), "1", "+", "9");
    assert.ok(await display.run(() => {
        const input = document.querySelector("form input");
        return input !== document.activeElement && input.scrollLeft > 0 && input.scrollLeft + input.clientWidth >= input.scrollWidth - 1;
    }));
    await press("=");
    assert.deepEqual(await values(), ["26", ""]);

    // Delay only the reply of the page's test clipboard. Moving the selection or leaving the field cancels the paste.
    await display.run(() => {
        navigator.clipboard.readText = () => new Promise(resolve => { window.answerPaste = resolve; });
    });
    for (const move of ["selection", "focus"]) {
        await press("AC", "first");
        await display.type("1234");
        await display.key("ArrowLeft", { modifiers: ["shift"], times: 2 });
        await press("PASTE");
        if (move === "selection") {
            await display.key("ArrowLeft");
            await display.key("ArrowLeft", { modifiers: ["shift"], times: 2 });
        } else {
            await press("second");
        }
        await display.run(() => {
            window.answerPaste("9");
            delete window.answerPaste;
        });
        await display.settle();
        assert.deepEqual(await values(), ["1234", ""], move);
    }

    await press("AC", "first");
    await display.type("1+2");
    await display.edit();
    await display.key("7");
    await display.key("Enter");
    await display.operate();
    assert.deepEqual(await values(), ["1+2", ""]);
    await display.key("Enter");
    assert.deepEqual(await values(), ["3", ""]);
    display.close();
});
