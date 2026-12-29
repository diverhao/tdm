// A monitored NTTable in the production renderer. Run with node scripts/run-integration.cjs table.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

const pv = "pva://T";
const value = { id: [11, 12, 13, 14], tag: ["RUN OFF", "D E", "D  E", "OFF"] };
const read = d => d.run(() => {
    const grid = [...document.querySelectorAll("div")].find(el => el.style.display === "grid" && el.style.overflow === "auto");
    if (!grid) return;
    const box = el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
    };
    const [header, ...rows] = [...grid.children].filter(line => line.children.length);
    const cells = line => [...line.children].filter(cell => cell.style.minWidth);
    const handle = cells(header)[0].lastElementChild;
    return {
        grid: box(grid), handle: box(handle), rows: rows.map(row => cells(row).map(cell => {
            const range = document.createRange();
            range.selectNodeContents(cell);
            return { ...box(cell), ink: box(range), text: cell.innerText };
        })),
    };
});
const middle = ({ x, y, width, height }) => [x + width / 2, y + height / 2];

runWithElectron("Table selection, alarms, wrapping and column handles", async () => {
    const d = await HiddenDisplay.open({
        [pv]: { type: "TABLE", labels: ["ID", "Tag"], columnTypes: { id: "DOUBLE_ARRAY", tag: "STRING_ARRAY" }, value },
    });
    const load = async (fields = {}) => {
        await d.load([widget("Table", "Table_1", { place: [30, 30, 360, 200], pvs: [pv], ...fields })]);
        return d.until("the first row", async () => {
            const table = await read(d);
            return table?.rows[0]?.[0].text === "11" && table;
        });
    };
    try {
        const normal = await load();
        assert.deepEqual(normal.rows.slice(1, 3).map(row => row[1].text), ["D E", "D  E"]);
        await d.click(...middle(normal.rows[3][0]));
        d.ioc.set(pv, { value: { id: [11, 12], tag: ["RUN OFF", "D E"] } });
        await d.settle();
        assert.equal((await read(d)).rows.length, 2);
        const first = middle(normal.rows[0][0]);
        await d.click(...first, { modifiers: ["shift"] });
        d.ioc.set(pv, { value });
        await d.settle();
        await d.click(...first, { button: "right" });
        const menu = await d.until("Table menu", () => d.requests.find(r => r.event === "show-context-menu"));
        assert.ok(menu.data.options.contextMenuTexts.includes("Copy selected data"));
        d.agent.sendFromMainProcess("widget-specific-action", { widgetKey: "Table_1", actionName: "Copy selected data" });
        await d.settle();
        assert.deepEqual(JSON.parse(await d.run(() => navigator.clipboard.readText())), ["11 RUN OFF"]);

        const alarm = await load({ place: [30, 30, 360, 60], text: { alarmBackground: true, alarmBorder: false } });
        await d.click(...middle(alarm.rows[0][0]));
        d.ioc.set(pv, { severity: 2 });
        await d.settle();
        const picture = await d.picture();
        assert.ok(picture.find(alarm.grid, (r, g, b) => r > 200 && g < 40 && b < 40).length > 5000);
        assert.ok(picture.find(alarm.grid, (r, g, b) => r < 200 && g > 200 && b > 240).length > 300);
        d.ioc.set(pv, { severity: 0 });

        const wrapped = await load({ text: { wrapWord: true, horizontalAlign: "flex-end", verticalAlign: "flex-end" } });
        const [id, tag] = wrapped.rows[0];
        assert.ok(id.ink.x > normal.rows[0][0].ink.x && id.ink.y > normal.rows[0][0].ink.y);
        assert.ok(tag.ink.height > normal.rows[0][1].ink.height);
        assert.ok(tag.ink.y + tag.ink.height <= tag.y + tag.height + 1);
        assert.ok(tag.ink.x + tag.ink.width <= tag.x + tag.width + 1);
        const ids = Array.from({ length: 2000 }, (_, i) => i);
        d.ioc.set(pv, { value: { id: ids, tag: ids.map(i => i % 2 ? "ON" : "RUN OFF") } });
        await d.settle();
        const live = await read(d);
        assert.ok(live.rows.length < 250 && live.rows[0][0].height > live.rows[1][0].height);
        await d.wheel(100, 100, 100000);
        await d.until("the last wrapped row in view", async () => {
            const { rows, grid } = await read(d);
            const last = rows.at(-1)[0];
            return last.text === "1999" && last.y >= grid.y && last.y + last.height <= grid.y + grid.height + 1;
        });

        d.ioc.set(pv, { value });
        const rotated = await load({ place: [150, 180, 320, 180], style: { transform: "rotate(90deg)" } });
        const [x, y] = middle(rotated.handle);
        await d.drag([[x, y], [x, y + 50]]);
        assert.equal((await read(d)).rows[0][0].height, rotated.rows[0][0].height + 50);
        assert.deepEqual(d.ioc.writes, []);
    } finally {
        d.close();
    }
});
