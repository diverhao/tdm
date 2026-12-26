// A push button is held down while its page loses the connection or its window goes away: the PV must not stay switched on.
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { openWindow } = require("./support/browser-window.cjs");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { startWeb, until } = require("./support/web.cjs");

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
});
