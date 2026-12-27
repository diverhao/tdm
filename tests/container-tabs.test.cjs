// The tabs of a Group and of an Embedded Display as the operator sees and uses them.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl, definitions, operating, editing } = require("./support/renderer.cjs");
const { openDisplayPage } = require("./support/display-page.cjs");

const [gray, white] = ["rgba(180,180,180,1)", "rgba(250,250,250,1)"];

function openEmbedded(t, { text, displays, mode = operating, macros = [] }) {
    const style = { left: 200, top: 100, width: 300, height: 150, borderWidth: 1 };
    const display = openDisplayPage(t, [widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_1", {
        style, text: { tabSelectedColor: gray, tabDefaultColor: white, tabWidth: 80, tabHeight: 20, tabPosition: "top", showTab: true, ...text },
        displays: displays.map(([name, tdlFileName, isWebpage = false]) => ({ name, tdlFileName, isWebpage, macros: [] })),
    })], { mode: editing, canvas: { macros } });
    display.page.act(() => { display.setMode(mode); display.manager().getRoot().flushWidgets(["EmbeddedDisplay_1"]); });
    /** The main process answers the last request, with an empty display or that it cannot be read. */
    const answer = (canRead = true) => display.page.act(() => {
        const { currentTdlFolder, ...request } = display.requests.findLast(({ event }) => event === "read-embedded-display-tdl").data;
        const Canvas = structuredClone(definitions.defaultCanvasTdl);
        display.manager().getWidget("EmbeddedDisplay_1").loadDisplayFromTdl({ ...request, ...canRead ? { tdl: { Canvas }, fullTdlFileName: `/a/${request.tdlFileName}` } : {} });
    });
    return { ...display, answer, asked: () => display.requests.filter(({ event }) => event === "read-embedded-display-tdl").map(({ data }) => data.tdlFileName) };
}

test("a click on a tab of an Embedded Display asks for its file and marks the tab when it is there", t => {
    const { page, asked, answer } = openEmbedded(t, { displays: [["A", "a.tdl"], ["B", "$(DIR)/b.tdl"], ["C", "c.tdl"]], macros: [["DIR", "sub"]] });
    const marked = () => ["A", "B", "C"].filter(name => page.find(name).style.backgroundColor === gray && page.find(name).style.fontWeight === "bold");
    assert.deepEqual([asked(), marked()], [["a.tdl"], ["A"]]);
    answer();
    page.click("B");
    assert.deepEqual([asked().at(-1), marked()], ["sub/b.tdl", ["A"]], "the widgets of A can still be operated");
    answer();
    assert.deepEqual(marked(), ["B"]);
    page.click("B");
    assert.equal(asked().length, 2, "the open tab is not read again");
    page.click("C");
    page.click("A");
    page.click("C");
    assert.deepEqual([asked().at(-1), marked()], ["c.tdl", ["B"]]);
    answer();
    assert.deepEqual(marked(), ["C"]);
});

test("a click on a tab whose file could not be read tries it again", t => {
    const { page, asked, answer, manager } = openEmbedded(t, { displays: [["A", "a.tdl"], ["B", "b.tdl"]] });
    answer();
    page.click("B");
    answer(false);
    for (let i = 0; i < 3; i++) page.act(() => manager().getRoot().flushWidgets(["EmbeddedDisplay_1"]));
    assert.deepEqual(asked(), ["a.tdl", "b.tdl"], "not without a click");
    page.click("B");
    answer();
    page.click("B");
    assert.deepEqual(asked(), ["a.tdl", "b.tdl", "b.tdl"]);
});

test("the name of a tab can have macros", t => {
    const { page } = openEmbedded(t, { displays: [["$(M).tdl", "$(M).tdl"], ["B", "b.tdl"]], macros: [["M", "A"]] });
    assert.ok(page.has("A.tdl"));
});

test("the tabs are beside the Embedded Display, on the side of the setting", t => {
    // the widget is 300 x 150 with a border of 1, a tab is 80 x 20 with a distance of 8
    for (const [tabPosition, direction, left, top] of [["top", "row", 0, -29], ["bottom", "row", 0, 159], ["left", "column", -89, 0], ["right", "column", 309, 0]]) {
        const { page } = openEmbedded(t, { displays: [["A", "a.tdl"], ["B", "b.tdl"]], text: { tabPosition } });
        const { style } = page.find("A").parentNode;
        assert.deepEqual([style.flexDirection, parseFloat(style.left), parseFloat(style.top)], [direction, left, top], tabPosition);
    }
    for (const options of [{ displays: [["A", "a.tdl"], ["B", "b.tdl"]], text: { showTab: false } }, { displays: [["A", "a.tdl"]] }]) {
        assert.equal(openEmbedded(t, options).page.has("A"), false);
    }
});

test("a tab with a web page shows it with the macros of the display, but not while it is edited", t => {
    const displays = [["File", "a.tdl"], ["Page", "http://localhost/$(P)", true]];
    const { page, asked } = openEmbedded(t, { displays, macros: [["P", "beam"]] });
    const frames = () => page.all("iframe").map(({ src, attributes }) => src ?? attributes.src);
    assert.deepEqual(frames(), []);
    page.click("Page");
    assert.deepEqual([frames(), asked().length], [["http://localhost/beam"], 1]);
    page.click("File");
    assert.deepEqual([frames(), asked().length], [[], 2]);
    const edited = openEmbedded(t, { displays, mode: editing });
    edited.page.click("Page");
    assert.deepEqual([edited.page.all("iframe").length, edited.asked()], [0, []]);
});

test("a click on a tab of a Group shows its widgets instead of those of the open tab", t => {
    const label = name => widgetTdl("Label", `Label_${name}`, { style: { left: 10, top: 20, width: 50, height: 20 }, text: { text: `text ${name}` } });
    const items = ["A", "B"].map(name => ({ name: `Tab ${name}`, backgroundColor: name === "A" ? gray : white, widgetKeys: [`Label_${name}`] }));
    const display = openDisplayPage(t, [widgetTdl("Group", "Group_1", { style: { left: 0, top: 0, width: 200, height: 100 }, items }), label("A"), label("B")], { mode: editing });
    const { page } = display;
    page.act(() => { display.setMode(operating); display.manager().getRoot().flushWidgets(["Group_1", "Label_A", "Label_B"]); });
    const shown = () => ["A", "B"].filter(name => page.has(`text ${name}`));
    const underlined = () => ["A", "B"].filter(name => page.find(`Tab ${name}`).style.textDecorationLine === "underline");
    const steps = display.numSteps();
    assert.deepEqual([shown(), underlined()], [["A"], ["A"]]);
    page.click("Tab B");
    assert.deepEqual([shown(), underlined()], [["B"], ["B"]]);
    page.click("Tab A");
    assert.deepEqual([shown(), underlined(), display.numSteps()], [["A"], ["A"], steps]);
});
