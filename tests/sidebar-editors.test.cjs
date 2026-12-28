const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, fire, listenerCount, Log } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { openDisplayPage } = require("./support/display-page.cjs");
const { Macros } = require("../dist/common/Macros");
const { ChannelNameHint } = require("../dist/rendererProcess/helperWidgets/ChannelNameHint/ChannelNameHint");
const { ElementButton } = require("../dist/rendererProcess/helperWidgets/SharedElements/MacrosTable");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
const built = name => require(`../dist/rendererProcess/helperWidgets/SidebarComponents/${name}`)[name];

/** A display in editing mode with one widget, whose sidebar is open. */
function edit(type, fields, options) {
    const display = openDisplay([widgetTdl(type, `${type}_1`, fields)], { mode: editing, ...options });
    const widget = display.get(`${type}_1`);
    widget.createSidebar();
    const saved = () => widget.getTdlCopy(false);
    let steps = display.history.getCurrentTdlIndex();
    /** Number of undo steps since the last call. */
    const newSteps = () => {
        const oldSteps = steps;
        steps = display.history.getCurrentTdlIndex();
        return steps - oldSteps;
    };
    return { ...display, widget, sidebar: widget.getSidebar(), saved, newSteps };
}

const states = { itemNames: ["a", "b", "c"], itemValues: [0, 1, 2], itemColors: ["rgba(1,1,1,1)", "rgba(2,2,2,1)", "rgba(3,3,3,1)"] };

test("the enter key in a number field never reloads the window, and only a number is stored", t => {
    const { SidebarNumberInput, SidebarPolylinePointsTable, SidebarSymbolItems, SidebarDiscreteStateItems, SidebarPictureOpacity, SidebarAngle } =
        Object.fromEntries(["SidebarNumberInput", "SidebarPolylinePointsTable", "SidebarSymbolItems", "SidebarDiscreteStateItems",
            "SidebarPictureOpacity", "SidebarAngle"].map(name => [name, built(name)]));
    const isValue = props => props.name === "item-value";
    const cases = {
        width: () => {
            const { widget, sidebar, ...rest } = edit("Label", { style: { width: 120 } });
            const field = new SidebarNumberInput(sidebar, widget.getStyle(), "width", "Width");
            return { ...rest, field: mount(t, field._Element), stored: () => rest.saved().style.width };
        },
        angle: () => {
            const { sidebar, ...rest } = edit("Label", { style: { transform: "rotate(30deg)" } });
            return { ...rest, field: mount(t, new SidebarAngle(sidebar)._Element), stored: () => parseInt(rest.saved().style.transform.slice(7)) };
        },
        opacity: () => {
            const { sidebar, ...rest } = edit("Media", { text: { opacity: 0.5 } });
            return { ...rest, field: mount(t, new SidebarPictureOpacity(sidebar)._Element), stored: () => rest.saved().text.opacity };
        },
        "LED state": () => {
            const { sidebar, ...rest } = edit("LEDMultiState", { ...states, itemValues: [7, 8, 9] });
            const [item] = new SidebarDiscreteStateItems(sidebar).getMembers();
            return { ...rest, field: mount(t, item._Element), matches: isValue, stored: () => rest.saved().itemValues[0] };
        },
        "Symbol state": () => {
            const { sidebar, ...rest } = edit("Symbol", { itemNames: ["a.svg"], itemValues: [7] });
            const [item] = new SidebarSymbolItems(sidebar).getMembers();
            return { ...rest, field: mount(t, item._Element), matches: isValue, stored: () => rest.saved().itemValues[0] };
        },
        coordinate: () => {
            const { sidebar, widget, ...rest } = edit("Polyline", { style: { left: 0, width: 100 }, pointsX: [0, 33.33, 100], pointsY: [0, 50, 100] });
            const props = { dataArray: widget.getPointsRelativeX(), index: 1, direction: "x" };
            return { ...rest, field: mount(t, new SidebarPolylinePointsTable(sidebar)._ElementCoordinate, props), stored: () => rest.saved().pointsX[1] };
        },
    };
    for (const [name, open] of Object.entries(cases)) {
        const { field, matches, stored, newSteps, saved } = open();
        const old = stored(), shown = field.shown(matches);
        assert.ok(field.enter(matches), name);
        assert.equal(newSteps(), 0, `${name}: nothing has changed`);
        for (const text of ["", "abc"]) {
            field.type(text, matches);
            assert.ok(field.enter(matches), `${name} "${text}"`);
            assert.equal(stored(), old, `${name} "${text}"`);
            assert.equal(field.shown(matches), shown, `${name} "${text}"`);
        }
        assert.equal(newSteps(), 0, name);

        field.type("0.25", matches);
        assert.ok(field.enter(matches), name);
        assert.equal(stored(), name === "angle" ? 0 : 0.25, name);
        assert.equal(newSteps(), 1, name);
        assert.doesNotThrow(() => definitions.verifyWidgetTdl(JSON.parse(JSON.stringify(saved()))), name);
        t.mock.restoreAll();
    }
});

test("moving the slider of the angle or the opacity is one undo step", t => {
    const bar = { getBoundingClientRect: () => ({ x: 0, width: 110 }) };
    for (const [type, name, fields, value] of [
        ["Label", "SidebarAngle", { style: { transform: "rotate(0deg)" } }, ({ style }) => style.transform],
        ["Media", "SidebarPictureOpacity", { text: { opacity: 0 } }, ({ text }) => text.opacity],
    ]) {
        const { sidebar, saved, history, newSteps } = edit(type, fields);
        const old = value(saved());
        const slider = mount(t, new (built(name))(sidebar)._Element, {}, [bar]);
        const down = (clientX, button = 0) => slider.find("div", props => props.onMouseDown).onMouseDown({ clientX, button });

        down(5);
        fire("mouseup", { clientX: 5 });
        assert.equal(newSteps(), 0, "a click that changes nothing");
        const oldListeners = listenerCount("mousemove");
        for (const button of [1, 2]) down(30, button);
        assert.deepEqual([value(saved()), listenerCount("mousemove")], [old, oldListeners], "the other buttons");

        down(30);
        fire("mousemove", { clientX: 40 });
        slider.render();
        fire("mousemove", { clientX: 55 });
        assert.equal(newSteps(), 0);
        // the page has not seen the release
        for (const clientX of [80, 90]) fire("mousemove", { clientX, buttons: 0 });
        assert.equal(listenerCount("mousemove"), oldListeners);
        assert.equal(newSteps(), 1);
        assert.equal(value(saved()), name === "SidebarAngle" ? "rotate(180deg)" : 0.5);
        assert.equal(value(history.popTdl()[`${type}_1`]), old);
        t.mock.restoreAll();
    }
});

test("a slider that goes away while it is dragged ends its undo step, but not in the next display", t => {
    const at = clientX => ({ clientX, clientY: 0, button: 0, buttons: 1 });
    const angle = display => display.tdl().Label_1.style.transform;
    const open = transform => {
        const display = openDisplayPage(t, [widgetTdl("Label", "Label_1", { style: { transform } })]);
        display.select("Label_1");
        return display;
    };
    /** Press on the slider, whose bar has no size in this page: this is the end of it. */
    const press = display => display.page.send(display.page.find("180°"), "mousedown", at(50));
    const deselect = display => display.page.act(() => display.manager().deselectAllWidgets(true));

    const oldListeners = listenerCount("mousemove");
    const display = open("rotate(30deg)");
    display.step(() => { press(display); deselect(display); });
    assert.equal(angle(display), "rotate(360deg)");
    display.page.send(document.body, "mousemove", at(20));
    assert.equal(angle(display), "rotate(360deg)");
    display.checkUndo();

    display.select("Label_1");
    const steps = display.numSteps();
    press(display);
    const next = openDisplay([widgetTdl("Label", "Label_1")], { mode: editing });
    next.history.clearHistory();
    // React draws the next display, whose first undo step is not there yet
    display.page.act(() => display.client.getRoot().render(null));
    assert.deepEqual([display.numSteps(), next.history.getCurrentTdlIndex()], [steps, -1]);
    assert.equal(listenerCount("mousemove"), oldListeners);
});

test("a number field takes only a complete number, and no width below zero", t => {
    const { widget, sidebar, saved, newSteps } = edit("Label", { style: { left: 5, width: 120, borderWidth: 2 } });
    for (const [field, value, inputs] of [
        [sidebar.getSidebarX(), () => saved().style.left, [["135x4", 5], ["1e", 5], [" -7.5 ", -7.5], ["1e2", 100]]],
        [sidebar.getSidebarWidth(), () => saved().style.width, [["1e", 120], ["0", 120], ["40", 40]]],
        [sidebar.getSidebarBorderWidth(), () => saved().style.borderWidth, [["-30", 2], ["Infinity", 2], ["0", 0]]],
    ]) {
        const input = mount(t, field._Element);
        for (const [text, expected] of inputs) {
            const old = value();
            input.type(text);
            input.enter();
            assert.deepEqual([value(), input.shown(), newSteps()], [expected, `${expected}`, old === expected ? 0 : 1], text);
        }
        t.mock.restoreAll();
    }
    assert.equal(widget.isSelected(), false);
});

test("choosing a color stores no undo step itself, the color picker does", () => {
    const color = [10, 20, 30, 50], text = "rgba(10,20,30,0.5)";
    const same = stored => assert.equal(stored.replaceAll(" ", ""), text);

    const label = edit("Label");
    new (built("SidebarColor"))(label.sidebar, label.widget.getStyle(), "color", "Color").updateWidget(undefined, color);
    same(label.saved().style.color);
    const led = edit("LEDMultiState", states);
    new (built("SidebarDiscreteStateItems"))(led.sidebar).getMembers()[1].updateWidgetColor(undefined, color);
    same(led.saved().itemColors[1]);
    const monitor = edit("ByteMonitor");
    new (built("SidebarByteMonitorBitValueColors"))(monitor.sidebar).updateWidgetColor(undefined, color, 0);
    same(monitor.saved().itemColors[0]);
    const group = edit("Group", { items: [{ name: "A", backgroundColor: "rgba(1,1,1,1)", widgetKeys: [] }] });
    new (built("SidebarGroupItems"))(group.sidebar).getMembers()[0].updateWidgetBackgroundColor(undefined, color);
    same(group.saved().items[0].backgroundColor);
    assert.deepEqual([label, led, monitor, group].map(({ newSteps }) => newSteps()), [0, 0, 0, 0]);
});

test("a widget keeps the number of items that it needs", () => {
    for (const [type, min] of Object.entries({
        BooleanButton: 2, CheckBox: 2, SlideButton: 2, LED: 2, LEDMultiState: 2, ChoiceButton: 1, RadioButton: 1, ComboBox: 1, TextSymbol: 1,
    })) {
        const { sidebar, widget, newSteps } = edit(type);
        const items = new (built("SidebarDiscreteStateItems"))(sidebar);
        items._forceUpdate = () => { };
        const numItems = widget.getItemNames().length;
        for (let ii = 0; ii < 5; ii++) items.getMembers()[0].updateWidgetRemoveItem(undefined);
        assert.equal(widget.getItemNames().length, min, type);
        assert.equal(items.getMembers().length, min, type);
        assert.equal(newSteps(), numItems - min, type);
    }
});

test("the number of items that a widget needs does not depend on its key", () => {
    for (const [type, key, min] of [["LEDMultiState", "panel_1", 2], ["ChoiceButton", "LEDControl_1", 1], ["Symbol", "panel_1", 1]]) {
        const { root, get } = openDisplay([widgetTdl(type, key, states)], { mode: editing });
        const widget = get(key);
        widget.createSidebar();
        const items = new (built(type === "Symbol" ? "SidebarSymbolItems" : "SidebarDiscreteStateItems"))(widget.getSidebar());
        items._forceUpdate = () => { };
        for (let ii = 0; ii < 6; ii++) items.getMembers()[0].updateWidgetRemoveItem(undefined);
        assert.equal(widget.getItemNames().length, min, type);
        root.dispose();
    }
});

test("a new item has a name and a value of its own", () => {
    for (const type of ["ChoiceButton", "ComboBox", "RadioButton", "Symbol"]) {
        const { sidebar, widget } = edit(type, { itemNames: ["item-0", "item-1", "item-2"], itemValues: [0, 1, 2], itemColors: states.itemColors });
        const items = new (built(type === "Symbol" ? "SidebarSymbolItems" : "SidebarDiscreteStateItems"))(sidebar);
        items._forceUpdate = () => { };
        items.getMembers()[1].updateWidgetRemoveItem(undefined);
        items.updateWidgetAppendItem(undefined);
        assert.deepEqual([widget.getItemNames(), widget.getItemValues()], [["item-0", "item-2", "item-3"], [0, 2, 3]], type);
    }
});

test("the value of an item and a bit number are stored only if the whole text is a number", t => {
    const { widget, sidebar, saved } = edit("BooleanButton", { itemNames: ["a", "b"], itemValues: [7, 8], text: { bit: 3, useChannelItems: false } });
    const [item] = new (built("SidebarDiscreteStateItems"))(sidebar).getMembers();
    const bit = new (require("../dist/rendererProcess/widgets/BooleanButton/BooleanButtonSidebar").BooleanButtonSidebar)(widget)._sidebarLEDBit;
    for (const [element, matches, stored, old] of [
        [item._Element, props => props.name === "item-value", () => saved().itemValues[0], 7],
        [bit._Element, undefined, () => saved().text.bit, 3],
    ]) {
        const field = mount(t, element);
        for (const text of ["12abc", "1e-", "0x", "3 4", ...(old === 3 ? ["2.5"] : [])]) {
            field.type(text, matches);
            field.enter(matches);
            assert.deepEqual([stored(), field.shown(matches)], [old, `${old}`], text);
        }
        field.type("0x10", matches);
        field.enter(matches);
        assert.deepEqual([stored(), field.shown(matches)], [16, "16"]);
        t.mock.restoreAll();
    }
});

test("the value of a picture of a Symbol is stored only if the whole text is a number", t => {
    const { sidebar, saved, newSteps } = edit("Symbol", { itemNames: ["/a.svg", "/b.svg"], itemValues: [7, 0] });
    const [item] = new (built("SidebarSymbolItems"))(sidebar).getMembers();
    const field = mount(t, item._Element), matches = props => props.name === "item-value";
    for (const [text, expected, steps] of [["135x4", 7, 0], ["1e", 7, 0], ["", 7, 0], ["0x10", 16, 1], ["-2.5", -2.5, 1]]) {
        field.type(text, matches);
        field.enter(matches);
        assert.deepEqual([saved().itemValues, field.shown(matches), newSteps()], [[expected, 0], `${expected}`, steps], text);
    }
});

test("a new action that writes to a PV has no PV and no value yet", () => {
    const { sidebar, widget } = edit("ActionButton", { actions: [] });
    const items = new (built("SidebarActionItems"))(sidebar);
    items._forceUpdate = () => { };
    items.updateWidgetAppendItem(undefined, "WritePV");
    const [{ channelName, channelValue }] = widget.getActions();
    assert.deepEqual([channelName, channelValue], ["", ""]);
});

test("an image region keeps its input boxes when another region is deleted", t => {
    const region = name => ({ xPv: `${name}:x`, yPv: `${name}:y`, widthPv: `${name}:w`, heightPv: `${name}:h`, color: "rgba(255,0,0,1)" });
    const { sidebar, widget, saved, newSteps } = edit("Image", { regionsOfInterest: [region("A"), region("B"), region("C")] });
    const regions = new (built("SidebarImageRegionsOfInterest"))(sidebar);
    const keys = () => mount(t, regions._Element).render().filter(({ type }) => type === regions._ElementRoi).map(({ key }) => key);
    const [, second, third] = keys();
    regions.updateWidgetDeleteRoi(undefined, 0);
    assert.deepEqual(keys(), [second, third]);
    assert.equal(newSteps(), 1);

    const field = mount(t, regions._ElementRoiPv, { roi: widget.getRegionsOfInterest()[0], field: "xPv", label: "X:" });
    assert.ok(field.enter());
    assert.equal(newSteps(), 0, "nothing has changed");
    field.type("B:new");
    field.enter();
    assert.equal(newSteps(), 1);
    assert.deepEqual(saved().regionsOfInterest.map(({ xPv }) => xPv), ["B:new", "C:x"]);
});

test("the frame of a polyline fits its points after a point is edited", () => {
    for (const [newValue, left, width, points] of [[-20, 80, 120, [0, 70, 120]], [30, 130, 70, [0, 20, 70]], [60, 150, 50, [10, 0, 50]]]) {
        const { sidebar, widget, saved } = edit("Polyline", { style: { left: 100, width: 100 }, pointsX: [0, 50, 100], pointsY: [0, 50, 100] });
        const table = new (built("SidebarPolylinePointsTable"))(sidebar);
        table.updateWidgetCoordinate(undefined, newValue, widget.getPointsRelativeX(), 0, "x");
        const { style, pointsX } = saved();
        assert.deepEqual([style.left, style.width], [left, width], `${newValue}`);
        pointsX.forEach((point, index) => assert.ok(Math.abs(point - points[index]) < 1e-9, `${newValue}: ${pointsX}`));
    }
});

test("a list of numbers can have fractions", t => {
    const { sidebar, saved, newSteps, widget } = edit("DataViewer", { text: { axisZoomFactor: 1.25 } });
    const choices = new (built("SidebarNumberChoices"))(sidebar, widget.getText(), "axisZoomFactor", "Zoom", { "1.1": 1.1, "1.25": 1.25, "1.5": 1.5 });
    const select = mount(t, choices._Element).find("select");
    assert.equal(select.defaultValue, 1.25);
    for (const value of ["1.5", ""]) {
        select.onChange({ target: { value }, preventDefault() { } });
        assert.equal(saved().text.axisZoomFactor, 1.5);
    }
    assert.equal(newSteps(), 1);
});

test("the names of a PV table can be edited in the sidebar", t => {
    const warnings = [];
    t.mock.method(Log, "warn", (...args) => warnings.push(args.join(" ")));
    const { sidebar, saved, newSteps } = edit("PvTable", { channelNames: ["a", "b.VAL", "c"], channelValues: [1, 2, 3], channelSelects: [true, false, true] });
    const names = mount(t, new (built("SidebarChannelNames"))(sidebar)._Element);
    assert.equal(names.shown(), "a,b.VAL,c");
    assert.ok(names.enter());
    assert.equal(newSteps(), 0, "nothing has changed");

    names.type('c, b.VAL, d, e.EGU,loc://x<number[]>([0,1]), loc://s<string>("p,q")');
    names.enter();
    assert.equal(newSteps(), 1);
    const { channelNames, channelValues, channelSelects } = saved();
    assert.deepEqual(channelNames, ["c", "b.VAL", "d", "loc://x<number[]>([0,1])", 'loc://s<string>("p,q")']);
    // the saved values and check marks stay with their names
    assert.deepEqual(channelValues, [3, 2, undefined, undefined, undefined]);
    assert.deepEqual(channelSelects, [true, false, true, true, true]);
    assert.equal(names.shown(), channelNames.join(","));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /e\.EGU/);
    assert.doesNotMatch(warnings[0], /b\.VAL/);

    // a name that is refused does not take away the row that it should replace, the initial value of a variable may have a dot
    names.type("c.VAL,b.VAL,loc://y=1.5");
    names.enter();
    assert.deepEqual([saved().channelNames, saved().channelValues], [["c", "b.VAL", "loc://y=1.5"], [3, 2, undefined]]);
});

test("the channel name field of a widget without a channel shows what is stored", t => {
    const { root, widget, sidebar, saved, newSteps } = edit("TextUpdate", { channelNames: [] });
    root.getDisplayWindowClient().getChannelNameHint = () => new ChannelNameHint();
    // expanding a name that does not exist fails only when there are macros
    widget.getAllMacros = () => new Macros([["P", "x"]]);
    const field = mount(t, new (built("SidebarChannelName"))(sidebar)._Element);
    assert.equal(field.shown(), "");
    field.type("abc");
    assert.equal(field.shown(), "abc");
    field.find("input").onBlur({});
    assert.equal(field.shown(), "");
    assert.ok(field.enter());
    assert.equal(newSteps(), 0);
    assert.deepEqual(saved().channelNames, []);
    field.type("abc");
    field.enter();
    assert.deepEqual(saved().channelNames, ["abc"]);
    assert.equal(newSteps(), 1);
});

test("a suggested channel name is stored, and a late suggestion does not open the list again", async t => {
    const { root, sidebar, saved, newSteps } = edit("TextUpdate", { channelNames: ["old"] });
    const hint = new ChannelNameHint();
    let answer;
    Object.assign(root.getDisplayWindowClient(), { getChannelNameHint: () => hint, generateChannelLookupQuery: text => `http://lookup/${text}` });
    t.mock.method(globalThis, "fetch", () => new Promise(resolve => answer = name => resolve({ ok: true, json: async () => ({ [name]: {} }) })));
    const box = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 20 }) };
    const field = mount(t, new (built("SidebarChannelName"))(sidebar)._Element, {}, [box, box]);
    const list = () => field.render().find(({ type }) => type === hint._Element).props;
    const settled = () => new Promise(setImmediate);

    field.type("ab");
    answer("abc");
    await settled();
    assert.deepEqual([list().show, list().channelNames], [true, ["abc"]]);
    list().selectHint("abc");
    assert.deepEqual([list().show, field.shown(), saved().channelNames, newSteps()], [false, "abc", ["abc"], 1]);

    for (const leave of [() => field.find("input").onBlur({}), () => field.enter()]) {
        field.type("xy");
        leave();
        answer("xyz");
        await settled();
        assert.equal(list().show, false);
    }
});

test("'Try to open' uses the macros that are in the table now", t => {
    const action = { type: "OpenDisplay", label: "Open", fileName: "$(P).tdl", externalMacros: [["P", "A"]], useParentMacros: false, openInSameWindow: false };
    const { root, sidebar, widget, requests } = edit("ActionButton", { actions: [action] });
    const [item] = new (built("SidebarActionItems"))(sidebar).getMembers();
    const button = mount(t, item._ElementTryToOpen).render().find(({ type }) => type === ElementButton);
    root.getDisplayWindowClient().getTdlFolder = () => "/displays";
    widget.getActions()[0].externalMacros[0][1] = "B";
    button.props.onClick();
    const { data } = requests.find(({ event }) => event === "open-tdl-file");
    assert.deepEqual([data.tdlFileNames, data.macros], [["B.tdl"], [["P", "B"]]]);
});

test("the editors of a button belong to their actions, also next to an action that has no editor", t => {
    const write = label => ({ type: "WritePV", label, channelName: "", channelValue: "", confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" });
    const { sidebar, saved, newSteps } = edit("ActionButton", { actions: [{ type: "ExecuteScript", label: "Script", fileName: "a.py" }, write("A"), write("B")] });
    const items = new (built("SidebarActionItems"))(sidebar);
    const page = mount(t, items._Element);
    /** The labels of the actions, and those of the editors in the order of the sidebar. */
    const labels = () => {
        page.render();
        const editors = items.getMembers().filter(member => member?.getElement());
        return [saved().actions.map(({ label }) => label).join(), editors.map(member => member.getTdl().label).join()];
    };
    const editorOf = label => items.getMembers().find(member => member?.getTdl().label === label).getIndex();
    assert.deepEqual(labels(), ["Script,A,B", "A,B"]);
    items.updateWidgetMoveUpAction(undefined, editorOf("A"));
    assert.deepEqual(labels(), ["A,Script,B", "A,B"]);
    items.updateWidgetMoveDownAction(undefined, editorOf("A"));
    items.updateWidgetMoveDownAction(undefined, editorOf("A"));
    assert.deepEqual(labels(), ["Script,B,A", "B,A"]);
    items.updateWidgetMoveDownAction(undefined, editorOf("A"));
    assert.equal(newSteps(), 3, "the last action cannot move down");
    items.updateWidgetRemoveAction(undefined, editorOf("B"));
    assert.deepEqual(labels(), ["Script,A", "A"]);
    items.updateWidgetAppendItem(undefined, "ExecuteCommand");
    assert.deepEqual(labels(), ["Script,A,Execute Command", "A,Execute Command"]);
    items.updateWidgetRemoveAction(undefined, editorOf("Execute Command"));
    items.updateWidgetRemoveAction(undefined, editorOf("A"));
    assert.deepEqual(labels(), ["Script", ""]);
});

test("the gallery shows the present picture of an item, and the item shows the chosen one", t => {
    const isFileName = ({ name }) => name === "fileName", savedFileName = ({ text }) => text.fileName;
    const fileEditor = sidebar => new (built("SidebarMediaOpenFile"))(sidebar);
    for (const [type, fields, getEditor, isField, present, saved] of [
        ["Media", { text: { fileName: "/a/old.svg" } }, fileEditor, isFileName, "/a/old.svg", savedFileName],
        ["Media", { text: { fileName: "../old#1.svg" } }, fileEditor, isFileName, "/old%231.svg", savedFileName],
        ["Media", { text: { fileName: "" } }, fileEditor, isFileName, "", savedFileName],
        ["Symbol", { itemNames: [], itemValues: [], text: { fileName: "fallback.svg" } }, fileEditor, isFileName, "/displays/fallback.svg", savedFileName],
        ["Symbol", { itemNames: ["/a/first.svg", "/a/second?.svg"], itemValues: [0, 1], text: { fileName: "/a/fallback.svg" } },
            sidebar => new (built("SidebarSymbolItems"))(sidebar).getMembers()[1],
            undefined, "/a/second%3F.svg", ({ itemNames }) => itemNames[1]],
    ]) {
        const display = edit(type, fields);
        let select, currentImage;
        const client = display.root.getDisplayWindowClient();
        const files = new DisplayWindowFile(client);
        Object.assign(client, {
            getTdlFolder: () => "/displays", getDisplayWindowFile: () => files,
            getSymbolGallery: () => ({
                createElement: (callback, _widgetKey, image) => { select = callback; currentImage = image; }, removeElement() {},
            }),
        });
        const editor = mount(t, getEditor(display.sidebar)._Element);
        editor.find("div", ({ onClick, children }) => onClick && children?.props?.src?.endsWith("gallery.svg")).onClick();
        assert.equal(currentImage, present);
        select("new", "data:new");
        assert.equal(saved(display.saved()), "data:new");
        // the element of a Symbol item gets a new key with the new name
        if (isField) assert.equal(editor.shown(isField), "data:new");
        t.mock.restoreAll();
    }
});

test("in web mode the gallery shows the picture that came from the server, and a Symbol asks only for pictures", t => {
    const { root, widget, sidebar, requests } = edit("Symbol", { itemNames: ["/a/first.svg"], itemValues: [0], text: { fileName: "/a/fallback.svg" } });
    const shown = [];
    Object.assign(root.getDisplayWindowClient(), {
        getMainProcessMode: () => "web",
        getSymbolGallery: () => ({ createElement: (_callback, _widgetKey, image) => shown.push(image), removeElement() {} }),
    });
    widget.setServerPicture("/a/first.svg", "data:first");
    const [item] = new (built("SidebarSymbolItems"))(sidebar).getMembers();
    const editors = [mount(t, item._Element), mount(t, new (built("SidebarMediaOpenFile"))(sidebar)._Element)];
    const click = (editor, icon) => editor.find("div", ({ onClick, children }) => onClick && [children].flat().some(child => child?.props?.src?.endsWith(icon))).onClick();
    for (const editor of editors) click(editor, "gallery.svg");
    assert.deepEqual(shown, ["data:first", ""]);
    requests.length = 0;
    for (const editor of editors) click(editor, "open-file-symbol.svg");
    assert.deepEqual(requests.map(({ data }) => data.options.filterType), ["picture", "picture"]);
});

test("the pencil beside the script opens the file that the display runs", t => {
    const { root } = edit("Label");
    const canvas = root.getWidgetsManager().getCanvasWidget(), client = root.getDisplayWindowClient();
    const files = new DisplayWindowFile(client);
    const opened = [];
    let folder = "/displays";
    Object.assign(client, { getTdlFolder: () => folder, getDisplayWindowFile: () => files });
    t.mock.method(root.getWidgetsManager().getUtilityWindows(), "openTextEditorWindow", ({ fileName }) => opened.push(fileName));
    const field = mount(t, new (built("SidebarCanvasScript"))({ getMainWidget: () => canvas, _ElementInputLabel: () => null })._Element);
    const pencil = field.find("div", ({ onClick, children }) => onClick && children?.props?.src?.endsWith("modify-symbol.svg"));
    for (const script of ["", "./a.py", "/ops/b.js"]) {
        canvas.setScript(script);
        pencil.onClick();
        assert.equal(canvas.getScript(), script);
    }
    folder = "C:\\displays";
    canvas.setScript("a.py");
    pencil.onClick();
    assert.deepEqual(opened, ["", "/displays/a.py", "/ops/b.js", "C:\\displays\\a.py"]);
});

test("the list of widgets keeps its scroll position when it is drawn again", t => {
    edit("Label");
    const list = new (built("SidebarWidgetsList"))();
    list.setStatus("expanded");
    const box = { scrollTop: 0 };
    const page = mount(t, list._Element, {}, [{ style: {} }, box]);
    const scrolling = page.find("div", ({ style }) => style?.overflowY === "scroll");
    box.scrollTop = 250;
    scrolling.onScroll();
    box.scrollTop = 0;
    page.render();
    assert.equal(box.scrollTop, 250);
});
