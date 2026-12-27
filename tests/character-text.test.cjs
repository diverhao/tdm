// Text in arrays of characters: waveform records with FTVL "CHAR", and the long text fields of a record.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { openDisplay, widgetTdl, editing } = require("./support/renderer.cjs");
const { decodeText, encodeText } = require("../dist/rendererProcess/channel/characterText");
const { editDraft, startDraft, submitDraft } = require("../dist/rendererProcess/widgets/valueDraft");
const { Channel_ACCESS_RIGHTS, Channel_DBR_TYPE: DBR } = require("../dist/common/Epics");

const characters = text => [...Buffer.from(text), 0];
/** As CA and a PVA array of int8 give them */
const signedCharacters = text => [...new Int8Array(characters(text))];

/** An operating widget for one PV. Writes are recorded, and reads of other PVs are answered from `answers`. */
function open(type, name, connect, { text = {}, answers = {} } = {}) {
    const display = openDisplay([widgetTdl(type, `${type}_1`, { channelNames: [name], text: { format: "string", ...text } })]);
    const channels = display.root.getChannelsManager();
    delete channels.getWidgetValue;
    channels.connectAllChannels();
    connect(channels.findChannel(name));
    const writes = [], reads = [], messages = [];
    channels.request = async (channel, timeout, send) => {
        send({ sendFromRendererProcess: (event, data) => { if (event.endsWith("-put")) writes.push(data.dbrData?.value ?? data.value); } }, 1);
        return true;
    };
    channels.readChannel = async readName => { reads.push(readName); return answers[readName]; };
    display.root.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox = ({ info }) => messages.push(info);
    const widget = display.get(`${type}_1`);
    /** Type a text and press Enter */
    const type_ = async typed => {
        submitDraft(widget, editDraft(widget, startDraft(widget, widget.getFormattedChannelValue(widget.getAllText().showUnit)), typed));
        return sent();
    };
    /** What was written since the last call */
    const sent = async () => {
        for (let i = 0; i < 4; i++) await nextTurn();
        return writes.splice(0);
    };
    return { ...display, channels, widget, reads, messages, type: type_, sent };
}

const caWaveform = (value, count, dbrType = DBR.DBR_CHAR, units = "") => channel => {
    channel.handleGetMetaResult({ value, units }, "", dbrType, count, Channel_ACCESS_RIGHTS.READ_WRITE);
};
const pvaWaveform = (value, typeIndex, size) => channel => {
    channel.handlePvaGetMetaResult({ fields: { value: { typeIndex, size } } }, "");
    channel.handlePvaGetResult({ value });
};

test("a text ends at the first 0 and may have any characters", () => {
    for (const text of ["", "run2", "5 µm", "温度", "\"a, b\""]) {
        assert.deepEqual(encodeText(text, false), characters(text));
        for (const isSigned of [false, true]) {
            assert.equal(decodeText([...encodeText(text, isSigned), 48, 48]), text);
            const [low, high] = isSigned ? [-128, 127] : [0, 255];
            assert.ok(encodeText(text, isSigned).every(character => character >= low && character <= high));
        }
    }
    assert.equal(decodeText([114, 117, 110]), "run", "a full array has no 0");
});

test("typed text is written to a character waveform if the widget shows text", async () => {
    for (const type of ["TextEntry", "Spinner"]) {
        const entry = open(type, "a", caWaveform(characters("run1"), 12));
        assert.equal(entry.widget.getFormattedChannelValue(), "run1");
        for (const text of ["/data/run2", "12", "1, 2", "0x1f", "5 µm", "12345678901"]) {
            assert.deepEqual(await entry.type(text), [signedCharacters(text)], text);
        }
        assert.deepEqual(await entry.type(""), [0], "an empty text is one 0");
        assert.deepEqual(entry.messages, []);
    }
});

test("a character waveform shows its text, also when the characters are not ASCII", () => {
    for (const text of ["5 µm", "21.5 °C", "温度"]) {
        for (const [name, connect] of [
            ["a", caWaveform(signedCharacters(text), 40)],
            ["pva://a", pvaWaveform(signedCharacters(text), "0x28")],
            ["pva://a", pvaWaveform(characters(text), "0x2c")],
        ]) {
            for (const type of ["TextUpdate", "TextEntry"]) assert.equal(open(type, name, connect).widget.getFormattedChannelValue(), text);
        }
    }
    const asNumbers = open("TextUpdate", "a", caWaveform(signedCharacters("µ"), 4), { text: { format: "default" } });
    assert.equal(asNumbers.widget.getFormattedChannelValue(), "-62, -75, 0");
});

test("a text that does not fit is refused with a message", async () => {
    const entry = open("TextEntry", "a", caWaveform(characters("run1"), 12));
    assert.deepEqual(await entry.type("123456789012"), []);
    // 11 characters, but 12 bytes
    assert.deepEqual(await entry.type("1234567890µ"), []);
    assert.equal(entry.messages.length, 2);
    assert.equal(entry.messages[0].messageType, "error");
    assert.deepEqual(entry.messages[0].humanReadableMessages, ["Failed to change a: the text has 12 bytes, but the PV has space for 11."]);
});

test("other formats and other PVs take the input as before", async () => {
    const asNumbers = open("TextEntry", "a", caWaveform([1, 2, 3], 12), { text: { format: "default" } });
    assert.deepEqual(await asNumbers.type("1, 200"), [[1, 200]]);
    assert.deepEqual(await asNumbers.type("run2"), []);
    assert.deepEqual(asNumbers.messages.splice(0).map(({ humanReadableMessages }) => humanReadableMessages), [[`Failed to change a: "run2" is not a number.`]]);
    const scalar = open("TextEntry", "a", caWaveform(65, 1));
    assert.deepEqual(await scalar.type("66"), [66]);
    const string = open("TextEntry", "a", caWaveform("x", 1, DBR.DBR_STRING));
    assert.deepEqual(await string.type("a, b"), ["a, b"]);
    assert.deepEqual(asNumbers.messages.concat(scalar.messages, string.messages), []);
});

test("the unit behind the text is not written", async () => {
    const entry = open("TextEntry", "a", caWaveform(characters("run1"), 20, DBR.DBR_CHAR, "mm"), { text: { showUnit: true } });
    assert.equal(entry.widget.getFormattedChannelValue(true), "run1 mm");
    assert.deepEqual(await entry.type("run1 mm"), [characters("run1")]);
    assert.deepEqual(await entry.type("run2"), [characters("run2")]);
});

test("the size of a PVA array comes from its type or from the record", async () => {
    for (const name of ["pva://a", "pva://a.VAL", "pva://a/value"]) {
        const entry = open("TextEntry", name, pvaWaveform(signedCharacters("run1"), "0x28"), { answers: { "pva://a.NELM": 8 } });
        assert.deepEqual(await entry.type("µm"), [signedCharacters("µm")]);
        assert.deepEqual(entry.reads, [], "the present value is as long as this text");
        assert.deepEqual(await entry.type("1234567"), [signedCharacters("1234567")]);
        assert.deepEqual(await entry.type("12345678"), []);
        assert.deepEqual(entry.reads, ["pva://a.NELM", "pva://a.NELM"]);
        assert.equal(entry.messages.length, 1);
    }
    // not a record
    const other = open("TextEntry", "pva://group/text", channel => {
        channel.handlePvaGetMetaResult({ fields: { text: { fields: { value: { typeIndex: "0x2c" } } } } }, "");
        channel.handlePvaGetResult({ text: { value: [0] } });
    });
    assert.deepEqual(await other.type("5 µm wide"), [characters("5 µm wide")]);
    assert.deepEqual(other.reads, []);

    const bounded = open("TextEntry", "pva://a", pvaWaveform([0], "0x34", 5));
    assert.deepEqual(await bounded.type("1234"), [characters("1234")]);
    assert.deepEqual(await bounded.type("12345"), []);
    assert.equal(bounded.messages.length, 1);

    for (const [typeIndex, minus] of [["0x38", -62], ["0x3c", 194]]) {
        const fixed = open("TextEntry", "pva://a", pvaWaveform([65, 66, 0, 0, 0], typeIndex, 5));
        assert.deepEqual(await fixed.type("µ"), [[minus, typeIndex === "0x38" ? -75 : 181, 0, 0, 0]], typeIndex);
        assert.deepEqual(await fixed.type("12345"), []);
        assert.equal(fixed.messages.length, 1);
    }
});

test("a text whose array size arrives late does not replace a newer one or go to another PV", async () => {
    const answers = [];
    const openSlow = () => {
        const entry = open("TextEntry", "pva://a", pvaWaveform([104, 0], "0x28"));
        entry.channels.readChannel = () => new Promise(resolve => answers.push(resolve));
        return entry;
    };
    const entry = openSlow();
    assert.deepEqual(await entry.type("hello"), []);
    assert.deepEqual(await entry.type("A"), [characters("A")]);
    answers.pop()(10);
    assert.deepEqual(await entry.sent(), []);
    assert.deepEqual(entry.messages, []);

    const replaced = openSlow();
    assert.deepEqual(await replaced.type("hello"), []);
    const channel = replaced.channels.findChannel("pva://a");
    replaced.channels.release(channel, "TextEntry_1");
    pvaWaveform([0], "0x28")(replaced.channels.connectChannel("pva://a", "TextEntry_1"));
    assert.notEqual(replaced.channels.findChannel("pva://a"), channel);
    answers.pop()(10);
    assert.deepEqual(await replaced.sent(), []);
    assert.equal(replaced.messages.length, 1);
});

test("no message appears when the display is edited before the size of the PV is known", async () => {
    const entry = open("TextEntry", "pva://a", pvaWaveform([0], "0x28"));
    let answer;
    entry.channels.readChannel = () => new Promise(resolve => { answer = resolve; });
    assert.deepEqual(await entry.type("12345678"), []);
    entry.setMode(editing);
    answer(4);
    await nextTurn();
    assert.deepEqual(entry.messages, []);
});
