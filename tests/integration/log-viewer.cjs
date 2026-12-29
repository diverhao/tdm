const assert = require("node:assert/strict");
const { HiddenDisplay, runWithElectron } = require("../support/hidden-display.cjs");

runWithElectron("TDM Log scrolling and resizing", async () => {
    const size = { width: 800, height: 500 };
    const display = await HiddenDisplay.open({}, size);
    await display.load([], { utilityType: "LogViewer", utilityOptions: { maxLineNum: 3 }, fileName: "", canvas: size });
    const { widgetKey } = display.requests.find(({ event }) => event === "register-log-viewer").data;

    async function log(...messages) {
        const data = messages.map(message => ({
            timeMsSinceEpoch: Date.now(), profileName: "Operations", type: "info", args: [message],
        }));
        display.agent.sendFromMainProcess("new-log", { widgetKey, data });
        await display.settle();
    }

    const measure = (scrollLeft = null) => display.run(scrollLeft => {
        const time = [...document.querySelectorAll("div")].find(element => element.innerText.trim() === "Time");
        const header = time.parentElement;
        const table = header.parentElement;
        const rows = [...table.children].filter(line => line !== header && line.childElementCount > 0);
        if (scrollLeft !== null) table.scrollLeft = scrollLeft;
        const handle = time.firstElementChild.getBoundingClientRect();
        return {
            width: table.scrollWidth, left: table.scrollLeft, viewport: table.clientWidth,
            messages: rows.map(row => row.lastElementChild.innerText.trim()),
            timeWidths: [time.offsetWidth, ...rows.map(row => row.firstElementChild.offsetWidth)],
            x: handle.right - 2, y: handle.top + handle.height / 2,
        };
    }, scrollLeft);

    await log("First");
    const initial = await measure();
    const long = "long".repeat(250);
    await log(long);
    await log("Second");
    assert.equal((await measure(4000)).left, 4000, "the long message is horizontally scrollable");
    await log("Third");
    assert.equal((await measure()).left, 4000, "new arrivals preserve the scroll position");

    display.agent.sendFromMainProcess("widget-specific-action", { widgetKey, actionName: "Clear data" });
    await display.settle();
    await log("One", "Two", "Three");
    const cleared = await measure();
    assert.deepEqual(cleared.messages, ["One", "Two", "Three"]);
    assert.equal(cleared.width, initial.width, "clearing the long message restores the normal width");
    assert.equal(cleared.left, 0);

    await log(long, "Four", "Five");
    assert.equal((await measure(4000)).left, 4000);
    await log("Six");
    const trimmed = await measure();
    assert.deepEqual(trimmed.messages, ["Four", "Five", "Six"]);
    assert.equal(trimmed.width, initial.width, "dropping the long message also restores the normal width");
    assert.ok(trimmed.left <= Math.max(0, initial.width - trimmed.viewport));

    const width = initial.timeWidths[0];
    for (const [delta, expected] of [[120, width + 120], [-150, width - 30]]) {
        const { x, y } = await measure(0);
        await display.drag([[x, y], [x + delta, y]]);
        assert.deepEqual((await measure()).timeWidths, [expected, expected, expected, expected], "Time header and rows resize together");
    }
    display.close();
});
