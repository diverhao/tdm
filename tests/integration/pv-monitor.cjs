const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

runWithElectron("PV Monitor", async () => {
    const display = await HiddenDisplay.open({ "ca://A": { value: 3.5 } }, { width: 1250, height: 750 });
    const load = async (width, fontSize) => {
        const monitor = widget("PvMonitor", "PvMonitor_1", { place: [10, 10, width, 450], pvs: ["A"], style: { fontSize } });
        await display.load([monitor], { canvas: { width: width + 30, height: 500 } });
        await display.until("the first reading", () => cell("3.5"));
        await display.settle();
    };
    const cell = async text => (await display.find("div")).find(box => box.text === text);
    const drag = async to => {
        const { x, y, width } = await cell("Time");
        await display.drag([[x + width - 1, y + 5], [to, y + 5]]);
    };
    const focus = () => display.run("document.activeElement.name");

    try {
        // The decimal can be in the DOM and still be clipped by a short row.
        for (const size of [48, 60]) {
            await load(1170, size);
            const decimal = await display.run(() => {
                const div = [...document.querySelectorAll("div")].find(element => element.innerText === "3.5");
                const range = document.createRange();
                range.setStart(div.firstChild, 1);
                range.setEnd(div.firstChild, 2);
                const { x, width } = range.getBoundingClientRect();
                const { y, height } = div.getBoundingClientRect();
                return { x, y, width, height };
            });
            const picture = await display.picture();
            assert.ok(picture.find(decimal, (r, g, b) => Math.max(r, g, b) < 160).length, `decimal point at ${size} px`);
        }

        // A column dragged beyond the widget can be reached and narrowed again.
        await load(750, 14);
        await drag(900);
        const wide = await cell("Time");
        await display.sendMouse("mouseWheel", 600, 160, { deltaX: 1000 });
        await display.until("the value column", async () => (await cell("3.5")).x < 740);
        await drag(200);
        assert.ok((await cell("Time")).width < wide.width);

        // Neither the settings overlay nor the editing mask should allow focus behind it.
        display.agent.sendFromMainProcess("widget-specific-action", { widgetKey: "PvMonitor_1", actionName: "Set buffer limit" });
        const input = await display.until("the limit", async () => (await display.find('input[name="maxLineNum"]'))[0]);
        await display.click(input.x + 5, input.y + 5);
        assert.equal(await focus(), "maxLineNum");
        await display.key("Tab", { modifiers: ["shift"] });
        assert.notEqual(await focus(), "channelName");
        const ok = await cell("OK");
        await display.click(ok.x + 5, ok.y + 5);
        await display.edit();
        for (let i = 0; i < 15; i++) {
            await display.key("Tab");
            assert.notEqual(await focus(), "channelName");
        }
    } finally {
        display.close();
    }
});
