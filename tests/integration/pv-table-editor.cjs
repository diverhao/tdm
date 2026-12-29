// Run with node scripts/run-integration.cjs pv-table-editor.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");
const { findText, clickText } = require("../support/plot-reading.cjs");

runWithElectron("PV Table keeps operator controls inactive while editing", async () => {
    const d = await HiddenDisplay.open({ "ca://A": { value: 221 }, "ca://B": { value: 445 } }, { width: 1350, height: 900 });
    const editTable = () => d.load([widget("PvTable", "PvTable_1", {
        place: [20, 20, 410, 290], pvs: ["A", "B"], channelValues: [111, 222], channelSelects: [true, true], fieldNames: ["value"],
    })], { mode: "editing", canvas: { width: 1020, height: 850 } });
    const scrollTo = async text => {
        await d.wheel(270, 110, 0, { deltaX: 520 });
        await d.until(text + " is visible", async () => {
            const { x } = await findText(d, text);
            return x > 20 && x < 430;
        });
    };
    try {
        await editTable();
        await d.click(50, 100);
        await d.until("the sidebar", async () => (await d.find('input[name="channelName"]')).some(e => e.value === "A,B"));
        await scrollTo("Take value snapshot");
        await clickText(d, "Take value snapshot");
        await d.settle();
        assert.deepEqual((await d.tdl()).PvTable_1.channelValues, [111, 222]);
        assert.deepEqual(d.ioc.writes, []);

        // the table can also be selected and moved after it was scrolled
        const rows = Array.from({ length: 60 }, (_, i) => "ca://ROW" + i);
        for (const [deltaX, deltaY] of [[0, 200], [305, 0], [300, 300]]) {
            await d.load([widget("PvTable", "PvTable_1", { place: [20, 20, 410, 290], pvs: rows, fieldNames: ["value"] })], { mode: "editing", canvas: { width: 1020, height: 850 } });
            await d.wheel(200, 150, deltaY, { deltaX });
            await d.settle();
            await d.drag([[200, 150], [260, 190]]);
            const { left, top } = (await d.tdl()).PvTable_1.style;
            assert.deepEqual([left, top], [80, 60], `scrolled by ${deltaX}, ${deltaY}`);
        }

        await editTable();
        for (let i = 0; i < 24; i++) {
            await d.key("Tab");
            const focused = await d.run(() => {
                const table = [...document.querySelectorAll("div")].find(e => e.style.overflow === "scroll" && e.innerText.includes("Take value snapshot"));
                if (!table) throw new Error("Missing the table");
                return table.contains(document.activeElement) && document.activeElement.matches("input, textarea, select");
            });
            assert.equal(focused, false, "Tab must skip the operator controls while editing");
        }
        assert.deepEqual((await d.tdl()).PvTable_1.channelSelects, [true, true]);
        await d.operate();
        await d.settle(4);
        await scrollTo("Restore value snapshot");
        await clickText(d, "Restore value snapshot");
        await d.settle(4);
        assert.deepEqual(d.ioc.writes.sort(), [["ca://A", 111], ["ca://B", 222]]);
        assert.deepEqual(d.problems, []);
    } finally {
        d.close();
    }
});
