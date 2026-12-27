// Buttons that change one bit of a word whose new value takes some time to come back from the device.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");

const names = ["ca://WORD", "pva://WORD"];

/** Check boxes for the bits 0 to 3 of a word. The PV takes the writes, but it changes only when the test says so. */
async function openWord(t, channelName, value = 0) {
    let now = 1000;
    performance.now.mock?.restore();
    t.mock.method(performance, "now", () => now);
    const widgets = [0, 1, 2, 3].map(bit => widgetTdl("CheckBox", `CheckBox_${bit}`, { channelNames: [channelName], text: { bit }, style: { left: 100 * bit + 10, top: 10 } }));
    const display = await openLiveDisplay(t, { [channelName]: { type: "LONG", value } }, widgets);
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

test("the list of the words of a PV that never answers has a limit", () => {
    const { WrittenWords } = require("../dist/rendererProcess/channel/WrittenWords");
    let value;
    const writtenWords = new WrittenWords(), channel = { getValueForDisplay: () => value };
    for (let i = 0; i < 1000; i++) writtenWords.add(channel, i);
    value = 980;
    writtenWords.handleNewValue(channel);
    assert.equal(writtenWords.get(channel), 999);
    value = 5;
    writtenWords.handleNewValue(channel);
    assert.equal(writtenWords.get(channel), undefined);
    // an array or a text
    writtenWords.add(channel, 1);
    writtenWords.add(channel, undefined);
    assert.equal(writtenWords.get(channel), undefined);
});
