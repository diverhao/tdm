// Run with Electron, see tests/support/hidden-display.cjs. A display with 2500 widgets: all of them follow their PVs
// in operating mode, they can be edited, and the structure of the page is one that the browser can update fast.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

const types = ["Label", "TextUpdate", "TextEntry", "Rectangle", "LED", "TextUpdate", "ByteMonitor", "ComboBox", "CheckBox", "Spinner"];
const count = 2500, columns = 50, width = 26, height = 16;
const labels = ["Off", "On", "Trip"];

const place = index => [(index % columns) * width, Math.floor(index / columns) * height, width - 1, height - 1];
const names = Array.from({ length: count }, (_, index) => {
    const type = types[index % types.length];
    return type === "Label" || type === "Rectangle" ? undefined : `ca://${type}${index}`;
});
const pvs = Object.fromEntries(names.filter(name => name !== undefined).map((name, index) =>
    [name, name.startsWith("ca://ComboBox") ? { type: "ENUM", labels, value: index % 3 } : { value: index, precision: 0 }]));
const widgets = names.map((name, index) => widget(types[index % types.length], `Widget_${index}`, {
    place: place(index), pvs: name === undefined ? [] : [name], style: { fontSize: 8 },
}));
const isText = name => /TextUpdate|TextEntry|Spinner/.test(name);

/** What the page shows of the PVs with a text, in the order of the widgets */
const readPage = () => [...document.querySelectorAll("#root div")].filter(element => element.style.position === "absolute" && element.style.width === "25px")
    .map(element => ({
        left: parseFloat(element.style.left), top: parseFloat(element.style.top),
        text: element.querySelector("input[type=text]")?.value ?? element.querySelector("select")?.selectedOptions[0].textContent ?? element.innerText.trim(),
    }));

runWithElectron("Big display", async () => {
    const display = await HiddenDisplay.open(pvs, { width: 1310, height: 820 });
    const canvas = { width: 1310, height: 820 };
    const check = async () => {
        await display.settle();
        const shown = new Map((await display.run(readPage)).map(({ left, top, text }) => [`${left},${top}`, text]));
        for (const [index, name] of names.entries()) {
            if (name === undefined || !(isText(name) || name.startsWith("ca://ComboBox"))) continue;
            const { value } = values.get(name);
            const [left, top] = place(index);
            assert.equal(shown.get(`${left},${top}`), name.startsWith("ca://ComboBox") ? labels[value] : `${value}`, name);
        }
    };
    const values = new Map(Object.entries(pvs).map(([name, { value }]) => [name, { value }]));
    const change = (name, value) => {
        values.set(name, { value });
        display.ioc.set(name, { value });
    };

    await display.load(widgets, { canvas });
    await check();

    // all PVs change, then a few of them
    for (const name of values.keys()) change(name, (values.get(name).value + 1) % 3);
    await check();
    for (const name of [...values.keys()].filter((_, index) => index % 97 === 0)) change(name, 2);
    await check();

    // the browser places all children of an element again when the content of one changes
    const checkElements = async () => {
        const largest = await display.run(() => Math.max(...[...document.querySelectorAll("#root *")].map(element => element.childElementCount)));
        assert.ok(largest <= 100, `an element has ${largest} children`);
    };
    await checkElements();
    // it needs seconds to create the input boxes of a large display if each one is in a form of its own
    assert.equal(await display.run(() => document.querySelectorAll("#root form").length), 0);

    await display.edit();
    await display.drag([[10 + 7 * width, 8 + 3 * height], [30 + 7 * width, 18 + 3 * height]]);
    const { style } = (await display.tdl())[`Widget_${3 * columns + 7}`];
    assert.deepEqual([style.left, style.top], [7 * width + 20, 3 * height + 10]);
    await display.command("undo");
    assert.equal(Object.keys(await display.tdl()).length, count + 1);
    // 500 widgets are sent to the back
    await display.drag([[1305, 20 * height - 1], [700, 25 * height], [0, 30 * height]]);
    await display.command("bring-widgets-to", "back");
    const order = Object.keys(await display.tdl()).slice(1).map(key => Number(key.split("_")[1]));
    assert.deepEqual(order.slice(0, 501), [...Array.from({ length: 500 }, (_, index) => 20 * columns + index), 0]);
    await display.command("select-all-widgets");
    await display.click(1305, 815);
    await display.operate();
    await check();
    await checkElements();
    assert.deepEqual(display.problems, []);
    display.close();
});
