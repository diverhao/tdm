const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { openDisplay, widgetTdl, editing, operating } = require("./support/renderer.cjs");
const { rendererWindowState } = require("../dist/rendererProcess/windows/DisplayWindow/WindowState");

globalThis.resizeTo ??= () => {};

const label = (key, left, top, text = key, fields = {}) =>
    widgetTdl("Label", `Label_${key}`, { style: { left, top, width: 10, height: 10 }, text: { text }, ...fields });
const repeater = (key, left, widgetKeys, rows = 2) => widgetTdl("Repeater", `Repeater_${key}`, {
    style: { left, top: 0, width: 100, height: 100 }, widgetKeys,
    widgetsMacros: Array.from({ length: rows }, (_, ii) => [["ID", `${ii + 1}`]]),
});

function open(widgets) {
    const display = openDisplay(widgets, { mode: editing });
    const manager = display.root.getWidgetsManager();
    display.root.getDisplayWindowClient().getTdlFolder = () => "/a";
    const all = () => [...manager.getBaseWidgets().values()].filter(widget => widget !== undefined);
    return {
        ...display, manager, all,
        setMode: mode => display.root.getWindowModeController().setMode(mode, false, true),
        keys: () => [...manager.getBaseWidgets().keys()],
        texts: () => all().filter(widget => widget.getType() === "Label" && !widget.isHidden()).map(widget => widget.getText().text),
    };
}

/** Run the effects of the first drawing of a Repeater, the inner element first as React does. */
function mount(widget) {
    const effects = [];
    const useEffect = React.useEffect;
    React.useEffect = effect => effects.push(effect);
    try {
        widget.updateAllStyleAndText();
        widget._ElementArea({});
        widget._ElementRaw();
    } finally {
        React.useEffect = useEffect;
    }
    effects.forEach(effect => effect());
}

test("rule values that are not text do not stop the rows", async () => {
    const display = open([repeater("r", 0, ["Label_t"]), label("t", 10, 10)]);
    const values = ["row $(ID)", 100, undefined];
    // a rule that was just added holds the plain value of the property
    display.get("Label_t").getRulesTdl = () => values.map((propertyValue, ii) =>
        ({ id: `${ii}`, boolExpression: "$(ID) == 1", propertyName: "Text", propertyValue }));
    await display.setMode(operating);
    const rows = display.all().filter(widget => widget.getType() === "Label");
    assert.equal(rows.length, 2);
    const rules = rows[1].getRulesTdl();
    assert.equal(rules[0].boolExpression, "2 == 1");
    assert.deepEqual(rules.map(rule => rule.propertyValue), ["row 2", "100", undefined]);
});

test("the macros of a row reach the actions of a button, also of one without a label", async () => {
    const button = widgetTdl("ActionButton", "ActionButton_b", {
        style: { left: 10, top: 10, width: 10, height: 10 }, text: { text: "open $(ID)" }, channelNames: ["pv$(ID)"],
        actions: [
            { type: "OpenDisplay", label: "", fileName: "$(ID).tdl", externalMacros: [["A", "b"]], useParentMacros: false, openInSameWindow: false },
            { type: "WritePV", label: "set $(ID)", channelName: "pv$(ID)", channelValue: "$(ID)", confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" },
        ],
    });
    const display = open([repeater("r", 0, ["ActionButton_b"]), button]);
    delete display.get("ActionButton_b").getActions()[0].label;
    await display.setMode(operating);
    const rows = display.all().filter(widget => widget.getType() !== "Repeater").map(widget => widget.getTdlCopy(false));
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[1].actions.map(action => action.fileName ?? action.channelName), ["2.tdl", "pv2"]);
    assert.deepEqual(rows[1].actions[0].externalMacros, [["A", "b"], ["ID", "2"]]);
    assert.deepEqual(rows[1].text.text, "open 2");
    assert.deepEqual(rows[1].channelNames, ["pv2"]);
});

test("operating and editing again leaves no generated widgets behind", async () => {
    const invalid = label("bad", 40, 10);
    invalid.channelNames = [12];
    const widgets = [
        repeater("r", 0, ["EmbeddedDisplay_e", "Label_t"]),
        widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_e", {
            style: { left: 10, top: 10, width: 20, height: 20 },
            displays: [{ name: "a", tdlFileName: "a.tdl", macros: [], isWebpage: false }],
        }),
        label("t", 10, 10, "row $(ID)"), invalid,
    ];
    const display = open(widgets);
    // the error box of the invalid widget is a template, too
    const errorBoxKey = display.all().find(widget => widget.getType() === "ErrorBox").getWidgetKey();
    display.get("Repeater_r").getTemplateWidgetKeys().push(errorBoxKey);
    const before = display.keys();
    const saved = display.manager.getWidgetsForSave().size;
    for (let cycle = 0; cycle < 3; cycle++) {
        await display.setMode(operating);
        for (const { event, data } of display.requests.splice(0)) {
            if (event !== "read-embedded-display-tdl") continue;
            const { currentTdlFolder, ...reply } = data;
            const child = label("child", 0, 0, "child $(ID)");
            const tdl = { Canvas: structuredClone(require("../dist/common/types/type_widget_tdl").defaultCanvasTdl), Label_child: child };
            display.manager.getWidget(data.widgetKey)?.loadDisplayFromTdl({ ...reply, tdl, fullTdlFileName: "/a/a.tdl" });
        }
        assert.deepEqual(display.texts().sort(), ["child $(ID)", "child $(ID)", "row 1", "row 2"]);
        display.get("Repeater_r").jobsAsOperatingModeBegins();
        assert.equal(display.manager.getWidgetsForSave().size, saved);
        await display.setMode(editing);
        assert.deepEqual(display.keys(), before);
        assert.equal(display.manager.getWidgetsForSave().size, saved);
        assert.deepEqual([...display.manager.getWidgetsToRedraw()].filter(key => !display.manager.getWidget(key, true)), []);
    }
    await display.setMode(operating);
    display.manager.removeBaseWidget("Repeater_r", false);
    assert.deepEqual(display.keys(), []);
});

test("a Group with tabs can be the template of a row", async () => {
    const group = widgetTdl("Group", "Group_g", {
        style: { left: 0, top: 0, width: 90, height: 90 },
        items: [["one", "Label_a"], ["two", "Label_b"]].map(([name, key]) => ({ name, backgroundColor: "red", widgetKeys: [key] })),
    });
    const display = open([repeater("r", 0, ["Group_g", "Label_a", "Label_b"]), group, label("a", 10, 10, "a$(ID)"), label("b", 10, 10, "b$(ID)")]);
    await display.setMode(operating);
    assert.deepEqual(display.texts(), ["a1", "a2"]);
    const [first] = display.all().filter(widget => widget.getType() === "Group");
    first.setSelectedItem(first.getItems()[1]);
    first.updateAppearance();
    assert.deepEqual(display.texts(), ["b1", "a2"]);
    const widget = display.get("Repeater_r");
    widget.hide(false);
    assert.deepEqual(display.texts(), []);
    widget.unhide(false);
    assert.deepEqual(display.texts(), ["b1", "a2"]);
    await display.setMode(editing);
    assert.deepEqual(display.texts(), ["a$(ID)"]);
});

test("the widgets of a row keep the lines of their template", async () => {
    const at = (key, top) => label(key, 10, top);
    const box = (key, top, height, widgetKeys) => {
        const tdl = repeater(key, 0, widgetKeys);
        return { ...tdl, style: { ...tdl.style, top, height }, text: { ...tdl.text, gap: 5 } };
    };
    const tops = async (...widgets) => {
        const display = open(widgets);
        await display.setMode(operating);
        const result = display.all().filter(widget => widget.getType() !== "Repeater").map(widget => widget.getStyle().top);
        await display.setMode(editing);
        assert.deepEqual(display.all().map(widget => widget.getStyle().top), widgets.map(({ style }) => style.top));
        return result;
    };
    assert.deepEqual(await tops(box("r", 0, 100, ["Label_a", "Label_b"]), at("a", 20), at("b", 20)), [5, 5, 20, 20]);
    // from 20 to 60, and a gap of 5
    assert.deepEqual(await tops(box("r", 0, 100, ["Label_a", "Label_b"]), at("a", 20), at("b", 50)), [5, 35, 50, 80]);
    const group = widgetTdl("Group", "Group_g", { style: { left: 0, top: 10, width: 90, height: 60 }, items: [{ name: "1", backgroundColor: "red", widgetKeys: ["Label_a", "Label_b"] }] });
    assert.deepEqual(await tops(box("r", 0, 100, ["Group_g", "Label_a", "Label_b"]), group, at("a", 15), at("b", 40)), [5, 10, 35, 70, 75, 100]);
    // a Repeater below a label, its rows are 15 apart
    const nested = await tops(box("r", 0, 200, ["Label_a", "Repeater_i", "Label_b"]), at("a", 10), box("i", 30, 50, ["Label_b"]), at("b", 40));
    assert.deepEqual(nested.sort((a, b) => a - b), [5, 30, 45, 80, 105, 120]);
});

test("template widgets follow a Repeater that was hidden during operation", async () => {
    const display = open([repeater("r", 0, ["Label_t"]), label("t", 10, 10)]);
    await display.setMode(operating);
    display.get("Repeater_r").hide(false);
    await display.setMode(editing);
    assert.equal(display.get("Label_t").isHidden(), true);
});

test("the rows of an old file are visible although it was saved with hidden templates", async () => {
    const hidden = { style: { left: 10, top: 10, width: 10, height: 10, display: "none" } };
    const { widgetsMacros, ...old } = repeater("r", 0, ["Label_t"]);
    const display = open([{ ...old, type: "Table", macros: widgetsMacros }, label("t", 10, 10, "row $(ID)", hidden)]);
    await display.setMode(operating);
    assert.deepEqual(display.texts(), ["row 1", "row 2"]);
    await display.setMode(editing);
    assert.deepEqual(display.texts(), ["row $(ID)"]);

    // a Repeater on a closed tab stays hidden with its templates
    const closed = open([repeater("r", 0, ["Label_t"]), label("t", 10, 10, "t", hidden)]);
    closed.get("Repeater_r").hide(false);
    await closed.setMode(operating);
    await closed.setMode(editing);
    assert.equal(closed.get("Label_t").isHidden(), true);
});

test("a Repeater touches only its own group names and dead ones", () => {
    const display = open([
        repeater("1", 0, []), label("a", 10, 10, "a", { groupNames: ["repeater_group_old", "group-user"] }),
        repeater("2", 200, []), label("b", 210, 10),
    ]);
    mount(display.get("Repeater_1"));
    mount(display.get("Repeater_2"));
    mount(display.get("Repeater_1"));
    const names = [display.get("Repeater_1"), display.get("Repeater_2")].map(widget => widget.getGroupName());
    assert.deepEqual(display.get("Label_a").getGroupNames(), ["group-user", names[0]]);
    assert.deepEqual(display.get("Label_b").getGroupNames(), [names[1]]);
    assert.deepEqual(display.get("Repeater_2").getTemplateWidgetKeys(), ["Label_b"]);
});

test("selecting a Repeater keeps its place in the display unless it covers its templates", () => {
    const background = widgetTdl("Rectangle", "Rectangle_b", { style: { left: -10, top: -10, width: 200, height: 200 } });
    const behind = open([background, repeater("r", 0, []), label("t", 10, 10)]);
    mount(behind.get("Repeater_r"));
    assert.deepEqual(behind.keys(), ["Rectangle_b", "Repeater_r", "Label_t"]);

    const covering = open([background, label("t", 10, 10), repeater("r", 0, [])]);
    mount(covering.get("Repeater_r"));
    assert.deepEqual(covering.keys(), ["Repeater_r", "Rectangle_b", "Label_t"]);

    const drawn = open([background, repeater("r", 0, [])]);
    drawn.root.getWindowState().setState(rendererWindowState.creatingWidget);
    drawn.get("Repeater_r").simpleSelect(false);
    mount(drawn.get("Repeater_r"));
    assert.deepEqual(drawn.keys(), ["Repeater_r", "Rectangle_b"]);
});

test("a rotated template above the canvas keeps the distance of the rows that the gap in the file belongs to", async () => {
    const frame = repeater("r", 0, [], 3);
    Object.assign(frame.style, { top: -180, height: 390 });
    frame.text.gap = 10;
    // The visible rectangle is 25 wide and ends above y=0.
    const text = label("t", 0, 0);
    Object.assign(text.style, { left: -5, top: -120, width: 110, height: 25, transform: "rotate(90deg)" });
    const display = open([frame, text]);
    await display.setMode(operating);
    const rows = display.all().filter(w => w.getType() === "Label");
    assert.deepEqual(rows.map(w => w.getStyle().top), [-170, -135, -100], "25 and the gap");
    await display.setMode(editing);
    assert.equal(display.get("Label_t").getStyle().top, -120);
});

test("coincident Repeaters keep the outer loop and the inner loop on every edit", async () => {
    const outer = repeater("outer", 0, ["Repeater_inner", "Label_t"]);
    outer.widgetsMacros = [[["P", "A"]], [["P", "B"]]];
    const inner = repeater("inner", 0, ["Label_t"]);
    for (const frames of [[outer, inner], [inner, outer]]) {
        const display = open([...frames, label("t", 10, 10, "$(P)$(ID)")]);
        for (let i = 0; i < 3; i++) {
            for (const frame of frames) mount(display.get(frame.widgetKey));
            assert.deepEqual(display.get("Repeater_inner").getTemplateWidgetKeys(), ["Label_t"]);
            await display.setMode(operating);
            assert.deepEqual(display.texts(), ["A1", "A2", "B1", "B2"]);
            await display.setMode(editing);
        }
    }
});

test("a control between templates stays between them in the row that it touches", async () => {
    const fixed = label("fixed", 10, 5);
    fixed.style.width = 200;
    const display = open([repeater("r", 0, []), label("a", 5, 5, "a$(ID)"), fixed, label("b", 40, 5, "b$(ID)")]);
    await display.setMode(operating);
    assert.deepEqual(display.texts(), ["a1", "fixed", "a2", "b1", "b2"]);
    await display.setMode(editing);
    assert.deepEqual(display.texts(), ["a$(ID)", "fixed", "b$(ID)"]);
});

test("row aliases extend the parent once and navigation does not accumulate inherited macros", async () => {
    const frame = repeater("r", 0, ["ActionButton_b"]);
    const chain = [["DEVICE", "$(ALIAS)"], ["ALIAS", "${P}"], ["P", "$(P)1"]];
    frame.widgetsMacros = [chain, chain.toReversed(), [chain[1], chain[2], chain[0]]];
    const button = widgetTdl("ActionButton", "ActionButton_b", {
        channelNames: ["$(DEVICE)"], style: { left: 10, top: 10, width: 20, height: 20 },
        actions: [{ type: "OpenDisplay", label: "", fileName: "$(DEVICE).tdl", externalMacros: [], useParentMacros: true, openInSameWindow: false }],
    });
    const display = openDisplay([frame, button], { mode: editing, externalMacros: [["P", "SYS"], ["AREA", "A"]] });
    await display.root.getWindowModeController().setMode(operating, false, true);
    const buttons = [...display.root.getWidgetsManager().getBaseWidgets().values()].filter(w => w?.getType() === "ActionButton");
    assert.equal(buttons.length, 3);
    for (const b of buttons) {
        assert.deepEqual(b.getChannelNames(), ["SYS1"]);
        const { tdlFileName, macros } = b.resolveDisplayFile(b.getActions()[0]);
        assert.equal(tdlFileName, "SYS1.tdl");
        for (const name of ["DEVICE", "ALIAS", "AREA"]) assert.equal(macros.filter(([key]) => key === name).length, 1);
    }
});

test("a dollar in a rule PV does not hide an ordinary row substitution", async () => {
    const text = label("t", 10, 10);
    text.rules = [{ id: "1", boolExpression: "[$(ID):DESC$] == 1", propertyName: "Text", propertyValue: "$(ID) costs $5" }];
    const display = open([repeater("r", 0, ["Label_t"]), text]);
    await display.setMode(operating);
    const rows = display.all().filter(w => w.getType() === "Label");
    const [rule] = rows[1].getRulesTdl();
    assert.deepEqual([rule.boolExpression, rule.propertyValue], ["[2:DESC$] == 1", "2 costs $5"]);
});

test("a turned template whose place in the file is inside the frame stays a template", async () => {
    for (const transform of ["rotate(0deg)", "rotate(90deg)", "rotate(45deg)"]) {
        const text = label("t", 20, 15);
        Object.assign(text.style, { width: 100, height: 20, transform });
        const frame = repeater("r", 0, ["Label_t"], 3);
        Object.assign(frame.style, { width: 300, height: 50 });
        const display = open([frame, text]);
        await display.setMode(operating);
        await display.setMode(editing);
        display.root.getWidgetsManager().refreshRepeaters();
        assert.deepEqual(display.get("Repeater_r").getTdlCopy(false).widgetKeys, ["Label_t"], transform);
    }
});

test("a row is only behind a later widget that is over the template and over this row", async () => {
    const panel = (key, left, top, width, height) => widgetTdl("Rectangle", `Rectangle_${key}`, { style: { left, top, width, height } });
    const frame = repeater("r", 0, ["Label_t"], 4);
    Object.assign(frame.style, { left: 0, top: 0, width: 200, height: 40 });
    const template = label("t", 10, 10);
    Object.assign(template.style, { width: 100, height: 20 });
    const order = async (...later) => {
        const display = open([frame, template, ...later]);
        await display.setMode(operating);
        const rows = display.all();
        return rows.map(widget => widget.getType() === "Label" ? widget.getStyle().top : widget.getWidgetKey().split("_")[1]);
    };
    const [, ...tops] = await order();
    const [first, ...others] = tops;
    const over = panel("over", 90, -5, 50, first + 20), below = panel("below", 0, 45, 200, 300), side = panel("side", 150, -5, 40, 30);
    assert.deepEqual(await order(below), ["r", "below", ...tops]);
    assert.deepEqual(await order(over), ["r", first, "over", ...others]);
    assert.deepEqual(await order(over, below), ["r", first, "over", "below", ...others], "the panel does not lie over the frame");
    assert.deepEqual(await order(side, below), ["r", "side", "below", ...tops], "it does not touch a row");
});
