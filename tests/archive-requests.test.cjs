const test = require("node:test");
const assert = require("node:assert/strict");
const { startTdm, until } = require("./support/tdm.cjs");

test("archive data is sent when it arrives, and the last archive in the list wins for the same time", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const names = [], answers = [];
    const archive = index => ({
        quit() { },
        requestArchiveData: name => {
            names.push(name);
            return new Promise(resolve => answers[index] = value => resolve(value && [[1000], [value]]));
        },
    });
    tdm.main.getSql = () => archive(0);
    tdm.main.getArchiverAppliances = () => ({ getAppliances: () => [1, 2, 3].map(archive) });

    page.send("request-archive-data", { displayWindowId: page.id, widgetKey: "DataViewer_1", channelName: "pva://A:B", startTime: 0, endTime: 5000 });
    await until("the requests", () => names.length === 4);
    assert.deepEqual(names, Array(4).fill("A:B"));

    const values = () => page.events("new-archive-data").map(data => data.archiveData[1][0]);
    answers[2](12);
    await until("the first data", () => values().length === 1);
    // a dead archive has no data
    answers[1](undefined);
    answers[0](10);
    await until("the data of the other archive", () => values().length === 3);
    answers[3](13);
    await until("the last data", () => values().length === 4);
    assert.deepEqual(values(), [12, 10, 12, 13]);
    assert.ok(page.events("new-archive-data").every(data => data.channelName === "pva://A:B"));
});
