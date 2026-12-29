// Native select events, labels and confirmations of the Action Button in the running display.
const assert = require("node:assert/strict");
const { HiddenDisplay, definitions, runWithElectron, widget } = require("../support/hidden-display.cjs");

const write = (label, channelName, channelValue, confirmOnWrite = false) => ({
    type: "WritePV", label, channelName, channelValue, confirmOnWrite, confirmOnWriteUsePassword: false, confirmOnWritePassword: "",
});
const menu = (key, top, text) => widget("ActionButton", "ActionButton_" + key, {
    place: [30, top, 215, 65], text: { appearance: "contemporary", ...text },
    actions: [write("Start", "ca://START", "1"), write("Stop", "ca://STOP", "1"), write("Reset", "ca://COUNT", "0.9", true)],
});

runWithElectron("Action Button", async () => {
    const d = await HiddenDisplay.open({ "ca://START": {}, "ca://STOP": {}, "ca://COUNT": { type: "LONG", value: 7 }, "ca://PAGE": {} });
    const press = async text => {
        const item = await d.until(text, async () => (await d.find("div, button")).findLast(el => el.text.trim() === text && el.width));
        await d.click(item.x + item.width / 2, item.y + item.height / 2);
        await d.settle();
    };
    const choices = () => d.run(() => [...document.querySelectorAll("select")].map(el => el.value));
    const writes = () => d.ioc.writes.splice(0);

    await d.load([
        menu("hidden", 20, { invisibleInOperation: true }),
        menu("long", 100, { text: "A label that needs much more space than the button", wrapWord: false }),
        menu("lines", 180, { text: "Pump\\nControls", wrapWord: true }),
    ]);
    await d.until("the menus", async () => (await choices()).length === 3);
    const [hidden, long, lines] = await d.run(() => [...document.querySelectorAll("select")].map(el => {
        const face = el.previousElementSibling;
        const arrow = face.querySelector("img").getBoundingClientRect();
        const bounds = face.getBoundingClientRect();
        return { tabIndex: el.tabIndex, text: face.innerText, visible: arrow.width > 0 && arrow.left >= bounds.left && arrow.right <= bounds.right };
    }));
    assert.equal(hidden.tabIndex, -1);
    assert.ok(long.visible);
    assert.equal(lines.text, "Pump\nControls");

    // The first visible menu has two matching prefixes. Neither the first match nor subsequent letters may write.
    await d.key("Tab");
    for (const key of "stop") await d.key(key);
    await d.settle();
    assert.deepEqual(await choices(), ["-1", "1", "-1"]);
    assert.deepEqual(writes(), []);
    await d.key("Enter");
    await d.until("one Stop", () => d.ioc.writes.length);
    await d.settle();
    assert.deepEqual(writes(), [["ca://STOP", 1]]);
    await d.key("s");
    await d.key("Escape");
    assert.deepEqual(await choices(), ["-1", "-1", "-1"]);

    // The next search can begin at once. This target is connected on demand and takes only integers.
    await d.key("r");
    await d.key("Enter");
    await d.until("the integer confirmation", async () => (await d.text()).includes("about to change"));
    assert.match(await d.text(), /about to change ca:\/\/COUNT to 0\n/);
    assert.deepEqual(writes(), []);
    await press("Yes");
    await d.until("the confirmed write", () => d.ioc.writes.length);
    assert.deepEqual(writes(), [["ca://COUNT", 0]]);

    // Space opens the menu, which then takes the key-up. What is chosen there is carried out at once.
    await d.run(() => {
        const select = document.querySelectorAll("select")[1];
        select.focus();
        select.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "1");
        select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await d.until("the write of the menu", () => d.ioc.writes.length);
    assert.deepEqual(writes(), [["ca://STOP", 1]]);
    assert.deepEqual(await choices(), ["-1", "-1", "-1"]);

    // The originating button disappears while its question is up.
    assert.ok(!d.allowed.has("execute-command"));
    await d.load([widget("EmbeddedDisplay", "EmbeddedDisplay_1", {
        place: [30, 40, 380, 220],
        displays: ["A", "B"].map(name => ({ name, tdlFileName: name + ".tdl", macros: [], isWebpage: false })),
        rules: [{ id: "page", propertyName: "Select Tab Index", boolExpression: "[ca://PAGE] == 1", propertyValue: "1" }],
    })]);
    const panel = async (name, child) => {
        const { data } = await d.until(name, () => d.requests.find(r => r.event === "read-embedded-display-tdl" && r.data.tdlFileName === name));
        const { displayWindowId, widgetKey, requestNumber, macros, tdlFileName } = data;
        d.agent.sendFromMainProcess("read-embedded-display-tdl-reply", {
            displayWindowId, widgetKey, requestNumber, macros, tdlFileName, fullTdlFileName: "screens/" + name,
            tdl: { Canvas: structuredClone(definitions.defaultCanvasTdl), [child.widgetKey]: child },
        });
        await d.settle();
    };
    await panel("A.tdl", widget("ActionButton", "ActionButton_run", {
        place: [20, 30, 160, 50], text: { text: "Run" },
        actions: [{ type: "ExecuteCommand", label: "Run", command: "SimulatedAction", confirmOnWrite: true, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" }],
    }));
    await press("Run");
    assert.match(await d.text(), /execute command SimulatedAction/);
    d.ioc.set("ca://PAGE", { value: 1 });
    await d.settle();
    await panel("B.tdl", widget("Label", "Label_1", { text: { text: "Second panel" } }));
    assert.match(await d.text(), /Second panel/);
    await press("Yes");
    assert.match(await d.text(), /button is not on the display any more/);
    assert.ok(!d.requests.some(r => r.event === "execute-command"));
    d.close();
});
