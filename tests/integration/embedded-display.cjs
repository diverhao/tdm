// The keyboard, selected tabs and the visible progress message of an Embedded Display.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron, definitions } = require("../support/hidden-display.cjs");

runWithElectron("embedded-display", async () => {
    const d = await HiddenDisplay.open({
        "ca://TAB": { value: 0 }, "ca://HIDE": { value: 0 }, "ca://PREVIOUS": { value: 10 },
        "ca://SYS1": { value: 11 }, "ca://SYS11": { value: 21 }, "ca://NEXT": { value: 24 },
    });
    const entry = (name, x, y) => widget("TextEntry", "TextEntry_" + name, { place: [x, y, 100, 40], pvs: [name] });
    const tab = (name, macros = []) => ({ name, tdlFileName: name + ".tdl", isWebpage: false, macros });
    const frame = widget("EmbeddedDisplay", "EmbeddedDisplay_1", {
        place: [200, 100, 300, 120],
        displays: [tab("A", [["DEVICE", "$(P)"], ["P", "$(P)1"]]), tab("B")],
        rules: [
            { id: "1", propertyName: "Y", propertyValue: "-300", boolExpression: "[HIDE] == 1" },
            { id: "2", propertyName: "Select Tab Index", propertyValue: "[TAB]", boolExpression: "true" },
        ],
    });
    const requests = () => d.requests.filter(r => r.event === "read-embedded-display-tdl").map(r => r.data);
    const answer = async (...children) => {
        const { currentTdlFolder, ...request } = requests().at(-1);
        const Canvas = structuredClone(definitions.defaultCanvasTdl);
        Object.assign(Canvas.style, { width: 300, height: 120 });
        const tdl = { Canvas, ...Object.fromEntries(children.map(child => [child.widgetKey, child])) };
        d.agent.sendFromMainProcess("read-embedded-display-tdl-reply", { ...request, tdl, fullTdlFileName: request.tdlFileName });
        await d.settle();
    };
    const selected = () => d.run(() => [...document.querySelectorAll("div")]
        .find(e => e.style.fontWeight === "bold" && /^[AB]$/.test(e.innerText))?.innerText);
    const tabFromPrevious = async () => {
        await d.click(70, 120);
        await d.key("Tab");
        return d.run("document.activeElement.value");
    };
    await d.load([entry("PREVIOUS", 20, 100), frame, entry("NEXT", 540, 100)], { macros: [["P", "SYS"]], canvas: { width: 850, height: 600 } });
    await answer(widget("Label", "Label_header", {
        place: [0, 0, 300, 40], style: { backgroundColor: "rgb(120,185,205)" }, text: { text: "" },
    }), entry("$(DEVICE)", 20, 50));
    assert.equal(await tabFromPrevious(), "11.00");
    await d.type("32");
    assert.equal(await d.run("document.elementFromPoint(350, 82).innerText"), "B");
    await d.click(350, 82); // the selector keeps tab A
    assert.equal(requests().length, 1);
    assert.equal(await d.run("document.activeElement.value"), "32");
    d.ioc.set("ca://HIDE", { value: 1 });
    await d.settle();
    await d.key("Enter");
    assert.equal(await tabFromPrevious(), "24.00", "the offscreen field lost focus and is skipped");
    await d.type("74");
    await d.key("Enter");
    d.ioc.set("ca://HIDE", { value: 0 });
    await d.settle();
    assert.equal(await tabFromPrevious(), "11.00");
    await d.type("77");
    await d.key("Enter");
    await d.settle();
    assert.deepEqual(d.ioc.writes, [["ca://NEXT", 74], ["ca://SYS1", 77]]);

    const ink = async () => (await d.picture()).find({ x: 200, y: 100, width: 160, height: 30 },
        (r, g, b) => r < 80 && g < 80 && b < 80).length;
    assert.equal(await ink(), 0);
    d.ioc.set("ca://TAB", { value: 1 });
    await d.settle();
    await d.until("loading message", async () => (await d.text()).includes("Loading B.tdl"));
    await d.settle();
    assert.ok(await ink() > 30, "the text is visible over the retained title bar");
    assert.equal(await selected(), "A");
    await answer();
    assert.equal(await selected(), "B");
    await d.edit();
    d.ioc.set("ca://TAB", { value: 0 });
    await d.operate();
    assert.equal(requests().at(-1).tdlFileName, "A.tdl");
    assert.equal(await selected(), "A", "the previous display is gone while execution restarts");
    d.close();
});
