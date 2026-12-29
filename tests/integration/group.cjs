// A click should operate only the control on the visible tab.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");

const tab = (name, ...widgetKeys) => ({ name, widgetKeys, backgroundColor: "white" });
const group = (key, place, ...items) => widget("Group", key, { place, items });

runWithElectron("Group tabs", async () => {
    const state = { type: "ENUM", labels: ["Off", "On"], value: 0 };
    const d = await HiddenDisplay.open({ "ca://A": { ...state }, "ca://B": { ...state } });
    const clickTab = async name => {
        const item = (await d.find("div")).findLast(el => el.text === name && el.width > 0);
        assert.ok(item, name);
        await d.click(item.x + item.width / 2, item.y + item.height / 2);
    };
    const button = name => widget("BooleanButton", "BooleanButton_" + name, { place: [364, 250, 100, 50], pvs: [name] });
    await d.load([
        group("Group_outer", [50, 50, 600, 440], tab("First", "Group_inner", "BooleanButton_A", "BooleanButton_B"), tab("Second")),
        group("Group_inner", [350, 150, 250, 260], tab("Pump A", "BooleanButton_A"), tab("Pump B", "BooleanButton_B")),
        button("B"), button("A"),
    ], { mode: "editing", canvas: { width: 900, height: 600 } });
    // Shrink just the outer frame, leaving the inner Group only partly inside it.
    await d.doubleClick(100, 420);
    await d.drag([[650, 270], [480, 270]]);
    await d.click(700, 530);
    const saved = await d.tdl();
    assert.equal(saved.Group_outer.style.width, 430);
    assert.deepEqual(saved.Group_outer.items[0].widgetKeys, []);
    await d.load(saved);
    await clickTab("Pump B");
    await clickTab("Second");
    await clickTab("First");
    await d.click(412, 272);
    await d.until("only B is written", () => d.ioc.writes.length);
    assert.deepEqual(d.ioc.writes.splice(0), [["ca://B", 1]]);

    // The last tab remains clickable and cannot extend over the checkbox next to the Group.
    const tabs = Array.from({ length: 11 }, (_, i) => tab("N" + i));
    tabs[10].widgetKeys.push("Label_last");
    await d.load([
        widget("CheckBox", "CheckBox_adjacent", { place: [145, 50, 120, 32], pvs: ["A"] }),
        group("Group_narrow", [50, 50, 90, 300], ...tabs),
        widget("Label", "Label_last", { place: [54, 150, 82, 32], text: { text: "Last tab" } }),
    ]);
    assert.ok(!(await d.text()).includes("Last tab"));
    await d.click(155, 59);
    assert.deepEqual(d.ioc.writes, [["ca://A", 1]]);
    const last = (await d.find("div")).findLast(el => el.text === "N10");
    assert.ok(last.width > 0 && last.x + last.width <= 140.1);
    await clickTab("N10");
    assert.ok((await d.text()).includes("Last tab"));
    assert.deepEqual(d.ioc.writes, [["ca://A", 1]]);
    d.close();
});
