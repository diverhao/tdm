const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, readFileSync, renameSync } = require("node:fs");
const { join } = require("node:path");
const { startTdm, until } = require("./support/tdm.cjs");

test("a failing request is logged with its name and window, and the next one is still handled", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const lines = [];
    t.mock.method(console, "log", (...args) => lines.push(args.join(" ")));
    const listeners = tdm.main.getIpcManager().getEventListeners();
    listeners["bring-up-main-window"] = async () => { throw new Error("later"); };
    listeners["focus-window"] = () => { throw new Error("at once"); };
    page.send("bring-up-main-window", {});
    page.send("focus-window", { displayWindowId: page.id });
    page.send("ping", { displayWindowId: page.id, id: "0", time: 7 });
    await until("the pong", () => page.events("pong").length === 1);
    for (const [event, reason] of [["bring-up-main-window", "later"], ["focus-window", "at once"]]) {
        assert.ok(lines.some(line => line.includes(event) && line.includes(page.id) && line.includes(reason)), event);
    }
});

test("null in a message is read as undefined, wrong messages are ignored", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const titles = [];
    const listeners = tdm.main.getIpcManager().getEventListeners();
    listeners["set-window-title"] = (_, data) => titles.push(data);
    const message = data => JSON.stringify({ processId: "0", windowId: page.id, eventName: "set-window-title", data: [data] });
    page.socket.send(message({ windowId: page.id, newTitle: "a", modified: null }));
    page.socket.send(message({ windowId: page.id, newTitle: "null" }));
    for (const text of ["", "null", "{}", "not JSON", message({ windowId: 1 }), message({}).replace("set-window-title", "no-such-event")]) page.socket.send(text);
    page.socket.send(message({ windowId: page.id, newTitle: "b" }));
    await until("the last title", () => titles.at(-1)?.newTitle === "b");
    assert.deepEqual(titles, [{ windowId: page.id, newTitle: "a" }, { windowId: page.id, newTitle: "null" }, { windowId: page.id, newTitle: "b" }]);
});

test("a page that cannot receive the EPICS statistics as fast as it asks for them gets the present ones later", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const ipc = tdm.main.getIpcManager(), client = ipc.getClients()[page.id];
    const channels = tdm.main.getChannelAgentsManager();
    let count = 0;
    t.mock.method(channels, "getContext", () => ({}));
    t.mock.method(channels, "generateEpicsStats", () => {
        count++;
        return { udp: {}, tcp: {} };
    });
    const ask = () => ipc.handleEpicsStats({}, { displayWindowId: page.id, widgetKey: "ProfilesViewer_1" });
    Object.defineProperty(client, "bufferedAmount", { configurable: true, value: 20 * 1024 * 1024 });
    for (let i = 0; i < 20; i++) await ask();
    assert.equal(count, 0);
    delete client.bufferedAmount;
    await ask();
    await until("the statistics", () => page.events("epics-stats-reply").length > 0);
    assert.deepEqual([count, page.events("epics-stats-reply").length], [1, 1]);
});

test("a long video arrives in parts and is written in order, a failure is reported once", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const send = (fileName, parts) => parts.forEach((part, index) => page.send("save-video-file", {
        displayWindowId: page.id, fileName, fileContents: Buffer.from(part).toString("base64"),
        isFirstPart: index === 0, isLastPart: index === parts.length - 1,
    }));
    const messages = () => page.events("dialog-show-message-box").map(({ info }) => info.messageType);
    const fileName = join(tdm.folder, "video.webm");
    send(fileName, ["one ", "two ", "three"]);
    await until("the message", () => messages().length === 1);
    assert.equal(readFileSync(fileName, "utf8"), "one two three");
    // a new recording does not replace an older one, for example of another window
    send(fileName, ["new"]);
    await until("the second message", () => messages().length === 2);
    assert.equal(readFileSync(fileName, "utf8"), "one two three");

    const wrongName = join(tdm.folder, "missing", "video.webm");
    send(wrongName, ["one", "two", "three"]);
    send(join(tdm.folder, "last.webm"), ["last"]);
    await until("the last message", () => messages().length === 4);
    assert.deepEqual(messages(), ["info", "error", "error", "info"]);
    assert.equal(existsSync(wrongName), false);
});

test("a part of a video that comes twice is written once, and a video with a hole or without its file is not reported as saved", async t => {
    const tdm = await startTdm(t);
    const { page } = (await tdm.open("/a.tdl")).getBrowserWindow();
    const send = (name, text, position, isLastPart = false) => page.send("save-video-file", {
        displayWindowId: page.id, fileName: join(tdm.folder, name), fileContents: Buffer.from(text).toString("base64"),
        isFirstPart: position === 0, isLastPart, position,
    });
    const messages = () => page.events("dialog-show-message-box").map(({ info }) => info.messageType);
    const answers = async count => {
        await until("the answers", () => page.events("save-video-file-reply").length === count);
        return page.events("save-video-file-reply").map(({ position, isSaved }) => [position, isSaved]);
    };
    for (let i = 0; i < 2; i++) send("a.webm", "one ", 0);
    for (let i = 0; i < 2; i++) send("a.webm", "two", 4);
    for (let i = 0; i < 2; i++) send("a.webm", "", 7, true);
    assert.deepEqual(await answers(6), [0, 0, 4, 4, 7, 7].map(position => [position, true]));
    assert.equal(readFileSync(join(tdm.folder, "a.webm"), "utf8"), "one two");
    assert.deepEqual(messages(), ["info"]);

    send("b.webm", "one ", 0);
    send("b.webm", "three", 7);
    send("b.webm", "", 12, true);
    // its beginning never arrived
    send("c.webm", "two", 4);
    assert.deepEqual((await answers(10)).slice(6), [[0, true], [7, false], [12, false], [4, false]]);
    assert.deepEqual(messages(), ["info", "error"]);
    assert.equal(existsSync(join(tdm.folder, "c.webm")), false);

    // the user moves the file while the window is still being recorded
    send("d.webm", "one ", 0);
    await answers(11);
    renameSync(join(tdm.folder, "d.webm"), join(tdm.folder, "moved.webm"));
    send("d.webm", "two", 4);
    send("d.webm", "", 7, true);
    assert.deepEqual((await answers(13)).slice(11), [[4, false], [7, false]]);
    assert.deepEqual(messages(), ["info", "error", "error"]);
    assert.deepEqual([existsSync(join(tdm.folder, "d.webm")), readFileSync(join(tdm.folder, "moved.webm"), "utf8")], [false, "one "]);
});
