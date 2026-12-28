const test = require("node:test");
const assert = require("node:assert/strict");
const { startTdm, until } = require("./support/tdm.cjs");
const { mergeArchiveData } = require("../dist/rendererProcess/widgets/DataViewer/traceData");

test("archive data is sent when it arrives, and the last archive in the list wins for the same time", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const names = [], answers = [];
    const archive = index => ({
        quit() { },
        requestArchiveData: name => {
            names.push(name);
            return new Promise(resolve => answers[index] = value => resolve(value && [[1000, 2000], [value, NaN]]));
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
    // data for other times is not sent again
    let times = [[1000, 2000], [3000, 4000], [5000, 6000], []];
    tdm.main.getSql = () => undefined;
    const slow = [];
    tdm.main.getArchiverAppliances = () => ({ getAppliances: () => times.map((time, index) => ({
        requestArchiveData: () => new Promise(resolve => slow[index] = () => resolve([time, time.map(() => 20 + index)])),
    })) });
    page.send("request-archive-data", { displayWindowId: page.id, widgetKey: "DataViewer_1", channelName: "pva://A:B", startTime: 0, endTime: 6000 });
    await until("the requests", () => slow.length === 4);
    for (const index of [2, 3, 1, 0]) {
        const count = values().length;
        slow[index]();
        if (index !== 3) await until("the data", () => values().length > count);
    }
    assert.deepEqual(values().slice(4), [22, 21, 20]);
    // the window gets the beginning of a gap as such
    assert.deepEqual(page.events("new-archive-data")[0].archiveData, [[1000, 2000], [12, NaN]]);
});

test("the order of the archives decides, not that of their replies, also when only neighbors overlap", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const times = [[1, 2, 3], [2, 3, 4, 5, 6], [5, 6, 7, 8, 9]];
    let answers;
    tdm.main.getSql = () => undefined;
    tdm.main.getArchiverAppliances = () => ({ getAppliances: () => times.map((time, index) => ({
        requestArchiveData: () => new Promise(resolve => answers[index] = () => resolve([time, time.map(at => 10 * (index + 1) + at)])),
    })) });
    const received = () => page.events("new-archive-data").map(data => data.archiveData);
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
        answers = [];
        const start = received().length;
        page.send("request-archive-data", { displayWindowId: page.id, widgetKey: "DataViewer_1", channelName: "ca://A:B", startTime: 0, endTime: 10 });
        await until("the requests", () => answers.filter(Boolean).length === 3);
        for (const index of order) {
            const count = received().length;
            answers[index]();
            await until("the data", () => received().length > count);
        }
        const [x, y] = received().slice(start).reduce(([x, y], data) => mergeArchiveData(x, y, ...data), [[], []]);
        const shown = new Map(x.map((time, index) => [time, y[index]]));
        assert.deepEqual([...shown.values()], [11, 22, 23, 24, 35, 36, 37, 38, 39], `order ${order}`);
    }
});

test("only the value of a PVA channel has archive data, not its other fields", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const names = [];
    tdm.main.getSql = () => undefined;
    tdm.main.getArchiverAppliances = () => ({ getAppliances: () => [{
        requestArchiveData: async name => { names.push(name); return [[1000], [90]]; },
    }] });
    const archived = ["pva://A:B", "pva://A:B/value", "pva://A:B/value/index", "pva://A:B/value.index", "ca://A:B.SEVR"];
    for (const channelName of ["pva://A:B/alarm/severity", "pva://A:B/display/limitHigh", "pva://A:B/value/choices", "loc://A", ...archived]) {
        page.send("request-archive-data", { displayWindowId: page.id, widgetKey: "DataViewer_1", channelName, startTime: 0, endTime: 5000 });
    }
    const received = () => page.events("new-archive-data").map(data => data.channelName);
    await until("the data", () => received().length === archived.length);
    assert.deepEqual(received().sort(), [...archived].sort());
    assert.deepEqual([...new Set(names)].sort(), ["A:B", "A:B.SEVR"]);
});
