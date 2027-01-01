const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { openDisplay, editing, operating, Log } = require("./support/renderer.cjs");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { convertBobPvName } = require("../dist/mainProcess/file/convertBobPvName");
const { parseIaChannelName } = require("../dist/common/Epics");
const { Macros } = require("../dist/common/Macros");
const { removeFolder } = require("./support/remove-folder.cjs");

const widget = (type, content = "") => `<widget type="${type}" version="3.0.0">${content}</widget>`;
const macros = values => `<macros>${Object.entries(values).map(([name, value]) => `<${name}>${value}</${name}>`).join("")}</macros>`;
const label = (text, extra = "") => widget("label", `<text>${text}</text>${extra}`);
const group = (values, content) => widget("group", macros(values) + content);

async function convert(t, content, files = {}, { encoding = "utf-8", outerMacros } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "tdm-phoebus-macros-"));
    t.after(() => removeFolder(dir));
    const all = { "main.bob": content, ...files };
    for (const [name, text] of Object.entries(all)) writeFileSync(join(dir, name), Buffer.from(`<?xml version="1.0" encoding="${encoding}"?><!-- a comment --><display version="2.0.0">${text}</display>`, encoding === "utf-8" ? "utf-8" : "latin1"));
    return (await FileReader.readTdlFile(join(dir, "main.bob"), undefined, undefined, false, [], outerMacros)).tdl;
}

/** The texts of all labels as the operator sees them */
async function texts(t, content, externalMacros = [], files) {
    const { Canvas, ...widgets } = await convert(t, content, files);
    const display = openDisplay(Object.values(widgets), { canvas: Canvas, externalMacros });
    const labels = Object.values(widgets).filter(({ type }) => type === "Label");
    return labels.map(({ widgetKey, text }) => display.get(widgetKey).getAllMacros().apply(text.text));
}

test("groups and other widgets hand their macros to the widgets inside", async t => {
    const content = `${macros({ P: "disp", S: "$(P)s" })}${label("$(P) ${S}")}`
        + group({ P: "$(P):SUB", A: "a", B: "$(A)b", C: "$(D)", D: "late" }, label("$(P) $(A) $(B) $(C)")
            + group({ P: "$(P):SUB2", A: "inner" }, label("$(P) $(A) $(B) $(S)"))
            + label("$(P)", macros({ P: "$(P)!" })) + label("$(P)"))
        + widget("tabs", `${macros({ P: "tab $(P)" })}<tabs><tab><name>1</name><children>${label("$(P)")}</children></tab></tabs>`)
        + label("$(P) $(UNKNOWN) $5 $(P");
    assert.deepEqual(await texts(t, content), [
        "disp disps", "disp:SUB a ab late", "disp:SUB:SUB2 inner ab disps", "disp:SUB!", "disp:SUB", "tab disp", "disp $(UNKNOWN) $5 $(P",
    ]);
    // the display can take a macro from outside
    const opened = await texts(t, content.replace("<P>disp</P>", "<P>$(P=disp)</P>"), [["P", "X"], ["UNKNOWN", "u"]]);
    assert.deepEqual(opened.slice(0, 3), ["X Xs", "X:SUB a ab late", "X:SUB:SUB2 inner ab Xs"]);
});

test("default values of macros are used unless the display is opened with this macro", async t => {
    const content = `${macros({ KNOWN: "k", OWN: "$(OWN=own)" })}${label("$(A=1) $(A) $(KNOWN=x) $(OWN) ${B=$(A=2)}")}${group({ G: "g" }, label("$(G=x)"))}`;
    assert.deepEqual(await texts(t, content), ["1 $(A) k own 2", "g"]);
    assert.deepEqual(await texts(t, content, [["A", "7"], ["OWN", "o"]]), ["7 7 k o 7", "g"]);
});

test("each place has its own default value, which other displays do not get", async t => {
    const write = '<action type="write_pv"><pv_name>loc://$(P=E)(2)</pv_name><value>$(V=1)</value></action><action type="open_display"><file>$(F=next.opi)</file><macros><Q>$(P=G)</Q></macros></action>';
    const rule = '<rules><rule prop_id="visible" name="r" out_exp="false"><exp bool_exp="pv0 &gt; $(LIMIT=4) &amp;&amp; pv0 != $(LIMIT=$(MAX=5))"><value>false</value></exp><pv_name>$(P=R):R</pv_name></rule></rules>';
    const { Canvas, ...widgets } = await convert(t, [
        widget("textentry", "<pv_name>$(P=A)</pv_name>"), widget("textentry", "<pv_name>$(P=B)</pv_name>"), widget("textentry", "<pv_name>loc://$(P=$(IOC=C))<VLong>($(N=3))</pv_name>".replace("<VLong>", "&lt;VLong&gt;")),
        widget("action_button", `<actions>${write}</actions>`), widget("rectangle", rule),
    ].join(""));
    const [a, b, c, button, rectangle] = Object.values(widgets);
    const look = (externalMacros, value) => {
        const display = openDisplay(Object.values(widgets), { canvas: Canvas, externalMacros, values: { "R:R": value } });
        const opened = display.get(button.widgetKey);
        const [written, link] = opened.getActions();
        return {
            names: [a, b, c].map(({ widgetKey }) => display.get(widgetKey).getChannelNamesLevel3()[0]),
            written: [opened.expandMacros(written.channelName), opened.expandMacros(written.channelValue)],
            link: opened.resolveDisplayFile(link),
            hidden: display.get(rectangle.widgetKey).getAllText().invisibleInOperation,
        };
    };
    assert.deepEqual(look([], 6), { names: ["A", "B", "loc://C = 3"], written: ["loc://E", "1"], link: { tdlFileName: "next.bob", macros: [["Q", "G"]] }, hidden: true });
    assert.equal(look([], 5).hidden, false);
    assert.equal(look([], 4).hidden, false);
    const given = [["P", "F"], ["N", "8"], ["V", "9"], ["F", "x.bob"]];
    assert.deepEqual(look(given), { names: ["F", "F", "loc://F = 8"], written: ["loc://F", "9"], link: { tdlFileName: "x.bob", macros: [["Q", "F"], ...given] }, hidden: false });
});

test("a macro of a .bob file wins over the one of the button or embedded display that opens it", async t => {
    const child = `${macros({ CELL: "K", P: "$(P=IOC1)", SUB: "$(P):$(R)" })}${label("$(CELL) $(P) $(SUB) $(R)")}`;
    assert.deepEqual(await texts(t, child), ["K IOC1 IOC1:$(R) $(R)"]);
    assert.deepEqual(await texts(t, child, [["CELL", "C"], ["P", "X"], ["SUB", "s"], ["R", "r"]]), ["K X X:r r"]);
    // the same display in a panel, which has the macros of the widget and then the ones around it
    const { Canvas, ...widgets } = await convert(t, macros({ R: "outer" }) + widget("embedded", `<file>child.bob</file>${macros({ CELL: "C", P: "$(P=IOC2)" })}`));
    const tdl = await convert(t, child);
    const show = (file, externalMacros) => {
        const display = openDisplay(Object.values(widgets), { mode: editing, canvas: Canvas, externalMacros });
        display.root.getDisplayWindowClient().getTdlFolder = () => "/a";
        display.setMode(operating);
        const { data } = display.requests.find(({ event }) => event === "read-embedded-display-tdl");
        const embedded = display.get(data.widgetKey);
        embedded.loadDisplayFromTdl({ ...data, tdl: structuredClone(file), fullTdlFileName: "/a/child" });
        const inside = display.get(embedded.getChildWidgetKeys()[0]);
        return inside.getAllMacros().apply(inside.getText().text);
    };
    assert.equal(show(tdl, []), "K IOC2 IOC2:outer outer");
    assert.equal(show(tdl, [["P", "X"], ["CELL", "window"]]), "K X X:outer outer");
    // a .tdl file keeps the values of the caller
    const { phoebus, ...canvas } = tdl.Canvas;
    assert.equal(phoebus, true);
    assert.equal(show({ ...tdl, Canvas: { ...canvas, macros: [["CELL", "K"], ["P", "IOC1"]] } }, []), "C IOC2 $(SUB) outer");
    // and knows no default values
    assert.equal(show({ Canvas: canvas, L: { ...Object.values(tdl)[1], text: { ...Object.values(tdl)[1].text, text: "$(P=x) $(P)" } } }, []), "$(P=x) IOC2");
});

test("displays that open each other again and again do not collect macros", async t => {
    const other = { P: "$(P)", Q: "$(MISSING)", M: "1" };
    const { Canvas, ...widgets } = await convert(t, macros({ P: "$(P=X)", R: "$(P):r", U: "$(U)" })
        + widget("action_button", `<actions><action type="open_display"><file>main.bob</file>${macros(other)}</action></actions>`));
    const open = externalMacros => openDisplay(Object.values(widgets), { canvas: Canvas, externalMacros }).get(Object.keys(widgets)[0]);
    const lists = [[["TOP", "$(T)"], ["T", "t"]]];
    for (let count = 0; count < 5; count++) {
        const button = open(lists.at(-1));
        lists.push(button.resolveDisplayFile(button.getActions()[0]).macros);
    }
    assert.equal(lists.at(-1).length, lists.at(-3).length);
    assert.equal(open(lists.at(-1)).getAllMacros().apply("$(P) $(Q) $(M) $(R) $(U) $(TOP)"), "X $(MISSING) 1 X:r $(U) t");
    // in a .tdl file the P behind it is meant, the .bob file that it opens has the same Q
    const outer = [["P", "1"], ["Q", "$(P)"], ["P", "2"]];
    assert.equal(new Macros(outer).apply("$(P) $(Q)"), "1 2");
    assert.equal(Macros.forPhoebusDisplay(new Macros([]), new Macros(outer)).apply("$(P) $(Q)"), "1 2");
});

test("a converted display keeps its kind when it is saved, other displays have no mark", async t => {
    const { Canvas } = await convert(t, macros({ CELL: "K" }) + label("$(CELL)"));
    const saved = openDisplay([], { canvas: Canvas }).root.getWidgetsManager().getWidgetsForSave().get("Canvas").getTdlCopy();
    assert.equal(JSON.parse(JSON.stringify(saved)).phoebus, true);
    assert.equal(openDisplay([], { canvas: saved, externalMacros: [["CELL", "C"]] }).root.getWidgetsManager().getWidget("Canvas").getAllMacros().apply("$(CELL)"), "K");
    const own = openDisplay([], { canvas: { macros: [["CELL", "K"]] }, externalMacros: [["CELL", "C"]] }).root.getWidgetsManager().getWidget("Canvas");
    assert.equal(own.getAllMacros().apply("$(CELL) $(CELL=x)"), "C $(CELL=x)");
    assert.equal("phoebus" in own.getTdlCopy(), false);
});

test("macros are filled in everywhere: PVs, actions, rules, files and the macros for other displays", async t => {
    const { Canvas, ...widgets } = await convert(t, group({ M: "IOC1", N: "2" }, [
        widget("textupdate", "<pv_name>$(M):A</pv_name>"),
        widget("action_button", '<actions><action type="write_pv"><pv_name>$(M):W</pv_name><value>$(N)</value></action><action type="open_display"><file>$(M).bob</file><macros><Q>$(M)q</Q></macros></action></actions>'),
        widget("embedded", "<file>$(TYPE)_$(M).bob</file><macros><TYPE>pump</TYPE><P>$(M):P</P></macros>"),
        widget("rectangle", '<rules><rule prop_id="visible" name="r" out_exp="false"><exp bool_exp="pv0==$(N)"><value>false</value></exp><pv_name>$(M):R</pv_name></rule></rules>'),
        widget("label", '<rules><rule prop_id="visible" name="r" out_exp="false"><exp bool_exp="pv0&gt;$(LIMIT)"><value>false</value></exp><pv_name>$(M):R</pv_name></rule></rules>'),
    ].join("")));
    // after the background of the group and the group itself
    const [textUpdate, button, embedded, rectangle, limited] = Object.values(widgets).slice(2);
    assert.deepEqual(textUpdate.channelNames, ["IOC1:A"]);
    const [write, open] = button.actions;
    assert.deepEqual([write.channelName, write.channelValue, open.fileName, open.externalMacros], ["IOC1:W", "2", "IOC1.bob", [["M", "IOC1"], ["N", "2"], ["Q", "IOC1q"]]]);
    assert.deepEqual([embedded.displays[0].tdlFileName, embedded.displays[0].macros], ["pump_IOC1.bob", [["M", "IOC1"], ["N", "2"], ["TYPE", "pump"], ["P", "IOC1:P"]]]);
    assert.equal(rectangle.rules[0].boolExpression, "[IOC1:R] == 2");
    // TDM reads a macro in brackets as a number
    assert.equal(limited.rules[0].boolExpression, "compareNumbers([IOC1:R], [$(LIMIT)]) > 0");
    const display = openDisplay([limited], { values: { "IOC1:R": 5 }, externalMacros: [["LIMIT", "4"]] });
    assert.equal(display.get(limited.widgetKey).getAllText().invisibleInOperation, true);
    assert.equal(Canvas.macros.length, 0);
});

test("a group can exchange the macros of the display", async t => {
    // each macro uses the ones before it, and the ones of the display for those after it
    const { Canvas, ...widgets } = await convert(t, macros({ A: "a", B: "b" }) + group({ X: "$(A)", A: "$(B)", B: "$(X)" }, label("$(A) $(B) $(X)")));
    assert.equal(Object.values(widgets).at(-1).text.text, "$(B) $(A) $(A)");
    assert.deepEqual(Canvas.macros, [["A", "a"], ["B", "b"]]);
});

test("a display inside of a group or opened from there gets the macros of the group", async t => {
    const file = "<file>part.bob</file>", own = macros({ A: "own", C: "$(B)c" });
    const { Canvas, ...widgets } = await convert(t, macros({ D: "disp" }) + group({ A: "outer", B: "$(D)b" }, group({ B: "$(B)i" }, [
        widget("embedded", file), widget("embedded", file + own),
        widget("navtabs", `<tabs><tab><name>1</name>${file}${own}</tab><tab><name>2</name>${file}</tab></tabs>`),
        widget("action_button", `<actions><action type="open_display">${file}${own}</action></actions>`),
        widget("template", `${file}<instances><instance>${own}</instance><instance><macros></macros></instance></instances>`),
    ].join(""))) + widget("embedded", file), { "part.bob": label("$(A)") });
    const all = Object.values(widgets);
    const inherited = { A: "outer", B: "$(D)bi" }, combined = { A: "own", B: "$(D)bi", C: "$(D)bic" };
    const [first, second, tabs, alone] = all.filter(({ type }) => type === "EmbeddedDisplay").map(({ displays }) => displays.map(display => Object.fromEntries(display.macros)));
    assert.deepEqual([first, second, tabs], [[inherited], [combined], [combined, inherited]]);
    assert.deepEqual(Object.fromEntries(all.find(({ type }) => type === "ActionButton").actions[0].externalMacros), combined);
    assert.deepEqual(all.find(({ type }) => type === "Repeater").widgetsMacros.map(row => Object.fromEntries([...row].reverse())), [combined, inherited]);
    // the macros of the display itself are handed on when it is open, they can have other values then
    assert.deepEqual(alone, [{}]);
});

test("a macro for another display uses the ones around the group, also if the group changes one with the same name", async t => {
    const file = "<file>part.bob</file>", own = macros({ Q: "$(P)", R: "$(P):$(R=r)" });
    const { Canvas, ...widgets } = await convert(t, macros({ P: "$(P=X)" }) + group({ P: "$(P):1" }, [
        widget("embedded", file + own), widget("action_button", `<actions><action type="open_display">${file}${own}</action></actions>`),
        widget("template", `${file}<instances><instance>${own}</instance></instances>`),
    ].join("")), { "part.bob": `<width>90</width><height>20</height>${label("$(P) $(Q) $(R)")}` });
    const find = type => Object.values(widgets).find(widget => widget.type === type).widgetKey;
    const given = externalMacros => {
        const display = openDisplay(Object.values(widgets), { mode: editing, canvas: Canvas, externalMacros });
        display.root.getDisplayWindowClient().getTdlFolder = () => "/a";
        display.setMode(operating);
        const [embedded, button, repeater] = ["EmbeddedDisplay", "ActionButton", "Repeater"].map(type => display.get(find(type)));
        const values = arr => ["P", "Q", "R"].map(name => new Macros(arr).apply(`$(${name})`)).join(" ");
        return [
            values(embedded.resolveDisplayFile(embedded.getDisplay(0)).macros), values(button.resolveDisplayFile(button.getActions()[0]).macros),
            ...repeater.getDynamicWidgetKeys().map(key => display.get(key).getText().text),
        ];
    };
    assert.deepEqual(given([]), Array(3).fill("X:1 X:1 X:1:r"));
    assert.deepEqual(given([["P", "Y"], ["R", "z"]]), Array(3).fill("Y:1 Y:1 Y:1:z"));
});

test("the built-in macros of Phoebus", async t => {
    const content = `<name>The display</name>${label("$(DNAME)")}${widget("textupdate", "<pv_name>loc://x$(DID)(2)</pv_name>")}${widget("label", '<text>$(pv_name)</text>')}`;
    const { Canvas, ...widgets } = await convert(t, content);
    const [name, textUpdate, other] = Object.values(widgets);
    assert.equal(name.text.text, "The display");
    assert.deepEqual(textUpdate.channelNames, ["loc://xDP1 = 2"]);
    assert.equal(other.text.text, "$(pv_name)", "a label has no PV");
});

test("the macros of a template: its own ones win, its default values come after the macros of the instance", async t => {
    const instances = `<instances><instance>${macros({ N: "1", OWN: "x", P: "$(P=A):1" })}</instance><instance>${macros({ N: "2", D: "two" })}</instance></instances>`;
    const template = `<width>200</width><height>30</height>${macros({ OWN: "own", Q: "$(Q=q)$(N)" })}${label("$(N) $(D=dflt) $(OWN) $(P=B) $(Q)")}`;
    const { Canvas, ...widgets } = await convert(t, widget("template", `<file>t.bob</file>${instances}`), { "t.bob": template });
    const rows = externalMacros => {
        const display = openDisplay(Object.values(widgets), { canvas: Canvas, externalMacros });
        const repeater = Object.values(widgets).find(({ type }) => type === "Repeater");
        return display.get(repeater.widgetKey).getDynamicWidgetKeys().map(key => display.get(key).getText().text);
    };
    assert.deepEqual(rows([]), ["1 dflt own A:1 q1", "2 two own B q2"]);
    assert.deepEqual(rows([["P", "X"], ["OWN", "o"], ["Q", "z"], ["D", "d"]]), ["1 d own X:1 z1", "2 two own X z2"]);
});

test("a file in another encoding is read with its characters", async t => {
    assert.equal(Object.values(await convert(t, label("5 °C, 3 µm"), {}, { encoding: "ISO-8859-1" }))[1].text.text, "5 °C, 3 µm");
    assert.equal(Object.values(await convert(t, label("5 °C, 3 µm")))[1].text.text, "5 °C, 3 µm");
});

test("the names of local PVs get the initial value in the form of TDM", () => {
    for (const [bobName, name, value, choices = []] of [
        ["loc://a", "loc://a", 0], ["loc://a(3)", "loc://a = 3", 3], ["loc://a( -1.5e1 )", "loc://a = -15", -15], ["loc://a(0x10)", "loc://a = 16", 16],
        ['loc://a("DEF")', 'loc://a = "DEF"', "DEF"], ['loc://a("a, b")', 'loc://a = "a, b"', "a, b"], ['loc://a("say \\"x\\"")', 'loc://a = "say \\"x\\""', 'say "x"'],
        ["loc://a<VLong>(7)", "loc://a = 7", 7], ["loc://a<VLong>(1.7)", "loc://a = 1", 1], ["loc://a<VInt>(-2.75)", "loc://a = -2", -2], ["loc://a<int>(-0.5)", "loc://a = 0", 0],
        ["loc://a<VDouble>(-2.75)", "loc://a = -2.75", -2.75], ["loc://a(1.7)", "loc://a = 1.7", 1.7], ["loc://a<VDouble>", "loc://a", 0], ["loc://a<VString>", 'loc://a = ""', ""], ["loc://a<String>(text)", 'loc://a = "text"', "text"],
        ["loc://a<VBoolean>(true)", "loc://a = 1", 1], ["loc://a(1, 2,3)", "loc://a = [1, 2, 3]", [1, 2, 3]], ['loc://a("x","y")', 'loc://a = ["x", "y"]', ["x", "y"]],
        ["loc://a<VDoubleArray>(5)", "loc://a = [5]", [5]], ['loc://a<VEnum>(1, "Off", "On, really")', 'loc://a:["Off", "On, really"] = 1', 1, ["Off", "On, really"]],
        ['loc://a<VEnum>(9, "Off", "On")', 'loc://a:["Off", "On"] = 1', 1, ["Off", "On"]], ["loc://a<VTable>", "loc://a", 0], ["loc://a(NaN)", "loc://a = 0", 0],
    ]) {
        assert.equal(convertBobPvName(bobName), name, bobName);
        const { value: tdmValue, enumChoices } = parseIaChannelName(name);
        assert.deepEqual([tdmValue, enumChoices], [value, choices], bobName);
    }
    for (const [bobName, name] of [
        ["loc://a$(N)(3)", "loc://a$(N) = 3"], ["loc://$(P)$(R)<VString>($(TYPE))", 'loc://$(P)$(R) = "$(TYPE)"'], ["loc://a($(N))", "loc://a = $(N)"], ["loc://a<VLong>($(N))", "loc://a = $(N)"],
        ['loc://a<VEnum>($(N), "Off", "On")', 'loc://a:["Off", "On"] = $(N)'], ["loc://a<VBoolean>($(N=true))", "loc://a = $(N=true)"],
        ["pva://X:Y", "pva://X:Y"], ["pva://X:Y/value/index", "pva://X:Y/value.index"], [" X:Y.VAL ", "X:Y.VAL"], ["ca://X", "ca://X"], ["sim://sine(0,1,1)", "sim://sine(0,1,1)"], ["", ""],
    ]) assert.equal(convertBobPvName(bobName), name, bobName);
});

test("a local PV starts with the value of a macro", async t => {
    const names = ['loc://e<VEnum>($(S), "Stop", "Run")', "loc://b<VBoolean>($(B))", "loc://d<VDouble>($(S))"];
    const updates = names.map(name => widget("textupdate", `<pv_name>${name.replace("<", "&lt;").replace(">", "&gt;")}</pv_name>`)).join("");
    const start = async (content, outerMacros = []) => {
        const { Canvas, ...widgets } = await convert(t, content, {}, { outerMacros });
        const display = openDisplay(Object.values(widgets), { canvas: Canvas, externalMacros: outerMacros });
        return Object.values(widgets).filter(({ type }) => type === "TextUpdate").map(({ widgetKey }) => parseIaChannelName(display.get(widgetKey).getChannelNamesLevel3()[0])?.value);
    };
    for (const [S, B, value] of [["1", "true", 1], ["1", "TRUE", 1], ["0", "false", 0]]) {
        assert.deepEqual(await start(group({ S, B }, updates)), [value, value, value]);
        assert.deepEqual(await start(macros({ S, B }) + updates), [value, value, value]);
        assert.deepEqual(await start(updates, [["S", S], ["B", B]]), [value, value, value]);
    }
    // there is no such state, and such a PV does not exist
    assert.deepEqual(await start(updates, [["S", "2"], ["B", "maybe"]]), [undefined, undefined, 2]);
});

test("a calculated PV becomes a calculation of TDM", t => {
    const warnings = t.mock.method(Log, "warn", () => {});
    for (const [formula, expected] of [
        ["=1", "[1]"], ["=`A`+`B`", "[A] + [B]"], ["=10*'X:Y'", "10 * [X:Y]"], ["eq://X:Y*2", "[X:Y] * 2"], ["=1e6/(`$(S):R`*`B`)", "1000000 / ([$(S):R] * [B])"],
        ["=2*`A`^2", "(2 * [A]) ^ 2"], ["=`A`-(`B`-1)", "[A] - ([B] - 1)"], ["=-`A`", "-[A]"], [" =abs('A' -'B')<0.5", "abs([A] - [B]) < 0.5"],
        ["=`A`==0&&`B`==1?0:1", "[A] == 0 and [B] == 1 ? 0 : 1"], ["=!`A` | `B`", "[A] == 0 or [B] != 0"], ["='A' ? \"On\" : \"Off\"", 'abs([A]) < Infinity ? ([A] != 0 ? "On" : "Off") : ([A])'],
        ["=bitAND(bitRightShift(`A`,6),63)", "bitAND(bitRightShift([A], 6), 63)"], ["=highestSeverity(`A.VAL`)", "[A.SEVR]"], ["=max(`A`, `B`, 3)", "firstMax([A], [B], 3)"],
    ]) assert.equal(convertBobPvName(formula), expected, formula);
    assert.equal(warnings.mock.callCount(), 0);
    for (const formula of ["=foo(`A`)", "=`loc://a`*2", "=(`A`", "=`A` `B`", "="]) {
        assert.equal(convertBobPvName(formula), formula);
        assert.match(warnings.mock.calls.at(-1).arguments.join(" "), /Skip converting the formula/);
    }
});

test("the captions of a control or an LED can have macros", async t => {
    const own = macros({ CAPTION: "Reset" });
    for (const [type, content] of [["checkbox", "<label>$(CAPTION) $(N=1)</label>"], ["slide_button", "<label>$(CAPTION) $(N=1)</label>"], ["bool_button", "<off_label>$(CAPTION) $(N=1)</off_label>"], ["led", "<off_label>$(CAPTION) $(N=1)</off_label>"]]) {
        const { Canvas, ...widgets } = await convert(t, own + widget(type, `<pv_name>X</pv_name>${content}`));
        const [tdl] = Object.values(widgets);
        const caption = (externalMacros, canvas = Canvas) => openDisplay([structuredClone(tdl)], { canvas, externalMacros, values: { X: 0 } }).get(tdl.widgetKey);
        assert.equal(caption([]).calcItemText(), "Reset 1", type);
        assert.equal(caption([["N", "2"]]).calcItemText(), "Reset 2", type);
        // the file keeps them, and a widget of a TDL shows them as they are
        assert.deepEqual(caption([]).getTdlCopy(false).itemNames, tdl.itemNames);
        delete tdl.text.phoebus;
        assert.match(caption([]).calcItemText(), /^\$\(CAPTION\)/, type);
    }
});

test("an action can use the name and the text of its button", async t => {
    const write = value => `<action type="write_pv"><pv_name>X</pv_name><value>${value}</value></action>`;
    const button = `<name>Dispatch</name><text>Execute</text><pv_name>P</pv_name><actions>${write("$(name)")}${write("$(text)")}${write("$(pv_name)")}${write("$(other)")}</actions>`;
    const written = async (own, externalMacros = []) => {
        const { Canvas, ...widgets } = await convert(t, own + widget("action_button", button));
        const [{ widgetKey }] = Object.values(widgets);
        const opened = openDisplay(Object.values(widgets), { canvas: Canvas, externalMacros }).get(widgetKey);
        return opened.getActions().map(({ channelValue }) => opened.expandMacros(channelValue));
    };
    assert.deepEqual(await written(""), ["Dispatch", "Execute", "P", "$(other)"]);
    // a macro with this name wins
    assert.deepEqual(await written(macros({ name: "own" })), ["own", "Execute", "P", "$(other)"]);
    assert.deepEqual(await written("", [["text", "outside"]]), ["Dispatch", "outside", "P", "$(other)"]);
});

test("$(pv_name) is the PV of the button only if there is no macro with this name", async t => {
    const button = widget("action_button", '<pv_name>LAB:A</pv_name><actions><action type="write_pv"><pv_name>$(pv_name)</pv_name><value>1</value></action></actions>');
    const target = async (content, outerMacros) => {
        const { Canvas, ...widgets } = await convert(t, content, {}, { outerMacros });
        const { widgetKey } = Object.values(widgets).find(({ type }) => type === "ActionButton");
        const opened = openDisplay(Object.values(widgets), { canvas: Canvas, externalMacros: outerMacros }).get(widgetKey);
        return opened.expandMacros(opened.getActions()[0].channelName);
    };
    const outside = [["pv_name", "LAB:B"]], own = { pv_name: "LAB:C" };
    assert.equal(await target(button, []), "LAB:A");
    assert.equal(await target(button, [["other", "LAB:B"]]), "LAB:A");
    assert.equal(await target(button, outside), "LAB:B");
    assert.equal(await target(macros(own) + button, outside), "LAB:C");
    assert.equal(await target(group(own, button), outside), "LAB:C");
    // it is converted like any other name
    assert.equal(await target(button, [["pv_name", "pva://LAB/value/index"]]), "pva://LAB/value.index");
});

test("a macro after a backslash stays as it is", async t => {
    assert.deepEqual(await texts(t, macros({ L: "local" }) + label("\\$(P) $(P)") + label("\\${L}$(L)") + label("$(X=\\$(P))"), [["P", "12"]]), ["$(P) 12", "${L}local", "$(P)"]);
});
