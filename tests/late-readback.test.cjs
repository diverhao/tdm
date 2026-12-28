// Buttons that change one bit of a word whose new value takes some time to come back from the device.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createServer } = require("./support/display.cjs");
const { createIoc } = require("./support/ioc.cjs");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { Log } = require("../dist/common/Log");

const names = ["ca://WORD", "pva://WORD"];
const checkBox = (bit, channelName) => widgetTdl("CheckBox", `CheckBox_${bit}`, { channelNames: [channelName], text: { bit }, style: { left: 100 * bit + 10, top: 10 } });

/** Check boxes for the bits 0 to 3 of a word. The PV takes the writes, but it changes only when the test says so. */
async function openWord(t, channelName, value = 0, fields = {}) {
    let now = 1000;
    performance.now.mock?.restore();
    t.mock.method(performance, "now", () => now);
    const display = await openLiveDisplay(t, { [channelName]: { type: "LONG", value, ...fields } }, [0, 1, 2, 3].map(bit => checkBox(bit, channelName)));
    display.ioc.acceptsWrites = false;
    return {
        ...display,
        click: bit => display.operator.click(display.find(`CheckBox_${bit}`, "input")),
        answer: async (...values) => {
            for (const value of values) display.ioc.set(channelName, { value });
            await display.settle();
        },
        writes: async () => (await display.writes()).map(write => write.at(-1)),
        wait: ms => { now += ms; },
    };
}

/** The part of a second window in the main process. put() is a message from its page. */
async function openOtherWindow(t, ioc, name) {
    const { server, dispatch } = createServer(ioc, "1-2", () => {});
    t.after(() => server.handleWindowClosed());
    await server.getMeta(name, 1);
    const [protocol, channelName] = name.split("://");
    const put = (value, fields) => dispatch(`${protocol}-put`, protocol === "ca"
        ? { channelName, dbrData: { value }, ...fields } : { channelName, value, valuePvRequest: "value", ...fields });
    return { server, put };
}

test("the second of two quick clicks keeps the bit of the first one", async t => {
    for (const channelName of names) {
        const { click, answer, writes } = await openWord(t, channelName, 8);
        click(0);
        assert.deepEqual(await writes(), [9], channelName);
        click(1);
        click(2);
        assert.deepEqual(await writes(), [11, 15], channelName);
        // the answer to the first click comes, the last one is still on its way
        await answer(9);
        click(3);
        assert.deepEqual(await writes(), [7], channelName);
        await answer(11, 15, 7);
        click(0);
        assert.deepEqual(await writes(), [6], channelName);
    }
});

test("a bit that another window or a script has just set stays set", async t => {
    for (const channelName of names) {
        const { click, answer, writes, ioc } = await openWord(t, channelName);
        const other = await openOtherWindow(t, ioc, channelName);
        await other.put(1);
        click(1);
        await other.server.putFromScript(channelName, 3 + 16);
        click(2);
        assert.deepEqual(await writes(), [1, 3, 19, 23], channelName);
        // the answer to an earlier one of these writes
        await answer(19);
        click(3);
        assert.deepEqual(await writes(), [31], channelName);
        // The main process has the new value a tenth of a second before the page. Bit 0 is still on there, so the click means off.
        ioc.set(channelName, { value: 65 });
        click(0);
        assert.deepEqual(await writes(), [64], channelName);
    }
});

test("a write of another window that was refused does not count", async t => {
    t.mock.method(Log, "warn", () => {});
    for (const channelName of names) {
        const { click, writes, ioc } = await openWord(t, channelName);
        const other = await openOtherWindow(t, ioc, channelName);
        ioc.refusesWrites = true;
        await other.put(8);
        ioc.refusesWrites = false;
        click(1);
        assert.deepEqual(await writes(), [2], channelName);
    }
});

test("two names of the same PVA field are one word", async t => {
    const sameNames = ["pva://WORD", "pva://WORD/value"];
    for (const [first, second] of [sameNames, sameNames.toReversed()]) {
        const { ioc, operator, find, writes } = await openLiveDisplay(t, { "pva://WORD": { type: "LONG", value: 0 } }, [checkBox(0, first), checkBox(1, first), checkBox(2, second)]);
        ioc.acceptsWrites = false;
        for (const bit of [0, 1, 2]) operator.click(find(`CheckBox_${bit}`, "input"));
        // also in this order, or the PV would keep an older word
        assert.deepEqual((await writes()).map(write => write.at(-1)), [1, 3, 7], `${first}, then ${second}`);
    }
});

test("what was written before a PV was lost does not count when it is back", async t => {
    for (const channelName of names) {
        const { click, writes, settle, ioc } = await openWord(t, channelName);
        click(0);
        click(1);
        assert.deepEqual(await writes(), [1, 3], channelName);
        ioc.disconnect(channelName);
        await settle();
        ioc.reconnect(channelName, { value: 1 });
        await settle();
        click(2);
        assert.deepEqual(await writes(), [5], channelName);
    }
});

test("the main process writes no bit while it does not know the number of the PV", async t => {
    t.mock.method(Log, "warn", () => {});
    for (const channelName of names) {
        const ioc = createIoc({ [channelName]: { type: "LONG", value: 4 } });
        const { server, put } = await openOtherWindow(t, ioc, channelName);
        await put(1, { bit: 0 });
        assert.deepEqual(ioc.writes, [], channelName);
        await server.monitor(channelName);
        await put(1, { bit: 0 });
        assert.deepEqual(ioc.writes.map(write => write.at(-1)), [5], channelName);
    }
});

test("a bit of an enum PV does not bring it to another state than the one that the page has chosen", async t => {
    t.mock.method(Log, "warn", () => {});
    for (const channelName of names) {
        const { click, writes, answer, dialogs, ioc } = await openWord(t, channelName, 0, { type: "ENUM", labels: ["Off", "Heat", "Cool", "Both"] });
        const other = await openOtherWindow(t, ioc, channelName);
        await other.server.put(channelName, 1, "value.index");
        // on this page the state is still Off, so this is Cool
        click(1);
        assert.deepEqual(await writes(), [1], channelName);
        assert.match(dialogs[0].humanReadableMessages[0], /the PV did not accept the value/);
        await answer(1);
        click(1);
        assert.deepEqual(await writes(), [3], channelName);
    }
});

test("a bit is not changed before the first sample of a CA PV", async t => {
    const { click, writes, channels, dialogs } = await openWord(t, "ca://WORD", 2);
    const channel = channels.findChannel("ca://WORD"), { hasMonitorData } = channel;
    // only the metadata has arrived
    channel.hasMonitorData = () => false;
    click(0);
    assert.deepEqual(await writes(), []);
    assert.match(dialogs[0].humanReadableMessages[0], /it has not sent its value yet/);
    channel.hasMonitorData = hasMonitorData;
    click(0);
    assert.deepEqual(await writes(), [3]);
});

test("after its answer the PV alone tells the other bits", async t => {
    for (const channelName of names) {
        const { click, answer, writes } = await openWord(t, channelName);
        click(0);
        // the IOC clears the bit when the command is done
        await answer(1);
        await answer(0);
        click(1);
        assert.deepEqual(await writes(), [1, 2], channelName);
        // both changes arrive at once, or something else has changed the word
        await answer(3, 2);
        click(0);
        await answer(2);
        click(2);
        await answer(32);
        click(1);
        assert.deepEqual(await writes(), [3, 6, 34], channelName);
    }
});

test("a word without an answer counts for two seconds", async t => {
    for (const channelName of names) {
        const { click, writes, wait } = await openWord(t, channelName);
        click(0);
        wait(1500);
        click(1);
        wait(1500);
        click(2);
        wait(2100);
        click(3);
        assert.deepEqual(await writes(), [1, 3, 7, 8], channelName);
    }
});

test("a word that was written as a text counts, too", async t => {
    for (const channelName of names) {
        const display = await openLiveDisplay(t, { [channelName]: { type: "LONG", value: 0 } }, [
            widgetTdl("TextEntry", "TextEntry_1", { channelNames: [channelName], style: { left: 10, top: 10 } }),
            widgetTdl("CheckBox", "CheckBox_1", { channelNames: [channelName], text: { bit: 1 }, style: { left: 210, top: 10 } }),
        ]);
        display.ioc.acceptsWrites = false;
        const click = () => display.operator.click(display.find("CheckBox_1", "input"));
        display.operator.enter(display.find("TextEntry_1", "input"), "8");
        await display.settle();
        click();
        assert.deepEqual((await display.writes()).map(write => write.at(-1)), [8, 10], channelName);
        // as an Action Button does it
        assert.equal(await display.channels.writeOnce(channelName, "0x20", "ActionButton_1"), undefined);
        click();
        // this one is not written
        assert.equal(await display.channels.put(channelName, "abc"), false);
        assert.deepEqual((await display.writes()).map(write => write.at(-1)), [32, 34], channelName);
    }
});

test("a write that was refused does not count, but a later one does", async t => {
    const { click, writes, settle, channels } = await openWord(t, "ca://WORD");
    const channel = channels.findChannel("ca://WORD"), { put } = channel;
    channel.put = async () => false;
    click(0);
    await settle();
    channel.put = put;
    click(1);
    assert.deepEqual(await writes(), [2]);

    let refuse;
    channel.put = () => new Promise(resolve => { refuse = () => resolve(false); });
    void channels.put("ca://WORD", 8);
    channel.put = put;
    void channels.put("ca://WORD", 1);
    refuse();
    await settle();
    click(1);
    assert.deepEqual(await writes(), [1, 3]);
});

test("a second click takes the first one back, although the PV has not answered", async t => {
    for (const type of ["CheckBox", "SlideButton", "BooleanButton"]) {
        for (const [name, pv, text, expected] of [
            ["ca://A", { type: "LONG", value: 4 }, { bit: 0 }, [5, 4, 5]],
            ["pva://A", { type: "LONG", value: 4 }, { bit: 0 }, [5, 4, 5]],
            ["pva://A", { type: "BOOLEAN", value: false }, { bit: 0 }, [true, false, true]],
            ["ca://A", { type: "ENUM", labels: ["No", "Yes"] }, { bit: -1 }, [1, 0, 1]],
        ]) {
            const display = await openLiveDisplay(t, { [name]: pv }, [widgetTdl(type, type, { channelNames: [name], text, style: { left: 10, top: 10 } })]);
            display.ioc.acceptsWrites = false;
            const widget = display.get(type), mouse = { button: 0, preventDefault() {} };
            for (let i = 0; i < 3; i++) {
                display.page.act(() => (widget.handleMouseDownOnButton ?? widget.handleMouseClick)(mouse));
                display.page.act(() => display.page.send(document.body, "mouseup", mouse));
            }
            assert.deepEqual((await display.writes()).map(write => write.at(-1)), expected, `${type} ${name} ${pv.type}`);
        }
    }
});

test("an earlier number that the PV sends twice, for example with a new alarm, is no answer to the last write", async t => {
    for (const channelName of names) {
        for (const isOneBatch of [false, true]) {
            const { click, answer, writes, ioc } = await openWord(t, channelName);
            click(0);
            click(1);
            if (!isOneBatch) await answer(1);
            ioc.set(channelName, { value: 1 });
            ioc.set(channelName, { value: 1, severity: 2 });
            await answer();
            click(2);
            assert.deepEqual(await writes(), [1, 3, 7], `${channelName}, one batch: ${isOneBatch}`);
        }
    }
});

test("the answer of a 64-bit PV counts as the number that was written", async t => {
    const { click, answer, writes } = await openWord(t, "pva://WORD", 0n, { type: "INT64" });
    click(0);
    click(1);
    await answer(1n);
    click(2);
    assert.deepEqual(await writes(), [1, 3, 7]);
    await answer(7n, 2n);
    click(3);
    assert.deepEqual(await writes(), [10]);
});

test("an update without the value is no answer", async t => {
    const { click, writes, settle, server } = await openWord(t, "pva://WORD");
    click(0);
    await settle();
    const { monitor } = server.getChannelAgent("pva://WORD");
    const alarm = { severity: 1, status: 0, message: "" };
    monitor.publish({ alarm }, { ...monitor.getPresentSample(), alarm });
    await settle();
    click(1);
    assert.deepEqual(await writes(), [1, 3]);
});

test("two quick clicks change two bits of a local PV", async t => {
    const { click, settle, channels } = await openWord(t, "loc://WORD = 8");
    click(0);
    click(1);
    await settle();
    assert.equal(channels.getWidgetValue("loc://WORD", true), 11);
    click(3);
    await settle();
    assert.equal(channels.getWidgetValue("loc://WORD", true), 3);
});

test("many quick writes are remembered, but not all writes to a PV that never answers", () => {
    const { WrittenWords } = require("../dist/common/WrittenWords");
    const writtenWords = new WrittenWords();
    for (let i = 0; i < 5000; i++) writtenWords.add(i);
    writtenWords.handleNewValue(4800);
    assert.equal(writtenWords.get(), 4999);
    writtenWords.handleNewValue(5);
    assert.equal(writtenWords.get(), undefined);
    // an array or a text
    writtenWords.add(1);
    writtenWords.add(undefined);
    assert.equal(writtenWords.get(), undefined);
});
