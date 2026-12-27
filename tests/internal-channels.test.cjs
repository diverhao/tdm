const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createDisplay, createMain } = require("./support/display.cjs");
const {
    ChannelProtocol, ChannelSeverity, normalizeChannelName, parseIaChannelName, stringifyChannelData,
} = require("../dist/common/Epics");
const { EpicsDate, epicsUnixDt } = require("../dist/common/EpicsDate");
const { LocChannel } = require("../dist/rendererProcess/channel/LocChannel");
const { GlbChannel } = require("../dist/rendererProcess/channel/GlbChannel");
const { GlobalChannelAgent } = require("../dist/mainProcess/channel/GlobalChannelAgent");
const { LocalChannelAgent } = require("../dist/mainProcess/channel/LocalChannelAgent");
const { rendererWindowState } = require("../dist/rendererProcess/windows/DisplayWindow/WindowState");
const { verifyIpcDispWinToMainProcEvent, verifyIpcMainProcToDispWinEvent } = require("../dist/common/types/IpcEventArgType");

test("protocol, field path, enum and initializer syntax preserve identity", () => {
    assert.equal(normalizeChannelName(" input.VAL "), "ca://input.VAL");
    assert.equal(normalizeChannelName("input", "PVA"), "pva://input");
    assert.equal(normalizeChannelName("ca://input", "PVA"), "ca://input");
    assert.equal(normalizeChannelName("pva://input/timeStamp/nanoseconds"), "pva://input/timeStamp/nanoseconds");
    assert.equal(normalizeChannelName("loc://:A"), "loc://:A");
    assert.deepEqual(parseIaChannelName('glb://station:state : ["A=B", "C:D"] = "C:D"'), {
        channelProtocol: ChannelProtocol.GLB, channelName: "station:state", enumChoices: ["A=B", "C:D"], value: 1,
    });
    for (const invalid of ["", "unknown://X", "pva://A//B", "loc://", "loc://A = ",
        "loc://A@window_1", 'glb://X:["a"] = 1', "loc://X = 1e999", 'loc://X = [1, "x"]']) {
        assert.equal(normalizeChannelName(invalid), undefined, invalid);
    }
    assert.equal(stringifyChannelData([12n, 9007199254740993n]), '[12,"9007199254740993"]');
});

test("the clock uses EPICS seconds for CA and internal data", () => {
    const now = Date.now();
    const t = EpicsDate.fromNow();
    assert.ok(t.getUnixTimeMs() >= now && t.getUnixTimeMs() <= Date.now());
    assert.equal(t.getUnixTimeMs() - t.getEpicsTimeMs(), epicsUnixDt);
    assert.equal(EpicsDate.fromEpicsTimeMs(0).date.toISOString(), "1990-01-01T00:00:00.000Z");
});

test("four complete IPC command families are registered and the wire schemas reject invalid payloads", t => {
    const { commands } = createDisplay(t, createMain());
    for (const [name, prefix] of [["ca", "ca"], ["pva", "pva"], ["local", "local-channel"], ["global", "global-channel"]]) {
        for (const action of ["get-meta", "get", "put", "monitor"]) assert.ok(commands.has(prefix + "-" + action));
        assert.ok(commands.has("destroy-" + name + "-channel"));
    }
    assert.throws(() => verifyIpcDispWinToMainProcEvent("local-channel-put", { channelName: "A", value: [1, "a"] }));
    assert.throws(() => verifyIpcDispWinToMainProcEvent("ca-put", { channelName: "A", dbrData: {} }));
    assert.throws(() => verifyIpcDispWinToMainProcEvent("ca-monitor", { channelName: "ca://A" }));
    assert.throws(() => verifyIpcDispWinToMainProcEvent("local-channel-monitor", { channelName: "A@window_2" }));
    assert.throws(() => verifyIpcDispWinToMainProcEvent("pva-get", { channelName: "A//value", ioTimeout: 1 }));
    assert.throws(() => verifyIpcDispWinToMainProcEvent("ca-get", { channelName: "A", ioTimeout: -1 }));
    assert.throws(() => verifyIpcDispWinToMainProcEvent("pva-put", { channelName: "A", value: [24, "x"], valuePvRequest: "value" }));
    assert.throws(() => verifyIpcDispWinToMainProcEvent("pva-put", { channelName: "A", value: 4, valuePvRequest: "typo" }));
    assert.throws(() => verifyIpcMainProcToDispWinEvent("new-channel-data", { newDbrData: { "ca://A": { value: 1 } } }));
    assert.throws(() => verifyIpcMainProcToDispWinEvent("new-channel-data", { newDbrData: { A: [{ value: 1 }] } }));
    assert.throws(() => verifyIpcMainProcToDispWinEvent("channel-io-result", { channelName: "A", ioId: 2, success: true }));
    verifyIpcDispWinToMainProcEvent("pva-monitor", { channelName: "A/display/precision" });
});

test("one shared channel per key, even with macros or a declaration after a reference", async t => {
    const shared = createMain();
    const w = createDisplay(t, shared, "1-1", {
        reader: ["loc://SYS:bit", "glb://SYS:bit"],
        writer: ['loc://$(SYS):bit:["OFF","ON"] = "ON"', "glb://SYS:bit = 12"],
    }, [["SYS", "SYS"]]);
    const c = w.renderer;
    c.connectAllChannels();
    c.connectAllChannels();
    await w.flush();
    assert.equal(c.getChannels().size, 2);
    assert.ok(c.getChannel("loc://SYS:bit") instanceof LocChannel);
    assert.ok(c.getChannel("glb://SYS:bit") instanceof GlbChannel);
    assert.ok(shared.agents.getChannelAgent("loc://SYS:bit", "1-1") instanceof LocalChannelAgent);
    assert.ok(shared.agents.getChannelAgent("glb://SYS:bit", "1-1") instanceof GlobalChannelAgent);
    assert.equal(c.getWidgetValue("loc://SYS:bit"), "ON");
    assert.equal(c.getWidgetValue("loc://SYS:bit", true), 1);
    assert.equal(c.getWidgetValue("loc://$(SYS):bit"), "ON");
    assert.equal(c.getWidgetValue("glb://SYS:bit"), 12);
    assert.equal(w.requests.length, 4);
    assert.ok(w.requests.every(x => x.channelName === "SYS:bit"));
    assert.equal(w.mapped.length, 2);
    assert.ok(await c.put("loc://$(SYS):bit", "OFF"));
    await w.flush();
    assert.equal(c.getWidgetValue("loc://SYS:bit"), "OFF");
    assert.equal(await c.readChannel("loc://SYS:bit", "reader"), 0);
    c.destroyWidgetChannels("writer");
    assert.equal(shared.agents.getChannelAgents().size, 2);
    c.destroyWidgetChannels("reader");
    assert.equal(shared.agents.getChannelAgents().size, 0);
    assert.equal(w.requests.filter(x => x.event.startsWith("destroy-")).length, 2);
});

test("large displays flush once per frame and deliver only the samples each widget uses", async t => {
    const definitions = Object.fromEntries(Array.from({ length: 500 }, (_, i) => ["w" + i, ["loc://x" + i + " = " + i]]));
    definitions.plot = ["loc://x4", "loc://x9"];
    const w = createDisplay(t, createMain(), "1-1", definitions);
    w.renderer.connectAllChannels();
    await w.flush();
    assert.equal(w.redraws.filter(key => key === "GroupSelection2").length, 1);
    assert.equal(w.mapped.length, 501);
    for (const { key, batch } of w.mapped) {
        assert.deepEqual(Object.keys(batch), key === "plot" ? definitions.plot : ["loc://x" + key.slice(1)]);
    }
    w.mapped.length = 0;
    await w.renderer.put("loc://x4", 23);
    await w.renderer.put("loc://x9", 29);
    await w.renderer.put("loc://x4", 31);
    await w.flush();
    assert.equal(w.redraws.filter(key => key === "GroupSelection2").length, 2);
    assert.deepEqual(w.mapped.map(item => item.key).sort(), ["plot", "w4", "w9"]);
    const { batch } = w.mapped.find(item => item.key === "plot");
    assert.deepEqual(batch["loc://x4"].map(item => item.value), [23, 31]);
    assert.deepEqual(batch["loc://x9"].map(item => item.value), [29]);
});

test("enum declarations with whitespace and literal indexed names stay distinct", async t => {
    const w = createDisplay(t, createMain(), "1-2", {
        first: ["loc://row", "loc://row:[0]"],
        second: ['loc://row : [ "zero", "one" ]', "loc://row:[0] = 12"],
    });
    w.renderer.connectAllChannels();
    await w.flush();
    assert.equal(w.renderer.getWidgetValue("loc://row"), "zero");
    assert.equal(w.renderer.getWidgetValue("loc://row:[0]"), 12);
    assert.ok(await w.renderer.put("loc://row", "one"));
    await w.flush();
    assert.equal(w.renderer.getWidgetValue("loc://row"), "one");
});

test("local values are isolated, globals keep the first live declaration and survive either display closing", async t => {
    const shared = createMain();
    const left = createDisplay(t, shared, "1-1");
    const right = createDisplay(t, shared, "1-2");
    left.renderer.connectChannel("loc://X = 1", "a");
    left.renderer.connectChannel("glb://X = 2", "a");
    await left.flush();
    assert.ok(await left.renderer.put("glb://X", 10));
    right.renderer.connectChannel("loc://X = 3", "b");
    right.renderer.connectChannel("glb://X = 4", "b");
    await right.flush();
    assert.equal(shared.agents.getChannelAgents().size, 3);
    assert.equal(right.renderer.getWidgetValue("glb://X"), 10);
    assert.equal(right.renderer.getWidgetValue("loc://X"), 3);
    assert.ok(await right.renderer.put("loc://X", 20));
    assert.ok(await right.renderer.put("glb://X", 30));
    await Promise.all([left.flush(), right.flush()]);
    assert.equal(left.renderer.getWidgetValue("loc://X"), 1);
    assert.equal(right.renderer.getWidgetValue("loc://X"), 20);
    assert.equal(left.renderer.getWidgetValue("glb://X"), 30);
    left.server.handleWindowClosed();
    assert.equal(shared.agents.getChannelAgents().size, 2);
    assert.equal(await right.renderer.readChannel("glb://X", "b"), 30);
    right.server.handleWindowClosed();
    assert.equal(shared.agents.getChannelAgents().size, 0);
});

test("a declaration in the name counts for a single read, and does not turn .PROC into a write of the value", async t => {
    const w = createDisplay(t, createMain());
    const c = w.renderer;
    for (const prefix of ["loc://", "glb://"]) {
        assert.equal(await c.readChannel(`${prefix}PV = 5`, "terminal"), 5);
        assert.equal(await c.readChannel(`${prefix}STATE:["Off", "On"] = 1`, "terminal"), 1);
        c.connectChannel(`${prefix}PV = 5`, "a");
        await w.flush();
        assert.equal(await c.readChannel(`${prefix}PV = 9`, "terminal"), 5, "the first declaration counts");
        for (const name of [`${prefix}PV.PROC`, `${prefix}PV.PROC = 6`]) {
            assert.equal(await c.writeOnce(name, 12, "button"), undefined);
            await w.flush();
            assert.equal(c.getWidgetValue(`${prefix}PV`), 5, name);
        }
    }
});

test("batches preserve ordered samples and .PROC republishes without overwriting the stored value", async t => {
    const w = createDisplay(t, createMain());
    const c = w.renderer;
    c.connectChannel("loc://wave = [1, 2]", "plot");
    c.connectChannel("loc://wave.PROC", "button");
    await w.flush();
    w.mapped.length = 0;
    assert.ok(await c.put("loc://wave", "3,4"));
    assert.ok(await c.put("loc://wave", [5, 6]));
    assert.ok(await c.put("loc://wave.PROC", 1));
    await w.flush();
    assert.deepEqual(c.getWidgetValue("loc://wave"), [5, 6]);
    assert.equal(w.mapped.length, 2);
    const samples = w.mapped[0].batch["loc://wave"];
    assert.deepEqual(samples.map(x => x.value), [[3, 4], [5, 6], [5, 6]]);
    assert.ok(Math.abs(c.getTimeStamp("loc://wave").getUnixTimeMs() - Date.now()) < 2000);
    assert.equal(w.requests.filter(x => x.event.endsWith("-monitor")).length, 1);
});

test("scripts and widgets retain independent subscriptions and profile restrictions are enforced on both sides", async t => {
    const shared = createMain();
    const w = createDisplay(t, shared);
    const name = "glb://A";
    w.renderer.connectChannel(name + " = 2", "widget");
    await w.flush();
    const values = [], last = Promise.withResolvers();
    const script = { readyState: 1, bufferedAmount: 0, send(text) {
        values.push(JSON.parse(text).dbrDataObj[name].value);
        if (values.at(-1) === 9) last.resolve();
    } };
    const monitors = w.server.getScriptMonitors();
    await monitors.monitor(script, name, name);
    shared.profile.disablePut = "YES";
    assert.equal(await w.renderer.put(name, 7), false);
    assert.equal(await w.server.put(name, 8), false);
    assert.equal(await w.renderer.readChannel(name, "widget"), 2);
    shared.profile.disablePut = "No";
    w.renderer.destroyChannel(name, "widget");
    assert.equal(shared.agents.getChannelAgents().size, 1);
    assert.ok(await w.server.put(name, 9));
    await last.promise;
    assert.deepEqual(values, [2, 9]);
    monitors.remove(script);
    assert.equal(shared.agents.getChannelAgents().size, 0);
});

test("editing and selection states suppress live values and runtime alarm colors", async t => {
    const { renderer, state, flush } = createDisplay(t, createMain());
    renderer.connectChannel("loc://X = 42", "widget");
    await flush();
    for (const mode of [rendererWindowState.editing, rendererWindowState.selectingWidget,
        rendererWindowState.movingWidget, rendererWindowState.resizingWidgetC, rendererWindowState.creatingWidget]) {
        state.setState(mode);
        assert.equal(renderer.getWidgetValue("loc://X"), "loc://X");
        assert.equal(renderer.getWidgetSeverity("ca://offline"), ChannelSeverity.NO_ALARM);
    }
    state.setState(rendererWindowState.operating);
    assert.equal(renderer.getWidgetValue("loc://X"), 42);
    assert.equal(renderer.getWidgetSeverity("ca://offline"), ChannelSeverity.NOT_CONNECTED);
});

test("a local or global list keeps the type of its elements when it is emptied, in all windows", async t => {
    const main = createMain();
    const one = createDisplay(t, main, "1-1"), two = createDisplay(t, main, "2-1");
    const flush = async () => {
        await one.flush();
        await two.flush();
    };
    for (const protocol of ["loc", "glb"]) {
        const texts = `${protocol}://NAMES`, numbers = `${protocol}://NUMBERS`;
        const windows = protocol === "loc" ? [one] : [one, two];
        for (const { renderer } of windows) {
            renderer.connectChannel(`${texts} = ["001", "007"]`, "widget");
            renderer.connectChannel(`${numbers} = [1, 2]`, "widget");
        }
        await flush();
        const writer = windows.at(-1).renderer;
        for (let i = 0; i < 2; i++) {
            // more than once empty
            for (const input of ["[]", "", '["Amber", "Blue"]', "[]", '["001", "007"]']) {
                assert.equal(await writer.put(texts, input), true, `${texts} ${input}`);
                await flush();
                const expected = input === "" ? [] : JSON.parse(input);
                for (const { renderer } of windows) assert.deepEqual(renderer.getValue(texts), expected, `${texts} ${input}`);
            }
        }
        // each window reads the next text in the same way, also one that connects now
        assert.equal(await writer.put(texts, "[]"), true);
        await flush();
        const late = protocol === "loc" ? one : createDisplay(t, main, "3-1");
        late.renderer.connectChannel(texts, "late widget");
        await flush();
        await late.flush();
        for (const { renderer } of [...windows, late]) assert.deepEqual(renderer.findChannel(texts).parseInput("003, 005"), ["003", "005"], texts);

        for (const input of ["[]", "3, 4", "[]"]) assert.equal(await writer.put(numbers, input), true, `${numbers} ${input}`);
        await flush();
        assert.equal(await writer.put(numbers, '["Amber"]'), false);
        assert.equal(await writer.put(numbers, "001"), true);
        await flush();
        for (const { renderer } of windows) assert.deepEqual(renderer.getValue(numbers), [1]);
    }
});
