const test = require("node:test");
const assert = require("node:assert/strict");
const { startTdm, until, built } = require("./support/tdm.cjs");
const { Log } = built("common/Log");
const { LogViewers } = built("mainProcess/mainProcess/LogViewers");
const { DisplayWindowAgent } = built("mainProcess/windows/DisplayWindow/DisplayWindowAgent");

const isListening = () => Log._lineListener !== undefined;
const texts = lines => lines.map(({ args }) => args[0]);

/**
 * The Log Viewers of a TDM whose windows are only stand-ins, with a clock that is moved by the test
 */
function openLogViewers(t) {
    t.mock.method(console, "log", () => {});
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const windows = {};
    const logViewers = new LogViewers({
        getProfiles: () => ({ getSelectedProfileName: () => "Ops" }),
        getWindowAgentsManager: () => ({ getAgent: id => windows[id] }),
    });
    const open = (id, onSend = () => {}) => {
        const batches = [];
        const ipc = { ready: true, isReadyForChannelData: () => ipc.ready };
        windows[id] = Object.assign(Object.create(DisplayWindowAgent.prototype), {
            getDisplayWindowIpc: () => ipc,
            sendFromMainProcess: (event, { widgetKey, data }) => {
                assert.deepEqual([event, widgetKey], ["new-log", "LogViewer_1"]);
                batches.push(data);
                onSend();
            },
        });
        logViewers.add(id, "LogViewer_1");
        return { batches, ipc, close: () => delete windows[id] };
    };
    t.after(() => Log.setLineListener(undefined));
    return { logViewers, open, wait: () => t.mock.timers.tick(200) };
}

test("a Log Viewer window gets the lines that are logged after it was opened", async t => {
    t.mock.method(console, "log", () => {});
    const tdm = await startTdm(t);
    const agent = await tdm.open("/log.tdl");
    const { page } = agent.getBrowserWindow();
    const viewer = { displayWindowId: agent.getId(), widgetKey: "LogViewer_1" };
    Log.info("too early");
    assert.equal(isListening(), false);
    page.send("register-log-viewer", viewer);
    await until("the registration", isListening);

    const before = Date.now();
    Log.info("PV", { name: "a", limit: 12n }, [1, NaN]);
    Log.debug("not at this log level");
    Log.error("Cannot read", new Error("no such file"));
    // TDM itself also writes to the log
    const received = () => page.events("new-log").flatMap(({ data }) => data).filter(({ args }) => /^(too early|PV|not at|Cannot)/.test(args[0]));
    await until("the lines", () => received().length >= 2);
    const data = received();
    assert.equal(page.events("new-log")[0].widgetKey, "LogViewer_1");
    assert.deepEqual(data.map(({ type, profileName }) => [type, profileName]), [["info", "Ops"], ["error", "Ops"]]);
    assert.equal(data[0].args[0], "PV { name: 'a', limit: 12n } [ 1, NaN ]");
    assert.match(data[1].args[0], /^Cannot read Error: no such file\n/);
    assert.ok(data[0].timeMsSinceEpoch >= before && data[0].timeMsSinceEpoch <= Date.now());

    page.send("unregister-log-viewer", viewer);
    await until("the end", () => !isListening());

    // a closed window cannot say that its Log Viewer is gone
    page.send("register-log-viewer", viewer);
    await until("the registration", isListening);
    agent.getBrowserWindow().close();
    await until("the end", () => !isListening());
});

test("a web server does not send its log to the browsers", async t => {
    t.mock.method(console, "log", () => {});
    const tdm = await startTdm(t, { args: { mainProcessMode: "web" } });
    tdm.main.getIpcManager().getEventListeners()["register-log-viewer"]({}, { displayWindowId: "0-1", widgetKey: "LogViewer_1" });
    assert.equal(isListening(), false);
});

test("the lines are sent in batches to each Log Viewer, and nothing is sent while the log is quiet", t => {
    const { open, wait } = openLogViewers(t);
    const [first, second] = [open("1"), open("2")];
    wait();
    assert.deepEqual([first.batches, second.batches], [[], []]);
    ["a", "b", "c"].forEach(line => Log.info(line));
    t.mock.timers.tick(199);
    assert.deepEqual(first.batches, []);
    t.mock.timers.tick(1);
    Log.warn("d");
    wait();
    wait();
    assert.deepEqual(first.batches.map(texts), [["a", "b", "c"], ["d"]]);
    assert.deepEqual(second.batches, first.batches);
});

test("a busy log is cut and counted, and a very long line is shortened", t => {
    const { open, wait } = openLogViewers(t);
    const { batches } = open("1");
    for (let i = 0; i < 100000; i++) Log.info("line", i);
    wait();
    assert.equal(batches.length, 1);
    assert.deepEqual([batches[0].length, texts(batches[0])[499]], [501, "line 499"]);
    assert.match(texts(batches[0])[500], /^99500 more lines /);
    Log.info("x".repeat(1e6));
    wait();
    assert.ok(texts(batches[1])[0].length < 2100);
    assert.equal(batches[1].length, 1);
});

test("a line that is logged while the lines are being sent does not start another round", t => {
    const { open, wait } = openLogViewers(t);
    const { batches } = open("1", () => Log.error("cannot send"));
    Log.info("a");
    for (let i = 0; i < 5; i++) wait();
    assert.deepEqual(batches.map(texts), [["a"]]);
    assert.ok(console.log.mock.calls.some(({ arguments: [, text] }) => text === "cannot send"));
});

test("a new Log Viewer starts with the lines after its opening", t => {
    const { logViewers, open, wait } = openLogViewers(t);
    const first = open("1");
    Log.info("early");
    const second = open("2");
    Log.info("late");
    wait();
    wait();
    assert.deepEqual([first.batches.map(texts), second.batches.map(texts)], [[["early"], ["late"]], [["late"]]]);

    // the only viewers are closed, and one is opened right after that
    for (let i = 0; i < 600; i++) Log.info("for nobody");
    logViewers.remove("1", "LogViewer_1");
    logViewers.remove("2", "LogViewer_1");
    const third = open("3");
    Log.info("new");
    wait();
    assert.deepEqual(third.batches.map(texts), [["new"]]);
});

test("a closed Log Viewer is forgotten, one without a connection is left out", t => {
    const { logViewers, open, wait } = openLogViewers(t);
    const [first, second] = [open("1"), open("2")];
    // the page was loaded again
    logViewers.add("2", "LogViewer_1");
    second.ipc.ready = false;
    Log.info("a");
    wait();
    second.ipc.ready = true;
    first.close();
    Log.info("b");
    wait();
    assert.deepEqual([first.batches.map(texts), second.batches.map(texts)], [[["a"]], [["b"]]]);
    assert.equal(isListening(), true);
    second.close();
    Log.info("c");
    wait();
    assert.equal(isListening(), false);
});

test("the console of a page does not keep the objects of a logged error", t => {
    t.mock.method(console, "log", () => {});
    const { _inBrowser } = Log;
    t.after(() => { Log._inBrowser = _inBrowser; });
    Log._inBrowser = true;
    // V8 keeps the objects of all functions in the stack trace until the trace is read for the first time
    let isRead = false;
    const error = Object.defineProperty(new Error("wrong widget"), "stack", { get: () => { isRead = true; } });
    Log.error("Cannot draw", error);
    assert.equal(isRead, true);
});
