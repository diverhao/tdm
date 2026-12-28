const { test } = require("node:test");
const assert = require("node:assert/strict");
const { editing, widgetTdl, openDisplay } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { SymbolGallery } = require("../dist/rendererProcess/helperWidgets/SymbolGallery/SymbolGallery");
const { IpcManagerOnDisplayWindow } = require("../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");

/** A display with one Symbol widget in the folder /displays. */
function openSymbol(fields, options) {
    const display = openDisplay([widgetTdl("Symbol", "Symbol_1", { channelNames: ["ca://S"], text: { fileName: "fallback.svg" }, ...fields })], options);
    display.root.getDisplayWindowClient().getTdlFolder = () => "/displays";
    return { ...display, widget: display.get("Symbol_1") };
}

test("a Symbol shows the picture of its state, and the fallback picture if there is none", t => {
    const { widget, values } = openSymbol({ itemNames: ["off.svg", "/abs/on.svg", "https://x.org/fault.svg", "data:image/png;base64,AA"], itemValues: [0, 1, 2, 3] });
    const shown = value => {
        values["ca://S"] = value;
        return mount(t, widget._ElementSymbol).render()[0].props.src;
    };
    assert.equal(shown(0), "/displays/off.svg");
    assert.equal(shown(1), "/abs/on.svg");
    assert.equal(shown(2), "https://x.org/fault.svg");
    assert.equal(shown(3), "data:image/png;base64,AA");
    assert.equal(shown(4), "/displays/fallback.svg");
    assert.equal(shown(NaN), "/displays/fallback.svg");
});

test("a Symbol without states shows the fallback picture in both modes", t => {
    for (const mode of [editing, undefined]) {
        const { widget } = openSymbol({ itemNames: [], itemValues: [] }, { mode });
        assert.equal(mount(t, widget._ElementSymbol).render()[0].props.src, "/displays/fallback.svg");
    }
});

test("in web mode a Symbol gets each picture once from the server, and shows the stand-in for a file that cannot be read", t => {
    const { widget, values, root } = openSymbol({ itemNames: ["off.svg", "https://x.org/on.svg", "lost.svg"], itemValues: [0, 1, 2] });
    const asked = [];
    Object.assign(root.getDisplayWindowClient(), {
        getMainProcessMode: () => "web",
        getIpcManager: () => ({ sendFromRendererProcess: (event, data) => asked.push([event, data.fullFileName, data.widgetKey]) }),
    });
    t.mock.method(globalThis, "setInterval", () => 0); // the check of the connection
    const ipcManager = new IpcManagerOnDisplayWindow(root.getDisplayWindowClient(), 0);
    const reply = (fullFileName, content) => ipcManager.handleGetMediaContentReply({ displayWindowId: "1-1", widgetKey: "Symbol_1", fullFileName, content });
    const symbol = mount(t, widget._ElementSymbol);
    const shown = value => {
        values["ca://S"] = value;
        const [element] = symbol.render();
        return element?.type === "img" ? element.props.src : element?.type;
    };

    assert.equal(shown(0), undefined, "nothing while the picture is on its way");
    // the reply for the first picture comes after the PV has changed
    assert.equal(shown(1), "https://x.org/on.svg");
    reply("/displays/off.svg", "data:image/svg+xml;base64,T0ZG");
    assert.equal(shown(1), "https://x.org/on.svg");
    assert.equal(shown(0), "data:image/svg+xml;base64,T0ZG");
    assert.equal(shown(2), undefined);
    reply("/displays/lost.svg", "");
    assert.equal(shown(2), "svg");
    assert.equal(shown(0), "data:image/svg+xml;base64,T0ZG");
    assert.deepEqual(asked, ["/displays/off.svg", "/displays/lost.svg"].map(name => ["get-media-content", name, "Symbol_1"]));

    // the file is there again after a while
    const { now } = Date;
    t.mock.method(Date, "now", () => now() + 61_000);
    assert.equal(shown(2), "svg");
    assert.equal(asked.length, 3);
    reply("/displays/lost.svg", "data:lost");
    assert.equal(shown(2), "data:lost");
});

test("in web mode a Symbol asks once for a picture that is on its way, again after a reconnection, and keeps only so many", t => {
    const { widget, values, root } = openSymbol({ itemNames: ["a.svg", "b.svg"], itemValues: [0, 1] });
    const asked = [];
    Object.assign(root.getDisplayWindowClient(), {
        getMainProcessMode: () => "web",
        getIpcManager: () => ({ sendFromRendererProcess: (_event, data) => asked.push(data.fullFileName) }),
    });
    const symbol = mount(t, widget._ElementSymbol);
    const show = value => { values["ca://S"] = value; symbol.render(); return asked.splice(0); };
    assert.deepEqual([0, 1, 0, 1, 0].flatMap(show), ["/displays/a.svg", "/displays/b.svg"]);
    widget.setServerPicture("/displays/b.svg", "data:b");
    widget.handleIpcReconnected();
    assert.deepEqual(asked.splice(0), ["/displays/a.svg"]);

    // a rule can name a new picture for each value of a PV
    const large = "x".repeat(20 * 1024 * 1024);
    for (let i = 0; i < 4; i++) widget.setServerPicture(`/displays/${i}.svg`, large);
    assert.deepEqual([0, 1, 2, 3].map(i => widget.getPictureSource(`/displays/${i}.svg`) === large), [false, false, true, true]);
    assert.deepEqual(show(1), ["/displays/b.svg"]);
    // the picture on the screen stays when others arrive late
    widget.setServerPicture("/displays/b.svg", large);
    assert.deepEqual(show(1), []);
    for (const i of [5, 6]) widget.setServerPicture(`/displays/${i}.svg`, "x");
    widget.setServerPicture("/displays/7.svg", large);
    assert.equal(widget.getPictureSource("/displays/b.svg"), large);
});

/** A Symbol in web mode with a picture for each state, and the names of the files that it asks for */
function openWebSymbol(t, itemNames) {
    const { widget, values, root } = openSymbol({ itemNames, itemValues: itemNames.map((_, index) => index) });
    const asked = [];
    Object.assign(root.getDisplayWindowClient(), {
        getMainProcessMode: () => "web",
        getIpcManager: () => ({ sendFromRendererProcess: (_event, data) => asked.push(data.fullFileName) }),
    });
    const symbol = mount(t, widget._ElementSymbol);
    const show = value => {
        values["ca://S"] = value;
        const [element] = symbol.render();
        return element?.type === "img" ? element.props.src : element?.type;
    };
    return { widget, show, asked: () => asked.splice(0) };
}

test("in web mode the picture on the screen stays when the large pictures of earlier states arrive after it", t => {
    const { widget, show, asked } = openWebSymbol(t, [0, 1, 2, 3, 4, 5].map(state => `${state}.svg`));
    show(0);
    widget.setServerPicture("/displays/0.svg", "data:0");
    [1, 2, 3, 4, 5, 0].forEach(show);
    asked();
    const large = "x".repeat(12 * 1024 * 1024);
    for (const state of [1, 2, 3, 4, 5]) {
        widget.setServerPicture(`/displays/${state}.svg`, large);
        assert.equal(show(0), "data:0", `after picture ${state}`);
    }
    // the others still have a limit
    assert.deepEqual([1, 2, 3, 4, 5].map(state => widget.getPictureSource(`/displays/${state}.svg`) === large), [false, true, true, true, true]);
    assert.deepEqual(asked(), []);
});

test("in web mode a Symbol forgets the files that could not be read after a minute, except the one of its state", t => {
    let now = 1e12;
    t.mock.method(Date, "now", () => now);
    const { widget, show, asked } = openWebSymbol(t, ["lost.svg", "on.svg"]);
    show(0);
    widget.setServerPicture("/displays/lost.svg", "");
    for (let i = 0; i < 200; i++) widget.setServerPicture(`/displays/lost${i}.svg`, "");
    now += 30_000;
    widget.setServerPicture("/displays/recent.svg", "");
    assert.equal(widget._serverPictures.size, 202, "they are not asked for again too soon");
    now += 31_000;
    widget.setServerPicture("/displays/on.svg", "data:on");
    assert.deepEqual([...widget._serverPictures.keys()], ["/displays/lost.svg", "/displays/recent.svg", "/displays/on.svg"]);
    assert.deepEqual([show(0), show(1), show(0)], ["svg", "data:on", "svg"]);
    assert.deepEqual(asked(), ["/displays/lost.svg", "/displays/lost.svg"]);
});

test("the gallery forgets everything when it closes, and a late reply for another widget does not touch it", t => {
    const roots = [];
    t.mock.method(require("react-dom/client"), "createRoot", () => {
        const root = { mounted: false, render() { this.mounted = true; }, unmount() { this.mounted = false; } };
        roots.push(root);
        return root;
    });
    t.mock.method(globalThis, "setInterval", () => 0); // the check of the connection
    const gallery = new SymbolGallery({});
    const ipcManager = new IpcManagerOnDisplayWindow({ getSymbolGallery: () => gallery }, 0);
    const reply = widgetKey => ipcManager.handleGetSymbolGalleryReply({ displayWindowId: "1-1", widgetKey, page: 1, pageNames: ["valves"], pageImages: { [widgetKey]: "data:," } });

    gallery.createElement(() => {}, "Symbol_A", "");
    reply("Symbol_A");
    gallery.setSelectedImageName("Symbol_A");
    gallery.createElement(() => {}, "Symbol_B", "");
    assert.deepEqual(roots.map(({ mounted }) => mounted), [false, true]);
    assert.equal(gallery.getSelectedImageName(), "");
    reply("Symbol_A");
    assert.deepEqual([roots[1].mounted, gallery.getPageNames(), gallery.getPageImages()], [true, [], {}]);
    reply("Symbol_B");
    assert.deepEqual([gallery.getSelectedPage(), gallery.getPageNames(), Object.keys(gallery.getPageImages())], [1, ["valves"], ["Symbol_B"]]);
    gallery.removeElement();
    assert.equal(roots[1].mounted, false);
});
