const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, fire, Log } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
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
        const down = clientX => slider.find("div", props => props.onMouseDown).onMouseDown({ clientX });

        down(5);
        fire("mouseup");
        assert.equal(newSteps(), 0, "a click that changes nothing");

        down(30);
        fire("mousemove", { clientX: 40 });
        slider.render();
        fire("mousemove", { clientX: 55 });
        assert.equal(newSteps(), 0);
        fire("mouseup");
        assert.equal(newSteps(), 1);
        assert.equal(value(saved()), name === "SidebarAngle" ? "rotate(180deg)" : 0.5);
        assert.equal(value(history.popTdl()[`${type}_1`]), old);
        t.mock.restoreAll();
    }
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
    t.mock.method(globalThis, "fetch", () => new Promise(resolve => answer = name => resolve({ json: async () => ({ [name]: {} }) })));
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
        ["Media", { text: { fileName: "../old.svg" } }, fileEditor, isFileName, "/old.svg", savedFileName],
        ["Media", { text: { fileName: "" } }, fileEditor, isFileName, "", savedFileName],
        ["Symbol", { itemNames: [], itemValues: [], text: { fileName: "fallback.svg" } }, fileEditor, isFileName, "/displays/fallback.svg", savedFileName],
        ["Symbol", { itemNames: ["/a/first.svg", "/a/second.svg"], itemValues: [0, 1], text: { fileName: "/a/fallback.svg" } },
            sidebar => new (built("SidebarSymbolItems"))(sidebar).getMembers()[1],
            undefined, "/a/second.svg", ({ itemNames }) => itemNames[1]],
    ]) {
        const display = edit(type, fields);
        let select, currentImage;
        const client = display.root.getDisplayWindowClient();
        const files = new DisplayWindowFile(client);
        Object.assign(client, {
            getTdlFolder: () => "/displays", getDisplayWindowFile: () => files,
            getSymbolGallery: () => ({
                createElement: (callback, _widgetKey, image) => { select = callback; currentImage = image; },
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
