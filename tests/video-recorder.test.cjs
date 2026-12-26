const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { Log } = require("./support/renderer.cjs");
const { VideoRecorder } = require("../dist/rendererProcess/helperWidgets/VideoRecorder/VideoRecorder");

/** A recorder whose recordings contain `size` bytes each. The function record() gives data to a running one. */
function createRecorder(t, { sizes, send = () => {} }) {
    const connection = { readyState: WebSocket.OPEN };
    const tracks = [], recorders = [], parts = [], prompts = [];
    t.mock.method(Log, "error", () => {});
    const signs = new Set();
    t.mock.method(document, "createElement", () => {
        const sign = { style: {}, addEventListener() {}, remove: () => signs.delete(sign) };
        return sign;
    });
    t.mock.method(document, "getElementById", id => [...signs].find(sign => sign.id === id) ?? null);
    document.body.append = sign => signs.add(sign);
    const mediaDevices = {
        getUserMedia: async () => {
            const track = { stopped: false, stop() { this.stopped = true; } };
            tracks.push(track);
            return { getTracks: () => [track] };
        },
    };
    const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices } });
    globalThis.MediaRecorder = class extends EventTarget {
        constructor() { super(); recorders.push(this); }
        start() { if (sizes.length === 0) throw new Error("no recording"); }
        stop() {
            this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob([Buffer.alloc(sizes.shift(), 65 + recorders.length)]) }));
            this.dispatchEvent(new Event("stop"));
        }
    };
    const recorder = new VideoRecorder({
        getWindowId: () => "1-1",
        getIpcManager: () => ({ getWebSocketClient: () => connection, sendFromRendererProcess: (_, data) => { send(data); parts.push(data); } }),
        getPrompt: () => ({ createElement: (_, { humanReadableMessages }) => prompts.push(...humanReadableMessages) }),
    });
    t.after(() => {
        recorder.stop();
        delete globalThis.MediaRecorder;
        Object.defineProperty(globalThis, "navigator", original);
    });
    const finished = async count => { for (let i = 0; i < 200 && parts.length + prompts.length < count; i++) await nextTurn(); };
    const record = text => recorders.at(-1).dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob([text]) }));
    return { recorder, recorders, tracks, parts, prompts, signs, finished, record, connection };
}

test("the screen capture ends with the recording, and the video arrives in parts", async t => {
    const size = 8 * 1024 * 1024 + 10;
    const { recorder, tracks, parts, signs, finished } = createRecorder(t, { sizes: [size] });
    await recorder.start("/videos");
    assert.equal(signs.size, 1);
    assert.equal(tracks[0].stopped, false);
    recorder.stop();
    assert.equal(tracks[0].stopped, true);
    assert.equal(signs.size, 0);
    await finished(3);
    assert.deepEqual(parts.map(({ isFirstPart, isLastPart }) => [isFirstPart, isLastPart]), [[true, false], [false, false], [false, true]]);
    assert.equal(Buffer.concat(parts.map(({ fileContents }) => Buffer.from(fileContents, "base64"))).length, size);
    assert.match(parts[0].fileName, /^\/videos\/TDM-video-clip-.*\.webm$/);
    assert.equal(parts[1].fileName, parts[0].fileName);
});

test("a recording is saved while it runs, and nothing of it gets lost while the window has no connection", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { recorder, recorders, parts, prompts, finished, record, connection } = createRecorder(t, { sizes: [1, 1] });
    const start = t.mock.method(globalThis.MediaRecorder.prototype, "start");
    await recorder.start("/videos");
    assert.ok(start.mock.calls[0].arguments[0] > 0, "the recorder gives its data while it runs");
    record("one ");
    record("two ");
    await finished(2);
    assert.deepEqual(parts.map(({ fileContents }) => atob(fileContents)), ["one ", "two "]);

    connection.readyState = WebSocket.CLOSED;
    record("three ");
    recorder.stop();
    // the next recording begins before the end of this one is saved
    await recorder.start("/videos");
    assert.equal(recorders.length, 2);
    record("other");
    for (let i = 0; i < 20; i++) await nextTurn();
    t.mock.timers.tick(1000);
    for (let i = 0; i < 20; i++) await nextTurn();
    assert.equal(parts.length, 2);
    connection.readyState = WebSocket.OPEN;
    t.mock.timers.tick(1000);
    await finished(6);
    assert.equal(parts.slice(0, 5).map(({ fileContents }) => atob(fileContents)).join(""), "one two three B");
    assert.deepEqual(parts.map(({ isFirstPart, isLastPart }) => [isFirstPart, isLastPart]), [[true, false], [false, false], [false, false], [false, false], [false, true], [true, false]]);
    assert.equal(atob(parts[5].fileContents), "other");
    assert.deepEqual(prompts, []);
});

test("a recording that cannot be saved is reported and does not get into the next one", async t => {
    let broken = true;
    const { recorder, parts, prompts, finished } = createRecorder(t, { sizes: [5, 7, 0], send: () => { if (broken) throw new Error("no connection"); } });
    await recorder.start("/videos");
    recorder.stop();
    await finished(1);
    assert.deepEqual(prompts, ["Failed to record video."]);
    broken = false;
    await recorder.start("/videos");
    recorder.stop();
    await finished(3);
    assert.equal(Buffer.from(parts[0].fileContents, "base64").toString(), "C".repeat(7));
    // an empty recording is not a video
    await recorder.start("/videos");
    recorder.stop();
    await finished(4);
    assert.equal(prompts.length, 2);
});

test("a recording that does not start, or that the system ends, leaves nothing behind", async t => {
    const { recorder, recorders, tracks, signs } = createRecorder(t, { sizes: [] });
    await recorder.start("/videos");
    assert.equal(tracks[0].stopped, true);
    assert.equal(signs.size, 0);
    assert.equal(recorder.status, "stop");

    globalThis.MediaRecorder.prototype.start = () => {};
    await recorder.start("/videos");
    assert.equal(signs.size, 1);
    recorders[1].dispatchEvent(new Event("stop"));
    assert.equal(tracks[1].stopped, true);
    assert.equal(signs.size, 0);
    assert.equal(recorder.status, "stop");
});
