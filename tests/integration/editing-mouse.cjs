// Run with Electron: the real mouse in editing mode. Widgets are selected, moved, resized and drawn where the mouse is
// and where they are seen, every action is one undo step, and nothing is ever written to a PV.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron, definitions } = require("../support/hidden-display.cjs");

const canvas = { width: 900, height: 800 };
const isRed = (r, g, b) => r > 200 && g < 80 && b < 80;
const box = ({ style: { left, top, width, height } }) => [left, top, width, height];
const near = (actual, expected, message, tolerance = 1.5) =>
    assert.ok(actual.every((value, i) => Math.abs(value - expected[i]) <= tolerance), `${message}: ${actual}, not ${expected}`);

runWithElectron("editing-mouse", async () => {
    const pvs = { "ca://NUM": { value: 42 }, "ca://STATE": { type: "ENUM", value: 1, labels: ["Off", "On"] } };
    const d = await HiddenDisplay.open(pvs, { width: 1100, height: 800 });
    let steps = 0;
    d.page.on("console-message", ({ message }) => { if (message.includes("Register action")) steps++; });

    const edit = async (widgets, fields = {}) => {
        const tdl = { Canvas: { ...structuredClone(definitions.defaultCanvasTdl), showGrid: false, ...fields } };
        for (const definition of widgets) tdl[definition.widgetKey] = definition;
        await d.load(tdl, { mode: "editing", canvas });
        steps = 0;
    };
    const places = async () => Object.fromEntries(Object.entries(await d.tdl()).filter(([key]) => key !== "Canvas").map(([key, tdl]) => [key, box(tdl)]));
    /** The outlines of the selected widgets on the page. Only these widgets have resizers. */
    const outlines = () => d.run(() => [...document.querySelectorAll("div")]
        .filter(({ style }) => style.cursor.endsWith("-resize") && style.left !== "" && style.bottom !== "" && style.width === "10px")
        .map(({ parentElement }) => parentElement.getBoundingClientRect()).map(({ x, y, width, height }) => [x + scrollX, y + scrollY, width, height]));
    const heading = async () => (await d.find("h3"))[0].text;
    const point = async (selector, text) => {
        const element = (await d.find(selector)).findLast(found => found.text.trim() === text);
        assert.ok(element, `"${text}" is not on the page`);
        return [element.x + element.width / 2, element.y + element.height / 2];
    };
    const wasOneStep = async (before, message) => {
        assert.equal(steps, 1, message);
        // the names of these groups are new each time that a display is shown
        const contents = async () => JSON.stringify(await d.tdl()).replace(/(group_widget|repeater)_group_[-\w]+/g, "");
        const after = await contents();
        await d.command("undo");
        assert.deepEqual(await places(), before, "undo, " + message);
        await d.command("redo");
        assert.equal(await contents(), after, "redo, " + message);
    };

    // ---- all widgets of TDM in one display ----
    const types = [...new Set(Object.entries(definitions).filter(([name]) => /^default\w+Tdl$/.test(name)).map(([, { type }]) => type))]
        .filter(type => !["Canvas", "ErrorBox", "Terminal", "ProfilesViewer", "TdlViewer", "FileConverter"].includes(type));
    const isState = type => ["BooleanButton", "CheckBox", "ChoiceButton", "ComboBox", "RadioButton", "SlideButton"].includes(type);
    const writesPv = type => isState(type) || ["TextEntry", "ScaledSlider", "Spinner", "ThumbWheel"].includes(type);
    const all = types.map((type, i) => widget(type, type + "_1", {
        place: [10 + i % 6 * 145, 10 + Math.floor(i / 6) * 95, 130, 80], pvs: type === "XYPlot" ? [] : [isState(type) ? "STATE" : "NUM"],
        ...(type === "Polyline" ? { pointsX: [0, 130], pointsY: [0, 80] } : {}),
    }));
    await edit(all);
    const before = await places();
    await d.command("select-all-widgets");
    assert.equal(await heading(), `${types.length} Widgets Selected`);
    await d.key("Delete");
    assert.deepEqual(await places(), {});
    await wasOneStep(before, "delete all");
    await d.command("undo");
    await d.operate();
    await d.edit();
    assert.deepEqual(await places(), before);
    assert.deepEqual(d.problems.splice(0).filter(message => /Uncaught|removeChild/.test(message)), []);

    // ---- a click selects one widget, a drag moves it ----
    // these fill a window of their own, there is no menu entry that puts them into a display
    const tools = ["CaSnooper", "Casw", "LogViewer", "TextEditor"];
    for (const definition of all.filter(({ type }) => !tools.includes(type))) {
        const place = [100, 100, 160, 120];
        await edit([{ ...definition, style: { ...definition.style, left: 100, top: 100, width: 160, height: 120 }, ...(definition.type === "Polyline" ? { pointsX: [0, 160], pointsY: [0, 120] } : {}) }]);
        await d.click(180, 180);
        near((await outlines())[0], place, "the outline of " + definition.type, 2.5);
        assert.equal(steps, 0);
        if (writesPv(definition.type)) {
            for (const deltaY of [-100, 100]) await d.wheel(180, 180, deltaY);
            for (const key of ["Enter", "PageUp", "5"]) await d.key(key);
        }
        const start = await places();
        await d.drag([[180, 180], [213, 197]], { steps: 3 });
        assert.deepEqual((await places())[definition.widgetKey], [133, 117, 160, 120], definition.type);
        assert.equal(steps, 1, "move " + definition.type);
        if (["Label", "Polyline", "Group", "Repeater", "EmbeddedDisplay"].includes(definition.type)) await wasOneStep(start, "move " + definition.type);
    }

    // ---- the middle button does not end what the left one does, and Esc ends a selection rectangle for good ----
    await edit([widget("Label", "Label_1", { place: [70, 100, 60, 30] })]);
    const left = { button: "left", buttons: 1 };
    const pressMiddle = async (x, y) => {
        await d.press(x, y, { button: "middle", buttons: 5 });
        await d.release(x, y, { button: "middle", buttons: 1 });
    };
    await d.press(80, 110);
    await d.move(95, 110, left);
    await pressMiddle(95, 110);
    await d.move(140, 110, left);
    await d.release(140, 110);
    assert.deepEqual([await places(), steps], [{ Label_1: [130, 100, 60, 30] }, 1]);
    await d.press(20, 20);
    await d.move(300, 100, left);
    await pressMiddle(300, 100);
    await d.move(300, 200, left);
    await d.settle(1);
    assert.equal((await outlines()).length, 1);
    await d.key("Escape");
    await d.release(300, 200);
    await d.key("Delete");
    assert.deepEqual(await places(), { Label_1: [130, 100, 60, 30] });

    // ---- it is drawn where it is saved, also if the mouse is released before the page has finished its last drawing ----
    await edit([], { xGridSize: 20, yGridSize: 20 });
    await d.command("create-widget", "rectangle");
    await d.move(123, 110);
    await d.press(123, 110);
    await d.move(200, 200, { button: "left", buttons: 1 });
    await d.settle(1);
    await d.run(() => {
        const observer = new MutationObserver(() => {
            observer.disconnect();
            window.dispatchEvent(new MouseEvent("mouseup", { clientX: 233, clientY: 173 }));
        });
        observer.observe(document.body, { attributes: true, childList: true, subtree: true });
    });
    await d.move(233, 173, { button: "left", buttons: 1 });
    await d.release(233, 173);
    await d.settle(1);
    assert.deepEqual(Object.values(await places()), [[120, 120, 120, 60]]);
    near((await outlines())[0], [120, 120, 120, 60], "the new widget is drawn");

    // ---- the corner of a rotated widget is at the mouse ----
    for (const angle of [90, 215]) {
        const cos = Math.cos(angle * Math.PI / 180), sin = Math.sin(angle * Math.PI / 180);
        const corner = (width, height) => [400 + width / 2 * cos - height / 2 * sin, 300 + width / 2 * sin + height / 2 * cos];
        const red = "rgba(255,0,0,1)";
        await edit([widget("Rectangle", "Rectangle_1", { place: [300, 270, 200, 60], style: { transform: `rotate(${angle}deg)` }, text: { fillColor: red, lineColor: red } })]);
        await d.click(400, 300);
        const target = corner(280, 140);
        await d.drag([corner(200, 60), target]);
        const seen = (await d.picture()).find({ x: 0, y: 0, width: 880, height: 790 }, isRed);
        const distance = ([x, y], [toX, toY]) => Math.hypot(x - toX, y - toY);
        for (const [name, place] of [["pulled corner", target], ["opposite corner", corner(-200, -60)]]) {
            const nearest = Math.min(...seen.map(pixel => distance(pixel, place)));
            assert.ok(nearest < 2.5, `the ${name} at ${angle} degrees is ${nearest} pixels away from ${place}`);
        }
        const farthest = Math.max(...seen.map(pixel => distance(pixel, target)));
        assert.ok(Math.abs(farthest - distance(target, corner(-200, -60))) < 3, `the widget ends ${farthest} pixels away from the mouse`);
        assert.equal(steps, 1);
    }

    // ---- the grid shows where widgets snap, also in a scrolled display ----
    const far = widget("Rectangle", "Rectangle_9", { place: [2000, 2600, 50, 50] });
    await edit([widget("Rectangle", "Rectangle_1", { place: [203, 304, 100, 60] }), far], { showGrid: true, gridColor: "rgba(255,0,0,1)", xGridSize: 20, yGridSize: 20 });
    for (const scroll of [[0, 0], [33, 47], [10, 0]]) {
        await d.run(scroll => window.scrollTo(...scroll), scroll);
        await d.settle();
        const picture = await d.picture();
        // the first line beside a place without lines in the other direction
        const lines = (area, axis) => [...new Set(picture.find(area, isRed).map(pixel => (Math.floor(pixel[axis]) + scroll[axis]) % 20))];
        const freeRow = 8 + (20 - scroll[1] % 20) % 20, freeColumn = 8 + (20 - scroll[0] % 20) % 20;
        assert.deepEqual(lines({ x: 0, y: freeRow, width: 100, height: 0.5 }, 0), [0], "vertical lines, scrolled by " + scroll);
        assert.deepEqual(lines({ x: freeColumn, y: 0, width: 0.5, height: 100 }, 1), [0], "horizontal lines, scrolled by " + scroll);
    }

    // ---- dialogs open in the visible part of a scrolled display, and the keys do not reach the widgets behind them ----
    await edit([widget("Symbol", "Symbol_1", { place: [300, 2000, 100, 100] }), far]);
    await d.run(() => window.scrollTo(0, 1700));
    await d.settle();
    await d.doubleClick(350, 350);
    const input = await d.run(() => [document.activeElement.tagName, document.activeElement.getBoundingClientRect().y, scrollY]);
    assert.ok(input[0] === "INPUT" && input[1] > 0 && input[1] < 700 && input[2] === 1700, `the input box is at ${input}`);
    await d.click(...await point("h2", "Set value for channel name"));
    await d.key("Backspace");
    assert.ok("Symbol_1" in await places(), "a widget behind the input box is deleted");
    await d.key("Escape");
    // the first picture button of the sidebar opens the gallery
    const icon = (await d.find("img")).find(({ x, y }) => x > 890 && y > 100 && y < 750);
    await d.click(icon.x + 5, icon.y + 5);
    const [gallery] = await d.find("#element-symbol-gallery");
    assert.deepEqual([gallery.x, gallery.y], [0, 0]);
    await d.key("Delete");
    assert.ok("Symbol_1" in await places(), "a widget behind the gallery is deleted");
    await d.key("Escape");

    // ---- the keyboard works on the widget that was clicked, also after a field of the sidebar was used ----
    await edit([widget("Rectangle", "Rectangle_1", { place: [100, 100, 100, 60] })]);
    await d.click(150, 130);
    const field = (await d.find("input"))[0];
    await d.click(field.x + 5, field.y + 5);
    await d.run(() => document.activeElement.select());
    await d.type("120");
    await d.key("Enter");
    await d.click(150, 130);
    await d.key("ArrowRight");
    assert.deepEqual(await places(), { Rectangle_1: [121, 100, 100, 60] });
    await d.key("Delete");
    assert.deepEqual(await places(), {});

    // ---- Group with tabs ----
    const tab = (name, ...widgetKeys) => ({ name, backgroundColor: "rgba(255,255,255,1)", widgetKeys });
    const tabs = () => [
        widget("Group", "Group_1", { place: [100, 100, 300, 200], items: [tab("One", "TextUpdate_1"), tab("Two", "Label_1")] }),
        widget("TextUpdate", "TextUpdate_1", { place: [120, 130, 100, 30] }), widget("Label", "Label_1", { place: [130, 200, 80, 30] }),
    ];
    await edit(tabs());
    const start = await places();
    await d.click(150, 140);
    assert.equal(await heading(), "Text Update");
    await d.click(...await point("div", "Two"));
    // the selected widget is not visible anymore
    for (const key of ["ArrowRight", "Delete"]) await d.key(key);
    assert.deepEqual([await places(), steps], [start, 0]);
    // the Group takes the widgets of both tabs along
    await d.drag([[300, 285], [330, 300]]);
    assert.deepEqual(await places(), { Group_1: [130, 115, 300, 200], TextUpdate_1: [150, 145, 100, 30], Label_1: [160, 215, 80, 30] });
    // the rubber band selects it with its widgets, and the sidebar for all of them replaces the one of the first widget
    await edit(tabs());
    await d.drag([[90, 90], [420, 320]]);
    assert.deepEqual((await d.find("h3")).map(({ text }) => text), ["3 Widgets Selected"]);
    // a Group inside keeps the widgets of its closed tab, and a group of the user stays together
    await edit([
        widget("Group", "Group_1", { place: [100, 100, 500, 400], items: [tab("One", "Group_2", "Label_1", "Label_2", "Label_3"), tab("Two")] }),
        widget("Group", "Group_2", { place: [150, 150, 200, 200], items: [tab("Inner", "Label_1"), tab("Other", "Label_2")] }),
        widget("Label", "Label_1", { place: [170, 180, 60, 30] }), widget("Label", "Label_2", { place: [170, 250, 60, 30] }),
        widget("Label", "Label_3", { place: [450, 200, 60, 30], groupNames: ["group-1"] }), widget("Label", "Label_4", { place: [700, 200, 60, 30], groupNames: ["group-1"] }),
    ]);
    await d.click(320, 330);
    await d.click(...await point("div", "One"));
    await d.key("ArrowRight");
    const moved = await places();
    assert.deepEqual(["Group_2", "Label_1", "Label_2"].map(key => moved[key][0]), [151, 171, 171]);
    await d.click(730, 210);
    await d.click(...await point("div", "Two"));
    await d.key("ArrowRight");
    const together = await places();
    assert.deepEqual(["Label_3", "Label_4"].map(key => together[key][0]), [451, 701]);
    // a frame that was made smaller keeps the widget of a closed tab, whatever is clicked
    await edit([tabs()[0], tabs()[1], widget("Label", "Label_1", { place: [300, 200, 80, 30] })]);
    await d.click(200, 285);
    await d.drag([[400, 200], [280, 200]]);
    const members = async () => (await d.tdl()).Group_1.items.map(({ widgetKeys }) => widgetKeys);
    const stepsBefore = steps;
    for (const name of ["Two", "One"]) {
        await d.click(...await point("div", name));
        await d.click(200, 285);
        assert.deepEqual(await members(), [["TextUpdate_1"], ["Label_1"]], name);
    }
    assert.equal(steps, stepsBefore);
    // a copy is dragged away without the widgets of the original
    await edit(tabs());
    await d.click(300, 285);
    await d.key("d", { modifiers: ["meta"] });
    await d.until("the copy", async () => Object.keys(await places()).length === 6);
    await d.drag([[300, 285], [500, 485]]);
    const copied = await places();
    assert.deepEqual(Object.keys(start).map(key => copied[key]), Object.values(start));
    assert.ok(Object.values(copied).some(place => `${place}` === "330,340,100,30"), "the widget of the copy");
    // a new widget can start on the name of a tab
    await edit(tabs());
    const name = await point("div", "Two");
    await d.command("create-widget", "rectangle");
    await d.drag([name, [name[0] + 100, name[1] + 60]]);
    assert.equal(Object.keys(await places()).length, 4);
    assert.equal(steps, 1);

    // ---- the display is saved while the mouse resizes a widget ----
    const saves = () => d.requests.filter(({ event }) => event === "save-tdl-file");
    const title = () => d.requests.findLast(({ event }) => event === "set-window-title").data.newTitle;
    await d.load([widget("Rectangle", "Rectangle_1", { place: [40, 40, 130, 34] })], { mode: "editing", canvas, fileName: "/displays/a.tdl" });
    await d.click(100, 57);
    await d.move(170, 57);
    await d.press(170, 57);
    await d.move(201, 57, { button: "left", buttons: 1 });
    const numSaves = saves().length;
    await d.key("s", { modifiers: ["meta"] });
    await d.settle();
    assert.equal(saves().length, numSaves, "the mouse has not finished");
    await d.release(201, 57);
    await d.until("the file", () => saves().length === numSaves + 1);
    const { tdl: saved, saveId } = saves().at(-1).data;
    d.agent.sendFromMainProcess("tdl-file-saved", { newTdlFileName: "/displays/a.tdl", saveId });
    await d.settle();
    const { width } = saved.Rectangle_1.style;
    assert.ok(width > 150, `the last width: ${width}`);
    assert.deepEqual(await places(), { Rectangle_1: box(saved.Rectangle_1) });
    assert.doesNotMatch(title(), /Modified/);
    await d.command("undo");
    assert.equal((await places()).Rectangle_1[2], 130);
    assert.match(title(), /Modified/, "the file has the other width");

    // ---- the list of the widgets can be scrolled to its end ----
    await edit(Array.from({ length: 60 }, (_, i) => widget("Rectangle", "Rectangle_" + i, { place: [20 + i % 10 * 60, 20 + Math.floor(i / 10) * 50, 50, 40] })));
    await d.click(...await point("h3", "Widgets"));
    await d.until("the end of the list", async () => {
        await d.wheel(1000, 500, 500);
        await d.settle(1);
        const last = (await d.find("div")).findLast(({ text }) => text === "Rectangle_59");
        return last.y + last.height <= 801;
    });
    await d.click(...await point("div", "Rectangle_59"));
    near((await outlines())[0], [560, 270, 50, 40], "the widget of the last entry");

    assert.deepEqual(d.ioc.writes, []);
    d.close();
});
