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
