const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { openDisplay, Log } = require("./support/renderer.cjs");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { convertBobPvName } = require("../dist/mainProcess/file/convertBobPvName");
const { parseIaChannelName } = require("../dist/common/Epics");

const widget = (type, content = "") => `<widget type="${type}" version="3.0.0">${content}</widget>`;
const macros = values => `<macros>${Object.entries(values).map(([name, value]) => `<${name}>${value}</${name}>`).join("")}</macros>`;
const label = (text, extra = "") => widget("label", `<text>${text}</text>${extra}`);
const group = (values, content) => widget("group", macros(values) + content);

async function convert(t, content, files = {}, encoding = "utf-8") {
    const dir = mkdtempSync(join(tmpdir(), "tdm-phoebus-macros-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const all = { "main.bob": content, ...files };
    for (const [name, text] of Object.entries(all)) writeFileSync(join(dir, name), Buffer.from(`<?xml version="1.0" encoding="${encoding}"?><!-- a comment --><display version="2.0.0">${text}</display>`, encoding === "utf-8" ? "utf-8" : "latin1"));
    return (await FileReader.readTdlFile(join(dir, "main.bob"))).tdl;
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
    // the macros of the display can still be changed when it is opened
    assert.deepEqual((await texts(t, content, [["P", "X"], ["UNKNOWN", "u"]])).slice(0, 3), ["X Xs", "X:SUB a ab late", "X:SUB:SUB2 inner ab Xs"]);
});

test("default values of macros are used unless the display is opened with this macro", async t => {
    const content = `${macros({ KNOWN: "k", OWN: "$(OWN=own)" })}${label("$(A=1) $(A) $(KNOWN=x) $(OWN) ${B=$(A=2)}")}${group({ G: "g" }, label("$(G=x)"))}`;
    assert.deepEqual(await texts(t, content), ["1 1 k own 1", "g"]);
    assert.deepEqual(await texts(t, content, [["A", "7"], ["OWN", "o"]]), ["7 7 k o 7", "g"]);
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
    assert.equal(limited.rules[0].boolExpression, "[IOC1:R] > [$(LIMIT)]");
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

test("the built-in macros of Phoebus", async t => {
    const content = `<name>The display</name>${label("$(DNAME)")}${widget("textupdate", "<pv_name>loc://x$(DID)(2)</pv_name>")}${widget("label", '<text>$(pv_name)</text>')}`;
    const { Canvas, ...widgets } = await convert(t, content);
    const [name, textUpdate, other] = Object.values(widgets);
    assert.equal(name.text.text, "The display");
    assert.deepEqual(textUpdate.channelNames, ["loc://xDP1 = 2"]);
    assert.equal(other.text.text, "$(pv_name)", "a label has no PV");
});

test("a template uses its default values after the macros of the instance", async t => {
    const instances = `<instances><instance>${macros({ N: "1" })}</instance><instance>${macros({ N: "2", D: "two" })}</instance></instances>`;
    const tdl = await convert(t, widget("template", `<file>t.bob</file>${instances}`), { "t.bob": `<width>200</width><height>30</height>${label("$(N) $(D=dflt)")}` });
    const repeater = Object.values(tdl).find(({ type }) => type === "Repeater");
    assert.deepEqual(repeater.widgetsMacros.map(row => Object.fromEntries([...row].reverse())), [{ N: "1", D: "dflt" }, { N: "2", D: "two" }]);
});

test("a file in another encoding is read with its characters", async t => {
    assert.equal(Object.values(await convert(t, label("5 °C, 3 µm"), {}, "ISO-8859-1"))[1].text.text, "5 °C, 3 µm");
    assert.equal(Object.values(await convert(t, label("5 °C, 3 µm")))[1].text.text, "5 °C, 3 µm");
});

test("the names of local PVs get the initial value in the form of TDM", () => {
    for (const [bobName, name, value, choices = []] of [
        ["loc://a", "loc://a", 0], ["loc://a(3)", "loc://a = 3", 3], ["loc://a( -1.5e1 )", "loc://a = -15", -15], ["loc://a(0x10)", "loc://a = 16", 16],
        ['loc://a("DEF")', 'loc://a = "DEF"', "DEF"], ['loc://a("a, b")', 'loc://a = "a, b"', "a, b"], ['loc://a("say \\"x\\"")', 'loc://a = "say \\"x\\""', 'say "x"'],
        ["loc://a<VLong>(7)", "loc://a = 7", 7], ["loc://a<VDouble>", "loc://a", 0], ["loc://a<VString>", 'loc://a = ""', ""], ["loc://a<String>(text)", 'loc://a = "text"', "text"],
        ["loc://a<VBoolean>(true)", "loc://a = 1", 1], ["loc://a(1, 2,3)", "loc://a = [1, 2, 3]", [1, 2, 3]], ['loc://a("x","y")', 'loc://a = ["x", "y"]', ["x", "y"]],
        ["loc://a<VDoubleArray>(5)", "loc://a = [5]", [5]], ['loc://a<VEnum>(1, "Off", "On, really")', 'loc://a:["Off", "On, really"] = 1', 1, ["Off", "On, really"]],
        ['loc://a<VEnum>(9, "Off", "On")', 'loc://a:["Off", "On"] = 1', 1, ["Off", "On"]], ["loc://a<VTable>", "loc://a", 0], ["loc://a(NaN)", "loc://a = 0", 0],
    ]) {
        assert.equal(convertBobPvName(bobName), name, bobName);
        const { value: tdmValue, enumChoices } = parseIaChannelName(name);
        assert.deepEqual([tdmValue, enumChoices], [value, choices], bobName);
    }
    for (const [bobName, name] of [
        ["loc://a$(N)(3)", "loc://a$(N) = 3"], ["loc://$(P)$(R)<VString>($(TYPE))", 'loc://$(P)$(R) = "$(TYPE)"'], ["loc://a($(N))", "loc://a = $(N)"],
        ["pva://X:Y", "pva://X:Y"], ["pva://X:Y/value/index", "pva://X:Y/value.index"], [" X:Y.VAL ", "X:Y.VAL"], ["ca://X", "ca://X"], ["sim://sine(0,1,1)", "sim://sine(0,1,1)"], ["", ""],
    ]) assert.equal(convertBobPvName(bobName), name, bobName);
});

test("a calculated PV becomes a calculation of TDM", t => {
    const warnings = t.mock.method(Log, "warn", () => {});
    for (const [formula, expected] of [
        ["=1", "[1]"], ["=`A`+`B`", "[A] + [B]"], ["=10*'X:Y'", "10 * [X:Y]"], ["eq://X:Y*2", "[X:Y] * 2"], ["=1e6/(`$(S):R`*`B`)", "1000000 / ([$(S):R] * [B])"],
        ["=2*`A`^2", "(2 * [A]) ^ 2"], ["=`A`-(`B`-1)", "[A] - ([B] - 1)"], ["=-`A`", "-[A]"], [" =abs('A' -'B')<0.5", "abs([A] - [B]) < 0.5"],
        ["=`A`==0&&`B`==1?0:1", "[A] == 0 and [B] == 1 ? 0 : 1"], ["=!`A` | `B`", "[A] == 0 or [B] != 0"], ["='A' ? \"On\" : \"Off\"", '[A] != 0 ? "On" : "Off"'],
        ["=bitAND(bitRightShift(`A`,6),63)", "bitAnd(floor(fix([A]) / 64), 63)"], ["=highestSeverity(`A.VAL`)", "[A.SEVR]"], ["=max(`A`, `B`, 3)", "max([A], [B], 3)"],
    ]) assert.equal(convertBobPvName(formula), expected, formula);
    assert.equal(warnings.mock.callCount(), 0);
    for (const formula of ["=foo(`A`)", "=`loc://a`*2", "=(`A`", "=`A` `B`", "="]) {
        assert.equal(convertBobPvName(formula), formula);
        assert.match(warnings.mock.calls.at(-1).arguments.join(" "), /Skip converting the formula/);
    }
});
