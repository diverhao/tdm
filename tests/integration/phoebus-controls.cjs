// Phoebus displays that are converted, opened in a hidden window and operated with the real mouse and keyboard. Each
// control must write what the same widget writes in Phoebus. That comes from the representation classes of Phoebus
// (org.csstudio.display.builder.representation.javafx.widgets), from FormatOptionHandler.parse() and WritePVActionHandler.
const assert = require("node:assert/strict");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { HiddenDisplay, runWithElectron } = require("../support/hidden-display.cjs");
const { built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { FileReader } = built("mainProcess/file/FileReader");

const xml = properties => Object.entries(properties).map(([name, value]) => `<${name}>${value}</${name}>`).join("");
const items = (...names) => `<items_from_pv>false</items_from_pv><items>${names.map(name => `<item>${name}</item>`).join("")}</items>`;
const writePv = (name, value, description = name) => `<action type="write_pv">${xml({ description, pv_name: name, value })}</action>`;

runWithElectron("phoebus controls", async () => {
    const folder = mkdtempSync(join(tmpdir(), "tdm-phoebus-"));
    // one PV of each type, its value is set for each case
    const d = await HiddenDisplay.open({
        "ca://D": { type: "DOUBLE", units: "mA", precision: 2, limits: [0, 10], controlLimits: [0, 10] },
        "ca://L": { type: "LONG" },
        "ca://E2": { type: "ENUM", labels: ["Shut", "Open"] },
        "ca://E3": { type: "ENUM", labels: ["Low", "Mid", "High"] },
        "ca://S": { type: "STRING" },
        "ca://W": { type: "DOUBLE", count: 3 },
        "ca://C": { type: "CHAR", count: 40 },
    }, { width: 700, height: 500 });

    /** Show one Phoebus widget at 100, 100 with the present PVs. */
    const open = async (type, properties, content = "", macros = []) => {
        const file = join(folder, "a.bob");
        writeFileSync(file, `<display version="2.0.0"><widget type="${type}" version="2.0.0">${xml({ x: 100, y: 100, ...properties })}${content}</widget></display>`);
        const { tdl } = await FileReader.readTdlFile(file);
        await d.load(tdl, { fileName: file, macros });
        d.ioc.writes.length = 0;
        return Object.values(tdl)[1];
    };
    const clickText = async text => {
        const places = await d.run(text => [...document.querySelectorAll("body *")].filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim() === text))
            .map(element => { const { left, top, width, height } = element.getBoundingClientRect(); return [left + width / 2, top + height / 2]; }), text);
        assert.notEqual(places.length, 0, `${text} is shown`);
        await d.click(...places.at(-1));
    };
    // the list of a menu would be a window of its own on the screen
    const choose = async text => {
        await d.until(`the menu entry ${text}`, () => d.run(text => [...document.querySelectorAll("option")].some(option => option.text === text), text));
        await d.run(text => {
            const option = [...document.querySelectorAll("option")].find(option => option.text === text), select = option.closest("select");
            Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, option.value);
            select.dispatchEvent(new Event("change", { bubbles: true }));
        }, text);
        await d.settle(1);
    };
    const enter = text => async () => {
        await d.click(110, 110);
        await d.key("a", { modifiers: ["meta"] });
        await d.type(text);
        await d.key("Enter");
    };
    const click = (x = 110, y = 110) => () => d.click(x, y);
    /** @param expected the values that arrive at the PV, one after the other */
    const writes = async (name, [pv, value], [type, properties, content, macros], action, expected) => {
        d.ioc.set(`ca://${pv}`, { value });
        await open(type, { pv_name: pv, ...properties }, content, macros);
        await action();
        await d.settle();
        assert.deepEqual(d.ioc.writes, expected.map(value => [`ca://${pv}`, value]), name);
    };

    // ------------------------- buttons -------------------------

    const size = { width: 120, height: 40 };
    await writes("an action writes a number", ["D", 1], ["action_button", size, `<actions>${writePv("D", "7.5")}</actions>`], click(), [7.5]);
    await writes("an action writes a state", ["E2", 0], ["action_button", size, `<actions>${writePv("E2", "Open")}</actions>`], click(), [1]);
    await writes("an action with macros", ["D", 1], ["action_button", size, `<actions>${writePv("$(P)", "$(V)")}</actions>`, [["P", "D"], ["V", "3"]]], click(), [3]);
    await writes("a menu of actions", ["D", 1], ["action_button", size, `<actions>${writePv("D", 1, "One")}${writePv("D", 2, "$(N)")}</actions>`, [["N", "Two"]]], () => choose("Two"), [2]);
    await writes("a transparent button", ["D", 1], ["action_button", { ...size, transparent: true, text: "" }, `<actions>${writePv("D", 4)}</actions>`], click(), [4]);
    await writes("a disabled button", ["D", 1], ["action_button", { ...size, enabled: false }, `<actions>${writePv("D", 4)}</actions>`], click(), []);

    // the bit is changed, the other bits stay
    for (const [bit, value, expected] of [[undefined, 6, 7], [0, 7, 6], [1, 4, 6], [1, 6, 4], [4, 0, 16], [-1, 0, 1], [-1, 1, 0]]) {
        const properties = bit === undefined ? size : { ...size, bit };
        for (const type of ["bool_button", "checkbox", "slide_button"]) {
            await writes(`${type}, bit ${bit} of ${value}`, ["L", value], [type, properties], click(110, 120), [expected]);
        }
    }
    // without a bit number a button still changes only the lowest bit, the others write the whole value
    for (const [type, expected] of [["bool_button", 3], ["checkbox", 0], ["slide_button", 0]]) {
        await writes(`${type} without a bit`, ["L", 2], [type, { ...size, bit: -1 }], click(110, 120), [expected]);
        // the decimals do not count, this is off
        await writes(`${type} of a fraction`, ["D", 0.25], [type, { ...size, bit: -1 }], click(110, 120), [1]);
    }
    await writes("a toggle button of an enum", ["E2", 1], ["bool_button", { ...size, labels_from_pv: true }], () => clickText("Open"), [0]);
    await writes("a push button", ["L", 4], ["bool_button", { ...size, mode: 1, bit: 1 }], click(), [6, 4]);
    await writes("an inverted push button", ["L", 6], ["bool_button", { ...size, mode: 2, bit: 1 }], click(), [4, 6]);
    for (const type of ["bool_button", "checkbox", "slide_button"]) {
        await writes(`a disabled ${type}`, ["L", 0], [type, { ...size, enabled: false }], click(110, 120), []);
        for (const [enabled, count] of [[true, 1], [false, 0]]) {
            await open(type, { pv_name: "loc://R(0)", ...size, enabled });
            await d.click(110, 120);
            await d.settle();
            assert.equal(d.requests.filter(({ event }) => event === "local-channel-put").length, count, `${type} of a local PV, enabled: ${enabled}`);
        }
    }

    // Phoebus does not find a button that is not visible, or in such a group
    const hidden = '<visible>false</visible>', put = value => `<actions>${writePv("D", value)}</actions>`;
    const button = (value, content = "") => `<widget type="action_button" version="3.0.0">${xml({ x: 100, y: 100, ...size })}${put(value)}${content}</widget>`;
    const above = [
        ["button", button(9, hidden)], ["group", `<widget type="group" version="3.0.0">${xml({ x: 0, y: 0, width: 400, height: 300, style: 3 })}${hidden}${button(9)}</widget>`],
        ["Boolean button", `<widget type="bool_button" version="2.0.0">${xml({ x: 100, y: 100, ...size, pv_name: "L" })}${hidden}</widget>`],
    ];
    for (const [name, widget] of above) {
        for (const [below, expected] of [[button(3), [["ca://D", 3]]], ["", []]]) {
            const file = join(folder, "hidden.bob");
            writeFileSync(file, `<display version="2.0.0">${below}${widget}</display>`);
            await d.load((await FileReader.readTdlFile(file)).tdl, { fileName: file });
            d.ioc.writes.length = 0;
            await d.click(110, 110);
            await d.settle();
            assert.deepEqual(d.ioc.writes, expected, `a hidden ${name} above ${below ? "a button" : "nothing"}`);
        }
    }

    // ------------------------- choices -------------------------

    const wide = { width: 300, height: 40 };
    for (const type of ["choice", "radio"]) {
        await writes(`${type} of an enum`, ["E3", 0], [type, wide], () => clickText("High"), [2]);
        await writes(`${type} of a number`, ["L", 0], [type, wide, items("A", "B", "C")], () => clickText("C"), [2]);
        await writes(`${type}, disabled`, ["E3", 0], [type, { ...wide, enabled: false }], () => clickText("High"), []);
    }
    // the names are only labels, an item writes its place in the list
    await writes("a choice with names like other states", ["E3", 1], ["choice", wide, items("High", "Low")], () => clickText("High"), [0]);
    assert.ok(!(await d.text()).includes("Mid"), "only the items of the file are shown");
    await writes("a choice with names that the PV does not have", ["E3", 0], ["choice", wide, items("ZERO", "ONE")], () => clickText("ONE"), [1]);
    // as in a widget of a TDL file: a record can have states without a name, only the server knows them
    await writes("a choice with more items than named states", ["E3", 1], ["choice", wide, items("A", "B", "C", "D")], () => clickText("D"), [3]);
    await writes("a combo box with names like other states", ["E3", 1], ["combo", wide, items("High", "Low")], () => choose("High"), [0]);
    const options = () => d.run(() => [...document.querySelectorAll("option")].map(({ text, selected }) => selected ? `(${text})` : text));
    await d.until("the new state", async () => (await options()).join() === ",(High),Low");
    d.ioc.set("ca://E3", { value: 2 });
    await d.until("a state that is not in the list", async () => (await options()).join() === "(High),High,Low");
    await writes("a combo box of an enum", ["E3", 0], ["combo", wide], () => choose("Mid"), [1]);
    await writes("a combo box with numbers", ["D", 5], ["combo", wide, items("2.5", "5")], () => choose("2.5"), [2.5]);
    await writes("a disabled combo box", ["E3", 0], ["combo", { ...wide, enabled: false }], () => choose("Mid"), []);

    // a local PV with a text: the widgets become a menu that writes the text and shows the present one
    const buttonText = () => d.run(() => [...document.querySelectorAll("body *")].filter(({ tagName }) => tagName !== "OPTION")
        .flatMap(element => [...element.childNodes]).filter(node => node.nodeType === Node.TEXT_NODE && /^(Ring|All)$/.test(node.textContent)).map(node => node.textContent));
    for (const type of ["combo", "choice", "radio"]) {
        await open(type, { pv_name: 'loc://name&lt;VString&gt;("All")', ...wide }, items("Linac", "Ring", "All"));
        assert.deepEqual(await buttonText(), ["All"], type);
        await choose("Ring");
        await d.until(`the new text of the ${type}`, async () => (await buttonText()).join() === "Ring");
        assert.deepEqual(d.requests.filter(({ event }) => event === "local-channel-put").map(({ data }) => data.value), ["Ring"], type);
        await open(type, { pv_name: 'loc://name&lt;VString&gt;("All")', ...wide, enabled: false }, items("Linac", "Ring", "All"));
        assert.deepEqual([await buttonText(), await d.find("select")], [["All"], []], `disabled ${type}`);
    }

    // ------------------------- numbers and texts -------------------------

    const box = { width: 120, height: 30 };
    await writes("a number", ["D", 1], ["textentry", box], enter("12.5"), [12.5]);
    await writes("a number with its unit", ["D", 1], ["textentry", { ...box, format: 1, precision: 3 }], enter("2.25 mA"), [2.25]);
    await writes("a hexadecimal number", ["L", 1], ["textentry", { ...box, format: 4 }], enter("0x1F"), [31]);
    await writes("a binary number", ["L", 1], ["textentry", { ...box, format: 10 }], enter("0b1010"), [10]);
    await writes("a binary number of a spinner", ["L", 1], ["spinner", { ...box, format: 10 }], enter("101"), [5]);
    await writes("the arrow up of a binary spinner", ["L", 5], ["spinner", { ...box, format: 10 }], click(210, 107), [6]);
    await writes("a wrong binary number", ["L", 1], ["textentry", { ...box, format: 10 }], enter("12"), []);
    await d.until("the reason", async () => (await d.text()).includes('"12" is not a binary number'));
    await clickText("OK");
    await writes("a state", ["E2", 0], ["textentry", box], enter("Open"), [1]);
    await writes("a text", ["S", "old"], ["textentry", box], enter("a new text"), ["a new text"]);
    await writes("a waveform", ["W", [1, 2, 3]], ["textentry", box], enter("4, 5.5, 6"), [[4, 5.5, 6]]);
    await writes("a long text", ["C", [65, 0]], ["textentry", { ...box, format: 6 }], enter("Hi"), [[72, 105, 0]]);
    await writes("a disabled text entry", ["D", 1], ["textentry", { ...box, enabled: false }], enter("5"), []);
    await writes("a typed number of a spinner", ["D", 1], ["spinner", box], enter("3.5"), [3.5]);
    await writes("the arrow up of a spinner", ["D", 1], ["spinner", { ...box, increment: 0.5 }], click(210, 107), [1.5]);
    await writes("the arrow down of a spinner", ["D", 1], ["spinner", { ...box, increment: 0.5 }], click(210, 123), [0.5]);
    await writes("a disabled spinner", ["D", 1], ["spinner", { ...box, enabled: false }], click(210, 107), []);

    // ------------------------- sliders -------------------------

    const slider = { width: 300, height: 40, increment: 2 };
    await writes("a slider to the right", ["D", 5], ["scaledslider", slider], click(380, 107), [7]);
    await writes("a slider to the left", ["D", 5], ["scaledslider", slider], click(110, 107), [3]);
    await writes("a slider stops at the limit of its PV", ["D", 9], ["scaledslider", slider], click(395, 107), [10]);
    await writes("a slider with own limits", ["D", 9], ["scaledslider", { ...slider, limits_from_pv: false, minimum: 0, maximum: 100 }], click(395, 107), [11]);
    await writes("a slider without a useful step", ["D", 5], ["scaledslider", { ...slider, increment: 0 }], click(380, 107), [6]);
    // the minimum of a vertical slider is at the bottom, of a vertical scroll bar at the top
    const vertical = { width: 40, height: 300, increment: 2, horizontal: false };
    await writes("the top of a vertical slider", ["D", 5], ["scaledslider", vertical], click(107, 110), [7]);
    await writes("the top of a vertical scroll bar", ["D", 5], ["scrollbar", vertical], click(120, 110), [3]);
    await writes("the right of a scroll bar", ["D", 5], ["scrollbar", { width: 300, height: 20, increment: 0.5 }], click(390, 110), [5.5]);
    await writes("a scroll bar without a useful step", ["D", 5], ["scrollbar", { width: 300, height: 20, increment: 0 }], click(390, 110), []);
    // limits that are no range are 0 and 100, the larger value is always on the right
    await writes("a slider with reversed limits", ["D", 5], ["scaledslider", { ...slider, limits_from_pv: false, minimum: 100, maximum: 0 }], click(380, 107), [7]);
    await writes("a disabled slider", ["D", 5], ["scaledslider", { ...slider, enabled: false }], click(380, 107), []);

    // ------------------------- what is drawn -------------------------

    const near = (...rgb) => (...color) => color.every((part, i) => Math.abs(part - rgb[i]) < 60);
    const [red, green, blue, yellow] = [near(255, 0, 0), near(0, 255, 0), near(0, 0, 255), near(255, 255, 0)];
    const color = (name, ...rgb) => `<${name}><color red="${rgb[0]}" green="${rgb[1]}" blue="${rgb[2]}"/></${name}>`;
    /** The first and the last column and row with a color, from the corner of the widget */
    const extent = async (area, matches) => {
        const found = (await d.picture()).find({ x: 90, y: 90, width: area.width + 20, height: area.height + 20 }, matches);
        const [xs, ys] = [found.map(([x]) => x - 100), found.map(([, y]) => y - 100)];
        return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), count: found.length };
    };
    const show = async (value, type, properties, content) => {
        d.ioc.set("ca://D", { value });
        await open(type, { pv_name: "D", ...properties }, content);
    };

    // a transparent button lies over a picture, it must not cover anything of it
    const file = join(folder, "b.bob");
    const over = xml({ x: 100, y: 100, width: 100, height: 40 });
    writeFileSync(file, `<display version="2.0.0"><widget type="rectangle" version="2.0.0">${over}${xml({ line_width: 0 })}${color("background_color", 0, 0, 255)}</widget>
        <widget type="action_button" version="3.0.0">${over}<text></text><transparent>true</transparent><actions>${writePv("D", 1)}</actions></widget></display>`);
    await d.load((await FileReader.readTdlFile(file)).tdl, { fileName: file });
    const picture = await d.picture();
    assert.equal(picture.find({ x: 101, y: 101, width: 98, height: 38 }, (...color) => !blue(...color)).length, 0);

    // a long text of a button is broken into two lines, both in the middle
    await show(1, "action_button", { width: 100, height: 40, text: "Open the first valve" }, color("foreground_color", 0, 0, 255) + color("background_color", 255, 255, 255));
    const lowerHalf = (await d.picture()).find({ x: 100, y: 122, width: 100, height: 16 }, blue).map(([x]) => x - 100);
    const [start, end] = [Math.min(...lowerHalf), Math.max(...lowerHalf)];
    assert.ok(end - start < 80 && Math.abs((start + end) / 2 - 50) < 3, `the second line is from ${start} to ${end}`);

    // of a text that is too long the start is shown, and the light beside it
    await show(1, "action_button", { width: 100, height: 20, text: "MMM" + ".".repeat(60) }, color("foreground_color", 0, 0, 255) + color("background_color", 255, 255, 255));
    const letters = await extent({ width: 100, height: 20 }, blue);
    assert.ok(letters.left < 5 && letters.count > 200, JSON.stringify(letters));
    await show(1, "bool_button", { width: 100, height: 20, on_label: "A very long text for one line" }, color("on_color", 255, 0, 0));
    const light = await extent({ width: 100, height: 20 }, red);
    assert.ok(light.left < 5 && light.right < 15, JSON.stringify(light));

    // the text of a Boolean button can be read on the colors for off and on
    const brightness = ([r, g, b]) => (r + g + b) / 3;
    for (const [value, bit, isBrighter] of [[0, 0, true], [1, 0, false], [5, -1, false], [4, 2, false], [3, 2, true]]) {
        d.ioc.set("ca://L", { value });
        await open("bool_button", { pv_name: "L", ...size, bit, show_led: false, off_label: "HHH", on_label: "HHH" }, color("off_color", 0, 60, 0) + color("on_color", 200, 255, 200));
        const button = await d.picture();
        const contrast = brightness(button.color(110, 120)) + (isBrighter ? 100 : -100);
        const isText = (...rgb) => (isBrighter ? brightness(rgb) > contrast : brightness(rgb) < contrast);
        const text = button.find({ x: 130, y: 108, width: 60, height: 24 }, isText).length;
        assert.ok(text > 50, `the text of ${value} with the bit ${bit}: ${text}`);
    }

    // the chosen button differs from the others, also if both colors are the same
    d.ioc.set("ca://E2", { value: 1 });
    await open("choice", { pv_name: "E2", width: 200, height: 40 }, color("background_color", 0, 200, 200) + color("selected_color", 0, 200, 200));
    const choices = await d.picture();
    assert.ok(brightness(choices.color(110, 120)) - brightness(choices.color(210, 120)) > 10, `${choices.color(110, 120)} and ${choices.color(210, 120)}`);

    // the empty part of a progress bar has the background color
    const bar = { width: 200, height: 40 };
    await show(5, "progressbar", bar, color("fill_color", 255, 0, 0) + color("background_color", 255, 255, 0));
    const [full, empty] = [await extent(bar, red), await extent(bar, yellow)];
    assert.ok(Math.abs(full.left) < 3 && Math.abs(full.right - 100) < 3 && Math.abs(empty.left - 100) < 3 && Math.abs(empty.right - 200) < 3, JSON.stringify([full, empty]));

    // the scale of a tank is on its left side
    const tank = { width: 100, height: 200 };
    await show(5, "tank", tank, color("fill_color", 255, 0, 0) + color("empty_color", 255, 255, 0) + color("foreground_color", 0, 0, 255));
    const [water, scale] = [await extent(tank, red), await extent(tank, blue)];
    assert.ok(scale.count > 0 && scale.right <= water.left && Math.abs(water.right - 100) < 2 && Math.abs(water.top - 100) < 2, JSON.stringify([water, scale]));

    // the dial of a meter is an arc of 140 degrees above the pointer, in the color of the text
    const meter = { width: 240, height: 120, show_value: false };
    await show(5, "meter", meter, color("foreground_color", 0, 0, 255) + color("needle_color", 255, 0, 0));
    const [dial, pointer] = [await extent(meter, blue), await extent(meter, red)];
    assert.ok(dial.top < 5 && dial.left < 5 && dial.right > 235 && dial.bottom < 0.85 * 120, JSON.stringify(dial));
    // the pointer stands upright, from the dial to the bottom
    assert.ok(Math.abs((pointer.left + pointer.right) / 2 - 120) < 2 && pointer.top < 25 && pointer.bottom > 100, JSON.stringify(pointer));

    // the label of a rule is shown instead of the label in the file
    const rule = '<label>Pump</label><rules><rule name="r" prop_id="label" out_exp="false"><exp bool_exp="pv0==1"><value>Valve</value></exp><pv_name>L</pv_name></rule></rules>';
    for (const type of ["checkbox", "slide_button"]) {
        for (const [value, label] of [[0, "Pump"], [1, "Valve"]]) {
            d.ioc.set("ca://L", { value });
            await open(type, { pv_name: "L", ...size }, rule);
            assert.equal((await d.text()).trim(), label, `${type} with ${value}`);
        }
    }

    // a button without a bit number is on for every value but 0
    for (const [value, expected] of [[0, red], [1, green], [5, green]]) {
        await show(value, "bool_button", { ...size, bit: -1, show_led: false, off_label: "", on_label: "" }, color("off_color", 255, 0, 0) + color("on_color", 0, 255, 0));
        assert.ok((await extent(size, expected)).count > 1000, `the color for ${value}`);
    }

    assert.deepEqual(d.problems, []);
    d.close();
    removeFolder(folder);
});
