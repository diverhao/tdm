// The lists in the sidebar, whose entries can be added, moved and deleted: tabs of a Group and of an Embedded Display,
// actions, traces and macros. And the fields of the Canvas.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl, definitions } = require("./support/renderer.cjs");
const { openDisplayPage, preset } = require("./support/display-page.cjs");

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
    click(display, "view-file-symbol", 1);
    assert.deepEqual(requests.at(-1).data.tdlFileNames, ["b.tdl"]);
    click(display, "open-file-symbol", 1);
    const { event, data: { options } } = requests.at(-1);
    assert.deepEqual([event, options.widgetKey, options.itemIndex, options.filterType], ["select-a-file", "EmbeddedDisplay_1", 1, "tdl"]);
    assert.deepEqual(change(() => display.page.act(() => display.get("EmbeddedDisplay_1").handleSelectAFile(options, "/ops/new.tdl"))), ["1.tdlFileName"]);
    assert.equal(display.field("# 1/File").node.value, "/ops/new.tdl");

    change(() => click(display, "↓", 0));
    assert.deepEqual(names(saved()), ["B", "Vacuum", "Web"]);
    change(() => click(display, "↑", 2));
    assert.deepEqual(names(saved()), ["B", "Web", "Vacuum"]);
    change(() => click(display, "add-symbol", 0));
    assert.deepEqual([saved()[3].name, saved()[3].tdlFileName, saved()[3].isWebpage], ["Display-3", "", false]);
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
