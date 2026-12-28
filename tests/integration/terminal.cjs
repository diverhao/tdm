// Run with Electron: a Terminal in a display is drawn at another place in the page while it is selected. It must keep
// its text there and back in operating mode, and take commands only in this mode.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

runWithElectron("Terminal", async () => {
    const display = await HiddenDisplay.open({ "ca://PV": { value: 42 } });
    const shows = (description, text) => display.until(description, async () => (await display.text()).includes(text));
    try {
        await display.load([widget("Terminal", "Terminal_1", { place: [10, 10, 480, 300], pvs: [] })], { mode: "editing" });
        await shows("the terminal", "Type \"help\" for more info");
        await display.click(100, 100);
        await shows("the sidebar", "Position");
        await shows("the selected terminal", "Type \"help\" for more info");
        await display.operate();
        await shows("the terminal in operating mode", "Type \"help\" for more info");
        await display.click(100, 100);
        for (const key of "tcaget PV") await display.key(key);
        await display.key("Enter");
        await shows("the value of the PV", "PV     42");

        // it still has the keyboard focus in editing mode, but takes no keys
        for (const key of "tcaput PV 7") await display.key(key);
        await display.edit();
        for (const key of ["5", "Enter"]) await display.key(key);
        await display.settle();
        assert.deepEqual(display.ioc.writes, []);
        await display.operate();
        await display.click(100, 100);
        await display.key("Enter");
        await display.until("the write", () => display.ioc.writes.length > 0);
        assert.deepEqual(display.ioc.writes, [["ca://PV", 7]]);
    } finally {
        display.close();
    }
});
