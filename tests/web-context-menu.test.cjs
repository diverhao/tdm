const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setTimeout: delay } = require("node:timers/promises");
const { openDisplay, widgetTdl, editing, operating } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const ReactDOM = require("react-dom/client");
const { ContextMenu } = require("../dist/rendererProcess/windows/DisplayWindow/ContextMenu");

/** A display in a browser. The menu is not drawn, its entries are read from the elements that React gets. */
function open(t, { mode = operating, editable = true, utility = false, widgets = [] } = {}) {
    const { root } = openDisplay([widgetTdl("Label", "Label_1"), ...widgets], { mode });
    const calls = [];
    root.getEditable = () => editable;
    const menu = new ContextMenu(Object.assign(root.getDisplayWindowClient(), {
        getMainProcessMode: () => "web",
        getIsUtilityWindow: () => utility,
        getIpcManager: () => ({
            handleContextMenuCommand: ({ command, subcommand }) => calls.push([command, subcommand]),
            handleWidgetSpecificAction: ({ widgetKey, actionName }) => calls.push([widgetKey, actionName]),
        }),
        print: () => { throw new Error("no printer"); },
    }));

    // an open menu gets the Escape key of the next test
    t.after(() => menu.hideElement());

    // the menus on the page, and the React roots that are not unmounted
    const shown = [];
    let roots = 0;
    t.mock.method(document, "createElement", () => {
        const element = { style: {}, remove: () => shown.splice(shown.indexOf(element), 1) };
        return element;
    });
    t.mock.method(document.body, "appendChild", element => shown.push(element));
    t.mock.method(ReactDOM, "createRoot", element => {
        roots++;
        return { render: content => { element.items = mount(t, content.type, content.props).render(); }, unmount: () => roots-- };
    });
    /** The entries of the menu for a right click, `null` is a separator. */
    const items = (widgetKey, options, position = [0, 0]) => {
        menu.show(widgetKey, position, options);
        return shown.at(-1).items.filter(({ props }) => props.menuItem !== undefined);
    };
    return {
        shown, calls, menu, countRoots: () => roots,
        labels: (widgetKey, options) => items(widgetKey, options).map(({ props }) => props.menuItem.label ?? null),
        click: (label, widgetKey, options) => {
            const { type, props } = items(widgetKey, options).find(({ props }) => props.menuItem.label === label);
            mount(t, type, props).find("div", ({ onClick }) => onClick).onClick({ stopPropagation() {}, preventDefault() {} });
        },
        items,
    };
}

test("the menu of one widget does not change the menu of the others", t => {
    const { labels } = open(t);
    const before = labels("TextUpdate_1");
    const forCalculator = labels("Calculator_1");
    for (const label of ["Reload Display", "Save Display (to Server) As", "Download Display (to Local)", "Duplicate Display", "Copy PV Names", "Copy PV Values"]) {
        assert.ok(before.includes(label), label);
        assert.ok(!forCalculator.includes(label), label);
    }
    const forPvMonitor = labels("PvMonitor_1");
    assert.ok(forPvMonitor.includes("Save Display (to Server) As") && !forPvMonitor.includes("Reload Display"));
    assert.deepEqual(labels("TextUpdate_1"), before);
});

test("only a display that may be edited has an entry for it", t => {
    const canEdit = options => {
        const { labels } = open(t, options);
        return ["Canvas", "TextUpdate_1"].map(key => labels(key).includes("Edit Display"));
    };
    assert.deepEqual(canEdit({ editable: false }), [false, false]);
    assert.deepEqual(canEdit({ utility: true }), [false, false]);
    assert.deepEqual(canEdit({}), [true, true]);
});

test("the menu for creating widgets has each widget once", t => {
    const { items } = open(t, { mode: editing });
    const submenus = items("Canvas").map(({ props }) => props.menuItem).filter(({ label }) => label?.startsWith("Create ") && label.endsWith("Widget"));
    assert.equal(submenus.length, 4);
    const names = submenus.flatMap(({ submenu }) => submenu.map(({ label }) => label)).filter(label => label !== undefined);
    assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), []);
    assert.ok(names.includes("PV Monitor"));
});

test("widgets add their own entries in front", t => {
    const { labels, click, calls } = open(t);
    const selection = { textSelected: true, selectedText: "PV" };
    for (const key of ["LogViewer_1", "CaSnooper_1", "Casw_1", "Help_1", "SeqGraph_1", "Canvas"]) {
        assert.deepEqual(labels(key, selection).slice(0, 2), ["Copy", null], key);
        assert.notEqual(labels(key, { textSelected: false })[0], "Copy", key);
    }
    for (const key of ["Table_1", "LogViewer_1", "PvMonitor_1"]) {
        assert.deepEqual(labels(key, { contextMenuTexts: ["Copy data"] }).slice(0, 2), ["Copy data", null], key);
    }
    click("Copy data", "Table_1", { contextMenuTexts: ["Copy data"] });
    click("Graph settings", "ChannelGraph_1", { showChannelGraphOptions: true });
    click("Settings", "Spinner_1");
    assert.deepEqual(calls, [["Table_1", "Copy data"], ["ChannelGraph_1", "show-settings"], ["Spinner_1", "open-settings"]]);
});

test("the type of a widget decides on its entries, not its key", t => {
    const { labels } = open(t, { widgets: [widgetTdl("Spinner", "setpoint"), widgetTdl("TextUpdate", "SpinnerStatus")] });
    assert.equal(labels("setpoint")[0], "Settings");
    assert.deepEqual(labels("SpinnerStatus"), labels("Label_1"));
});

test("the menu is at the mouse, also in a scrolled display", t => {
    const { items, shown, menu } = open(t);
    Object.assign(document.documentElement, { scrollLeft: 30, scrollTop: 500 });
    t.after(() => Object.assign(document.documentElement, { scrollLeft: 0, scrollTop: 0 }));
    items("Canvas", {}, [200, 100]);
    const { position, left, top } = shown[0].items.find(({ props }) => props.style?.position !== undefined).props.style;
    assert.deepEqual([position, left, top], ["fixed", 200, 100]);
    menu.hideElement();
});

test("the Escape key closes the menu and does nothing else", t => {
    const { openWindow } = require("./support/browser-window.cjs");
    const { page, client, load, widgets } = openWindow(t, { isDesktop: false });
    load([widgetTdl("TextUpdate", "TextUpdate_1")], { mode: "editing" });
    // as in a browser, otherwise the shortcuts are off
    document.activeElement = document.body;
    page.act(() => widgets().getBaseWidget("TextUpdate_1").simpleSelect(true));
    const state = () => [document.getElementById("context-menu") !== null, client.getPrompt().isOpen(), widgets().getSelectedWidgetKeys().length];
    page.act(() => client.getContextMenu().show("TextUpdate_1", [10, 10]));
    page.act(() => client.getPrompt().createElement("dialog-message-box", { messageType: "info", humanReadableMessages: ["Hi"], rawMessages: [] }));
    assert.deepEqual(state(), [true, true, 1]);
    page.press("a");
    assert.deepEqual(state(), [true, true, 1]);
    page.press("Escape");
    assert.deepEqual(state(), [false, true, 1]);
    // without a menu the key works as before
    page.press("Escape");
    assert.equal(state()[1], false);
    page.press("Escape");
    assert.deepEqual(state(), [false, false, 0]);
});

test("there is one menu at most, and a closed one leaves nothing behind", async t => {
    const { click, items, shown, countRoots, menu } = open(t);
    items("Canvas");
    items("TextUpdate_1");
    assert.equal(shown.length, 1);
    // the menu closes before the entry is carried out
    assert.throws(() => click("Print", "Canvas"), /no printer/);
    assert.equal(shown.length, 0);
    menu.hideElement();
    await delay(5);
    assert.equal(countRoots(), 0);
});

test("in desktop mode the main process shows the menu", t => {
    const { menu, shown } = open(t, { mode: editing });
    const client = menu.getDisplayWindowClient();
    const sent = [];
    Object.assign(client, { getMainProcessMode: () => "desktop", getIpcManager: () => ({ sendFromRendererProcess: (event, data) => sent.push(data) }) });
    menu.show("Label_1", [1, 2], { textSelected: false });
    menu.show("Canvas", [1, 2]);
    assert.deepEqual(sent.map(({ mode, widgetKeys, options }) => [mode, widgetKeys, options]), [
        ["editing", [], { textSelected: false }],
        ["editing", ["Canvas"], {}],
    ]);
    assert.equal(shown.length, 0);
});

test("the menu goes away with its display", t => {
    const { openWindow } = require("./support/browser-window.cjs");
    const { page, client, load } = openWindow(t, { isDesktop: false });
    const show = name => load([widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: [name] })]);
    show("A:readback");
    page.act(() => client.getContextMenu().show("TextUpdate_1", [10, 10]));
    const hasMenu = () => document.getElementById("context-menu") !== null;
    assert.equal(hasMenu(), true);
    show("B:other");
    assert.equal(hasMenu(), false);
});

test("the menu and its submenus stay in the window", t => {
    const { menu } = open(t);
    Object.assign(document.documentElement, { clientWidth: 800, clientHeight: 600 });
    t.after(() => { for (const name of ["clientWidth", "clientHeight"]) delete document.documentElement[name]; });
    const place = (left, otherRight, top, offsetWidth, offsetHeight) => {
        const element = { style: { left: "normal", top: "normal" }, offsetWidth, offsetHeight };
        menu.keepInWindow(element, left, otherRight, top);
        return [element.style.left, element.style.top];
    };
    assert.deepEqual(place(337, 103, 42, 220, 300), ["normal", "normal"]);
    assert.deepEqual(place(787, 553, 572, 220, 300), ["333px", "300px"]);
    // too large for both sides
    assert.deepEqual(place(697, 103, 2, 220, 600), ["0px", "0px"]);
});
