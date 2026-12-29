// The lists in the sidebar, whose entries can be added, moved and deleted: tabs of a Group and of an Embedded Display,
// actions, traces and macros. And the fields of the Canvas.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl, definitions } = require("./support/renderer.cjs");
const { openDisplayPage, preset } = require("./support/display-page.cjs");
const { IpcManagerOnDisplayWindow } = require("../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");

const names = list => list.map(({ name }) => name);
/** Click an icon or an arrow of the sidebar. */
const click = (display, picture, index = 0) => display.page.click(/^[a-z]/.test(picture) ? display.icon(picture, index)
    : display.page.all("div", display.sidebar()).filter(node => node.childNodes.length > 0 && node.textContent.trim() === picture)[index]);

test("the tabs of a Group are renamed, moved, added and deleted together with their widgets", t => {
    const items = ["A", "B", "C"].map(name => ({ name, backgroundColor: "rgba(1,2,3,1)", widgetKeys: [`Label_${name}`] }));
    const labels = ["A", "B", "C"].map((name, i) => widgetTdl("Label", `Label_${name}`, { style: { left: 10 + i, top: 10, width: 10, height: 10 } }));
    const display = openDisplayPage(t, [widgetTdl("Group", "Group_1", { style: { left: 0, top: 0, width: 100, height: 100 }, items }), ...labels]);
    display.select("Group_1");
    const saved = () => display.tdl().Group_1.items.map(({ name, widgetKeys }) => [name, widgetKeys]);
    const shown = () => ["A", "B", "C"].filter(name => display.get(`Label_${name}`)?.isHidden() === false);

    assert.deepEqual(display.step(() => display.edit("# 1/Name", "Beam")), ["Group_1.items.1.name"]);
    assert.deepEqual(display.step(() => display.edit("# 1/Color")), ["Group_1.items.1.backgroundColor"]);
    assert.equal(display.tdl().Group_1.items[1].backgroundColor, preset);

    display.step(() => click(display, "⭡", 1));
    assert.deepEqual(saved(), [["Beam", ["Label_B"]], ["A", ["Label_A"]], ["C", ["Label_C"]]]);
    assert.deepEqual(shown(), ["B"], "the moved tab is open");
    display.step(() => click(display, "⭣", 1));
    assert.deepEqual(saved(), [["Beam", ["Label_B"]], ["C", ["Label_C"]], ["A", ["Label_A"]]]);
    assert.equal(display.field("# 2/Name").node.value, "A");
    // the first one cannot go up and the last one cannot go down
    const steps = display.numSteps();
    click(display, "⭡", 0);
    click(display, "⭣", 2);
    assert.equal(display.numSteps(), steps);

    display.step(() => click(display, "add-symbol"));
    assert.deepEqual(saved()[3], ["item-3", []]);
    assert.deepEqual(shown(), [], "the new tab is open and empty");
    display.step(() => click(display, "delete-symbol", 0));
    assert.deepEqual(saved(), [["C", ["Label_C"]], ["A", ["Label_A"]], ["item-3", []]]);
    assert.equal(display.tdl().Label_B, undefined);
    display.checkUndo();
    display.checkSaved();
});

test("points are added to a line and deleted, and the fields show its new size", t => {
    const line = (key, box, pointsX, pointsY) => widgetTdl("Polyline", key, { style: { left: box[0], top: box[1], width: box[2], height: box[3] }, pointsX, pointsY });
    const display = openDisplayPage(t, [line("Polyline_1", [20, 30, 100, 50], [0, 100, 40], [0, 50, 20]), line("Polyline_2", [70, 80, 100, 100], [], [])]);
    const size = () => ["X", "Y", "Width", "Height"].map(name => Number(display.field(`Position/${name}`).node.value));
    const saved = key => { const { style, pointsX, pointsY } = display.tdl()[key]; return [[style.left, style.top, style.width, style.height], pointsX, pointsY]; };
    display.select("Polyline_1");
    display.step(() => click(display, "delete-symbol", 1));
    assert.deepEqual(size(), [20, 30, 40, 20]);
    display.step(() => click(display, "add-symbol"));
    assert.deepEqual(size(), [20, 30, 50, 30]);
    assert.deepEqual(saved("Polyline_1"), [[20, 30, 50, 30], [0, 40, 50], [0, 20, 30]]);

    // the first point of an empty line
    display.page.act(() => display.manager().deselectAllWidgets(true));
    display.select("Polyline_2");
    display.step(() => click(display, "add-symbol"));
    assert.deepEqual(saved("Polyline_2").slice(1), [[0], [0]]);
    display.step(() => click(display, "add-symbol"));
    assert.deepEqual(saved("Polyline_2"), [[70, 80, 10, 10], [0, 10], [0, 10]]);
    display.checkUndo();
    display.checkSaved();
});

test("the other points of a rotated line stay where they are on the screen when an end point is edited or deleted", t => {
    /** Where the points are on the screen, the line turns around the center of the widget */
    const onScreen = ({ style: { left, top, width, height, transform }, pointsX, pointsY }) => {
        const angle = Number(/-?\d+/.exec(transform)[0]) * Math.PI / 180, [centerX, centerY] = [left + width / 2, top + height / 2];
        return pointsX.map((pointX, i) => {
            const [dx, dy] = [left + pointX - centerX, top + pointsY[i] - centerY];
            return [centerX + dx * Math.cos(angle) - dy * Math.sin(angle), centerY + dx * Math.sin(angle) + dy * Math.cos(angle)].map(value => Math.round(value * 1e3) / 1e3);
        });
    };
    const enter = (index, value) => display => display.page.enter(display.fields().filter(({ name }) => name.startsWith("Y/"))[index].node, value);
    const without = index => points => points.toSpliced(index, 1), all = points => points;
    for (const angle of [0, 90, 30, -120]) {
        // what is done, and which points must stay: of those before and of those afterwards
        for (const [change, old, present] of [
            [enter(4, "140"), without(2), without(2)], [enter(5, "20"), without(2), without(2)], [enter(0, "-30"), without(0), without(0)],
            [display => click(display, "delete-symbol", 0), without(0), all], [display => click(display, "delete-symbol", 2), without(2), all],
            [display => click(display, "add-symbol"), all, without(3)],
        ]) {
            const style = { left: 150, top: 120, width: 100, height: 100, transform: `rotate(${angle}deg)` };
            const display = openDisplayPage(t, [widgetTdl("Polyline", "Polyline_1", { style, pointsX: [0, 50, 100], pointsY: [0, 40, 100] })]);
            display.select("Polyline_1");
            const points = () => onScreen(display.tdl().Polyline_1), before = points();
            display.step(() => change(display));
            assert.deepEqual(present(points()), old(before), `${angle} degrees, ${change}`);
            display.checkUndo();
            display.checkSaved();
        }
    }
});

test("the value of an item that is a text stays a text, also if it looks like a number", t => {
    const display = openDisplayPage(t, [widgetTdl("BooleanButton", "BooleanButton_1", { text: { useChannelItems: false }, itemValues: ["Off", "1"] })]);
    display.select("BooleanButton_1");
    const steps = display.numSteps(), values = () => display.tdl().BooleanButton_1.itemValues;
    for (const [entry, value] of [["# 0/Value", "Off"], ["# 1/Value", "1"]]) display.page.enter(display.field(entry).node, value);
    assert.deepEqual([values(), display.numSteps()], [["Off", "1"], steps]);
    display.step(() => display.page.enter(display.field("# 1/Value").node, "001"));
    display.step(() => display.page.enter(display.field("# 0/Value").node, "release"));
    assert.deepEqual(values(), ["release", "001"]);
    assert.equal(display.field("# 0/Value").node.value, "release");
    display.checkUndo();
    display.checkSaved();
});

test("a plain number replaces the text of an item as a number, so that the button finds its state and its bit", t => {
    const display = openDisplayPage(t, [widgetTdl("BooleanButton", "BooleanButton_1", { text: { useChannelItems: false }, itemValues: ["Off", "On"] })]);
    display.select("BooleanButton_1");
    display.step(() => display.page.enter(display.field("# 0/Value").node, "0"));
    display.step(() => display.page.enter(display.field("# 1/Value").node, "1"));
    assert.deepEqual(display.tdl().BooleanButton_1.itemValues, [0, 1]);
    display.checkUndo();
    display.checkSaved();
});

test("a Combo Box from a .bob file writes the name of an item with a text, so its value takes only a number", t => {
    const display = openDisplayPage(t, [widgetTdl("ComboBox", "ComboBox_1", { text: { useChannelItems: false, phoebus: true }, itemNames: ["Fast", "Slow"], itemValues: ["Fast", "Slow"] })]);
    display.select("ComboBox_1");
    const steps = display.numSteps(), value = () => display.field("# 0/Value").node;
    display.page.enter(value(), "release");
    assert.deepEqual([value().value, display.numSteps()], ["Fast", steps]);
    display.step(() => display.page.enter(value(), "10"));
    assert.deepEqual(display.tdl().ComboBox_1.itemValues, [10, "Slow"]);
});

test("the value of an item that is a number takes only a number", t => {
    const display = openDisplayPage(t, [widgetTdl("ComboBox", "ComboBox_1", { text: { useChannelItems: false }, itemValues: [0, 1] })]);
    display.select("ComboBox_1");
    const steps = display.numSteps(), value = () => display.field("# 0/Value").node;
    display.page.enter(value(), "release");
    assert.deepEqual([value().value, display.numSteps()], ["0", steps]);
    display.step(() => display.page.enter(value(), "007"));
    assert.deepEqual(display.tdl().ComboBox_1.itemValues, [7, 1]);
});

test("the tabs of an Embedded Display are edited, moved, added and deleted", t => {
    const displays = [
        { name: "A", tdlFileName: "a.tdl", isWebpage: false, macros: [["P", "1"]] },
        { name: "B", tdlFileName: "b.txt", isWebpage: false, macros: [] },
        { name: "Web", tdlFileName: "http://localhost/x", isWebpage: true, macros: [] },
    ];
    const display = openDisplayPage(t, [widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_1", { displays })]);
    display.select("EmbeddedDisplay_1");
    const saved = () => display.tdl().EmbeddedDisplay_1.displays;
    const change = action => display.step(action).map(path => path.replace("EmbeddedDisplay_1.displays.", ""));

    // the two fields of a macro have the title of the table; a web page has no macros
    assert.deepEqual(display.fields().map(({ name }) => name).filter(name => /^(# |Value)/.test(name)),
        ["# 0/Name", "# 0/File", "Value/Name Value", "Value/Name Value", "# 1/Name", "# 1/File", "# 2/Name", "# 2/File"]);
    assert.deepEqual(change(() => display.edit("# 0/Name", "Vacuum")), ["0.name"]);
    assert.deepEqual(change(() => display.edit("# 1/File", "b.tdl")), ["1.tdlFileName"]);
    assert.equal(saved()[1].tdlFileName, "b.tdl");

    // the button that shows the file of a tab, and the one that selects another file
    const { requests } = display;
    change(() => display.edit("# 1/File", "b.TDL"));
    click(display, "view-file-symbol", 1);
    assert.deepEqual(requests.at(-1).data.tdlFileNames, ["b.TDL"]);
    change(() => display.edit("# 1/File", "b.tdl"));
    click(display, "view-file-symbol", 1);
    assert.deepEqual(requests.at(-1).data.tdlFileNames, ["b.tdl"]);
    click(display, "open-file-symbol", 1);
    const { event, data: { options } } = requests.at(-1);
    assert.deepEqual([event, options.widgetKey, options.itemIndex, options.filterType], ["select-a-file", "EmbeddedDisplay_1", 1, "tdl"]);
    click(display, "open-file-symbol", 2);
    assert.equal(requests.at(-1).data.options.filterType, "web-page");
    assert.deepEqual(change(() => display.page.act(() => display.get("EmbeddedDisplay_1").handleSelectAFile(options, "/ops/new.tdl"))), ["1.tdlFileName"]);
    assert.equal(display.field("# 1/File").node.value, "/ops/new.tdl");

    change(() => click(display, "↓", 0));
    assert.deepEqual(names(saved()), ["B", "Vacuum", "Web"]);
    change(() => click(display, "↑", 2));
    assert.deepEqual(names(saved()), ["B", "Web", "Vacuum"]);
    change(() => click(display, "add-symbol", 0));
    // its macros would win over those of the display around it
    assert.deepEqual(saved()[3], { name: "Display-3", tdlFileName: "", isWebpage: false, macros: [] });
    change(() => click(display, "add-symbol", 1));
    assert.equal(saved()[4].isWebpage, true);
    display.checkUndo();
    display.checkSaved();
});

test("the entries of an Embedded Display can be deleted, but not the last one", t => {
    const displays = ["A", "B"].map(name => ({ name, tdlFileName: `${name}.tdl`, isWebpage: true, macros: [] }));
    const display = openDisplayPage(t, [widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_1", { displays })]);
    display.select("EmbeddedDisplay_1");
    display.step(() => click(display, "delete-symbol", 0));
    assert.deepEqual(names(display.tdl().EmbeddedDisplay_1.displays), ["B"]);
    assert.equal(display.field("# 0/File").node.value, "B.tdl");
    const steps = display.numSteps();
    click(display, "delete-symbol", 0);
    assert.deepEqual([names(display.tdl().EmbeddedDisplay_1.displays), display.numSteps()], [["B"], steps]);
    display.checkUndo();
});

test("each kind of action has its fields, and one edit changes one of them", t => {
    const display = openDisplayPage(t, [widgetTdl("ActionButton", "ActionButton_1")]);
    display.select("ActionButton_1");
    const { page } = display;
    const actions = () => display.tdl().ActionButton_1.actions;
    const change = action => display.step(action).map(path => path.replace("ActionButton_1.actions.", ""));
    const newAction = () => page.all("select", display.sidebar()).find(select => select.options.some(({ value }) => value === "WritePV"));
    const confirmation = title => ({ [title]: "confirmOnWrite", "Use password": "confirmOnWriteUsePassword", Pasword: "confirmOnWritePassword" });
    const kinds = {
        OpenDisplay: { type: "OpenDisplay", title: "Open Display", Label: "label", File: "fileName", "Use Parent Macros": "useParentMacros", "Open in same window": "openInSameWindow" },
        ExecuteCommand: { type: "ExecuteCommand", title: "#1 Execute Cmd", Label: "label", Cmd: "command", ...confirmation("Confirm execute") },
        OpenWebpage: { type: "OpenWebPage", title: "#2 Open Webpage", Label: "label", URL: "url" },
        WritePV: { type: "WritePV", title: "#3 Write PV", Label: "label", Name: "channelName", Value: "channelValue", ...confirmation("Confirm change") },
        CloseDisplayWindow: { type: "CloseDisplayWindow", title: "#4 Close Window", Label: "label", "Quit TDM": "quitTDM" },
    };
    Object.entries(kinds).forEach(([choice, { type, title, ...fields }], index) => {
        const { options } = newAction();
        page.choose(newAction(), options.find(({ value }) => value === choice).textContent);
        change(() => click(display, "add-symbol", 0));
        assert.deepEqual([actions().length, actions()[index].type], [index + 1, type]);
        definitions.verifyWidgetTdl({ ...display.tdl().ActionButton_1 });
        for (const [label, property] of Object.entries(fields)) {
            // the table of the macros is between the fields of an Open Display action
            const name = ["Use Parent Macros", "Open in same window"].includes(label) ? `Value/${label}` : `${title}/${label}`;
            const old = actions()[index][property];
            assert.deepEqual(change(() => display.edit(name, `${label} 1`)), [`${index}.${property}`], name);
            assert.strictEqual(actions()[index][property], typeof old === "boolean" ? !old : `${label} 1`, name);
        }
    });

    change(() => click(display, "↓", 0));
    assert.deepEqual(actions().slice(0, 2).map(({ type }) => type), ["ExecuteCommand", "OpenDisplay"]);
    assert.equal(display.field("#0 Execute Cmd/Cmd").node.value, "Cmd 1");
    change(() => click(display, "↑", 4));
    assert.deepEqual(actions().slice(3).map(({ type }) => type), ["CloseDisplayWindow", "WritePV"]);
    const steps = display.numSteps();
    click(display, "↑", 0);
    click(display, "↓", 4);
    assert.equal(display.numSteps(), steps);
    change(() => click(display, "delete-symbol", 0));
    assert.deepEqual(actions().map(({ type }) => type), ["OpenDisplay", "OpenWebPage", "CloseDisplayWindow", "WritePV"]);
    assert.equal(display.field("#3 Write PV/Value").node.value, "Value 1");
    display.checkUndo();
    display.checkSaved();
});

test("a file that is selected for an action goes to this action", t => {
    const action = fileName => ({ type: "OpenDisplay", label: "Open", fileName, externalMacros: [], useParentMacros: false, openInSameWindow: false });
    const display = openDisplayPage(t, [widgetTdl("ActionButton", "ActionButton_1", { actions: [action("a.tdl"), action("b.tdl")] })]);
    display.select("ActionButton_1");
    display.page.click(display.page.withText("Open Display", display.sidebar()).filter(({ localName }) => localName === "b")[1]);
    const { event, data: { options } } = display.requests.at(-1);
    assert.deepEqual([event, options.itemIndex], ["select-a-file", 1]);
    assert.deepEqual(display.step(() => display.page.act(() => display.get("ActionButton_1").handleSelectAFile(options, "/ops/c.tdl"))), ["ActionButton_1.actions.1.fileName"]);
    assert.ok(display.fields().some(({ node }) => node.value === "/ops/c.tdl"));
    display.checkUndo();
});

test("a file that is selected while the display is edited goes to the entry that asked for it, or to nothing", t => {
    t.mock.method(globalThis, "setInterval", () => 0); // the check of the connection
    const displays = ["A", "B"].map(name => ({ name, tdlFileName: `${name}.tdl`, isWebpage: false, macros: [] }));
    const action = fileName => ({ type: "OpenDisplay", label: "Open", fileName, externalMacros: [], useParentMacros: false, openInSameWindow: false });
    for (const { widget, files, ask, down } of [{
        widget: widgetTdl("EmbeddedDisplay", "Widget_1", { displays }), down: "↓",
        files: tdl => tdl.displays.map(({ tdlFileName }) => tdlFileName), ask: display => click(display, "open-file-symbol", 0),
    }, {
        widget: widgetTdl("ActionButton", "Widget_1", { actions: [action("A.tdl"), action("B.tdl")] }), down: "↓",
        files: tdl => tdl.actions.map(({ fileName }) => fileName),
        ask: display => display.page.click(display.page.withText("Open Display", display.sidebar()).filter(({ localName }) => localName === "b")[0]),
    }, {
        widget: widgetTdl("Symbol", "Widget_1", { itemNames: ["A.tdl", "B.tdl"], itemValues: [0, 1] }), down: "↓",
        files: tdl => tdl.itemNames, ask: display => click(display, "open-file-symbol", 1),
    }]) {
        const open = () => {
            const display = openDisplayPage(t, [structuredClone(widget)]);
            display.select("Widget_1");
            return display;
        };
        /** Ask for a file for the first entry. The answer comes when the returned function is called. */
        const request = display => {
            ask(display);
            const { event, data: { options } } = display.requests.at(-1);
            assert.equal(event, "select-a-file");
            const ipcManager = new IpcManagerOnDisplayWindow(display.client, 0);
            return () => display.page.act(() => ipcManager.handleSelectAFileReply({ options: JSON.parse(JSON.stringify(options)), fileName: "/new.tdl" }));
        };
        const shown = display => files(display.tdl().Widget_1);

        let display = open(), answer = request(display);
        display.step(() => click(display, down, 0));
        display.step(answer);
        assert.deepEqual(shown(display), ["B.tdl", "/new.tdl"], `${widget.type}: the entry was moved`);

        display = open(), answer = request(display);
        display.step(() => click(display, "delete-symbol", 0));
        const steps = display.numSteps();
        answer();
        assert.deepEqual([shown(display), display.numSteps()], [["B.tdl"], steps], `${widget.type}: the entry was deleted`);

        answer = request(open());
        display = open();
        answer();
        assert.deepEqual([shown(display), display.numSteps()], [["A.tdl", "B.tdl"], 0], `${widget.type}: another display with the same key`);
    }
});

test("macros are added, typed and deleted", t => {
    const display = openDisplayPage(t, [], { canvas: { macros: [["P", "1"], ["Q", "2"]] } });
    const { page } = display;
    const macros = () => display.tdl().Canvas.macros;
    const cells = () => display.fields().filter(({ name }) => name === "Value/Name Value").map(({ node }) => node);
    assert.deepEqual(cells().map(({ value }) => value), ["P", "1", "Q", "2"]);
    const change = (index, text) => display.step(() => page.enter(cells()[index], text));
    assert.deepEqual(change(3, "SR:$(P)"), ["Canvas.macros.1.1"]);
    assert.deepEqual(change(0, "SYS"), ["Canvas.macros.0.0"]);
    display.checkUndo();
    display.step(() => click(display, "add-symbol", 0));
    assert.deepEqual(macros(), [["SYS", "1"], ["Q", "SR:$(P)"], ["", ""]]);
    change(4, "R");
    display.step(() => click(display, "delete-symbol", 1));
    assert.deepEqual(macros(), [["SYS", "1"], ["R", ""]]);
    assert.deepEqual(cells().map(({ value }) => value), ["SYS", "1", "R", ""]);

    // leaving a field without the enter key keeps the stored text
    const steps = display.numSteps();
    page.type(cells()[1], "typed");
    page.leave();
    page.enter(cells()[1], "1");
    assert.deepEqual([macros()[0], cells()[1].value, display.numSteps()], [["SYS", "1"], "1", steps]);

    // a value that is typed before its name is there again after an undo
    display.step(() => click(display, "add-symbol", 0));
    change(5, "my_value");
    change(4, "my_key");
    page.act(() => display.file.undo());
    assert.deepEqual([macros()[2], cells().slice(4).map(({ value }) => value)], [["", "my_value"], ["", "my_value"]]);
    page.act(() => display.file.redo());
    display.checkUndo();
    display.checkSaved();
});

test("each field of the Canvas changes its own part of the file", t => {
    const titles = [];
    const display = openDisplayPage(t, [widgetTdl("Label", "Label_1")], {
        canvas: { script: "" }, client: { getWindowTitleType: () => "window-name", updateWindowTitle: () => titles.push(display.manager().getCanvasWidget().getWindowName()) },
    });
    const fields = {
        "Window/Title": ["Beam", "windowName", "Beam"],
        "Position/Width": ["640", "style.width", 640],
        "Position/Height": ["480", "style.height", 480],
        "Script/Script": ["/ops/a.py", "script", "/ops/a.py"],
        "Background/Color": [undefined, "style.backgroundColor", preset],
        "Grids/X size": ["12", "xGridSize", 12],
        "Grids/Y size": ["15", "yGridSize", 15],
        "Grids/Color": [undefined, "gridColor", preset],
        "Grids/Show Grids": [undefined, "showGrid", !definitions.defaultCanvasTdl.showGrid],
        "Snap to widget edge/Distance": ["9", "widgetEdgeSnapSize", 9],
    };
    assert.deepEqual(display.fields().map(({ name }) => name).filter(name => !name.endsWith("/Widgets")).sort(), Object.keys(fields).sort());
    for (const [name, [text, path, stored]] of Object.entries(fields)) {
        assert.deepEqual(display.step(() => display.edit(name, text)), [`Canvas.${path}`], name);
        assert.strictEqual(path.split(".").reduce((value, key) => value[key], display.tdl().Canvas), stored, name);
    }
    assert.equal(titles.at(-1), "Beam", "the title of the window follows");

    // what is not a size changes nothing, and the field shows the present size again
    const steps = display.numSteps();
    for (const [name, text, shown] of [["Position/Width", "", "640"], ["Position/Height", "-5", "480"], ["Grids/X size", "abc", "12"], ["Snap to widget edge/Distance", "", "9"]]) {
        display.edit(name, text);
        assert.equal(`${display.field(name).node.value}`, shown, name);
    }
    assert.equal(display.numSteps(), steps);
    display.checkUndo();
    display.checkSaved();
});

test("each field of a trace of an XY Plot changes its own part of the file, traces are added and deleted", t => {
    const trace = (label, fields) => ({ ...definitions.defaultXYPlotYAxis, label, ...fields });
    const display = openDisplayPage(t, [widgetTdl("XYPlot", "XYPlot_1", { channelNames: ["x0", "y0", "x1", "y1"], yAxes: [trace("A"), trace("B", { displayScale: "Log10" })] })]);
    display.select("XYPlot_1");
    const plot = () => display.tdl().XYPlot_1;
    assert.equal(display.field("x Axis/Auto scale").node.checked, false);
    assert.deepEqual(display.step(() => display.edit("x Axis/Auto scale")), ["XYPlot_1.xAxis.autoScale"]);
    assert.equal(plot().xAxis.autoScale, true);
    assert.deepEqual(display.step(() => display.edit("x Axis/Show grid")), ["XYPlot_1.xAxis.showGrid"]);
    const fields = {
        Label: ["Current", "yAxes.1.label", "Current"],
        "X Channel": ["x9", "channelNames.2", "x9"],
        "Y Channel": ["y9", "channelNames.3", "y9"],
        "Y min": ["-7", "yAxes.1.valMin", -7],
        "Y max": ["70", "yAxes.1.valMax", 70],
        "Auto scale": [undefined, "yAxes.1.autoScale", !trace().autoScale],
        Scale: ["Linear", "yAxes.1.displayScale", "Linear"],
        "Show grid": [undefined, "yAxes.1.showGrid", !trace().showGrid],
        "Grid #": ["7", "yAxes.1.numGrids", 7],
        "Line width": ["4", "yAxes.1.lineWidth", 4],
        "Line color": [undefined, "yAxes.1.lineColor", preset],
        "Line Style": ["dotted", "yAxes.1.lineStyle", "dotted"],
        "Point type": ["diamond", "yAxes.1.pointType", "diamond"],
        "Point size": ["8", "yAxes.1.pointSize", 8],
    };
    assert.deepEqual(display.fields().map(({ name }) => name).filter(name => name.startsWith("Trace #1/")).sort(), Object.keys(fields).map(name => `Trace #1/${name}`).sort());
    for (const [name, [text, path, stored]] of Object.entries(fields)) {
        assert.deepEqual(display.step(() => display.edit(`Trace #1/${name}`, text)), [`XYPlot_1.${path}`], name);
        assert.strictEqual(path.split(".").reduce((value, key) => value[key], plot()), stored, name);
    }

    display.step(() => click(display, "add-symbol", 0));
    assert.deepEqual([plot().yAxes.length, plot().channelNames], [3, ["x0", "y0", "x9", "y9", "", ""]]);
    display.step(() => click(display, "delete-symbol", 0));
    assert.deepEqual([plot().yAxes[0].label, plot().yAxes.length, plot().channelNames], ["Current", 2, ["x9", "y9", "", ""]]);
    assert.equal(display.field("Trace #0/Y Channel").node.value, "y9");

    // a closed trace shows only its title, and this is no edit
    const steps = display.numSteps();
    click(display, "arrowUp-thin", 1);
    assert.deepEqual([display.fields().some(({ name }) => name.startsWith("Trace #0/")), display.numSteps()], [false, steps]);
    display.checkUndo();
    display.checkSaved();
});

test("a new trace gets the first default name and color that no other trace has", t => {
    const display = openDisplayPage(t, [widgetTdl("XYPlot", "XYPlot_1")]);
    display.select("XYPlot_1");
    const traces = () => display.tdl().XYPlot_1.yAxes.map(({ label, lineColor }) => [label, lineColor.replaceAll(" ", "")]);
    const [red, green, blue, orange] = ["rgba(255,0,0,1)", "rgba(0,200,0,1)", "rgba(0,0,255,1)", "rgba(255,165,0,1)"];
    const add = () => display.step(() => click(display, "add-symbol", 0));
    for (let i = 0; i < 3; i++) add();
    assert.deepEqual(traces(), [["y0", red], ["y1", green], ["y2", blue]]);
    display.step(() => click(display, "delete-symbol", 1));
    add();
    assert.deepEqual(traces(), [["y0", red], ["y2", blue], ["y1", green]]);
    add();
    assert.deepEqual(traces()[3], ["y3", orange]);
    for (let i = 0; i < 5; i++) add();
    assert.equal(new Set(traces().slice(0, 8).map(([, color]) => color)).size, 8);
    // all colors are in use
    assert.deepEqual(traces()[8], ["y8", red]);
    display.checkUndo();
    display.checkSaved();
});

test("a color that is written in another way is in use, too", t => {
    const display = openDisplayPage(t, [widgetTdl("XYPlot", "XYPlot_1", { channelNames: ["", ""], yAxes: [{ ...definitions.defaultXYPlotYAxis, label: "Current", lineColor: "rgba(255,0,0,1)" }] })]);
    display.select("XYPlot_1");
    click(display, "add-symbol", 0);
    const { label, lineColor } = display.tdl().XYPlot_1.yAxes[1];
    assert.deepEqual([label, lineColor], ["y0", "rgba(0, 200, 0, 1)"]);
});

function openRows(t, rows) {
    const display = openDisplayPage(t, [widgetTdl("Repeater", "Repeater_1", { widgetsMacros: rows })]);
    display.select("Repeater_1");
    return {
        ...display,
        saved: () => display.tdl().Repeater_1.widgetsMacros,
        /** Open the text of the rows and press OK, after a change of the text if there is one. */
        configure: (change = text => text) => {
            const input = display.get("Repeater_1").getSidebar().getSidebarLargeInput();
            const open = t.mock.method(input, "createTextareaElement", (text, title, readableText, submit) => display.page.act(() => submit(change(text))));
            display.page.click(display.page.all("div", display.sidebar()).findLast(node => node.textContent.trim() === "Configure"));
            assert.equal(open.mock.callCount(), 1);
        },
    };
}

test("the rows of a Repeater keep what the text of their macros does not show", t => {
    const rows = [[["M", "Hello, world"], ["PV", 'loc://status:["OFF", "ON"] = 1']], [["A", "x,B=3 "]], []];
    const { saved, configure, ...display } = openRows(t, rows);
    const steps = display.numSteps();
    configure();
    assert.deepEqual([saved(), display.numSteps()], [rows, steps]);
    display.step(() => configure(text => text.replace("Hello", "Bye").replace(/$/, "\nN = 1, P = 2")));
    assert.deepEqual(saved(), [[["M", "Bye, world"], rows[0][1]], rows[1], [], [["N", "1"], ["P", "2"]]]);
    display.checkUndo();
    display.checkSaved();
});

test("a row of a Repeater that was not edited keeps its macros, also if another one looks the same or if it has a line break", t => {
    const edit = (rows, change) => {
        const { saved, configure } = openRows(t, rows);
        configure(change);
        return saved();
    };
    // both are shown as "NOTE = west, DEST = A"
    const one = [["NOTE", "west, DEST = A"]], two = [["NOTE", "west"], ["DEST", "A"]];
    const lines = [["LABEL", "Multi\nline"], ["P", "EAST"]];
    const [x, y, z] = ["x", "y", "z"].map(value => [["X", value]]);
    for (const kept of [[one, two], [two, one], [lines], [lines, one, two]]) {
        assert.deepEqual(edit([...kept, x], text => text.replace("x", "z")), [...kept, z]);
        assert.deepEqual(edit([x, ...kept], text => text.replace("x", "z")), [z, ...kept]);
        assert.deepEqual(edit([x, ...kept, y], text => text.replace("X = x\n", "").replace("y", "z")), [...kept, z]);
        assert.deepEqual(edit([x, ...kept], text => `${text.replace("x", "z")}\nX = y`), [z, ...kept, y]);
        assert.deepEqual(edit([...kept, x], text => `X = x\n${text.replace("\nX = x", "")}`), [x, ...kept]);
    }
    assert.deepEqual(edit([x, one, two, y], text => text.replace("x", "z").replace("west", "east").replace("y", "z")), [z, [["NOTE", "east"], ["DEST", "A"]], two, z]);
    assert.deepEqual(edit([one, x], text => `${text}\n${text}`), [one, x, one, x]);
    assert.deepEqual(edit([one, [], two], text => `${text}\n`), [one, [], two, []]);
    assert.deepEqual(edit([one, two], () => ""), [[]]);
});
