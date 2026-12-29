const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron, definitions } = require("../support/hidden-display.cjs");
const { clickText } = require("../support/plot-reading.cjs");

const repeater = (place, widgetKeys, widgetsMacros) =>
    widget("Repeater", "Repeater_r", { place, widgetKeys, widgetsMacros, text: { gap: 10 } });
const button = (key, place, text, channelName, channelValue, invisibleInOperation = false) =>
    widget("ActionButton", "ActionButton_" + key, { place, text: { text, invisibleInOperation }, pvs: [],
        actions: [{ type: "WritePV", label: "", channelName, channelValue }] });

runWithElectron("repeater", async () => {
    const d = await HiddenDisplay.open({
        "ca://EAST:1": { value: 1 }, "ca://WEST:1": { value: 2 }, "ca://WEST:2": { value: 3 }, "ca://WEST:3": { value: 4 },
        "ca://START:1": { value: 0 }, "ca://START:2": { value: 0 }, "ca://STOP": { value: 0 },
        "ca://MSG": { value: "", type: "STRING" },
    });
    const click = async (x, y, target, value = 1) => {
        await d.click(x, y);
        await d.until("a write", () => d.ioc.writes.length > 0);
        assert.deepEqual(d.ioc.writes.splice(0), [["ca://" + target, value]]);
    };

    // Editing the last character of the second row must leave the first row's CRLF and local override intact.
    const first = [["DEV", "1"], ["NOTE", "Pump\r\nSetpoint"], ["P", "EAST"]];
    await d.load([
        repeater([20, 20, 350, 185], ["ActionButton_set"], [first, [["DEV", "2"]]]),
        button("set", [50, 30, 150, 30], "Pump $(DEV)", "$(P):$(DEV)", "1"),
    ], { mode: "editing", macros: [["P", "WEST"]] });
    await d.doubleClick(30, 120);
    await clickText(d, "Configure");
    const [box] = await d.find("textarea");
    await d.click(box.x + 10, box.y + 10);
    await d.devtools("Input.dispatchKeyEvent", { type: "keyDown", key: "a", commands: ["selectAll"] });
    await d.key("ArrowRight");
    await d.key("Backspace");
    await d.type("3");
    await clickText(d, "OK");
    assert.deepEqual((await d.tdl()).Repeater_r.widgetsMacros, [first, [["DEV", "3"]]]);
    await d.operate();
    await click(100, 45, "EAST:1");
    await click(100, 85, "WEST:3");

    // A detached template must no longer select the frame, even before the display is reloaded.
    await d.edit();
    await d.doubleClick(100, 45);
    await d.drag([[100, 45], [430, 45]]);
    await d.click(410, 300);
    await d.click(430, 45);
    await d.key("Delete");
    assert.deepEqual(Object.keys(await d.tdl()), ["Canvas", "Repeater_r"]);

    // A literal dollar sign created by expansion is part of the message, even if it looks like a second macro.
    await d.load([
        repeater([20, 20, 350, 185], ["ActionButton_msg"], [[["ID", "3"]]]),
        button("msg", [50, 30, 150, 30], "$(ID) $(DOLLAR)(P)", "MSG", "$(ID) $(DOLLAR)(P)"),
    ], { macros: [["P", "WEST"], ["DOLLAR", "$"]] });
    assert.equal(await d.text(), "3 $(P)");
    await click(100, 45, "MSG", "3 $(P)");

    // The larger button stays above the first hidden hotspot. The second hotspot still reacts.
    const frame = repeater([30, 30, 170, 210], ["ActionButton_start"], [[["ID", "1"]], [["ID", "2"]]]);
    const start = button("start", [50, 40, 135, 55], "Start $(ID)", "START:$(ID)", "1", true);
    const stop = button("stop", [20, 40, 190, 55], "Stop", "STOP", "1");
    await d.load([frame, start, stop]);
    await click(110, 64, "STOP");
    await click(110, 130, "START:2");

    // The same stacking must survive installation of a file inside an Embedded Display.
    const Canvas = structuredClone(definitions.defaultCanvasTdl);
    Object.assign(Canvas.style, { width: 300, height: 250 });
    const tdl = { Canvas, Repeater_r: frame, ActionButton_start: start, ActionButton_stop: stop };
    await d.load([widget("EmbeddedDisplay", "EmbeddedDisplay_e", { place: [50, 60, 300, 250], text: { showTab: false },
        displays: [{ name: "Panel", tdlFileName: "panel.tdl", macros: [], isWebpage: false }] })]);
    const { currentTdlFolder, ...request } = await d.until("panel request", () => d.requests.find(r => r.event === "read-embedded-display-tdl")?.data);
    d.agent.sendFromMainProcess("read-embedded-display-tdl-reply", { ...request, tdl, fullTdlFileName: "screens/panel.tdl" });
    await d.settle();
    await click(160, 124, "STOP");
    await click(160, 190, "START:2");
    d.close();
});
