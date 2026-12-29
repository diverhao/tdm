const { test } = require("node:test");
const assert = require("node:assert/strict");
const { editing, operating, widgetTdl, openDisplay, fire, listenerCount, Log } = require("./support/renderer.cjs");
const React = require("react");
const { mount } = require("./support/mount.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { Channel_ACCESS_RIGHTS, ChannelSeverity, NDArray_ColorMode } = require("../dist/common/Epics");
const { colorMapNames, colorMapTable, colorMapGradient } = require("../dist/rendererProcess/widgets/Image/ImageColorMapData");

const roi = { xPv: "ca://R:X", yPv: "ca://R:Y", widthPv: "ca://R:W", heightPv: "ca://R:H", color: "red" };

/** An NTNDArray. The binning is in the order of the dimensions. */
const frame = (sizes, value, { colorMode, binning = [], attribute = [] } = {}) => ({
    dimension: sizes.map((size, i) => ({ size, binning: binning[i] ?? 1 })),
    attribute: [...attribute, ...colorMode === undefined ? [] : [{ name: "ColorMode", value: { value: colorMode } }]],
    value: { index: 6, value },
});

/** Whether an Image on the page has the outline of a lost PV */
const hasLostOutline = element => element.childNodes.some(function find(node) { return node.style?.outline?.startsWith("dotted") || node.childNodes?.some(find); });

/** A display with one Image widget. show() delivers a frame, update() new values of other PVs. */
function openImage({ text, style, channelNames = ["pva://IMG"], regionsOfInterest = [], ...options } = {}) {
    const display = openDisplay([widgetTdl("Image", "Image_1", {
        style: { width: 616, height: 596, ...style },
        text: { autoZ: false, zMin: 0, zMax: 100, colorMap: "gray", xMax: 100, yMax: 100, ...text },
        channelNames, regionsOfInterest,
    })], options);
    const widget = display.get("Image_1"), plot = widget.getPlot(), writes = [];
    let image;
    Object.assign(display.root.getChannelsManager(), {
        keyFor: name => name || undefined,
        getPvaFieldData: (name, field) => name === "pva://IMG" ? field ? image?.[field] : image : undefined,
        getValue: name => display.values[name],
        put: (name, value) => { writes.push([name, value]); return Promise.resolve(true); },
    });
    const update = values => {
        Object.assign(display.values, values);
        widget.mapDbrDataWitNewData(Object.keys(values));
    };
    const show = next => {
        image = next;
        widget.mapDbrDataWitNewData(["pva://IMG"]);
    };
    /** Red, green and blue of each pixel, one after the other. */
    const colors = () => [...plot.textureData].filter((_, i) => i % 4 !== 3);
    /** One color of each pixel, for a gray image this is its level. */
    const levels = () => colors().filter((_, i) => i % 3 === 0);
    return { ...display, widget, plot, writes, update, show, colors, levels };
}

test("the automatic range works for a mono image of any size and skips bad pixels", () => {
    const { plot, show, levels } = openImage({ text: { autoZ: true } });
    show(frame([1024, 1024], Array.from({ length: 1024 * 1024 }, (_, i) => i % 4096)));
    assert.deepEqual([plot.getImageInfo().zMin, plot.getImageInfo().zMax], [0, 4095]);
    assert.equal(plot.textureData.length, 4 * 1024 * 1024);
    assert.deepEqual([levels()[0], levels()[4095]], [0, 255]);

    show(frame([4, 1], [10, NaN, Infinity, 20]));
    assert.deepEqual([plot.getImageInfo().zMin, plot.getImageInfo().zMax], [10, 20]);
    assert.deepEqual(levels(), [0, 0, 255, 255]);
    // only the pixels of the image count
    show(frame([2, 1], [1, 2, 1000]));
    assert.equal(plot.getImageInfo().zMax, 2);
    // nothing to calculate a range from
    show(frame([2, 1], [NaN, NaN]));
    assert.equal(plot.getImageInfo().zMax, 2);
});

test("the automatic color range distinguishes adjacent 64-bit counts and spans large finite intensities", () => {
    const { plot, show, levels } = openImage({ text: { autoZ: true } });
    for (const base of [-9223372036854775808n, 18446744073709551612n]) {
        const data = [0n, 1n, 2n, 3n].map(i => String(base + i));
        show(frame([4, 1], data));
        assert.deepEqual([plot.getImageInfo().zMin, plot.getImageInfo().zMax], [data[0], data[3]]);
        assert.deepEqual(levels(), [0, 85, 170, 255]);
        assert.equal(plot.readPixel(2, 0), data[2]);
    }
    for (const magnitude of [1e308, 1e-309]) {
        show(frame([3, 1], [-magnitude, 0, magnitude]));
        assert.deepEqual(levels(), [0, 128, 255]);
    }
    show(frame([2, 1], [false, true]));
    assert.deepEqual(levels(), [0, 255]);
    assert.deepEqual([plot.readPixel(0, 0), plot.readPixel(1, 0)], ["false", "true"]);
});

test("pixels outside the range have the color of the nearest end, in each color mode", () => {
    const { show, levels, colors } = openImage();
    show(frame([4, 1], [-5, 0, 100, 120]));
    assert.deepEqual(levels(), [0, 0, 255, 255]);
    const { rgb1, rgb2, rgb3 } = NDArray_ColorMode;
    // two pixels: (120, 0, 100) and (-20, 50, NaN)
    const expected = [255, 0, 255, 0, 128, 0];
    show(frame([3, 2, 1], [120, 0, 100, -20, 50, NaN], { colorMode: rgb1 }));
    assert.deepEqual(colors(), expected);
    show(frame([2, 3, 1], [120, -20, 0, 50, 100, NaN], { colorMode: rgb2 }));
    assert.deepEqual(colors(), expected);
    show(frame([2, 1, 3], [120, -20, 0, 50, 100, NaN], { colorMode: rgb3 }));
    assert.deepEqual(colors(), expected);
});

test("a uniform image has the lowest color of the color map", () => {
    const { show, colors } = openImage({ text: { autoZ: true, colorMap: "parula" } });
    show(frame([1, 1], [5]));
    assert.deepEqual(colors(), [...new Uint8Array(colorMapTable("parula").buffer)].slice(0, 3));
});

test("the color maps have 256 opaque colors, and an unknown name is gray", () => {
    assert.equal(colorMapNames.length, 14);
    for (const name of colorMapNames) {
        const bytes = new Uint8Array(colorMapTable(name).buffer);
        assert.equal(bytes.length, 1024);
        assert.ok(bytes.every((byte, i) => i % 4 !== 3 || byte === 255), name);
        assert.equal(colorMapGradient(name).match(/rgb\(/g).length, 256);
    }
    assert.deepEqual(colorMapTable("unknown"), colorMapTable("gray"));
    assert.deepEqual([...new Uint8Array(colorMapTable("jet").buffer, 0, 4)], [0, 0, 127, 255]);
});

test("the image follows a new size, a new binning, and does not start with a made-up size", () => {
    const { plot, show, update, levels } = openImage({ regionsOfInterest: [roi] });
    update({ "ca://R:X": 3 });
    assert.equal(plot.hasImage(), false, "a region of interest is not an image");
    show(frame([3, 2], [0, 100, 0, 100, 0, 100]));
    assert.deepEqual(levels(), [0, 255, 0, 255, 0, 255]);
    const first = plot.textureData;
    show(frame([3, 2], [100, 100, 100, 100, 0, 100]));
    assert.equal(plot.textureData, first, "the buffer is used again");
    show(frame([2, 4], [0, 100, 0, 100, 0, 100, 0, 100]));
    assert.deepEqual(levels(), [0, 255, 0, 255, 0, 255, 0, 255]);
    const second = plot.textureData;
    show(frame([2, 4], [0, 100, 0, 100, 0, 100, 0, 100], { binning: [2, 2] }));
    assert.notEqual(plot.textureData, second, "the picture has another size on the detector");
});

test("the color mode and the binning belong to their attribute and dimensions", () => {
    const { plot, show } = openImage();
    const { mono, rgb1, rgb2, rgb3 } = NDArray_ColorMode;
    const read = (...args) => {
        show(frame(...args));
        const { colorMode, imageWidth, imageHeight, xBinning, yBinning } = plot.extractImageInfo();
        return [colorMode, imageWidth, imageHeight, xBinning, yBinning];
    };
    assert.deepEqual(read([4, 2], [], { attribute: [{ name: "UniqueId", value: { value: rgb1 } }] }), [mono, 4, 2, 1, 1]);
    assert.deepEqual(read([3, 4, 2], [], { colorMode: rgb1, binning: [1, 2, 4], attribute: [{ name: "Gain", value: { value: 0 } }] }), [rgb1, 4, 2, 2, 4]);
    assert.deepEqual(read([4, 3, 2], [], { colorMode: rgb2, binning: [2, 1, 4] }), [rgb2, 4, 2, 2, 4]);
    assert.deepEqual(read([4, 2, 3], [], { colorMode: rgb3, binning: [2, 4, 1] }), [rgb3, 4, 2, 2, 4]);
    // a server that does not know about binning
    assert.deepEqual(read([4, 2], [], { binning: [0, 0] }), [mono, 4, 2, 1, 1]);
});

test("a frame that cannot be shown is reported once and keeps the picture", t => {
    const errors = t.mock.method(Log, "error", () => {}).mock;
    const { show, levels } = openImage();
    show(frame([2, 1], [0, 100]));
    const broken = [frame([2, 2], [1]), frame([2, 1], undefined), frame([0, 1], []), frame([2], [1, 2]), frame([3, 1], [1, 2, 3], { colorMode: NDArray_ColorMode.rgb1 }),
        frame([2, 1], [1, 2], { colorMode: NDArray_ColorMode.bayer }), { value: { index: -1, value: undefined } }, 5];
    for (const bad of broken) {
        const before = errors.callCount();
        for (let i = 0; i < 3; i++) show(bad);
        assert.ok(errors.callCount() - before <= 1, JSON.stringify(bad));
        assert.deepEqual(levels(), [0, 255]);
    }
    assert.ok(errors.callCount() >= 5);
    const before = errors.callCount();
    show(frame([2, 1], [100, 0]));
    show(broken[0]);
    assert.equal(errors.callCount(), before + 1, "it is reported again after a good frame");
    assert.deepEqual(levels(), [255, 0]);
});

test("only the image PV causes work on the pixels, and none while the image is paused", t => {
    const { plot, show, update, levels } = openImage({ regionsOfInterest: [roi] });
    show(frame([2, 1], [0, 100]));
    const mapping = t.mock.method(plot, "mapDbrDataWitNewData").mock;
    update({ "ca://R:X": 3 });
    assert.equal(mapping.callCount(), 0);
    plot.getConfigPage().setPlaying(false);
    show(frame([2, 1], [100, 0]));
    assert.equal(mapping.callCount(), 0);
    assert.deepEqual(levels(), [0, 255]);
    plot.getConfigPage().switchColorMap("jet");
    assert.notDeepEqual(levels(), [0, 255], "the paused image can still get other colors");
    plot.getConfigPage().switchColorMap("gray");
    plot.getConfigPage().setPlaying(true);
    assert.deepEqual(levels(), [255, 0]);
});

test("an update without pixels does not calculate the image again, new pixels or another format do", t => {
    const { plot, show, levels } = openImage();
    const image = frame([2, 2], [0, 100, 0, 0]);
    show(image);
    const calculation = t.mock.method(plot, "generateTextureData").mock;
    const isCalculated = next => { calculation.resetCalls(); show(next); return calculation.callCount() === 1; };
    assert.equal(isCalculated({ ...image, alarm: { severity: 2 } }), false);
    assert.deepEqual(levels(), [0, 255, 0, 0]);
    // the same array with another shape
    const wide = { ...image, dimension: frame([4, 1]).dimension };
    assert.equal(isCalculated(wide), true);
    assert.equal(isCalculated({ ...wide, value: { index: 6, value: [100, 0, 0, 0] } }), true);
    assert.deepEqual(levels(), [255, 0, 0, 0]);
    // an equal frame that has come from the camera
    assert.equal(isCalculated({ ...wide, value: { index: 6, value: [100, 0, 0, 0] } }), true);
    plot.getConfigPage().switchColorMap("jet");
    assert.notDeepEqual(levels(), [255, 0, 0, 0], "the settings still change the colors");
});

test("a new channel does not get the paused image of the previous one", t => {
    const { plot, show, setMode, levels } = openImage();
    const button = mount(t, plot.getConfigPage()._ElementPlayPauseButton);
    const picture = () => button.render().find(({ type }) => type === "img").props.src;
    show(frame([2, 1], [0, 100]));
    button.render()[0].props.onMouseDown({ button: 0 });
    assert.equal(plot.playing, false);
    assert.match(picture(), /play\.svg/);
    show(frame([2, 1], [50, 50]));
    plot.getConfigPage().showConfigPage = true;
    setMode(editing);
    assert.equal(plot.getConfigPage().showConfigPage, false);
    setMode(operating);
    show(frame([2, 1], [100, 0]));
    assert.deepEqual(levels(), [255, 0]);
    assert.equal(plot.readPixel(0, 0), 100);
    assert.match(picture(), /pause\.svg/);
});

test("the readout and a pause belong to the picture on the screen and not to a frame that could not be shown", t => {
    t.mock.method(Log, "error", () => {});
    const { plot, show, levels, colors } = openImage({ text: { zMin: 11, zMax: 88 } });
    show(frame([2, 1], [11, 88]));
    show(frame([2, 1], [77]));
    assert.deepEqual([plot.readPixel(0, 0), plot.readPixel(1, 0)], [11, 88]);
    plot.getConfigPage().switchColorMap("jet");
    assert.deepEqual(colors(), [0, 0, 127, 127, 0, 0]);
    plot.getConfigPage().setPlaying(false);
    plot.getConfigPage().switchColorMap("gray");
    assert.deepEqual(levels(), [0, 255]);
    assert.deepEqual([plot.readPixel(0, 0), plot.readPixel(1, 0)], [11, 88]);
});

test("an image whose format is not known is not shown as a mono image", t => {
    const { mock } = t.mock.method(Log, "error", () => {});
    const { plot, show, levels } = openImage();
    const mode = value => ({ attribute: [{ name: "ColorMode", value: { value } }] });
    const good = frame([2, 1], [0, 100]);
    show(good);
    const compressed = { ...frame([2, 1], [192, 1, 0, 2]), codec: { name: "lz4" } };
    for (const bad of [compressed, frame([-2, 1], [1, 2]), frame([-2, -1], [1, 2]), frame([3, 2, 1], [1, 2, 3, 4, 5, 6], mode(99)),
        frame([3, 2, 1], [1, 2, 3, 4, 5, 6], mode("Unknown")), frame([4, 2, 1], Array(8).fill(1), mode(NDArray_ColorMode.rgb1))]) {
        const before = mock.callCount();
        show(bad);
        assert.equal(mock.callCount(), before + 1, JSON.stringify(bad));
        assert.deepEqual(levels(), [0, 255]);
        assert.deepEqual([plot.getImageInfo().imageWidth, plot.readPixel(1, 0)], [2, 100]);
        show(good);
    }
    show({ ...frame([2, 1], [100, 0]), codec: { name: "" } });
    assert.deepEqual(levels(), [255, 0]);
    show(frame([3, 1, 1], [10, 20, 30], mode("2")));
    assert.equal(plot.readPixel(0, 0), "10,20,30", "a server that sends its attributes as text");
    show(frame([3, 1, 1], [30, 20, 10], mode("RGB1")));
    assert.equal(plot.readPixel(0, 0), "30,20,10");
    show(frame([2, 1], [0, 100], mode("Mono")));
    assert.deepEqual(levels(), [0, 255]);
});

test("a hidden image calculates its pixels only when it is shown again", t => {
    const { widget, plot, show, levels } = openImage({});
    const draw = () => {
        const mocks = ["useEffect"].map(name => t.mock.method(React, name, () => {}));
        widget._ElementRaw();
        mocks.forEach(({ mock }) => mock.restore());
    };
    show(frame([2, 1], [0, 100]));
    const mapping = t.mock.method(plot, "mapDbrDataWitNewData").mock;
    widget.hide(false);
    for (let i = 0; i < 20; i++) show(frame([2, 1], [100, i]));
    draw();
    assert.equal(mapping.callCount(), 0);
    widget.unhide(false);
    draw();
    draw();
    assert.equal(mapping.callCount(), 1);
    assert.deepEqual(levels(), [255, 48]);
    // a paused image stays as it is
    plot.getConfigPage().setPlaying(false);
    widget.hide(false);
    show(frame([2, 1], [0, 0]));
    widget.unhide(false);
    draw();
    assert.deepEqual(levels(), [255, 48]);
});

test("the same picture is given to the graphics card once", t => {
    const { plot, show } = openImage({});
    let draws = 0, releases = 0;
    const canvas = { remove() {} }, mount = { appendChild(node) { node.parentNode = mount; } };
    show(frame([2, 1], [0, 100]));
    Object.assign(plot, {
        mountRef: { current: mount }, scene: {}, texture: { id: 1, version: 1, dispose() {}, image: { data: plot.textureData } },
        camera: { updateProjectionMatrix() {} }, renderer: { domElement: canvas, render: () => draws++, dispose() {}, forceContextLoss: () => releases++ },
    });
    plot.updateCanvasSize = () => {};
    const newDraws = change => {
        const before = draws;
        change();
        for (let i = 0; i < 5; i++) plot.drawImage();
        return draws - before;
    };
    assert.equal(newDraws(() => {}), 1);
    assert.equal(newDraws(() => {}), 0);
    assert.equal(newDraws(() => { plot.texture.version++; }), 1);
    assert.equal(newDraws(() => plot.setImageInfo({ ...plot.getImageInfo(), imageShownXmax: 1 })), 1);
    assert.equal(newDraws(() => { canvas.parentNode = undefined; }), 1, "at another place");
    // another plot can use the WebGL context
    assert.equal(newDraws(() => plot.setImageInfo({ ...plot.getImageInfo(), plotRegionWidth: 0, plotRegionHeight: 0 })), 0, "no space");
    assert.equal(releases, 1);
    assert.equal(plot.hasImage(), true);
});

test("the readout shows the pixel below the mouse, the first data row is at the top", () => {
    const { plot, show } = openImage();
    const readouts = [];
    plot.getConfigPage().setXyzCursorValues = values => readouts.push(values);
    // each data pixel is 10 x 20 detector pixels
    show(frame([2, 3], [1, 2, 3, 4, 5, 6], { binning: [10, 20] }));
    plot.showRange(0, 40, 0, 80);
    plot.setImageInfo({ ...plot.getImageInfo(), plotRegionWidth: 400, plotRegionHeight: 800 });
    plot.mountRef = { current: { getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 800 }) } };
    plot.handleMouseMoveOnImage(150, 700);
    assert.equal(readouts.length, 0, "there is no picture yet");
    plot.renderer = {};
    const at = (x, y) => {
        plot.handleMouseMoveOnImage(100 + x * 10, 50 + y * 10);
        return readouts.at(-1);
    };
    assert.deepEqual(at(0, 0), [0, 0, 1]);
    assert.deepEqual(at(5, 1), [5, 1, 1]);
    assert.deepEqual(at(15, 19), [15, 19, 2]);
    assert.deepEqual(at(5, 59), [5, 59, 5]);
    assert.equal(at(5, 60), undefined);
    assert.equal(at(25, 1), undefined);
    const { rgb1, rgb2, rgb3 } = NDArray_ColorMode;
    // 1 x 2 pixels: 1,2,3 above 4,5,6
    for (const [sizes, value, colorMode] of [[[3, 1, 2], [1, 2, 3, 4, 5, 6], rgb1], [[1, 3, 2], [1, 2, 3, 4, 5, 6], rgb2], [[1, 2, 3], [1, 4, 2, 5, 3, 6], rgb3]]) {
        show(frame(sizes, value, { colorMode }));
        assert.deepEqual([plot.readPixel(0, 0), plot.readPixel(0, 1), plot.readPixel(0, 2)], ["1,2,3", "4,5,6", "–"]);
    }
});

test("the cursor keeps pixel boundaries and calibrated coordinates, including X = -10000", () => {
    const at = (width, xMin, xMax, position) => {
        const { plot, show } = openImage({ text: { axisMode: "fixed", xMin, xMax, yMin: 1, yMax: 0 } });
        show(frame([width, 1], Array.from({ length: width }, (_, i) => i)));
        plot.mountRef = { current: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }) } };
        plot.renderer = {};
        let readout;
        plot.getConfigPage().setXyzCursorValues = values => { readout = values; };
        plot.handleMouseMoveOnImage(position, 250);
        return readout;
    };
    assert.deepEqual(at(100, 0, 100, 145), [29, 0, 29]);
    assert.deepEqual(at(100, -10050, -9950, 250), [-10000, 0, 50]);
    // one digit more than two neighboring pixels need, so that the value behind it has space
    assert.deepEqual(at(4, 0.5, 4.5, 31.25), [0.8, 0, 0]);
    assert.deepEqual(at(4, 1e7, 1e7 + 1, 31.25), [1e7 + 0.06, 0, 0]);
    assert.deepEqual(at(1024, -1.5, 1.5, 237.5), [-0.075, 0, 486]);
    assert.deepEqual(at(4, -1e308, 1e308, 250), [0, 0, 2]);
});

test("zoom keeps the point below the mouse and pan follows it", () => {
    const { plot } = openImage();
    const range = () => { const { xMin, xMax, yMin, yMax } = plot.getShownRange(); return [xMin, xMax, yMin, yMax].map(value => Math.round(value * 1000) / 1000); };
    plot.zoomImage(2, 20, 60);
    assert.deepEqual(range(), [10, 60, 30, 80]);
    plot.panImage(10, 10);
    assert.deepEqual(range(), [10, 60, 30, 80], "there is no picture to move");
    plot.renderer = {};
    const { plotRegionWidth, plotRegionHeight } = plot.getImageInfo();
    plot.panImage(plotRegionWidth / 50, plotRegionHeight / 25);
    assert.deepEqual(range(), [9, 59, 28, 78]);
    for (const factor of [1.1, 1 / 1.1]) {
        for (let i = 0; i < 9000; i++) plot.zoomImage(factor, 20, 60);
        const { xMin, xMax, yMin, yMax } = plot.getShownRange();
        assert.ok(xMax > xMin && yMax > yMin && Number.isFinite(xMax - xMin) && Number.isFinite(yMax - yMin));
    }
});

test("a dragged image follows the mouse, also in a zoomed window", t => {
    const { plot } = openImage();
    plot.renderer = { domElement: { remove() {} }, dispose() {}, forceContextLoss() {} };
    const picture = mount(t, plot._ElementImage);
    picture.render()[0].props.onMouseDown({ button: 0, clientX: 300, clientY: 300 });
    const width = plot.getPlotWidth(), height = plot.getPlotHeight();
    for (const [x, y] of [[1, 1], [2, 4], [5, 10]]) {
        fire("mousemove", { clientX: 300 + width * x / 100, clientY: 300 + height * y / 100, movementX: 9999, movementY: 9999 });
    }
    assert.deepEqual(Object.values(plot.getShownRange()).map(value => Math.round(value * 1000) / 1000), [-5, 95, -10, 90]);
    fire("mouseup");
});

test("an RGB image keeps its colors when the range is automatic", () => {
    const { plot, show, colors } = openImage({ text: { autoZ: true, zMin: 0, zMax: 100 } });
    const { rgb1, rgb2, rgb3 } = NDArray_ColorMode;
    for (const [sizes, value, colorMode] of [[[3, 1, 1], [10, 128, 200], rgb1], [[1, 3, 1], [10, 128, 200], rgb2], [[1, 1, 3], [10, 128, 200], rgb3]]) {
        show(frame(sizes, value, { colorMode }));
        assert.deepEqual(colors(), [10, 128, 200]);
        assert.deepEqual([plot.getImageInfo().zMin, plot.getImageInfo().zMax], [0, 255], "the color bar has the same range");
    }
});

test("the outline shows that the image is not connected", () => {
    const { NOT_CONNECTED, MAJOR, NO_ALARM } = ChannelSeverity;
    const outline = (channelNames, severities, mode) => {
        const image = openImage({ channelNames, regionsOfInterest: [roi], mode });
        const channels = image.root.getChannelsManager(), getWidgetSeverity = channels.getWidgetSeverity.bind(channels);
        channels.getWidgetSeverity = name => mode === editing ? getWidgetSeverity(name) : severities[name] ?? NOT_CONNECTED;
        return image.widget._getDisconnectOutlineStyle(image.widget.getChannelNames().slice(0, 1));
    };
    assert.equal(outline(["pva://IMG"], {}), "dotted 1.5px rgba(200,0,200,1)", "the same as for other widgets");
    // alarms, and the PVs of the regions of interest, are not shown
    assert.equal(outline(["pva://IMG"], { "pva://IMG": NO_ALARM }), "none");
    assert.equal(outline(["pva://IMG"], { "pva://IMG": MAJOR }), "none");
    assert.equal(outline([], {}), "none");
    assert.equal(outline(["   "], {}), "none");
    assert.equal(outline(["pva://IMG"], {}, editing), "none");
});

test("the outline stays after a reconnection until the first new image arrives", async t => {
    const { ioc, server, channels, settle, element } = await openLiveDisplay(t, { "pva://IMG": { structure: frame([2, 1], [0, 100]) } },
        [widgetTdl("Image", "Image_1", { channelNames: ["pva://IMG"] })]);
    const isMarked = () => hasLostOutline(element("Image_1"));
    assert.equal(isMarked(), false);
    ioc.disconnect("pva://IMG");
    await settle();
    assert.equal(isMarked(), true);
    // the page gets the type of the PV, but the camera has not sent an image yet
    server.resendAfterReconnect();
    channels.getChannel("pva://IMG").handlePvaGetMetaResult({ fields: { value: { fields: {} } } }, "");
    server.window.sendFromMainProcess("channel-access-right", { channelName: "pva://IMG", accessRight: 1 });
    channels.getRoot().getWidgetsManager().markForRedraw("Image_1");
    channels.getRoot().flushWidgets([]);
    await settle();
    assert.equal(isMarked(), true);
    ioc.reconnect("pva://IMG", {});
    await settle();
    assert.equal(isMarked(), false);
});

test("the outline shows that the camera sends frames that cannot be shown, and the picture is an old one", async t => {
    t.mock.method(Log, "error", () => {});
    const good = { ...frame([2, 1], [0, 100]), codec: { name: "" } }, compressed = { ...frame([2, 1], [1, 2, 3]), codec: { name: "lz4" } };
    const { ioc, settle, element, get } = await openLiveDisplay(t, { "pva://IMG": { structure: compressed } }, [widgetTdl("Image", "Image_1", { channelNames: ["pva://IMG"] })]);
    const plot = get("Image_1").getPlot();
    const isMarkedAfter = async structure => {
        ioc.set("pva://IMG", { structure });
        await settle();
        return hasLostOutline(element("Image_1"));
    };
    assert.equal(hasLostOutline(element("Image_1")), false, "there is no picture yet");
    assert.equal(await isMarkedAfter(good), false);
    for (const bad of [compressed, frame([2, 1], [1]), frame([0, 1], []), frame([2, 1], [1, 2], { colorMode: NDArray_ColorMode.bayer })]) {
        assert.equal(await isMarkedAfter(bad), true, JSON.stringify(bad));
        assert.equal(plot.readPixel(1, 0), 100);
        assert.equal(await isMarkedAfter(good), false);
    }
    // the first frame after a lost connection
    ioc.disconnect("pva://IMG");
    await settle();
    ioc.reconnect("pva://IMG", { structure: compressed });
    await settle();
    assert.equal(hasLostOutline(element("Image_1")), true);
    assert.equal(await isMarkedAfter(good), false);
    // a paused picture is meant to be an old one
    plot.getConfigPage().setPlaying(false);
    assert.equal(await isMarkedAfter(compressed), false);
});

test("the size of the plot does not depend on the arrival of data", () => {
    for (const [width, height, expected] of [[616, 596, [500, 500]], [100, 100, [0, 0]], [400, 90, [0, 0]]]) {
        const { plot, show } = openImage({ style: { width, height } });
        const size = () => [plot.getPlotWidth(), plot.getPlotHeight()];
        assert.deepEqual(size(), expected);
        show(frame([2, 1], [0, 100]));
        assert.deepEqual(size(), expected);
    }
});

test("the regions of interest add their PVs to the channels once, and only the image PV is saved", () => {
    const names = ["ca://R:X", "ca://R:Y", "ca://R:W", "ca://R:H"];
    const { widget, setMode } = openImage({ regionsOfInterest: [roi, { ...roi, xPv: "", yPv: "", widthPv: "", heightPv: "" }] });
    for (let i = 0; i < 3; i++) { setMode(editing); setMode(operating); }
    assert.deepEqual(widget.getChannelNames(), ["pva://IMG", ...names]);
    assert.deepEqual(widget.getTdlCopy(false).channelNames, ["pva://IMG"]);
    widget.getRegionsOfInterest().length = 0;
    setMode(editing); setMode(operating);
    assert.deepEqual(widget.getChannelNames(), ["pva://IMG"]);

    const empty = openImage({ channelNames: [], regionsOfInterest: [roi] }).widget;
    assert.deepEqual(empty.getChannelNames(), ["", ...names]);
    assert.deepEqual(empty.getTdlCopy(false).channelNames, []);
    assert.deepEqual(openImage({ channelNames: [] }).widget.getChannelNames(), []);
});

const release = () => fire("mouseup", { button: 0, buttons: 0 });

/** Render the box of the first region of interest. */
function mountRoi(t, image) {
    const component = image.plot.getRoi()._ElementRoi;
    const box = mount(t, component, { index: 0, roiData: image.widget.getRegionsOfInterest()[0] });
    const press = (cursor, button = 0, index = 0) => {
        const handled = [];
        const handles = box.render().filter(({ props }) => props.style?.cursor === cursor);
        handles[index].props.onMouseDown({ button, clientX: 200, clientY: 200, stopPropagation: () => handled.push("stop"), preventDefault: () => handled.push("prevent") });
        return handled;
    };
    /** Move the mouse away from where it was pressed. In a zoomed window movementX and movementY are not the distance. */
    const moveBy = (dx, dy) => fire("mousemove", { clientX: 200 + dx, clientY: 200 + dy, buttons: 1, movementX: 9999, movementY: 9999 });
    /** Left, top, width and height of the box in percent of the plot. */
    const shown = () => {
        const { left, top, width, height } = box.render()[0].props.style;
        const plotWidth = image.plot.getPlotWidth(), plotHeight = image.plot.getPlotHeight();
        return [left / plotWidth, top / plotHeight, width / plotWidth, height / plotHeight].map(value => Math.round(value * 100));
    };
    return { ...box, press, moveBy, shown };
}

test("a click on a region of interest writes nothing, a drag writes what it has changed", t => {
    const image = openImage({ regionsOfInterest: [roi] });
    const { press, moveBy } = mountRoi(t, image);
    // the box is at its default position until the PVs have values
    press("move");
    moveBy(50, 50);
    release();
    assert.deepEqual(image.writes, []);

    image.update({ "ca://R:X": 30, "ca://R:Y": 40, "ca://R:W": 10, "ca://R:H": 8 });
    const idle = listenerCount("mousemove");
    assert.deepEqual(press("move", 2), [], "the right button is for the context menu");
    assert.deepEqual(press("move", 1), [], "the middle button is for the channel name");
    assert.equal(listenerCount("mousemove"), idle);
    assert.deepEqual(press("move"), ["stop", "prevent"]);
    release();
    assert.deepEqual(image.writes, []);

    // 5 screen pixels are one image pixel
    const { plotRegionWidth, plotRegionHeight } = image.plot.getImageInfo();
    const x = plotRegionWidth / 100, y = plotRegionHeight / 100;
    const drag = (cursor, index, dx, dy) => {
        press(cursor, 0, index);
        // in several steps
        moveBy(dx * x / 2, dy * y / 3);
        moveBy(dx * x, dy * y);
        release();
        return image.writes.splice(0);
    };
    assert.deepEqual(drag("move", 0, 0.3, -0.3), [], "the PVs have whole pixels");
    assert.deepEqual(drag("move", 0, 7, 0), [["ca://R:X", 37]]);
    // Y is the distance from the first row, at the top
    assert.deepEqual(drag("move", 0, 0, 7), [["ca://R:Y", 47]]);
    // top, bottom, left, right
    assert.deepEqual(drag("ns-resize", 0, 0, -2), [["ca://R:Y", 38], ["ca://R:H", 10]]);
    assert.deepEqual(drag("ns-resize", 1, 0, 2), [["ca://R:H", 10]]);
    assert.deepEqual(drag("ns-resize", 1, 0, -50), [["ca://R:H", 1]]);
    assert.deepEqual(drag("ew-resize", 0, -2, 0), [["ca://R:X", 28], ["ca://R:W", 12]]);
    assert.deepEqual(drag("ew-resize", 1, 3, 0), [["ca://R:W", 13]]);
    assert.deepEqual(drag("ew-resize", 1, -50, 0), [["ca://R:W", 1]], "the smallest region is one pixel");
    assert.deepEqual(drag("ew-resize", 0, 50, 0), [["ca://R:X", 39], ["ca://R:W", 1]], "the other edge stays at 40");
    assert.deepEqual(drag("ns-resize", 0, 0, 50), [["ca://R:Y", 47], ["ca://R:H", 1]]);
    assert.deepEqual(drag("ew-resize", 0, 2.5, 0), [["ca://R:X", 33], ["ca://R:W", 7]]);

    // the edge is at the mouse again after it was held by the smallest size
    for (const [cursor, index, over, back, expected] of [
        ["ew-resize", 0, [30, 0], [5, 0], [["ca://R:X", 35], ["ca://R:W", 5]]], ["ew-resize", 1, [-30, 0], [-5, 0], [["ca://R:W", 5]]],
        ["ns-resize", 0, [0, 30], [0, 5], [["ca://R:Y", 45], ["ca://R:H", 3]]], ["ns-resize", 1, [0, -30], [0, -5], [["ca://R:H", 3]]],
    ]) {
        press(cursor, 0, index);
        for (const part of [0.1, 0.2, 0.5, 1]) moveBy(over[0] * x * part, over[1] * y * part);
        moveBy(back[0] * x, back[1] * y);
        release();
        assert.deepEqual(image.writes.splice(0), expected);
    }
    assert.equal(listenerCount("mousemove"), idle);
    assert.equal(listenerCount("mouseup"), 0);

    // the first drag has not ended because the window did not notice the release of the button
    press("move");
    fire("mousemove", { clientX: 5000, clientY: 5000, buttons: 0 });
    release();
    assert.deepEqual(image.writes, [], "nobody has chosen this position");
    press("move");
    assert.deepEqual(drag("move", 0, 7, 0), [["ca://R:X", 37]]);
    assert.equal(listenerCount("mousemove"), idle);
});

test("another mouse button or a lost PV does not write a region of interest", t => {
    const image = openImage({ regionsOfInterest: [roi] });
    const { press, moveBy, shown } = mountRoi(t, image);
    const x = image.plot.getPlotWidth() / 100, y = image.plot.getPlotHeight() / 100, idle = listenerCount("mousemove");
    image.show(frame([100, 100], Array(10000).fill(0)));
    image.update({ "ca://R:X": 30, "ca://R:Y": 40, "ca://R:W": 10, "ca://R:H": 8 });
    press("move");
    moveBy(7 * x, 0);
    // the right button is pressed and released during the drag
    fire("mouseup", { button: 2, buttons: 1 });
    assert.deepEqual(image.writes, []);
    moveBy(9 * x, 0);
    release();
    assert.deepEqual(image.writes.splice(0), [["ca://R:X", 39]]);
    image.update({});

    // the left button was released outside of the window, which gets only the events of the right one
    const events = [() => fire("mousemove", { clientX: 900, clientY: 900, button: 0, buttons: 2 }), () => fire("mouseup", { button: 2, buttons: 0 })];
    for (const event of events) {
        press("move");
        moveBy(7 * x, 5 * y);
        event();
        assert.deepEqual(shown(), [30, 40, 10, 8]);
        release();
        assert.deepEqual(image.writes, []);
        assert.equal(listenerCount("mousemove"), idle);
    }

    // a part of the position must not be written
    press("move");
    moveBy(7 * x, 5 * y);
    image.update({ "ca://R:Y": undefined });
    release();
    assert.deepEqual(image.writes, []);
    assert.deepEqual(shown(), [30, 40, 10, 8]);
});

test("a region of interest with a PV that is wrong or away is not dragged", t => {
    const drag = (fields, values, keyFor) => {
        const image = openImage({ regionsOfInterest: [{ ...roi, ...fields }] });
        if (keyFor) image.root.getChannelsManager().keyFor = keyFor;
        const { press, moveBy } = mountRoi(t, image);
        image.update({ "ca://R:X": 30, "ca://R:W": 10, "ca://R:H": 8, ...values });
        press("move");
        moveBy(image.plot.getPlotWidth() / 10, image.plot.getPlotHeight() / 10);
        release();
        return image.writes;
    };
    assert.deepEqual(drag({ yPv: "" }), [["ca://R:X", 40]], "a region needs no Y");
    assert.deepEqual(drag({ yPv: "bad://not-a-pv" }, {}, name => name.startsWith("bad:") ? undefined : name || undefined), []);
    // only the name of an internal PV has an initial value
    assert.deepEqual(drag({ yPv: "ca://YP=37" }), []);
    assert.deepEqual(drag({ yPv: "loc://y = 37" }), [["ca://R:X", 40], ["loc://y = 37", 47]]);
});

/** An image on the page with one region of interest. 5 screen pixels are one image pixel. */
async function openRegion(t, fields) {
    const pvs = { "ca://R:X": { value: 30 }, "ca://R:Y": { value: 40 }, "ca://R:W": { value: 20 }, "ca://R:H": { value: 10 } };
    const display = await openLiveDisplay(t, { "pva://IMG": { structure: frame([100, 100], Array(10000).fill(0)) }, ...pvs }, [widgetTdl("Image", "Image_1", {
        style: { width: 616, height: 596 }, text: { xMax: 100, yMax: 100 }, channelNames: ["pva://IMG"], regionsOfInterest: [{ ...roi, ...fields }],
    })]);
    const findBoxes = matches => display.page.all("div", display.element("Image_1")).filter(({ style }) => matches(style));
    return { ...display, findBoxes };
}

test("the border of a region of interest is dotted while one of its PVs has no value", async t => {
    const borderOf = ({ findBoxes }) => findBoxes(({ border }) => border?.endsWith(" red")).map(({ style }) => style.border);
    const display = await openRegion(t), { ioc, settle } = display;
    assert.deepEqual(borderOf(display), ["2px solid red"]);
    ioc.disconnect("ca://R:X");
    ioc.set("ca://R:Y", { value: 27 });
    await settle();
    assert.deepEqual(borderOf(display), ["2px dotted red"], "the box has the old X and the new Y");
    // the box stays at its place
    ioc.reconnect("ca://R:X");
    await settle();
    assert.deepEqual(borderOf(display), ["2px solid red"]);
    assert.deepEqual(borderOf(await openRegion(t, { xPv: "ca://R:WRONG" })), ["2px dotted red"], "a PV that does not exist");
    assert.deepEqual(borderOf(await openRegion(t, { xPv: "" })), ["2px solid red"], "a region needs no X");
});

test("a drag of an edge writes nothing if one of the two values cannot be written", async t => {
    const { ioc, page, channels, settle, writes, findBoxes } = await openRegion(t);
    const dragEdge = async index => {
        page.send(findBoxes(({ cursor }) => cursor === "ew-resize")[index], "mousedown", { button: 0, buttons: 1, clientX: 200, clientY: 200 });
        page.act(() => fire("mousemove", { clientX: 225, clientY: 200, buttons: 1 }));
        page.act(() => fire("mouseup", { button: 0, buttons: 0 }));
        const result = await writes();
        ioc.set("ca://R:X", { value: 30 });
        ioc.set("ca://R:W", { value: 20 });
        await settle();
        return result;
    };
    const [left, right] = [0, 1];
    assert.deepEqual(await dragEdge(left), [["ca://R:X", 35], ["ca://R:W", 15]]);
    for (const name of ["ca://R:X", "ca://R:W"]) {
        ioc.setAccess(name, Channel_ACCESS_RIGHTS.READ_ONLY);
        await settle();
        assert.deepEqual(await dragEdge(left), [], `${name} is read-only`);
        // the right edge does not change X
        assert.deepEqual(await dragEdge(right), name === "ca://R:X" ? [["ca://R:W", 25]] : []);
        ioc.setAccess(name, Channel_ACCESS_RIGHTS.READ_WRITE);
        await settle();
    }
    // the first value after a restart of the IOC is there, the type of the PV is not
    const width = channels.getChannel("ca://R:W");
    width.handleDisconnected();
    width.handleMonitorResult({ value: 20, severity: 0, status: 0, secondsSinceEpoch: 1, nanoSeconds: 0 });
    assert.deepEqual(await dragEdge(left), []);
});

test("a region of interest follows its PVs, its Y counts from the first row of the image", t => {
    const image = openImage({ regionsOfInterest: [roi] });
    const { shown } = mountRoi(t, image);
    // without values it is near the top left corner of the image, with and without an image
    assert.deepEqual(shown(), [20, 20, 50, 50]);
    const pixels = (width, height) => Array(width * height).fill(0);
    image.show(frame([100, 100], pixels(100, 100)));
    assert.deepEqual(shown(), [20, 20, 50, 50]);
    // it moves together with the image
    image.plot.showRange(10, 110, 10, 110);
    image.update({});
    assert.deepEqual(shown(), [10, 10, 50, 50]);
    image.plot.showRange(0, 100, 0, 100);
    image.update({ "ca://R:X": 30, "ca://R:Y": 40, "ca://R:W": 10, "ca://R:H": 8 });
    assert.deepEqual(shown(), [30, 40, 10, 8]);
    image.update({ "ca://R:X": NaN });
    assert.deepEqual(shown(), [30, 40, 10, 8]);
    // row zero stays at the top even if the frame shrinks or the binning changes
    image.show(frame([100, 60], pixels(100, 60)));
    assert.deepEqual(shown(), [30, 40, 10, 8]);
    image.show(frame([50, 30], pixels(50, 30), { binning: [2, 2] }));
    assert.deepEqual(shown(), [30, 40, 10, 8]);
    // the lower half of the image fills the plot
    image.plot.showRange(0, 100, 30, 60);
    image.update({ "ca://R:X": 0, "ca://R:Y": 30, "ca://R:W": 100, "ca://R:H": 30 });
    assert.deepEqual(shown(), [0, 0, 100, 100]);
});

test("a region of interest does not miss a value that arrives while it is drawn for the first time", t => {
    const image = openImage({ regionsOfInterest: [roi] });
    const component = image.plot.getRoi()._ElementRoi;
    const { render } = mount(t, props => {
        const element = component(props);
        // the box is registered for updates in an effect, this is before it
        image.update({ "ca://R:X": 30, "ca://R:Y": 40, "ca://R:W": 10, "ca://R:H": 8 });
        return element;
    }, { index: 0, roiData: roi });
    render();
    assert.equal(render()[0].props.style.width, image.plot.getPlotWidth() / 10);
});

test("the PV names of a region of interest use the macros of the embedded display", t => {
    const image = openImage({ regionsOfInterest: [{ ...roi, xPv: "ca://$(P):X", yPv: "", widthPv: "", heightPv: "" }] });
    const { Macros } = require("../dist/common/Macros");
    image.widget.setMacros(new Macros([["P", "CAM1"]]));
    image.widget.processChannelNames();
    const { press, moveBy } = mountRoi(t, image);
    image.update({ "ca://CAM1:X": 30 });
    press("move");
    moveBy(image.plot.getPlotWidth() / 10, 0);
    release();
    assert.deepEqual(image.writes, [["ca://CAM1:X", 40]]);
});

test("a typed limit of the color range is used and keeps the zoom", t => {
    const { plot, show, levels } = openImage();
    show(frame([2, 1], [0, 100]));
    plot.showRange(10, 20, 30, 40);
    const inputs = mount(t, plot.getConfigPage()._ElementZrangeInputs);
    const enter = (index, text) => {
        const nth = () => { let i = 0; return props => props.type === "text" && i++ === index; };
        inputs.type(text, nth());
        inputs.render().filter(({ type }) => type === "form")[index].props.onSubmit({ preventDefault() {} });
    };
    enter(1, "200");
    assert.deepEqual(levels(), [0, 128]);
    enter(0, "-200");
    assert.deepEqual(levels(), [128, 191]);
    assert.deepEqual(Object.values(plot.getShownRange()), [10, 20, 30, 40]);
    enter(1, "1e400");
    assert.equal(plot.getImageInfo().zMax, 200);
});

test("a typed limit of the visible range is used if the range has a size then", t => {
    const { plot } = openImage();
    const enter = (limit, text) => {
        const input = mount(t, plot.getConfigPage()._ElementRangeInput, { label: "", limit });
        input.type(text);
        input.render().find(({ type }) => type === "form").props.onSubmit({ preventDefault() {} });
        return Object.values(plot.getShownRange());
    };
    assert.deepEqual(enter("imageShownXmax", "50"), [0, 50, 0, 100]);
    for (const text of ["0", "1e400", "-1e400", "x"]) assert.deepEqual(enter("imageShownXmax", text), [0, 50, 0, 100]);
    assert.deepEqual(enter("imageShownYmin", "100"), [0, 50, 0, 100]);
    assert.deepEqual(enter("imageShownYmin", "200"), [0, 50, 100, 200], "the limits in the wrong order");
});

test("a 160 by 120 frame fills the fixed 640 by 480 axes and the ROI is in axis units", t => {
    const image = openImage({ text: { axisMode: "fixed", xMax: 640, yMin: 480, yMax: 0 }, regionsOfInterest: [roi] });
    const { plot } = image;
    image.show(frame([160, 120], Array.from({ length: 19200 }, (_, i) => i)));
    assert.deepEqual(plot.getViewAxes(), { left: 0, right: 640, top: 0, bottom: 480 });
    plot.mountRef = { current: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }) } };
    plot.renderer = {};
    let readout;
    plot.getConfigPage().setXyzCursorValues = values => { readout = values; };
    plot.handleMouseMoveOnImage(125, 125);
    assert.deepEqual(readout, [160, 120, 30 * 160 + 40]);
    plot.handleMouseMoveOnImage(499.9, 499.9);
    assert.deepEqual(readout, [639, 479, 19199]);
    const { shown, press, moveBy } = mountRoi(t, image);
    image.update({ "ca://R:X": 0, "ca://R:Y": 0, "ca://R:W": 160, "ca://R:H": 120 });
    assert.deepEqual(shown(), [0, 0, 25, 25]);
    press("move"); moveBy(50, 50); release();
    assert.deepEqual(image.writes, [["ca://R:X", 64], ["ca://R:Y", 48]]);
    plot.zoomImage(2, 160, 120);
    plot.handleMouseMoveOnImage(125, 125);
    assert.deepEqual(readout, [160, 120, 4840]);
    plot.getConfigPage().resetViewToFull();
    assert.deepEqual(plot.getViewAxes(), plot.getFrameAxes());
});

test("reversed X and upward Y use the numeric low edge for each ROI PV", t => {
    const image = openImage({ text: { axisMode: "fixed", xMin: 100, xMax: 0, yMin: 0, yMax: 100 }, regionsOfInterest: [roi] });
    image.show(frame([100, 100], Array(10000).fill(1)));
    const { shown, press, moveBy } = mountRoi(t, image);
    const reset = () => image.update({ "ca://R:X": 20, "ca://R:Y": 10, "ca://R:W": 30, "ca://R:H": 40 });
    reset();
    assert.deepEqual(shown(), [50, 50, 30, 40]);
    press("move"); moveBy(25, 25); release();
    assert.deepEqual(image.writes.splice(0), [["ca://R:X", 15], ["ca://R:Y", 5]]);
    reset(); press("ns-resize", 0, 0); moveBy(0, 25); release();
    assert.deepEqual(image.writes.splice(0), [["ca://R:H", 35]]);
    reset(); press("ew-resize", 0, 1); moveBy(25, 0); release();
    assert.deepEqual(image.writes, [["ca://R:X", 15], ["ca://R:W", 35]]);
});

test("limits from the PV follow offsets, binning and reversal and retain zoom on new frames", () => {
    const { plot, show } = openImage({ text: { axisMode: "pv" } });
    const data = frame([10, 8], Array(80).fill(0), { binning: [4, 2] });
    data.dimension[0].offset = 25;
    Object.assign(data.dimension[1], { offset: 31, reverse: true });
    show(data);
    assert.deepEqual(plot.getViewAxes(), { left: 25, right: 65, top: 47, bottom: 31 });
    plot.zoomImage(2, 45, 39);
    show(structuredClone(data));
    assert.deepEqual(plot.getViewAxes(), { left: 35, right: 55, top: 43, bottom: 35 });
    const rgb = frame([10, 8, 3], Array(240).fill(0), { colorMode: NDArray_ColorMode.rgb3 });
    rgb.dimension.splice(0, 2, ...data.dimension);
    show(rgb);
    assert.deepEqual(plot.getViewAxes(), { left: 35, right: 55, top: 43, bottom: 35 });
    show(frame([3, 2], [1,2,3,4,5,6]));
    assert.deepEqual(plot.getViewAxes(), { left: 0, right: 3, top: 0, bottom: 2 });
});

test("a calibrated image keeps fractional ROI coordinates when an axis unit spans several pixels", t => {
    const image = openImage({ text: { axisMode: "fixed", xMax: 1, yMin: 1, yMax: 0 }, regionsOfInterest: [roi] });
    image.show(frame([64, 32], Array(2048).fill(1)));
    const { shown, press, moveBy } = mountRoi(t, image);
    image.update({ "ca://R:X": 0.25, "ca://R:Y": 0.25, "ca://R:W": 0.5, "ca://R:H": 0.5 });
    assert.deepEqual(shown(), [25, 25, 50, 50]);
    press("move"); moveBy(125, -125); release();
    assert.deepEqual(image.writes, [["ca://R:X", 0.5], ["ca://R:Y", 0]]);
});

test("a saved pixel window counts from the first pixel of the frame, wherever the camera reads it", t => {
    const image = openImage({ regionsOfInterest: [roi] }), { plot, show, update } = image;
    const data = frame([100, 100], Array(10000).fill(0));
    Object.assign(data.dimension[0], { offset: 200, reverse: true });
    Object.assign(data.dimension[1], { offset: 300, reverse: true });
    show(data);
    // an old file does not have the setting
    for (const axisMode of ["pixels", undefined]) {
        plot.getMainWidget().getText().axisMode = axisMode;
        assert.deepEqual(plot.getFrameAxes(), { left: 0, right: 100, top: 0, bottom: 100 });
        assert.deepEqual(plot.getViewAxes(), plot.getFrameAxes(), "the image fills the plot");
    }
    const { shown } = mountRoi(t, image);
    update({ "ca://R:X": 30, "ca://R:Y": 40, "ca://R:W": 10, "ca://R:H": 8 });
    assert.deepEqual(shown(), [30, 40, 10, 8]);
});

test("a region without values is in the image, whatever its axes are", t => {
    for (const [text, expected] of [
        [{ axisMode: "fixed", xMin: 0, xMax: 1, yMin: 1, yMax: 0 }, [20, 20, 50, 50]],
        [{ axisMode: "fixed", xMin: 1, xMax: 0, yMin: 0, yMax: 1 }, [20, 20, 50, 50]],
        [{ axisMode: "fixed", xMin: 1000, xMax: 1200, yMin: 0, yMax: 200 }, [20, 20, 50, 50]],
        [{ axisMode: "fixed", xMin: 0, xMax: 20000, yMin: 20000, yMax: 0 }, [20, 20, 50, 50]],
    ]) {
        const image = openImage({ text, regionsOfInterest: [roi] });
        image.show(frame([100, 100], Array(10000).fill(0)));
        assert.deepEqual(mountRoi(t, image).shown(), expected, JSON.stringify(text));
    }
});

test("an empty saved pixel window uses the frame extent on the affected axis", () => {
    const { plot, show } = openImage({ text: { axisMode: "pixels", xMin: 7, xMax: 7, yMin: 20, yMax: 40 } });
    for (const width of [100, 50]) {
        show(frame([width, 80], Array(width * 80).fill(0)));
        assert.deepEqual(plot.getViewAxes(), { left: 0, right: width, top: 20, bottom: 40 });
    }
});

test("fixed axes without a range show the pixels of the whole frame", () => {
    const { plot, show } = openImage({ text: { axisMode: "fixed", xMin: 0, xMax: 100, yMin: 0, yMax: 0 } });
    for (const [width, height] of [[100, 80], [40, 90]]) {
        show(frame([width, height], Array(width * height).fill(0)));
        assert.deepEqual(plot.getViewAxes(), { left: 0, right: width, top: 0, bottom: height });
    }
});

test("only the PV with an integer type rounds its part of a region", async t => {
    // 500 x 500 screen pixels show 10 axis units and 1000 pixels of the image
    for (const [types, values, shownWidth, drags] of [
        [{ X: "LONG", W: "DOUBLE" }, { X: 2, W: 0.5 }, 25, { right: [15, { W: 0.8 }], left: [-20, { X: 2, W: 0.5 }], move: [40, { X: 3 }] }],
        [{ X: "DOUBLE", W: "LONG" }, { X: 2.3, W: 2 }, 100, { right: [40, { W: 3 }], left: [-40, { X: 1.3, W: 3 }], move: [5, { X: 2.4 }] }],
        [{ X: "LONG", W: "LONG" }, { X: 2, W: 2 }, 100, { right: [40, { W: 3 }], left: [-40, { X: 1, W: 3 }], move: [40, { X: 3 }] }],
        [{ X: "DOUBLE", W: "DOUBLE" }, { X: 2.3, W: 0.5 }, 25, { right: [15, { W: 0.8 }], left: [-20, { X: 1.9, W: 0.9 }], move: [5, { X: 2.4 }] }],
    ]) {
        const pvs = Object.fromEntries(Object.entries(types).map(([key, type]) => ["ca://" + key, { type, value: values[key] }]));
        const display = await openLiveDisplay(t, { "pva://IMG": { structure: frame([1000, 1000], Array(1000000).fill(0)) }, ...pvs }, [widgetTdl("Image", "Image_1", {
            style: { width: 616, height: 596 }, text: { axisMode: "fixed", xMin: 0, xMax: 10, yMin: 10, yMax: 0 }, channelNames: ["pva://IMG"],
            regionsOfInterest: [{ color: "red", xPv: "ca://X", yPv: "", widthPv: "ca://W", heightPv: "" }],
        })]);
        const find = matches => display.page.all("div", display.element("Image_1")).filter(({ style }) => matches(style));
        const [frameOfBox] = find(({ border }) => border?.endsWith(" red"));
        assert.equal((frameOfBox.style.width?.endsWith("px") ? frameOfBox : frameOfBox.parentNode).style.width, `${shownWidth}px`);
        for (const [name, [dx, expected]] of Object.entries(drags)) {
            const handles = find(({ cursor }) => cursor === (name === "move" ? "move" : "ew-resize"));
            display.page.send(handles[name === "right" ? 1 : 0], "mousedown", { button: 0, buttons: 1, clientX: 200, clientY: 200 });
            display.page.act(() => fire("mousemove", { clientX: 200 + dx, clientY: 200, buttons: 1 }));
            display.page.act(() => fire("mouseup", { button: 0, buttons: 0 }));
            const written = Object.fromEntries((await display.writes()).map(write => [write[0].slice(5), Math.round(write.at(-1) * 1000) / 1000]));
            // what already has this value is not written
            const changes = Object.fromEntries(Object.entries(expected).filter(([key, value]) => value !== values[key]));
            assert.deepEqual(written, changes, `${JSON.stringify(types)} ${name}`);
            for (const [key, value] of Object.entries(values)) display.ioc.set("ca://" + key, { value });
            await display.settle();
        }
    }
});

test("a region writes whole numbers to PVs that have no other ones, and its opposite edge does not move", async t => {
    const names = ["X", "Y", "W", "H"];
    for (const [protocol, type, expected] of [
        ["pva", "INT64", { move: [["X", 120], ["Y", 120]], left: [["X", 98], ["W", 52]] }], ["pva", "UINT", { move: [["X", 120], ["Y", 120]], left: [["X", 98], ["W", 52]] }],
        ["ca", "LONG", { move: [["X", 120], ["Y", 120]], left: [["X", 98], ["W", 52]] }], ["ca", "DOUBLE", { move: [["X", 119.8], ["Y", 119.8]], left: [["X", 97.8], ["W", 52.2]] }],
    ]) {
        const name = key => `${protocol}://${key}`;
        const pvs = Object.fromEntries([["X", 100], ["Y", 100], ["W", 50], ["H", 50]].map(([key, value]) => [name(key), { type, value }]));
        const display = await openLiveDisplay(t, { "pva://IMG": { structure: frame([1000, 1000], Array(1000000).fill(0)) }, ...pvs }, [widgetTdl("Image", "Image_1", {
            style: { width: 616, height: 596 }, text: { axisMode: "fixed", xMin: 0, xMax: 500, yMin: 500, yMax: 0 }, channelNames: ["pva://IMG"],
            regionsOfInterest: [{ color: "red", ...Object.fromEntries([["xPv", "X"], ["yPv", "Y"], ["widthPv", "W"], ["heightPv", "H"]].map(([field, key]) => [field, name(key)])) }],
        })]);
        // 500 x 500 screen pixels show 500 axis units and 1000 pixels of the image
        const drag = async (cursor, dx, dy) => {
            const [handle] = display.page.all("div", display.element("Image_1")).filter(({ style }) => style.cursor === cursor);
            display.page.send(handle, "mousedown", { button: 0, buttons: 1, clientX: 200, clientY: 200 });
            display.page.act(() => fire("mousemove", { clientX: 200 + dx, clientY: 200 + dy, buttons: 1 }));
            display.page.act(() => fire("mouseup", { button: 0, buttons: 0 }));
            const written = (await display.writes()).map(write => [write[0].slice(name("").length), Math.round(write.at(-1) * 1000) / 1000]);
            names.forEach((key, index) => display.ioc.set(name(key), { value: [100, 100, 50, 50][index] }));
            await display.settle();
            return written;
        };
        assert.deepEqual(await drag("move", 19.8, 19.8), expected.move, `${protocol} ${type}`);
        assert.deepEqual(await drag("ew-resize", -2.2, 0), expected.left, `${protocol} ${type}`);
    }
});

test("an image with an empty color mode is mono, one with an unknown mode is not shown", () => {
    const { plot, show } = openImage();
    const modeOf = value => {
        show(frame([2, 1], [0, 100], { attribute: [{ name: "ColorMode", value }] }));
        return plot.extractColorMode([{ name: "ColorMode", value }]);
    };
    for (const value of [undefined, null, {}, { value: null }, { value: "" }, { value: " " }, { value: "Mono" }, { value: 0 }]) assert.equal(modeOf(value), NDArray_ColorMode.mono, JSON.stringify(value));
    for (const value of [{ value: "Bayer" }, { value: 77 }]) assert.notEqual(modeOf(value), NDArray_ColorMode.mono);
});

test("moving two fingers sideways does not zoom", () => {
    const { plot, show } = openImage();
    show(frame([100, 100], Array(10000).fill(0)));
    plot.mountRef = { current: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }) } };
    plot.renderer = {};
    const wheel = (deltaX, deltaY) => { plot.handleWheel({ deltaX, deltaY, clientX: 250, clientY: 250, preventDefault() {} }); return plot.getShownRange().xMax - plot.getShownRange().xMin; };
    const before = wheel(0, 0);
    for (const [deltaX, deltaY] of [[30, 0], [30, 1], [-30, -1]]) assert.equal(wheel(deltaX, deltaY), before);
    assert.notEqual(wheel(1, 30), before);
});
