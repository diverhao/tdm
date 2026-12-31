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

    // An untouched box shows new values while the PV cannot be written, and takes keys after another click. This needs real
    // keys, display.type() would give the focus back to the box.
    for (const isFocusedFirst of [true, false]) {
        display.ioc.set("ca://CURRENT", { value: 23, access: 3 });
        await display.settle();
        if (isFocusedFirst) await display.click(...current);
        display.ioc.setAccess("ca://CURRENT", 1);
        await display.settle();
        if (!isFocusedFirst) await display.click(...current);
        display.ioc.set("ca://CURRENT", { value: 99 });
        await display.settle();
        assert.equal((await texts())[0], "99.00 mA");
        display.ioc.setAccess("ca://CURRENT", 3);
        await display.settle();
        await display.key("5");
        await display.key("Enter");
        assert.deepEqual([await typed(), (await texts())[0], writes()], [undefined, "99.00 mA", []]);
        await display.click(...current);
        await display.key("5");
        await display.key("Enter");
        assert.deepEqual(writes(), [["ca://CURRENT", 5]]);
    }
}

/** The PV comes or goes while a number is typed. The number is written with all its keys or not at all. */
async function testNumberInPieces() {
    const settle = () => display.settle(4);
    const away = async () => { display.ioc.disconnect("ca://CURRENT"); await settle(); };
    const back = async () => { display.ioc.reconnect("ca://CURRENT", { value: 5 }); await settle(); };
    for (const [type, place] of [["TextEntry", [20, 20, 160, 30]], ["Spinner", [20, 20, 160, 30]], ["Probe", [20, 20, 500, 400]]]) {
        display.ioc.set("ca://CURRENT", { value: 5, access: 3 });
        await display.load([widget(type, `${type}_1`, { place, pvs: ["ca://CURRENT"] })]);
        await settle();
        const { x, y, height } = (await display.find("input[name=value]"))[0];
        for (const [events, expected] of [
            [{ 0: away, 1: back }, []], [{ 0: away, 3: back }, []], [{ 2: away, 3: back }, [1234]], [{ 1: away, 4: back }, [1234]],
        ]) {
            writes();
            await display.click(400, 600);
            await display.click(x + 5, y + height / 2);
            for (const [index, key] of [..."1234"].entries()) {
                await events[index]?.();
                await display.key(key);
            }
            await events[4]?.();
            await display.key("Enter");
            await settle();
            assert.deepEqual([writes().map(([, value]) => value), await message()], [expected, undefined], `${type}, ${Object.keys(events)}`);
            assert.equal(await typed(), undefined);
            display.ioc.set("ca://CURRENT", { value: 5 });
        }
    }
}

/** An untouched box loses the focus when the PV goes away. The next click selects the new value, and one more sets the cursor. */
async function testReturnOfPv() {
    for (const [type, place, fields] of [
        ["TextEntry", [20, 20, 160, 30]], ["Spinner", [20, 20, 160, 30]], ["Probe", [20, 20, 500, 400]], ["PvTable", [20, 20, 800, 200], { channelValues: [], channelSelects: [], fieldNames: [] }],
    ]) {
        display.ioc.set("ca://CURRENT", { value: 5 });
        await display.load([widget(type, `${type}_1`, { place, pvs: ["ca://CURRENT"], text: { showUnit: false }, ...fields })]);
        await display.settle(6);
        writes();
        const { x, y, height } = (await display.find("input:not([type=checkbox])")).at(type === "PvTable" ? -1 : type === "Probe" ? 1 : 0);
        const click = () => display.click(x + 100, y + height / 2);
        await click();
        display.ioc.disconnect("ca://CURRENT");
        await display.settle(4);
        assert.equal(await typed(), undefined, type);
        display.ioc.reconnect("ca://CURRENT", { value: 67.89 });
        await display.settle(6);
        for (const key of ["1", "2", "Enter"]) await display.key(key);
        assert.deepEqual([await typed(), writes()], [undefined, []], `${type}: keys without a click`);
        await click();
        // a table does not select the text
        assert.deepEqual(await typed(), type === "PvTable" ? ["67.89", "", 5] : ["67.89", "67.89", 0], type);
        await click();
        display.ioc.set("ca://CURRENT", { value: 99.99 });
        await display.settle();
        assert.deepEqual(await typed(), ["67.89", "", 5], `${type}: the next value does not take the cursor away`);
        await display.key("4");
        await display.key("Enter");
        await display.settle();
        assert.deepEqual([writes(), await typed()], [[["ca://CURRENT", 67.894]], undefined], type);
    }
}

async function testClipping() {
    await showEntries(["NAME"], { place: [20, 20, 40, 20] });
    const overflow = await display.run(() => {
        const input = document.querySelector("input[name=value]");
        return [input.scrollWidth > input.clientWidth, getComputedStyle(input).textOverflow];
    });
    assert.deepEqual(overflow, [true, "clip"], "a narrow Text Entry clips the text without an ellipsis");
    await display.click(35, 30);
    assert.equal((await typed())[1], "alpha beta gamma", "the full value is still selectable");
    await display.key("Escape");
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

    const [binary] = await showEntries(["STATUS"], { text: { format: "binary", scale: 8 } });
    assert.deepEqual(await texts(), ["0b00011010"]);
    for (const [text, value, shown] of [["0b101", 5, "0b00000101"], ["11010", 26, "0b00011010"]]) {
        await display.click(...binary);
        await display.type(text);
        await display.key("Enter");
        await display.settle();
        assert.deepEqual([writes(), await texts()], [[["ca://STATUS", value]], [shown]]);
    }
    await display.click(...binary);
    await display.key("Enter");
    assert.deepEqual(writes(), [["ca://STATUS", 26]], "the present value without an edit");

    // the key that sends the text does not close the message at once
    for (const [text, format, problem, shown] of [
        ["1G", "hexadecimal", /"1G" is not a hexadecimal number/, "0x1a"], ["12", "binary", /"12" is not a binary number/, "0b11010"], ["3e-", "default", /"3e-" is not a number/, "26"],
    ]) {
        const [entry] = await showEntries(["STATUS"], { text: { format } });
        await display.click(...entry);
        await display.type(text);
        await display.key("Enter");
        await display.settle();
        assert.match(await message(), problem);
        assert.match(await message(), /Failed to change .*STATUS/);
        await display.key("Escape");
        assert.deepEqual([await message(), (await texts())[0], writes()], [undefined, shown, []]);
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

/** The box does not keep its selection: the next click at the same spot selects the whole text again, and the first key replaces it. */
async function testNextClick() {
    for (const [type, place] of [["TextEntry", [20, 20, 160, 30]], ["Spinner", [20, 20, 160, 30]], ["Probe", [20, 20, 500, 400]]]) {
        await display.load([widget(type, `${type}_1`, { place, pvs: ["ca://STATUS"] })]);
        const { x, y, height } = (await display.find("input[name=value]"))[0];
        // on the first digit and behind the last one
        for (const offset of [2, 60]) {
            for (const leave of ["Enter", "Escape"]) {
                display.ioc.set("ca://STATUS", { value: 26 });
                await display.settle();
                await display.click(x + offset, y + height / 2);
                assert.deepEqual(await typed(), ["26", "26", 0]);
                await display.key(leave);
                await display.settle();
                assert.equal(await typed(), undefined);
                writes();
                await display.click(x + offset, y + height / 2);
                assert.deepEqual(await typed(), ["26", "26", 0], `${type}, ${offset} pixels, after ${leave}`);
                await display.key("5");
                await display.key("Enter");
                await display.settle();
                assert.deepEqual(writes(), [["ca://STATUS", 5]], `${type}, ${offset} pixels, after ${leave}`);
            }
        }
    }
    const { x, y, height } = (await display.find("input[name=channelName]"))[0];
    for (let i = 0; i < 2; i++) {
        await display.click(x + 200, y + height / 2);
        assert.deepEqual(await typed(), ["ca://STATUS", "ca://STATUS", 0], "the name in the title of the Probe");
        await display.click(800, 650);
        assert.equal(await typed(), undefined);
    }
}

/**
 * Another window gets the focus while a box has it. The first click after that selects the whole text, also if it brings the
 * window back, before or after the window has the focus. The next one sets the cursor.
 */
async function testReturnToWindow() {
    const leave = async () => {
        await display.devtools("Emulation.setFocusEmulationEnabled", { enabled: false });
        display.window.blurWebView();
        await display.until("the loss of the focus", () => display.run(() => !document.hasFocus()));
    };
    const comeBack = async () => {
        display.window.focusOnWebView();
        await display.until("the focus", () => display.run(() => document.hasFocus()));
    };
    for (const [type, place] of [["TextEntry", [20, 20, 160, 30]], ["Spinner", [20, 20, 160, 30]], ["Probe", [20, 20, 500, 400]]]) {
        display.ioc.set("ca://STATUS", { value: 26 });
        await display.load([widget(type, `${type}_1`, { place, pvs: ["ca://STATUS"] })]);
        await display.settle();
        const { x, y, height } = (await display.find("input[name=value]"))[0];
        const position = [x + 60, y + height / 2];
        const { press, release } = display;
        for (const [name, steps, expected] of [
            ["no click", [comeBack], ["26", "26", 0]],
            ["the focus before the click", [comeBack, press, release], ["26", "26", 0]],
            ["the focus during the click", [press, comeBack, release], ["26", "26", 0]],
            ["the focus after the click", [press, release, comeBack], ["26", "26", 0]],
            ["two clicks", [comeBack, press, release, press, release], ["26", "", 2]],
            ["a double click", [comeBack, (...place) => display.doubleClick(...place)], ["26", "26", 0]],
            ["a click in a typed text", [comeBack, () => display.key("1"), () => display.key("2"), press, release], ["12", "", 2]],
        ]) {
            await display.click(...position);
            await leave();
            for (const step of steps) await step(...position);
            await display.settle();
            assert.deepEqual(await typed(), expected, `${type}, ${name}`);
            writes();
            await display.key("5");
            await display.key("Enter");
            await display.settle();
            assert.deepEqual(writes(), [["ca://STATUS", expected[1] === "26" ? 5 : Number(expected[0] + "5")]], `${type}, ${name}`);
            display.ioc.set("ca://STATUS", { value: 26 });
            await display.settle();
        }
        // the box loses its place when the PV goes away
        await display.click(...position);
        await leave();
        display.ioc.disconnect("ca://STATUS");
        await display.settle();
        display.ioc.reconnect("ca://STATUS", { value: 26 });
        await display.settle(6);
        await comeBack();
        await display.click(...position);
        assert.deepEqual(await typed(), ["26", "26", 0], `${type}, the PV was away`);
        await display.key("Escape");
    }
    await display.devtools("Emulation.setFocusEmulationEnabled", { enabled: true });
}

/** The question before a write shows the whole text: where its lines end, and which spaces it has. */
async function testQuestion() {
    const [entry] = await showEntries(["MESSAGE"], { text: { format: "string", confirmOnWrite: true } });
    /** The question on the page, and whether its last character is inside of the box */
    const readQuestion = () => display.run(() => {
        const box = document.getElementById("element-prompt").firstElementChild, walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        while (!walker.nextNode().data.startsWith("You are about to"));
        const { currentNode: node } = walker, range = document.createRange();
        range.setStart(node, node.data.length - 1);
        range.setEnd(node, node.data.length);
        const last = range.getBoundingClientRect(), frame = box.getBoundingClientRect();
        return [node.parentElement.innerText, last.width > 0 && last.left >= frame.left && last.right <= frame.right];
    });
    for (const text of ["Ramp  A", "Ramp A", "W".repeat(150) + "8"]) {
        await display.click(...entry);
        await display.type(text);
        await display.key("Enter");
        assert.deepEqual(await readQuestion(), [`You are about to change MESSAGE to ${text}`, true]);
        const [yes] = (await display.find("#element-prompt *")).filter(({ text }) => text === "Yes");
        await display.click(yes.x + yes.width / 2, yes.y + yes.height / 2);
        await display.settle();
        assert.deepEqual(writes(), [["ca://MESSAGE", [...Buffer.from(text), 0]]]);
    }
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
        "ca://STATUS": { type: "LONG", value: 255 }, "ca://STATE": { type: "ENUM", labels: ["Closed", "Open"], value: 0 }, "ca://MESSAGE": { type: "CHAR", count: 200, value: Array(200).fill(0) },
    }, { width: 900, height: 700 });
    try {
        for (const test of [testTyping, testNumberInPieces, testReturnOfPv, testClipping, testSelection, testKindsOfValues, testNextClick, testReturnToWindow, testQuestion, testClicksOnShownValues, testEditing, testDrawingPolyline]) await test();
        assert.deepEqual(display.problems, []);
    } finally {
        display.close();
    }
});
