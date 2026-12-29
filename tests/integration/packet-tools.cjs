const assert = require("node:assert/strict");
const { HiddenDisplay, runWithElectron } = require("../support/hidden-display.cjs");
const { built } = require("../support/main.cjs");
const { clickText } = require("../support/plot-reading.cjs");
const { UtilityWindowFactory } = built("mainProcess/windows/UtilityWindow/UtilityWindowFactory");

async function enter(display, index, value) {
    const { x, y, height } = (await display.find("input"))[index];
    await display.click(x + 5, y + height / 2);
    await display.run(() => document.activeElement.select());
    if (value) await display.type(value);
    else await display.key("Backspace");
    await display.key("Enter");
    await display.settle();
}

runWithElectron("CASW and CaSnooper", async () => {
    for (const utilityType of ["Casw", "CaSnooper"]) {
        const casw = utilityType === "Casw";
        const ipc = casw ? "ca-sw" : "ca-snooper";
        const display = await HiddenDisplay.open({}, { width: 1050, height: 800 });
        await display.load(UtilityWindowFactory.creatUtilityBlankTdl(utilityType), {
            utilityType, fileName: "", utilityOptions: { EPICS_CA_SERVER_PORT: 5064, EPICS_CA_REPEATER_PORT: 5065 },
        });
        const { widgetKey } = display.requests.find(({ event }) => event === ipc + "-command").data;
        const action = actionName => display.agent.sendFromMainProcess("widget-specific-action", { widgetKey, actionName });
        const savedPorts = async actionName => {
            const start = display.requests.length;
            action(actionName);
            const request = await display.until(actionName, () => display.requests.slice(start).find(r => r.event === "save-data-to-file"));
            return request.data.data.map(packet => packet.port);
        };
        const longName = "LAB:" + "W".repeat(54);
        const receive = async (count, start) => {
            const data = Array.from({ length: count }, (_, i) => ({
                msSinceEpoch: Date.now(), port: start + i, ip: i % 2 ? "192.0.2.2" : "192.0.2.1",
                channelName: casw ? "" : i === 1 ? longName : "TEST:" + i,
            }));
            display.agent.sendFromMainProcess(ipc + "-data", { data });
            await display.until("the last packet", async () => (await display.text()).includes(String(data.at(-1).port)));
        };

        // Enter the maximum exactly as printed next to the input.
        await receive(250, 30000);
        await enter(display, 0, "100,000");
        const kept = await savedPorts("Save all data");
        assert.deepEqual([kept.length, kept[0], kept.at(-1)], [250, 30000, 30249]);
        assert.equal((await display.find("input"))[0].value.replaceAll(",", ""), "100000");

        action("Clear data");
        await display.settle();
        await receive(7, 5100);
        const ipField = casw ? 2 : 3;
        await enter(display, ipField, "192.0.2.1");
        assert.doesNotMatch(await display.text(), /\b5101\b/);
        await clickText(display, "5100");
        await clickText(display, "5106", { modifiers: ["shift"] });
        assert.deepEqual(await savedPorts("Save selected data"), [5100, 5102, 5104, 5106]);
        await enter(display, ipField, "");
        assert.match(await display.text(), /\b5101\b/);
        assert.deepEqual(await savedPorts("Save selected data"), [5100, 5102, 5104, 5106]);

        await clickText(display, casw ? "TCP server counts" : "Channel name counts");
        if (casw) {
            assert.equal((await display.find("th"))[0].text, "Server IP and TCP port");
            assert.match(await display.text(), /192\.0\.2\.1:5100/);
        } else {
            display.window.setContentSize(700, 800);
            await display.settle(5);
            assert.ok((await display.text()).includes(longName));
            // Check the numbers themselves. A clipped column still has all its cells in the DOM.
            const visibleCounts = await display.run(() => [...document.querySelectorAll("td:nth-child(2)")].filter(cell => {
                const range = document.createRange();
                range.selectNodeContents(cell);
                const { x, y, width, height } = range.getBoundingClientRect();
                return cell.contains(document.elementFromPoint(x + width / 2, y + height / 2));
            }).map(cell => cell.innerText));
            assert.deepEqual(visibleCounts, Array(7).fill("1"));
        }
        display.close();
    }
});
