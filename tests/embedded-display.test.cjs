const assert = require("node:assert/strict");
const { mock, test } = require("node:test");
const { openDisplay, widgetTdl, definitions, editing, operating } = require("./support/renderer.cjs");
const { DisplayWindowEmbeddedDisplay } = require("../dist/mainProcess/windows/DisplayWindow/DisplayWindowEmbeddedDisplay");
const { verifyIpcDispWinToMainProcEvent, verifyIpcMainProcToDispWinEvent } = require("../dist/common/types/IpcEventArgType");

globalThis.resizeTo ??= () => {};

const file = (widgets, canvas = {}) => {
    const tdl = { Canvas: { ...structuredClone(definitions.defaultCanvasTdl), ...canvas } };
    for (const widget of structuredClone(widgets)) tdl[widget.widgetKey] = widget;
    return tdl;
};
const tab = (tdlFileName, fields = {}) => ({ name: tdlFileName, tdlFileName, macros: [], isWebpage: false, ...fields });
const embedded = (key, displays, fields = {}) =>
    widgetTdl("EmbeddedDisplay", `EmbeddedDisplay_${key}`, { style: { left: 0, top: 0, width: 200, height: 200 }, displays, ...fields });
const label = (key, style, text = key) => widgetTdl("Label", `Label_${key}`, { style, text: { text } });

/** A display in operating mode. The test answers the requests for files itself. */
async function openWith(widgets, windowFileName = "/a/window.tdl", options = {}) {
    const display = openDisplay(widgets, { ...options, mode: editing });
    Object.assign(display.root.getDisplayWindowClient(), { getTdlFileName: () => windowFileName, getTdlFolder: () => "/a" });
    const manager = display.root.getWidgetsManager();
    const takeRequests = () => display.requests.splice(0).filter(({ event }) => event === "read-embedded-display-tdl").map(({ data }) => {
        verifyIpcDispWinToMainProcEvent("read-embedded-display-tdl", data);
        return data;
    });
    const reply = (request, tdl) => {
        const { currentTdlFolder, ...data } = request;
        if (tdl) Object.assign(data, { tdl: structuredClone(tdl), fullTdlFileName: `/a/${request.tdlFileName}` });
        verifyIpcMainProcToDispWinEvent("read-embedded-display-tdl-reply", data);
        manager.getWidget(request.widgetKey)?.loadDisplayFromTdl(data);
    };
    const setMode = mode => display.root.getWindowModeController().setMode(mode, false, true);
    const keys = () => [...manager.getBaseWidgets().keys()];
    const children = widget => widget.getChildWidgetKeys().map(key => manager.getBaseWidget(key));
    const texts = () => keys().map(key => manager.getBaseWidget(key)).filter(widget => widget?.getType() === "Label" && !widget.isHidden())
        .map(widget => widget.getText().text);
    await setMode(operating);
    return { ...display, manager, takeRequests, reply, setMode, keys, children, texts };
}

test("only the reply for the tab that is selected now is shown", async () => {
    const display = await openWith([embedded("e", [tab("slow.tdl"), tab("fast.tdl"), tab("http://host/", { isWebpage: true })])]);
    const widget = display.get("EmbeddedDisplay_e");
    widget.selectTab(1);
    const [slow, fast] = display.takeRequests();
    display.reply(fast, file([label("fast")]));
    display.reply(slow, file([label("slow")]));
    assert.deepEqual(display.texts(), ["fast"]);

    widget.selectTab(0);
    const [late] = display.takeRequests();
    widget.selectTab(2);
    display.reply(late, file([label("slow")]));
    assert.deepEqual(display.texts(), [], "a web page replaces the widgets");

    widget.selectTab(0);
    const [tooLate] = display.takeRequests();
    await display.setMode(editing);
    display.reply(tooLate, file([label("slow")]));
    assert.deepEqual(display.keys(), ["EmbeddedDisplay_e"], "nothing is added to the editor");
});

test("a local web page can have a # in its file name, a URL keeps its fragment", async () => {
    for (const [name, address] of [
        ["/a/page.html#2.html", "/a/page.html%232.html"],
        ["C:\\a\\sheet#2.html", "file:///C:/a/sheet%232.html"],
        ["file:///a/page%232.html#section", "file:///a/page%232.html#section"],
        ["about:blank#section", "about:blank#section"],
        ["/a/manual.html#vacuum", "/a/manual.html#vacuum"],
        ["/a/manual.html?page=2", "/a/manual.html?page=2"],
        ["/a/viewer.html?file=/docs/manual.pdf", "/a/viewer.html?file=/docs/manual.pdf"],
        ["/a/index.html#chapter/intro.html", "/a/index.html#chapter/intro.html"],
    ]) {
        const display = await openWith([embedded("e", [tab(name, { isWebpage: true })])]);
        const frame = display.get("EmbeddedDisplay_e");
        assert.equal(frame._ElementWebpage().props.src, address);
        assert.equal(frame.getTdlCopy(false).displays[0].tdlFileName, name);
    }
});

test("a second reply to the same request does not replace the widgets that are shown", async () => {
    const display = await openWith([embedded("e", [tab("one.tdl")])]);
    const [request] = display.takeRequests();
    display.reply(request, file([label("one")]));
    const [shown] = display.children(display.get("EmbeddedDisplay_e"));
    display.reply(request, file([label("one")]));
    assert.deepEqual(display.children(display.get("EmbeddedDisplay_e")), [shown]);
});

test("a file that was asked for when the connection was lost is asked for again", async () => {
    const display = await openWith([embedded("e", [tab("one.tdl"), tab("two.tdl")])]);
    const widget = display.get("EmbeddedDisplay_e");
    const [one] = display.takeRequests();
    display.reply(one, file([label("one")]));
    widget.handleIpcReconnected();
    assert.deepEqual(display.takeRequests(), [], "nothing was lost");

    widget.selectTab(1, false, true);
    const [lost] = display.takeRequests();
    widget.handleIpcReconnected();
    const [two] = display.takeRequests();
    assert.equal(two.tdlFileName, "two.tdl");
    display.reply(lost, file([label("lost")]));
    display.reply(two, file([label("two")]));
    assert.deepEqual(display.texts(), ["two"]);
});

test("the main process returns the request number, also when the file cannot be read", async () => {
    const replies = [];
    const agent = {
        sendFromMainProcess: (event, data) => { verifyIpcMainProcToDispWinEvent(event, data); replies.push(data); },
        getWindowAgentsManager: () => ({ getMainProcess: () => ({ getProfiles: () => ({ getSelectedProfile: () => undefined }) }) }),
    };
    await new DisplayWindowEmbeddedDisplay(agent).handleReadEmbeddedDisplayTdl({
        displayWindowId: "1-1", widgetKey: "EmbeddedDisplay_e", requestNumber: 7, tdlFileName: "missing.tdl",
        currentTdlFolder: __dirname, macros: [],
    });
    assert.equal(replies.length, 1);
    assert.equal(replies[0].requestNumber, 7);
    assert.equal(replies[0].tdl, undefined);
});

test("a tab that cannot be loaded shows only the error text", async () => {
    const display = await openWith([embedded("e", [tab("good.tdl"), tab("bad.tdl")])]);
    const widget = display.get("EmbeddedDisplay_e");
    const noCanvas = file([label("x")]);
    delete noCanvas.Canvas;
    for (const bad of [undefined, noCanvas]) {
        widget.selectTab(0, true);
        display.reply(display.takeRequests().at(-1), file([label("good")]));
        assert.deepEqual(display.texts(), ["good"]);
        widget.selectTab(1);
        display.reply(display.takeRequests()[0], bad);
        assert.deepEqual(display.texts(), []);
        assert.equal(widget.getLoadingText(), "Failed to load bad.tdl");
    }
});

test("one invalid entry does not stop the other widgets of the file", async () => {
    const display = await openWith([embedded("e", [tab("a.tdl")])]);
    const noKey = label("no key");
    delete noKey.widgetKey;
    display.reply(display.takeRequests()[0], { ...file([label("good")]), empty: null, noType: {}, noKey });
    assert.deepEqual(display.texts(), ["good", "no key"]);
    assert.equal(display.get("EmbeddedDisplay_e").getLoadingText(), "");
});

function backgroundOf(widget) {
    const React = require("react");
    const effects = ["useEffect", "useLayoutEffect"].map(name => mock.method(React, name, () => {}));
    try {
        return widget._ElementRaw().props.children[0].props.style.backgroundColor;
    } finally {
        effects.forEach(effect => effect.mock.restore());
    }
}

test("only loaded content supplies a background, and the legacy widget color survives saving", async () => {
    const backgroundColor = "rgba(9,9,9,1)";
    const legacy = embedded("e", [tab("a.tdl"), tab("bad.tdl")], { style: { backgroundColor } });
    delete legacy.text.transparent;
    legacy.rules = [{ id: "old", boolExpression: "[oldPV] > 0", propertyName: "Background Color", propertyValue: "rgba(9,8,7,1)" }];
    const display = await openWith([
        legacy,
        embedded("empty", []),
        embedded("web", [tab("http://host/", { isWebpage: true })], { style: { backgroundColor } }),
    ]);
    const frame = display.get("EmbeddedDisplay_e");
    const web = display.get("EmbeddedDisplay_web");
    assert.equal(frame.getText().transparent, false);
    assert.equal(frame.getRules().getRules().length, 0);
    assert.equal(backgroundOf(frame), "transparent", "waiting for the first file");
    assert.equal(backgroundOf(display.get("EmbeddedDisplay_empty")), "transparent");
    const canvasStyle = { ...definitions.defaultCanvasTdl.style, backgroundColor: "rgba(1,2,3,0.5)" };
    display.reply(display.takeRequests()[0], file([], { style: canvasStyle }));
    assert.equal(backgroundOf(frame), canvasStyle.backgroundColor);
    assert.equal(backgroundOf(web), "rgba(255,255,255,1)");
    assert.equal(frame.getTdlCopy(false).style.backgroundColor, backgroundColor);
    frame.selectTab(1);
    assert.equal(backgroundOf(frame), canvasStyle.backgroundColor, "the previous file is still shown");
    display.reply(display.takeRequests()[0], undefined);
    assert.equal(backgroundOf(frame), "transparent", "the failed tab has no background");
    frame.selectTab(0);
    display.reply(display.takeRequests()[0], file([], { style: canvasStyle }));
    assert.equal(backgroundOf(frame), canvasStyle.backgroundColor);
    await display.setMode(editing);
    for (const widget of [frame, web]) {
        assert.equal(backgroundOf(widget), "transparent");
        assert.equal(widget.getTdlCopy(false).style.backgroundColor, backgroundColor);
    }
    // the rule has no effect, but it stays in the file
    assert.deepEqual(frame.getTdlCopy(false).rules, legacy.rules);
});

test("Transparent hides only the child canvas and can change by rule without reloading", async () => {
    const rules = [{ id: "show", boolExpression: "[show] == 1", propertyName: "Transparent", propertyValue: "false" }];
    const display = await openWith([embedded("e", [tab("a.tdl")], { text: { transparent: true }, rules })]);
    const frame = display.get("EmbeddedDisplay_e");
    const content = file([label("visible")]);
    display.reply(display.takeRequests()[0], content);
    for (const show of [0, 1, 0]) {
        display.values.show = show;
        assert.equal(backgroundOf(frame), show ? content.Canvas.style.backgroundColor : "transparent");
        assert.deepEqual(display.texts(), ["visible"]);
        assert.equal(frame.getTdlCopy(false).text.transparent, true);
    }
    assert.deepEqual(display.takeRequests(), []);
});

test("a Group and a Repeater work inside an embedded display", async () => {
    const position = { left: 10, top: 30, width: 20, height: 20 };
    const content = file([
        widgetTdl("Group", "Group_g", {
            style: { left: 0, top: 0, width: 100, height: 100 },
            items: [["one", "Label_a"], ["two", "Label_b"]].map(([name, key]) => ({ name, backgroundColor: "red", widgetKeys: [key, "Label_missing"] })),
        }),
        label("a", position), label("b", position),
        widgetTdl("Repeater", "Repeater_r", {
            style: { left: 100, top: 100, width: 100, height: 100 },
            widgetKeys: ["Label_t"], widgetsMacros: [[["ID", "1"]], [["ID", "2"]]],
        }),
        label("t", { ...position, left: 110, top: 110 }, "row $(ID)"),
        label("z", { ...position, left: 150 }),
    ]);
    const display = await openWith([embedded("e", [tab("a.tdl")]), label("after")]);
    const widget = display.get("EmbeddedDisplay_e");
    for (let cycle = 0; cycle < 3; cycle++) {
        display.reply(display.takeRequests()[0], content);
        assert.deepEqual(display.texts(), ["a", "z", "row 1", "row 2", "after"]);

        const group = display.children(widget).find(child => child?.getType() === "Group");
        assert.deepEqual(group.getItems().map(item => item.getWidgetKeys().length), [1, 1]);
        group.setSelectedItem(group.getItems()[1]);
        group.updateAppearance();
        assert.deepEqual(display.texts(), ["b", "z", "row 1", "row 2", "after"]);
        widget.hide(false);
        assert.deepEqual(display.texts(), ["after"]);
        widget.unhide(false);
        assert.deepEqual(display.texts(), ["b", "z", "row 1", "row 2", "after"], "the other tab stays hidden");

        assert.deepEqual([...display.manager.getWidgetsForSave().keys()], ["Canvas", "EmbeddedDisplay_e", "Label_after"]);
        await display.setMode(editing);
        assert.deepEqual(display.keys(), ["EmbeddedDisplay_e", "Label_after"]);
        await display.setMode(operating);
    }
});

test("Repeaters inside each other leave nothing behind, whichever is in front", async () => {
    const repeater = (key, size, widgetKeys) => widgetTdl("Repeater", `Repeater_${key}`, {
        style: { left: 0, top: 0, width: size, height: size }, widgetKeys, widgetsMacros: [[[key, "1"]], [[key, "2"]]],
    });
    const outer = repeater("A", 100, ["Repeater_B", "Label_t"]), inner = repeater("B", 50, ["Label_t"]);
    const template = label("t", { left: 10, top: 10, width: 10, height: 10 }, "$(A)$(B)");
    for (const repeaters of [[outer, inner], [inner, outer]]) {
        const display = await openWith([embedded("e", [tab("a.tdl"), tab("b.tdl")])]);
        display.reply(display.takeRequests()[0], file([...repeaters, template]));
        assert.deepEqual(display.texts(), ["11", "12", "21", "22"]);
        display.get("EmbeddedDisplay_e").selectTab(1);
        display.reply(display.takeRequests()[0], file([label("b")]));
        assert.equal(display.keys().length, 2);
        assert.deepEqual(display.texts(), ["b"]);
    }
});

test("a widget without a place in a hand-written file is where it is when the file is opened directly", async () => {
    const { left, top } = definitions.defaultLabelTdl.style;
    const noPlace = label("a");
    delete noPlace.style.left;
    delete noPlace.style.top;
    const content = file([noPlace]);
    delete content.Canvas.type;
    const display = await openWith([embedded("e", [tab("a.tdl")], { style: { left: 10, top: 20 } })]);
    display.reply(display.takeRequests()[0], content);
    const [text] = display.children(display.get("EmbeddedDisplay_e")).map(widget => widget.getStyle());
    assert.deepEqual([text.left, text.top], [left + 10, top + 20]);
});

test("fitted content is scaled with its lines, and missing sizes get their defaults", async () => {
    const line = widgetTdl("Polyline", "Polyline_p", { pointsX: [0, 100], pointsY: [0, 100] });
    const noFontSize = label("a", { left: 100, top: 40, width: 80, height: 20 });
    delete noFontSize.style.fontSize;
    const canvas = { style: { ...definitions.defaultCanvasTdl.style, width: 400, height: 400 } };
    const defaultFontSize = definitions.defaultLabelTdl.style.fontSize;
    for (const [resize, factor] of [["none", 1], ["fit", 0.5]]) {
        const display = await openWith([embedded("e", [tab("a.tdl")], { style: { left: 10, top: 10, width: 200, height: 200 }, text: { resize } })]);
        display.reply(display.takeRequests()[0], file([line, noFontSize], canvas));
        const [polyline, text] = display.children(display.get("EmbeddedDisplay_e")).map(widget => widget.getStyle());
        assert.deepEqual([polyline.width, polyline.height], [100 * factor, 100 * factor]);
        assert.deepEqual([text.left, text.top, text.width, text.height], [100, 40, 80, 20].map((value, ii) => value * factor + (ii < 2 ? 10 : 0)));
        assert.equal(text.fontSize, defaultFontSize * factor);
    }
});

test("an XY plot in an embedded display keeps a channel that is used twice", async () => {
    const plot = widgetTdl("XYPlot", "XYPlot_p", { channelNames: ["x", "y1", "x", "y2"] });
    const yAxis = structuredClone(definitions.defaultXYPlotYAxis);
    plot.yAxes = [yAxis, structuredClone(yAxis)];
    const display = await openWith([embedded("e", [tab("a.tdl")])]);
    display.reply(display.takeRequests()[0], file([plot]));
    assert.deepEqual(display.children(display.get("EmbeddedDisplay_e"))[0].getChannelNames(), ["x", "y1", "x", "y2"]);
});

test("an invalid widget leaves no error box behind", async () => {
    const invalid = label("bad");
    invalid.channelNames = [12];
    const display = await openWith([embedded("e", [tab("a.tdl"), tab("b.tdl")])]);
    for (const index of [1, 0]) {
        display.reply(display.takeRequests()[0], file([invalid]));
        assert.equal(display.keys().length, 2);
        display.get("EmbeddedDisplay_e").selectTab(index);
    }
    await display.setMode(editing);
    assert.deepEqual(display.keys(), ["EmbeddedDisplay_e"]);
});

test("a display that embeds itself is not loaded without end", async () => {
    const answerAll = (display, contents) => {
        let count = 0;
        for (let requests = display.takeRequests(); requests.length > 0; requests = display.takeRequests()) {
            for (const request of requests) {
                assert.ok(++count < 100, "the requests must end");
                display.reply(request, contents[request.tdlFileName]);
            }
        }
        return count;
    };
    const self = [embedded("e", [tab("window.tdl")])];
    assert.equal(answerAll(await openWith(self), { "window.tdl": file(self) }), 1);

    const a = [label("a"), embedded("e", [tab("b.tdl")])], b = [label("b"), embedded("e", [tab("a.tdl")])];
    const display = await openWith(a, "/a/a.tdl");
    answerAll(display, { "a.tdl": file(a), "b.tdl": file(b) });
    assert.deepEqual(display.texts(), ["a", "b"]);

    // with other macros on purpose
    const row = [label("x"), embedded("e", [tab("row.tdl", { macros: [["N", "2"]] })])];
    const rows = await openWith([embedded("e", [tab("row.tdl", { macros: [["N", "1"]] })])]);
    answerAll(rows, { "row.tdl": file(row) });
    assert.deepEqual(rows.texts(), ["x", "x"]);

    // a tab that opens only after a click
    const second = [label("s"), embedded("e", [tab("other.tdl"), tab("window.tdl")])];
    const clicked = await openWith(second);
    const contents = { "window.tdl": file(second), "other.tdl": file([label("o")]) };
    answerAll(clicked, contents);
    clicked.get("EmbeddedDisplay_e").selectTab(1, false, true);
    answerAll(clicked, contents);
    assert.deepEqual(clicked.texts(), ["s", "s", "o"]);
});

test("a repeated file can extend its prefix until the same effective value is seen again", async () => {
    const next = value => embedded("e", [tab("row.tdl", { macros: [["P", value]] })]);
    const display = await openWith([next("X")]);
    for (const [prefix, value] of [["X", "$(P)1"], ["X1", "$(P)1"], ["X11", "X11"]]) {
        const [request] = display.takeRequests();
        assert.equal(request.macros[0][1], prefix);
        display.reply(request, file([label(prefix), next(value)]));
    }
    display.reply(display.takeRequests()[0], file([label("duplicate")]));
    assert.deepEqual(display.texts(), ["X", "X1", "X11"]);
    assert.deepEqual(display.takeRequests(), []);
});

test("a display that embeds itself twice with other macros each time is given up soon", async () => {
    const twice = file(["1", "2"].map(n => embedded(n, [tab("self.tdl", { macros: [["N", `$(N)${n}`]] })])));
    const display = await openWith([embedded("e", [tab("self.tdl", { macros: [["N", "0"]] })])]);
    let numRequests = 0;
    for (let requests = display.takeRequests(); requests.length > 0 && numRequests < 1000; requests = display.takeRequests()) {
        numRequests += requests.length;
        requests.forEach(request => display.reply(request, twice));
    }
    assert.ok(numRequests < 100, `${numRequests} files`);
});

test("a TDL with macros of its own stays a TDL inside a display from a .bob file", async () => {
    const outer = embedded("e", [tab("c.tdl", { macros: [["DEV", "$(SECTOR):QF"]] })]);
    const display = await openWith([outer], undefined, { canvas: { phoebus: true } });
    display.reply(display.takeRequests()[0], file([label("a")], { macros: [["SECTOR", "S1"]] }));
    const [child] = display.children(display.get("EmbeddedDisplay_e"));
    assert.equal(child.getAllMacros().apply("$(DEV)"), "S1:QF");
    assert.equal(child.getAllMacros().isFromPhoebus(), false);
});

test("preview and execute use the same tab aliases and leave the original definitions in the editor", async () => {
    const aliases = [["DEVICE", "$(ALIAS)"], ["ALIAS", "${P}"], ["P", "$(P)1"]];
    const outer = embedded("e", [tab("$(FILE)", { macros: aliases })]);
    const display = openDisplay([outer], { mode: editing, externalMacros: [["FILE", "child.tdl"], ["P", "SYS"]] });
    display.root.getDisplayWindowClient().getTdlFolder = () => "/a";
    const frame = display.get("EmbeddedDisplay_e");
    const [item] = frame.getSidebar().getSidebarEmbeddedDisplayItems().getMembers();
    assert.equal(item.isValidDisplayFile("$(FILE)"), true);
    assert.equal(item.isValidDisplayFile("$(UNKNOWN)"), false);
    frame.openChildTdlFile(0);
    const preview = display.requests.find(r => r.event === "open-tdl-file").data;
    assert.deepEqual(preview.tdlFileNames, ["child.tdl"]);
    assert.deepEqual(preview.macros.slice(0, 3), [["DEVICE", "SYS1"], ["ALIAS", "SYS1"], ["P", "SYS1"]]);
    await display.root.getWindowModeController().setMode(operating, false, true);
    const request = display.requests.find(r => r.event === "read-embedded-display-tdl").data;
    assert.deepEqual(request.macros, preview.macros);
    assert.equal(request.tdlFileName, "child.tdl");
    assert.deepEqual(frame.getTdlCopy(false).displays, outer.displays);
});

test("a tab can extend a prefix provided only by the child Canvas", async () => {
    const rows = [["DEVICE", "$(P)"], ["P", "$(P)1"]];
    for (const macros of [rows, rows.toReversed()]) {
        const display = await openWith([embedded("e", [tab("inner.tdl", { macros })])]);
        const [request] = display.takeRequests();
        assert.deepEqual(request.macros, macros, "the prefix is not known yet");
        display.reply(request, file([label("a")], { macros: [["P", "SYS"]] }));
        const [child] = display.children(display.get("EmbeddedDisplay_e"));
        assert.equal(child.getAllMacros().apply("$(P) / $(DEVICE)"), "SYS1 / SYS1");
    }
});

test("a Phoebus file keeps its own prefix, defaults and escaped literals when embedded", async () => {
    const outer = embedded("e", [tab("inside.tdl", { macros: [["P", "SYS"]] })]);
    const display = await openWith([outer]);
    const child = embedded("i", [tab("\\$(P)-$(P).tdl", { macros: [["P", "$(P):1"], ["Q", "$(P)"], ["F", "$(MISSING=default)"]] })]);
    display.reply(display.takeRequests()[0], file([child], { phoebus: true, macros: [["P", "$(P):inside"]] }));
    const [inner] = display.children(display.get("EmbeddedDisplay_e"));
    assert.equal(inner.getAllMacros().apply("\\$(P) $(P)"), "$(P) SYS:inside");
    const [request] = display.takeRequests();
    assert.equal(request.tdlFileName, "$(P)-SYS:inside.tdl");
    assert.deepEqual(request.macros.slice(0, 3), [["P", "SYS:inside:1"], ["Q", "SYS:inside"], ["F", "default"]]);
});

test("removing an embedded display stops its loading text and removes its widgets", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const display = await openWith([embedded("e", [tab("a.tdl")]), embedded("empty", [])]);
    assert.equal(display.get("EmbeddedDisplay_empty").getLoadingText(), "", "the placeholder of the editor is gone");
    const widget = display.get("EmbeddedDisplay_e");
    t.mock.timers.tick(1000);
    assert.equal(widget.getLoadingText(), "Loading a.tdl");

    display.reply(display.takeRequests()[0], file([label("a"), embedded("inner", [tab("b.tdl")])]));
    display.reply(display.takeRequests()[0], file([label("b")]));
    assert.deepEqual(display.texts(), ["a", "b"]);
    widget.selectTab(0, true);
    display.manager.removeBaseWidget("EmbeddedDisplay_e", false);
    assert.deepEqual(display.keys(), ["EmbeddedDisplay_empty"]);
    t.mock.timers.tick(1000);
    assert.equal(widget.getLoadingText(), "");
});

test("the tab position of the sidebar is the one that the widget reads", () => {
    const display = openDisplay([embedded("e", [])], { mode: editing });
    const sidebar = display.get("EmbeddedDisplay_e").getSidebar();
    sidebar.getSidebarEmbeddedDisplayTabPosition().updateWidget(undefined, "left");
    assert.equal(display.get("EmbeddedDisplay_e").getText().tabPosition, "left");
});

test("loading files with a Repeater again and again leaves no marks of widgets that are gone", async () => {
    const content = isFirst => {
        const repeater = widgetTdl("Repeater", "Repeater_r", { style: { left: 0, top: 0, width: 100, height: 100 }, widgetKeys: ["Label_a", "TextEntry_b"], widgetsMacros: [[["ID", "1"]], [["ID", "2"]]] });
        const templates = [label("a", { left: 10, top: 10, width: 10, height: 10 }), widgetTdl("TextEntry", "TextEntry_b", { style: { left: 30, top: 10, width: 10, height: 10 } })];
        return file(isFirst ? [repeater, ...templates] : [...templates, repeater]);
    };
    const display = await openWith([embedded("e", [tab("a.tdl"), tab("b.tdl")])]);
    for (let i = 0; i < 10; i++) {
        display.reply(display.takeRequests().at(-1), content(i % 2 === 0));
        const marked = [...display.manager.getWidgetsToRedraw()].filter(key => /^(Label|TextEntry)_/.test(key));
        assert.deepEqual(marked.filter(key => display.manager.getBaseWidget(key) === undefined), []);
        display.get("EmbeddedDisplay_e").selectTab((i + 1) % 2);
    }
});
