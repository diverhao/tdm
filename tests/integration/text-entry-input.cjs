// The mouse and the keyboard on the widgets that show values: typing in a Text Entry while its PV changes, clicks on
// widgets that only show something, and drawing, moving and resizing them while the display is edited.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

let display;

const writes = () => display.ioc.writes.splice(0);
/** The text of the input box with the focus, and what is selected in it. Undefined without a focus. */
const typed = () => display.run(() => {
    const element = document.activeElement;
    return element.tagName === "INPUT" ? [element.value, element.value.slice(element.selectionStart, element.selectionEnd), element.selectionStart] : undefined;
});
const texts = async () => (await display.find("input")).map(({ value }) => value);
/** The text of the message box, undefined without one. */
const message = () => display.run(() => document.getElementById("element-prompt")?.innerText);

/** Text Entries below each other. Returns a position in each of them. */
async function showEntries(pvs, fields = {}) {
    await display.load(pvs.map((pv, i) => widget("TextEntry", `TextEntry_${i}`, { place: [20, 20 + 40 * i, 160, 30], pvs: [pv], ...fields })));
    writes();
    return pvs.map((_, i) => [100, 35 + 40 * i]);
}

async function testTyping() {
    const [current, text, readOnly] = await showEntries(["CURRENT", "NAME", "READBACK"]);
    display.ioc.set("ca://CURRENT", { value: 20 });
    await display.settle();
    await display.click(...current);
    assert.deepEqual(await typed(), ["20.00 mA", "20.00 mA", 0], "a click selects the whole text");
    await display.type("35");
    display.ioc.set("ca://CURRENT", { value: 21, severity: 2 });
    await display.settle();
    assert.deepEqual(await typed(), ["35", "", 2], "a new value does not disturb the user");
    await display.key("ArrowLeft");
    await display.type("4");
    display.ioc.set("ca://CURRENT", { value: 22, severity: 0 });
    await display.settle();
    assert.deepEqual(await typed(), ["345", "", 2], "the cursor stays in the middle of the text");
    await display.key("Escape");
    assert.deepEqual([await typed(), (await texts())[0], writes()], [undefined, "22.00 mA", []], "Escape gives up");

    await display.click(...current);
    await display.type("44.5");
    await display.key("Enter");
    await display.settle();
    assert.deepEqual([await typed(), (await texts())[0], writes()], [undefined, "44.50 mA", [["ca://CURRENT", 44.5]]], "Enter writes");
    await display.key("Enter");
    assert.deepEqual(writes(), [], "only once");

    // a click on another place, on another entry, and the Tab key leave the entry without writing
    for (const leave of [() => display.click(400, 300), () => display.click(...text), () => display.key("Tab")]) {
        await display.click(...current);
        await display.type("55");
        await leave();
        await display.settle();
        assert.deepEqual([(await texts())[0], writes()], ["44.50 mA", []]);
    }
    assert.deepEqual(await typed(), ["alpha beta gamma", "alpha beta gamma", 0], "Tab selects the text of the next entry");
    await display.key("Escape");

    // the PV goes away and comes back while the user types
    await display.click(...current);
    await display.type("66");
    display.ioc.disconnect("ca://CURRENT");
    await display.settle();
    await display.key("Enter");
    await display.settle();
    assert.deepEqual([(await texts())[0], writes()], ["<CURRENT>", []]);
    assert.match(await message(), /Failed to change .*CURRENT: the PV is not connected/);
    await display.key("Escape");
    assert.equal(await message(), undefined);
    display.ioc.reconnect("ca://CURRENT", { value: 23 });
    await display.until("the value", async () => { await display.settle(); return (await texts())[0] === "23.00 mA"; });

    await display.click(...readOnly);
    assert.equal(await display.cursor(...readOnly), "not-allowed");
    await display.type("9");
    assert.equal((await typed())[0], "7.00", "without the permission to write nothing can be typed");
    await display.key("Enter");
    assert.deepEqual(writes(), []);
    await display.move(...current);
    assert.equal(await display.cursor(...current), "text");
}

async function testSelection() {
    const [[, y]] = await showEntries(["NAME"]);
    const [box] = await display.find("input");
    // the first click takes the focus and selects everything
    await display.click(box.x + 150, y);
    await display.click(box.x + 150, y);
    assert.deepEqual(await typed(), ["alpha beta gamma", "", 16], "the second click sets the cursor");
    await display.press(box.x + 5, y, { count: 1 });
    await display.release(box.x + 5, y, { count: 1 });
    await display.press(box.x + 5, y, { count: 2 });
    await display.release(box.x + 5, y, { count: 2 });
    assert.equal((await typed())[1].trim(), "alpha", "a double click selects a word");
    await display.click(box.x + 150, y);
    await display.drag([[box.x + 150, y], [box.x + 1, y]]);
    assert.deepEqual((await typed())[1], "alpha beta gamma", "a drag selects from the end to the start");
    await display.type("new");
    await display.key("Enter");
    assert.deepEqual(writes(), [["ca://NAME", "new"]]);
    display.ioc.set("ca://NAME", { value: "alpha beta gamma" });
}

async function testKindsOfValues() {
    const [hexadecimal] = await showEntries(["STATUS"], { text: { format: "hexadecimal" } });
    assert.deepEqual(await texts(), ["0xff"]);
    await display.click(...hexadecimal);
    await display.type("0x10");
    await display.key("Enter");
    assert.deepEqual(writes(), [["ca://STATUS", 16]]);
    await display.click(...hexadecimal);
    await display.type("1A");
    await display.key("Enter");
    assert.deepEqual(writes(), [["ca://STATUS", 26]], "also without 0x");
    await display.settle();

    // the key that sends the text does not close the message at once
    for (const [text, format, problem] of [["1G", "hexadecimal", /"1G" is not a hexadecimal number/], ["3e-", "default", /"3e-" is not a number/]]) {
        const [entry] = await showEntries(["STATUS"], { text: { format } });
        await display.click(...entry);
        await display.type(text);
        await display.key("Enter");
        await display.settle();
        assert.match(await message(), problem);
        assert.match(await message(), /Failed to change .*STATUS/);
        await display.key("Escape");
        assert.deepEqual([await message(), (await texts())[0], writes()], [undefined, format === "default" ? "26" : "0x1a", []]);
    }

    const [characters] = await showEntries(["MESSAGE"], { text: { format: "string" } });
    await display.click(...characters);
    await display.type("hi");
    await display.key("Enter");
    assert.deepEqual(writes(), [["ca://MESSAGE", [104, 105, 0]]]);

    const [state] = await showEntries(["STATE"]);
    await display.click(...state);
    await display.type("Open");
    await display.key("Enter");
    assert.deepEqual(writes(), [["ca://STATE", 1]]);
}

const shownOnly = ["TextUpdate", "Label", "LED", "LEDMultiState", "ByteMonitor", "Symbol", "TextSymbol", "Rectangle", "Arc", "Polyline", "Media"];
const fieldsOf = { Polyline: { pointsX: [0, 100], pointsY: [30, 30], text: { lineWidth: 40 } } };

/** A widget that only shows something does not block the control behind it. */
async function testClicksOnShownValues() {
    for (const type of shownOnly) {
        display.ioc.set("ca://STATE", { value: 0 });
        await display.load([
            widget("BooleanButton", "BooleanButton_1", { place: [50, 50, 100, 60], pvs: ["STATE"], text: { mode: "Toggle" } }),
            widget(type, `${type}_1`, { place: [50, 50, 100, 60], pvs: ["CURRENT"], ...fieldsOf[type] }),
        ]);
        writes();
        await display.click(100, 80);
        assert.deepEqual(writes(), [["ca://STATE", 1]], type);
        await display.drag([[60, 60], [140, 100]]);
        assert.equal(await display.run(() => `${getSelection()}`), "", `${type}: no text is selected`);
        writes();
    }
}

const placeOf = async () => {
    const { style: { left, top, width, height }, pointsX, pointsY } = Object.values(await display.tdl()).find(({ type }) => type !== "Canvas");
    return { place: [left, top, width, height], pointsX, pointsY };
};

async function testEditing() {
    const canvas = { width: 600, height: 400 };
    for (const type of ["TextUpdate", "TextEntry", "Arc", "Polyline", "Table"]) {
        const points = type === "Polyline" ? { pointsX: [0, 40, 80], pointsY: [0, 50, 0] } : {};
        await display.load([widget(type, `${type}_1`, { place: [100, 100, 80, 50], pvs: ["CURRENT"], ...points })], { mode: "editing", canvas });
        await display.click(130, 125);
        await display.type("x");
        await display.drag([[130, 125], [160, 145]]);
        assert.deepEqual((await placeOf()).place, [130, 120, 80, 50], `${type} is moved`);
        await display.drag([[210, 170], [230, 180]]);
        assert.deepEqual((await placeOf()).place, [130, 120, 100, 60], `${type}: the lower right corner is moved`);
        await display.drag([[130, 120], [120, 110]]);
        const { place, pointsX, pointsY } = await placeOf();
        assert.deepEqual(place, [120, 110, 110, 70], `${type}: the upper left corner is moved`);
        if (type === "Polyline") assert.deepEqual([pointsX, pointsY], [[0, 55, 110], [0, 70, 0]], "the points follow the size");
        for (let i = 0; i < 3; i++) await display.command("undo");
        assert.deepEqual((await placeOf()).place, [100, 100, 80, 50], `${type}: undo`);
    }
}

async function testDrawingPolyline() {
    // the window gets the size of the display and the sidebar
    await display.load([], { mode: "editing", canvas: { width: 600, height: 600 } });
    await display.command("create-widget", "polyline");
    await display.click(50, 50);
    await display.move(80, 60);
    await display.click(120, 90);
    await display.move(130, 60);
    await display.click(200, 60);
    await display.move(210, 20);
    await display.doubleClick(220, 20);
    const { place, pointsX, pointsY } = await placeOf();
    assert.deepEqual([place, pointsX, pointsY], [[50, 20, 170, 70], [0, 70, 150, 170], [30, 70, 40, 0]]);

    // the table in the sidebar has the same numbers, a new one moves the point
    const inputs = () => display.find("table input");
    assert.deepEqual((await inputs()).map(({ value }) => value), ["0", "30", "70", "70", "150", "40", "170", "0"]);
    let lastY;
    const input = await display.until("the table in the sidebar", async () => {
        const box = (await inputs())[2];
        const isAtRest = box.y === lastY;
        lastY = box.y;
        if (isAtRest && box.y < 400) return box;
        if (isAtRest) await display.wheel(700, 200, 100);
        await display.settle(2);
    });
    await display.doubleClick(input.x + 5, input.y + 5);
    await display.type("-30");
    await display.key("Enter");
    assert.deepEqual(await placeOf(), { place: [20, 20, 200, 70], pointsX: [30, 0, 180, 200], pointsY: [30, 70, 40, 0] });
    await display.command("undo");
    assert.deepEqual((await placeOf()).pointsX, [0, 70, 150, 170]);
}

runWithElectron("Text Entry and shown values", async () => {
    display = await HiddenDisplay.open({
        "ca://CURRENT": { value: 20, units: "mA" }, "ca://NAME": { type: "STRING", value: "alpha beta gamma" }, "ca://READBACK": { value: 7, access: 1 },
        "ca://STATUS": { type: "LONG", value: 255 }, "ca://STATE": { type: "ENUM", labels: ["Closed", "Open"], value: 0 }, "ca://MESSAGE": { type: "CHAR", count: 40, value: Array(40).fill(0) },
    }, { width: 900, height: 700 });
    try {
        for (const test of [testTyping, testSelection, testKindsOfValues, testClicksOnShownValues, testEditing, testDrawingPolyline]) await test();
        assert.deepEqual(display.problems, []);
    } finally {
        display.close();
    }
});
