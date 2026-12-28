// A push button is held down while its page loses the connection or its window goes away: the PV must not stay switched on.
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { openWindow } = require("./support/browser-window.cjs");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { startWeb, until } = require("./support/web.cjs");
const { createServer } = require("./support/display.cjs");
const { createIoc } = require("./support/ioc.cjs");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");
const { Log } = require("../dist/common/Log");

const press = { button: 0, buttons: 1, preventDefault() {} }, letGo = { button: 0, buttons: 0 };
const pushButton = (channelName, text = {}, fields = {}) => widgetTdl("BooleanButton", "BooleanButton_1", {
    channelNames: [channelName], style: { left: 20, top: 20, width: 80, height: 30 }, text: { mode: "Push", bit: -1, ...text }, ...fields,
});

/** The left mouse button goes down on the button, and goes up later anywhere in the window. */
const hold = async ({ page, get, settle }) => {
    page.act(() => get("BooleanButton_1").handleMouseDownOnButton(press));
    await settle();
};

test("the main process writes the release value of a held button once, when the page is gone", async t => {
    const labels = ["Off", "On"];
    for (const [name, pv, text, before, pressed, meanwhile, released] of [
        ["ca://A", { type: "LONG" }, {}, 0, 1, 1, 0],
        ["pva://A", {}, {}, 0, 1, 1, 0],
        ["ca://A", { type: "LONG" }, { mode: "Push (inverted)" }, 1, 0, 0, 1],
        ["ca://A", { type: "ENUM", labels }, {}, 0, 1, 1, 0],
        ["pva://A", { type: "ENUM", labels }, {}, 0, 1, 1, 0],
        // another bit changes while the button is held
        ["ca://A", { type: "LONG" }, { bit: 2 }, 3, 7, 7 + 16, 3 + 16],
        ["pva://A", { type: "LONG" }, { bit: 0 }, -8, -7, -5, -6],
        ["ca://A", { type: "LONG" }, { bit: 31 }, 5, 5 - 2 ** 31, 4 - 2 ** 31, 4],
        ["pva://A", { type: "BOOLEAN" }, { bit: 0 }, false, true, true, false],
        ["pva://A", { type: "BOOLEAN" }, { bit: 0, mode: "Push (inverted)" }, true, false, false, true],
    ]) {
        for (const isWindowClosed of [false, true]) {
            const display = await openLiveDisplay(t, { [name]: { ...pv, value: before } }, [pushButton(name, text)]);
            const { ioc, server, writes, settle } = display;
            await hold(display);
            assert.deepEqual((await writes()).map(write => write.at(-1)), [pressed], name);
            ioc.set(name, { value: meanwhile });
            await settle();
            if (isWindowClosed) server.handleWindowClosed(); else server.getHeldPushButtons().releaseAll();
            server.getHeldPushButtons().releaseAll();
            assert.deepEqual((await writes()).map(write => write.at(-1)), [released], `${name} ${JSON.stringify(text)}`);
        }
    }
});

test("a button that was released by the page is not released again", async t => {
    const display = await openLiveDisplay(t, { "ca://A": { type: "LONG", value: 0 } }, [pushButton("ca://A")]);
    const { page, server, writes } = display;
    await hold(display);
    page.act(() => page.send(document.body, "mouseup", letGo));
    assert.deepEqual((await writes()).map(write => write.at(-1)), [1, 0]);
    server.getHeldPushButtons().releaseAll();
    assert.deepEqual(await writes(), []);
});

test("nothing is written when the word of the released bit is not known", async t => {
    const display = await openLiveDisplay(t, { "ca://A": { type: "LONG", value: 4 } }, [pushButton("ca://A", { bit: 0 })]);
    const { ioc, server, writes } = display;
    await hold(display);
    assert.equal((await writes()).length, 1);
    ioc.disconnect("ca://A");
    await display.settle();
    server.getHeldPushButtons().releaseAll();
    assert.deepEqual(await writes(), []);

});

test("the release of a bit changes no other bit of a PV that has become NaN", async t => {
    for (const [mode, bit, expected] of [["Push", 0, [5, 0]], ["Push (inverted)", 2, [0, 4]]]) {
        const display = await openLiveDisplay(t, { "ca://A": { value: 4 } }, [pushButton("ca://A", { bit, mode })]);
        await hold(display);
        display.ioc.set("ca://A", { value: NaN });
        await display.settle();
        display.server.getHeldPushButtons().releaseAll();
        assert.deepEqual((await display.writes()).map(write => write.at(-1)), expected, mode);
    }
});

test("the main process does not release a button with a state that means something else now", async t => {
    t.mock.method(Log, "error", () => {});
    for (const name of ["ca://A", "pva://A"]) {
        // only the name of another state is new in the last two cases
        for (const [labels, isRestarted, expected] of [
            [["RUN", "STOP"], false, []], [["RUN", "STOP"], true, []], [["STOP", "GO"], false, [0]], [["STOP", "GO"], true, [0]],
        ]) {
            t.mock.timers.reset();
            t.mock.timers.enable({ apis: ["setTimeout"] });
            const display = await openLiveDisplay(t, { [name]: { type: "ENUM", labels: ["STOP", "RUN"] } }, [pushButton(name)]);
            const { ioc, settle, server, writes } = display;
            // the subscription for the names of the states of a CA PV begins one second later
            t.mock.timers.tick(1000);
            await hold(display);
            assert.deepEqual((await writes()).map(write => write.at(-1)), [1], name);
            if (isRestarted) {
                ioc.disconnect(name);
                await settle();
                ioc.reconnect(name, { labels });
            } else {
                ioc.set(name, { labels });
            }
            await settle();
            server.getHeldPushButtons().releaseAll();
            assert.deepEqual((await writes()).map(write => write.at(-1)), expected, `${name}, ${labels}, restarted: ${isRestarted}`);
        }
    }
});

test("a button in the page goes down with the mouse button and stays down until it goes up", async t => {
    const { page, element, writes, server } = await openLiveDisplay(t, { "ca://A": { type: "LONG", value: 21 } }, [pushButton("ca://A", { bit: 3 })]);
    page.send(page.all("div", element("BooleanButton_1")).at(-1), "mousedown", press);
    assert.deepEqual((await writes()).map(write => write.at(-1)), [29]);
    page.send(document.body, "mouseup", letGo);
    assert.deepEqual((await writes()).map(write => write.at(-1)), [21]);
    server.getHeldPushButtons().releaseAll();
    assert.deepEqual(await writes(), []);
});

test("a push button does not go down if one of its two values does not fit the PV, or is not known yet", async t => {
    for (const [pv, text, itemValues, problem] of [
        [{ type: "INT", value: 13 }, {}, [40000, 1], /40000 is not in the range/],
        [{ type: "INT", value: 13 }, {}, [0, 40000], /40000 is not in the range/],
        [{ type: "ENUM", labels: ["Off", "On"] }, { useChannelItems: false }, ["Out", "On"], /no state "Out"/],
        [{ type: "LONG", value: 8 }, { bit: 2 }, [0, 1], /it has not sent its value yet/],
    ]) {
        const display = await openLiveDisplay(t, { "ca://A": pv }, [pushButton("ca://A", text, { itemValues })]);
        // the metadata has arrived, the first sample has not
        if (text.bit === 2) display.channels.findChannel("ca://A").hasMonitorData = () => false;
        await hold(display);
        display.page.send(document.body, "mouseup", letGo);
        assert.deepEqual([await display.writes(), display.sent.filter(event => event.startsWith("push-button"))], [[], []]);
        assert.deepEqual(display.dialogs.map(({ humanReadableMessages: [text] }) => problem.test(text)), [true], String(problem));
    }
});

test("a release that does not reach the PV is told", async t => {
    const { READ_ONLY } = Channel_ACCESS_RIGHTS;
    const warning = "The push button is released, but the PV may still have the value of the pressed button";
    for (const name of ["ca://A", "pva://A"]) {
        for (const [bit, change, problem] of [
            [0, ({ ioc }) => ioc.disconnect(name), "the PV is not connected"],
            [-1, ({ ioc }) => ioc.disconnect(name), "the PV is not connected"],
            ...name === "ca://A" ? [[0, ({ ioc }) => ioc.setAccess(name, READ_ONLY), "the PV did not accept the value or did not answer"]] : [],
            [0, async ({ ioc, settle }) => {
                ioc.disconnect(name);
                await settle();
                ioc.reconnect(name, { type: "STRING", value: "RUN" });
            }, "the PV has another type now"],
            [0, async ({ ioc, settle }) => {
                ioc.disconnect(name);
                await settle();
                ioc.reconnect(name, { type: "ENUM", labels: ["Reset", "Go"], value: 1 });
            }, "the PV has another type now"],
        ]) {
            const display = await openLiveDisplay(t, { [name]: { type: "LONG", value: 8 } }, [pushButton(name, { bit })]);
            await hold(display);
            await display.writes();
            await change(display);
            await display.settle();
            display.page.send(document.body, "mouseup", letGo);
            assert.deepEqual(await display.writes(), [], `${name}, ${problem}`);
            assert.deepEqual(display.dialogs.map(({ humanReadableMessages: [text] }) => text), [`Failed to change ${name}: ${problem}. ${warning}.`]);
        }
        // the same PV is there again
        const display = await openLiveDisplay(t, { [name]: { type: "LONG", value: 8 } }, [pushButton(name, { bit: 0 })]);
        await hold(display);
        display.ioc.disconnect(name);
        await display.settle();
        display.ioc.reconnect(name);
        await display.settle();
        display.page.send(document.body, "mouseup", letGo);
        assert.deepEqual((await display.writes()).map(write => write.at(-1)), [9, 8]);
        assert.deepEqual(display.dialogs, []);
    }
    const states = await openLiveDisplay(t, { "ca://A": { type: "ENUM", labels: ["Off", "On"] } }, [pushButton("ca://A")]);
    await hold(states);
    states.ioc.disconnect("ca://A");
    await states.settle();
    states.ioc.reconnect("ca://A", { labels: ["Reset", "Go"] });
    await states.settle();
    states.page.send(document.body, "mouseup", letGo);
    assert.deepEqual((await states.writes()).map(write => write.at(-1)), [1]);
    assert.match(states.dialogs[0].humanReadableMessages[0], /this would now set it to Reset instead of Off/);
});

test("the pages of two windows that hold two bits of a word go away at the same time", async t => {
    for (const name of ["ca://A", "pva://A"]) {
        const ioc = createIoc({ [name]: { type: "LONG", value: 7 } });
        const servers = ["1-1", "1-2"].map(id => createServer(ioc, id, () => {}).server);
        t.after(() => servers.forEach(server => server.handleWindowClosed()));
        const buttons = servers.map(server => server.getHeldPushButtons());
        const holdBit = bit => buttons[bit].hold({ widgetKey: "BooleanButton_1", channelName: name, valuePvRequest: "value", value: 0, bit, signedSize: 32 });
        for (const server of servers) {
            await server.getMeta(name, 1);
            await server.monitor(name);
        }
        const releaseBoth = async () => {
            for (const heldButtons of buttons) heldButtons.releaseAll();
            await new Promise(setImmediate);
            return ioc.writes.splice(0).map(write => write.at(-1));
        };
        ioc.acceptsWrites = false;
        for (const bit of [0, 1]) holdBit(bit);
        assert.deepEqual(await releaseBoth(), [6, 4], name);
        // a new value of the PV counts, not what was written before
        ioc.set(name, { value: 3 + 32 });
        for (const bit of [0, 1]) holdBit(bit);
        assert.deepEqual(await releaseBoth(), [34, 32], name);
    }
});

test("a field of a PVA structure is found with points and with slashes in its name", t => {
    const ioc = createIoc({}), { server } = createServer(ioc, "1-1", () => {});
    const writes = [];
    server.getChannelAgent = name => Object.assign(ioc.agents.createChannelAgent(name, "1-1"), { getPresentSample: () => ({ inner: { value: 7 } }) });
    server.put = async (...args) => writes.push(args);
    for (const [channelName, valuePvRequest] of [["pva://S/inner.value", ""], ["pva://S/inner/value", ""], ["pva://S/inner", "value"]]) {
        server.getHeldPushButtons().hold({ widgetKey: "BooleanButton_1", channelName, valuePvRequest, value: 0, bit: 0 });
        server.getHeldPushButtons().releaseAll();
        assert.deepEqual(writes.splice(0), [[channelName, 6, valuePvRequest]]);
    }
});

test("a page that comes back does not write the release value a second time", t => {
    const { page, socket, receive, take, load, tick, get } = openWindow(t);
    load([pushButton("glb://A")]);
    receive("ia-get-meta-result", { channelName: "glb://A", value: 0, enumChoices: [], secondsSinceEpoch: 1, nanoSeconds: 0 });
    const writes = () => take().filter(({ event }) => event.endsWith("-put") || event.startsWith("push-button")).map(({ event, data }) => [event, data.value]);
    page.act(() => get("BooleanButton_1").handleMouseDownOnButton(press));
    assert.deepEqual(writes(), [["push-button-held", 0], ["global-channel-put", 1]], "the main process knows it before the press is written");

    socket.readyState = WebSocket.CLOSED;
    page.act(() => socket.onclose({ code: 1006, reason: "" }));
    tick(10000);
    const newSocket = socket.constructor.last;
    assert.notEqual(newSocket, socket);
    newSocket.verify = () => {};
    page.act(() => newSocket.onopen());
    page.act(() => page.send(document.body, "mouseup", letGo));
    assert.deepEqual(newSocket.sent.filter(({ event }) => event.endsWith("-put") || event.startsWith("push-button")), []);
});

test("the end of the connection is what releases the button, also when the page connects again before the old one has ended", async t => {
    const web = await startWeb(t);
    for (const isReplaced of [false, true]) {
        const page = await web.openStartPage(), { id } = page;
        const agent = web.main.getWindowAgentsManager().getAgent(id);
        const name = `X${Number(isReplaced)}`, value = () => agent.getDisplayWindowChannelsManager().getChannelAgent(`glb://${name}`)?.getPresentSample()?.value;
        page.send("global-channel-get-meta", { channelName: name, ioId: 1, initialValue: 0 });
        page.send("push-button-held", { widgetKey: "BooleanButton_1", channelName: `glb://${name}`, value: 0 });
        page.send("global-channel-put", { channelName: name, ioId: 2, value: 1 });
        await until("the press", () => value() === 1);
        if (isReplaced) {
            const newPage = await web.connect(id, true);
            await until("the release", () => value() === 0);
            newPage.send("global-channel-put", { channelName: name, ioId: 3, value: 5 });
            await until("a write of the new page", () => value() === 5);
            await until("the end of the old connection", () => page.socket.readyState === page.socket.CLOSED);
            assert.equal(value(), 5);
        } else {
            page.socket.terminate();
            await until("the release", () => value() === 0);
        }
    }
});

test("a page that does not answer any more is given up while a button is held", async t => {
    const display = await openLiveDisplay(t, { "ca://A": { type: "LONG", value: 0 } }, [pushButton("ca://A")]);
    const { agent, server, page } = display;
    const client = agent.client = Object.assign(new EventEmitter(), { pings: 0, ended: 0, ping() { client.pings++; }, terminate() { client.ended++; } });
    t.mock.timers.enable({ apis: ["setInterval"] });
    const wait = (seconds, answers) => {
        for (let i = 0; i < seconds; i++) {
            t.mock.timers.tick(1000);
            if (answers) client.emit("pong");
        }
    };
    wait(60, false);
    assert.equal(client.pings, 0, "nothing is sent while no button is held");
    await hold(display);
    wait(60, true);
    assert.equal(client.ended, 0);
    // one late answer
    wait(3, false);
    wait(60, true);
    assert.equal(client.ended, 0);
    wait(6, false);
    assert.equal(client.ended, 1);
    server.getHeldPushButtons().releaseAll();
    const { pings } = client;
    wait(60, false);
    assert.equal(client.pings, pings);

    await hold(display);
    page.act(() => page.send(document.body, "mouseup", letGo));
    await display.settle();
    const count = client.pings;
    wait(60, false);
    assert.deepEqual([client.pings, client.ended], [count, 1]);
    assert.equal(client.listenerCount("pong"), 0);
});
