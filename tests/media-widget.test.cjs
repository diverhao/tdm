const { test } = require("node:test");
const assert = require("node:assert/strict");
const { editing, operating, definitions, widgetTdl, openDisplay, Log } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { playHlsStream } = require("../dist/rendererProcess/widgets/Media/playHlsStream");

/** A display with one Media widget in the file /displays/panel.tdl. */
function openMedia(fields, { mode = operating, mainProcessMode = "desktop" } = {}) {
    const display = openDisplay([widgetTdl("Media", "Media_1", fields)], { mode });
    const client = display.root.getDisplayWindowClient();
    const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
    const file = Object.assign(Object.create(DisplayWindowFile.prototype), new DisplayWindowFile(client));
    Object.assign(client, { getMainProcessMode: () => mainProcessMode, getTdlFolder: () => "/displays", getDisplayWindowFile: () => file });
    return { ...display, widget: display.get("Media_1") };
}

test("the type of a media file comes from its name", () => {
    const { widget } = openMedia();
    const types = {
        image: [definitions.defaultMediaTdl.text.fileName, "a.svg", "a.WEBP", "/x/a.png", "a.jpg", "https://x.org/a.svg", "data:image/webp;base64,AA",
            "https://x.org/a.png?version=3", "https://x.org/a.SVG#top", "https://x.org/plot.php?name=a.png"],
        pdf: ["a.pdf"],
        "video-local-file": ["a.mp4", "b.webm"],
        "video-mjpeg": ["http://cam/a.mjpg", "http://cam/a.MJPEG?fps=5", "http://cam:8081/a.jpg?fps=5"],
        "video-hls": ["https://cam/live.m3u8", "http://cam:8081/live.m3u8?token=1"],
        "video-rtsp": ["rtsp://cam/1"],
        "video-remote-stream": ["https://x.org/page", "https://x.org/page?name=a.b"],
    };
    for (const [type, names] of Object.entries(types)) {
        for (const name of names) assert.equal(widget.getMediaType(name), type, name);
    }
    assert.equal(widget.getMediaType("a.txt"), undefined);
});

test("the rules of a Media widget run in operating mode only", () => {
    const { widget, setMode, values } = openMedia({
        text: { fileName: "a.png" },
        rules: [{ boolExpression: "[ca://GATE] == 1", propertyName: "Default File Name", propertyValue: "b.png", id: "r1" }],
    }, { mode: editing });
    const shown = () => { widget.updateAllStyleAndText(); return widget.getAllText().fileName; };
    values["ca://GATE"] = 1;
    assert.equal(shown(), "a.png");
    setMode(operating);
    assert.equal(shown(), "b.png");
    values["ca://GATE"] = 0;
    assert.equal(shown(), "a.png");
});

test("the user can operate a video or a document that a rule shows, and a picture lets the mouse through", t => {
    for (const [fileName, other, before, after] of [
        ["a.png", "b.mp4", "none", "auto"], ["a.png", "https://cam/live.m3u8", "none", "auto"], ["a.pdf", "b.png", "auto", "none"],
    ]) {
        const { widget, values, setMode } = openMedia({
            text: { fileName }, rules: [{ boolExpression: "[ca://GATE] == 1", propertyName: "Default File Name", propertyValue: other, id: "r1" }],
        });
        const mouse = () => mount(t, widget._ElementRaw).find("div").style.pointerEvents;
        assert.equal(mouse(), before);
        values["ca://GATE"] = 1;
        assert.equal(mouse(), after);
        values["ca://GATE"] = 0;
        assert.equal(mouse(), before);
        setMode(editing);
        assert.equal(mouse(), "auto");
    }
});

test("another video file gets a new video element", t => {
    const { widget } = openMedia({ text: { fileName: "a.mp4" } });
    const video = () => mount(t, widget._ElementVideoLocalFile).render()[0];
    const first = video();
    assert.equal(first.props.children.props.src, "/displays/a.mp4");
    widget.getAllText().fileName = "b.mp4";
    assert.notEqual(video().key, first.key);
});

test("relative files start at the folder of the display that contains the widget", () => {
    const { widget, root } = openMedia({ text: { fileName: "img/a.png" } });
    const source = () => widget._ElementImage().props.src;
    assert.equal(source(), "/displays/img/a.png");
    root.getWidgetsManager().getWidget = key => key === "EmbeddedDisplay_1" ? { getFullTdlFileName: () => "/other/panel.tdl" } : undefined;
    widget.setEmbeddedDisplayWidgetKey("EmbeddedDisplay_1");
    assert.equal(source(), "/other/img/a.png");
});

test("web mode asks for a file once, after the widget has been drawn", t => {
    const { widget, requests } = openMedia({ text: { fileName: "/x/a.png" } }, { mainProcessMode: "web" });
    const asked = () => requests.filter(({ event }) => event === "get-media-content").map(({ data }) => data.fullFileName);
    const area = mount(t, () => { const element = widget._ElementMedia(); assert.deepEqual(asked(), expected); return element; });
    let expected = [];
    area.render();
    expected = ["/x/a.png"];
    area.render();
    assert.deepEqual(asked(), expected);
    assert.equal(widget._ElementImage().props.src, "");
    widget.setBase64Content("data:image/png;base64,AA", "/x/a.png");
    assert.equal(widget._ElementImage().props.src, "data:image/png;base64,AA");
    // the browser can load these itself
    for (const fileName of ["https://x.org/a.png", "data:image/png;base64,BB"]) {
        widget.getAllText().fileName = fileName;
        widget.fetchMediaContent();
        assert.equal(widget._ElementImage().props.src, fileName);
    }
    assert.deepEqual(asked(), expected);
});

test("in web mode only the content of the present file is shown, and a request that got lost is repeated", t => {
    const { widget, requests, root } = openMedia({ text: { fileName: "a.png" } }, { mainProcessMode: "web" });
    const client = root.getDisplayWindowClient();
    const asked = () => requests.splice(0).map(({ data }) => data.fullFileName);
    const area = mount(t, widget._ElementMedia);
    const show = fileName => { widget.getAllText().fileName = fileName; area.render(); return widget.getMediaSource(); };
    requests.length = 0;
    assert.deepEqual([show("a.png"), show("b.png"), asked()], ["", "", ["/displays/a.png", "/displays/b.png"]]);
    widget.setBase64Content("data:a", "/displays/a.png");
    assert.equal(show("b.png"), "");
    widget.handleIpcReconnected();
    assert.deepEqual(asked(), ["/displays/b.png"]);
    widget.setBase64Content("data:b", "/displays/b.png");
    widget.handleIpcReconnected();
    assert.deepEqual([show("b.png"), asked()], ["data:b", []]);
    assert.deepEqual([show("a.png"), asked()], ["", ["/displays/a.png"]]);
    widget.setBase64Content("data:a", "/displays/a.png");
    // the display was saved in another folder
    client.getTdlFolder = () => "/other";
    assert.deepEqual([show("a.png"), asked()], ["", ["/other/a.png"]]);
});

test("the default picture comes from TDM, not from the folder of the display", t => {
    for (const mainProcessMode of ["desktop", "web"]) {
        const { widget, requests } = openMedia({}, { mainProcessMode });
        requests.length = 0;
        mount(t, widget._ElementMedia).render();
        assert.equal(widget._ElementImage().props.src, "../../../webpack/resources/webpages/icon-macos.svg");
        assert.deepEqual(requests, []);
    }
});

test("a broken video stream is tried again until the widget is removed", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const errors = t.mock.method(Log, "error", () => {}).mock;
    const calls = [], handlers = {};
    class Player {
        static Events = { ERROR: "error", FRAG_LOADED: "loaded", LEVEL_LOADED: "playlist" };
        static ErrorTypes = { NETWORK_ERROR: "network", MEDIA_ERROR: "media", OTHER_ERROR: "other" };
        levels = [];
        on(event, handler) { handlers[event] = data => handler(event, data); }
    }
    for (const name of ["loadSource", "attachMedia", "startLoad", "recoverMediaError", "destroy"]) Player.prototype[name] = () => calls.push(name);
    const player = {};
    const Hls = class extends Player { constructor() { super(); player.current = this; } };
    const video = { paused: false, play: () => { calls.push("play"); return Promise.resolve(); } };
    const states = [];
    const stop = playHlsStream(Hls, video, "https://cam/live.m3u8", isBroken => states.push(isBroken));
    const after = action => { calls.length = 0; action(); t.mock.timers.tick(10_000); return calls.splice(0); };
    const fail = (type, fatal = true) => after(() => handlers.error({ fatal, type, details: "x" }));

    assert.deepEqual(calls.splice(0), ["loadSource", "attachMedia"]);
    assert.deepEqual(fail("network", false), []);
    assert.deepEqual(fail("network"), ["loadSource"], "the playlist has not arrived yet");
    player.current.levels = [{}];
    assert.deepEqual(fail("network"), ["startLoad"]);
    assert.deepEqual(fail("media"), ["recoverMediaError", "play"]);
    video.paused = true;
    assert.deepEqual(fail("media"), ["recoverMediaError"]);
    assert.equal(errors.callCount(), 1, "one message for one break");
    assert.deepEqual(states, [true]);
    handlers.loaded();
    handlers.loaded();
    assert.deepEqual(states, [true, false]);
    assert.deepEqual(after(() => { handlers.error({ fatal: true, type: "network" }); stop(); }), ["destroy"]);
    assert.equal(errors.callCount(), 2);
    assert.deepEqual(fail("other"), ["destroy"]);

    // an encoder that is started again counts its segments from 0
    video.paused = false;
    calls.length = 0;
    playHlsStream(Hls, video, "https://cam/live.m3u8", () => {});
    const playlist = (startSN, { level = 0, live = true } = {}) =>
        after(() => handlers.playlist({ level, details: { live, startSN, endSN: startSN + 5 } }));
    calls.length = 0;
    assert.deepEqual([playlist(90), playlist(91), playlist(89), playlist(0, { level: 1 }), playlist(95)], [[], [], [], [], []], "nothing to do");
    assert.deepEqual(playlist(1), ["loadSource", "play"]);
    assert.deepEqual([playlist(2), playlist(8)], [[], []]);
    assert.deepEqual(playlist(0, { live: false }), [], "a recorded video");
});

test("a camera whose stream has ended is asked again and does not show its old picture meanwhile", t => {
    const { widget } = openMedia({ text: { fileName: "http://cam/a.mjpeg" } });
    // in editing mode there is no stream
    widget.handleVideoStreamEnded("http://cam/a.mjpeg");
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // the browser gives an element without an address the address ""
    const picture = { src: "http://cam/a.mjpeg", removeAttribute() {} };
    const element = mount(t, widget._ElementVideoMJPEG, {}, [picture]);
    const render = () => {
        const props = element.find("img");
        picture.src = props.src ?? "";
        return [props.src, props.style.outline];
    };
    const playing = ["http://cam/a.mjpeg", "none"], outline = "dotted 1.5px rgba(200,0,200,1)";
    assert.deepEqual(render(), playing);
    widget.handleVideoStreamEnded("http://cam/b.mjpeg");
    assert.deepEqual(render(), playing, "another camera");

    // two streams to the same address
    for (let i = 0; i < 2; i++) widget.handleVideoStreamEnded("http://cam/a.mjpeg");
    assert.deepEqual(render(), [undefined, outline]);
    t.mock.timers.tick(4999);
    widget.handleVideoStreamEnded("http://cam/a.mjpeg");
    assert.deepEqual(render(), [undefined, outline]);
    t.mock.timers.tick(1);
    assert.deepEqual(render(), ["http://cam/a.mjpeg", outline], "it is asked for, but there is no picture yet");
    widget.handleVideoStreamEnded("http://cam/a.mjpeg");
    assert.deepEqual(render(), [undefined, outline]);
    t.mock.timers.tick(5000);
    render();
    element.find("img").onLoad();
    assert.deepEqual(render(), playing);

    // another address does not wait for the old one
    widget.handleVideoStreamEnded("http://cam/a.mjpeg");
    widget.getAllText().fileName = "http://cam/b.mjpeg";
    render();
    assert.deepEqual(render(), ["http://cam/b.mjpeg", "none"]);

    // the camera does not answer
    element.find("img").onError({ currentTarget: picture });
    assert.deepEqual(render(), [undefined, outline]);
});
