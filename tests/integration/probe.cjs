// Probe needs a real browser for the layout of its Copy buttons and the option values of its menus.
const assert = require("node:assert/strict");
const { HiddenDisplay, runWithElectron } = require("../support/hidden-display.cjs");
const { built } = require("../support/main.cjs");
const { clickText } = require("../support/plot-reading.cjs");
const { UtilityWindowFactory } = built("mainProcess/windows/UtilityWindow/UtilityWindowFactory");
const { DbdReader } = built("mainProcess/file/DbdReader");

runWithElectron("Probe at its default window size", async () => {
    const tdl = UtilityWindowFactory.creatUtilityBlankTdl("Probe");
    const { width, height } = tdl.Canvas.style;
    const display = await HiddenDisplay.open({
        "ca://tank": { value: 1234 },
        "ca://tank.RTYP": { type: "STRING", value: "ai" },
        "ca://tank.NAME$": { type: "CHAR", count: 61, value: [...Buffer.from("tank"), 0] },
        "ca://tank.SCAN": { type: "ENUM", value: 1, labels: ["Passive", "1 second"] },
    }, { width, height });
    await display.load(tdl, { utilityType: "Probe", utilityOptions: { channelNames: ["tank"] }, fileName: "" });
    const { data } = await display.until("DBD request", () => display.requests.find(({ event }) => event === "request-epics-dbd"));
    const dbd = DbdReader.readAllDbdFiles();
    display.agent.sendFromMainProcess("request-epics-dbd-reply", { widgetKey: data.widgetKey, menus: dbd.getMenus(), recordTypes: dbd.getRecords() });
    await display.until("SCAN metadata monitor", () => display.ioc.countPropertyMonitors("ca://tank.SCAN") > 0);
    await display.settle();
    await clickText(display, "Copy");
    assert.equal(await display.run("navigator.clipboard.readText()"), "1234");

    // The browser collapses whitespace when deriving an option's value from its text.
    const scan = () => display.run(() => [...document.querySelectorAll("select")].find(menu => menu.options[0]?.textContent === "Passive")?.value);
    assert.equal(await scan(), "1 second");
    display.ioc.set("ca://tank.SCAN", { labels: ["Passive", "1  second"] });
    await display.until("new SCAN label", async () => {
        await display.settle(1);
        return display.run(() => [...document.querySelectorAll("option")].some(option => option.textContent === "1  second"));
    });
    assert.equal(await scan(), "1  second");
    display.close();
});
