// The context menus of a display, from the click on an entry to what happens in the display. In desktop mode the menu
// comes from the main process, in web mode it is a part of the page.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setTimeout: delay } = require("node:timers/promises");
const { widgetTdl, fire, operating, editing } = require("./support/renderer.cjs");
const { openDisplayPage } = require("./support/display-page.cjs");
require("./support/electron.cjs");
const { ContextMenuDesktop } = require("../dist/mainProcess/windows/DisplayWindow/ContextMenuDesktop");
const { ContextMenu } = require("../dist/rendererProcess/windows/DisplayWindow/ContextMenu");
const { runContextMenuCommand } = require("../dist/rendererProcess/windows/DisplayWindow/runContextMenuCommand");
const { verifyIpcDispWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");

const box = (key, left, top, width, height) => widgetTdl("Label", `Label_${key}`, { style: { left, top, width, height } });

/** A display whose menu commands are carried out. */
function open(t, widgets, { mode = editing, web = false, client = {} } = {}) {
    const calls = [];
    const record = name => (...args) => { calls.push([name, ...args]); };
    const display = openDisplayPage(t, widgets, { mode, client: { getMainProcessMode: () => web ? "web" : "desktop", toggleWindowTitle: record("title"), print: record("print"), ...client } });
    const run = command => display.page.act(() => runContextMenuCommand(display.client, command));
    Object.assign(display.client.getIpcManager(), { handleContextMenuCommand: run });
    return { ...display, calls, run };
}

/** All entries of the desktop menu: their labels, for example "Create Static Widget > Label", and commands. */
function desktopEntries(mode, widgetKey) {
    let sent;
    const menu = new ContextMenuDesktop({
        isEditable: () => true, isReloadable: () => true, isUtilityWindow: () => false, getZoomFactor: () => 1, getId: () => "1-1", setZoomFactor() {}, print() {}, takeScreenshot() {},
        sendFromMainProcess: (event, data) => { if (event === "context-menu-command") sent = data; },
    });
    const collect = (items, path = "") => items.flatMap(({ label, click, submenu }) => {
        if (submenu) return collect(submenu, `${path}${label} > `);
        sent = undefined;
        if (/^(Create|Bring|Align|Distribute|Match)/.test(path)) click?.();
        return sent === undefined ? [] : [[`${path}${label}`, sent]];
    });
    return collect(menu.getTemplate(mode, [widgetKey], {}));
}

const lettersOf = text => text.toLowerCase().replace(/[^a-z]/g, "");

test("each entry for a new widget lets the user draw this widget", t => {
    const entries = desktopEntries("editing", "Canvas").filter(([label]) => label.startsWith("Create "));
    assert.ok(entries.length > 30);
    for (const [label, command] of entries) {
        const name = label.split(" > ")[1];
        // it is drawn with clicks
        if (name === "Polyline") continue;
        const display = open(t, []);
        display.run(command);
        assert.equal(document.body.style.cursor, "crosshair", name);
        const steps = display.numSteps();
        const mouse = (event, x, y) => display.page.act(() => fire(event, { button: 0, clientX: x, clientY: y, pageX: x, pageY: y }));
        mouse("mousedown", 150, 90);
        mouse("mousemove", 60, 40);
        mouse("mousemove", 30, 20);
        mouse("mouseup", 30, 20);

        const { Canvas, ...widgets } = display.tdl();
        const [widget, ...others] = Object.values(widgets);
        assert.deepEqual([lettersOf(widget.type), others], [lettersOf(name), []]);
        const { left, top, width, height } = widget.style;
        assert.deepEqual([left, top, width, height], [30, 20, 120, 70], name);
        assert.deepEqual([display.numSteps() - steps, display.manager().getSelectedWidgetKeys()], [1, [widget.widgetKey]], name);
        display.page.act(() => display.file.undo());
        assert.deepEqual(Object.keys(display.tdl()), ["Canvas"], name);
        display.page.act(() => display.file.redo());
        assert.deepEqual(display.tdl()[widget.widgetKey], widget, name);
    }
});

test("each entry that arranges widgets does what it says", t => {
    // three widgets of different places and sizes
    const widgets = () => [box("a", 0, 10, 20, 30), box("b", 100, 0, 40, 10), box("c", 25, 200, 60, 50)];
    const edge = { Left: s => s.left, Center: s => s.left + s.width / 2, Right: s => s.left + s.width, Top: s => s.top, Middle: s => s.top + s.height / 2, Bottom: s => s.top + s.height };
    const isEqual = values => values.every(value => Math.abs(value - values[0]) <= 1);
    const entries = desktopEntries("editing", "Label_a").filter(([label]) => /^(Align|Distribute|Match)/.test(label));
    assert.equal(entries.length, 14);
    for (const [label, command] of entries) {
        const display = open(t, widgets());
        display.select("Label_a", "Label_b", "Label_c");
        const changed = display.step(() => display.run(command));
        const styles = ["a", "b", "c"].map(key => display.tdl()[`Label_${key}`].style);
        const [menu, entry] = label.split(" > ");
        if (menu === "Align Widgets") {
            assert.ok(isEqual(styles.map(edge[entry])), label);
        } else if (menu === "Distribute Widgets") {
            const sorted = styles.map(edge[entry.replace("according to ", "")]).sort((x, y) => x - y);
            assert.ok(isEqual([sorted[1] - sorted[0], sorted[2] - sorted[1]]), `${label} ${sorted}`);
        } else {
            const property = entry.replace("to Average ", "").toLowerCase();
            assert.deepEqual([styles.map(style => style[property]), menu], [Array(3).fill(property === "width" ? 40 : 30), "Match Widgets Size"]);
        }
        // nothing but the place or the size
        assert.ok(changed.every(path => /\.style\.(left|top|width|height)$/.test(path)), `${label}: ${changed}`);
        display.checkUndo();
    }
});

test("each entry for the layers moves the selected widget", t => {
    const order = { "Bring to Front": "bcda", "Send to Back": "abcd", "Bring Forward": "bacd", "Send Backward": "abcd" };
    const orderOfC = { "Bring to Front": "abdc", "Send to Back": "cabd", "Bring Forward": "abdc", "Send Backward": "acbd" };
    const entries = desktopEntries("editing", "Label_a").filter(([label]) => label.startsWith("Bring/Send"));
    assert.equal(entries.length, 4);
    for (const [label, command] of entries) {
        for (const [key, expected] of [["a", order], ["c", orderOfC]]) {
            const display = open(t, [..."abcd"].map((key, i) => box(key, i * 10, 0, 10, 10)));
            display.select(`Label_${key}`);
            display.run(command);
            const name = label.split(" > ")[1];
            assert.equal(Object.keys(display.tdl()).filter(key => key !== "Canvas").map(key => key.slice(-1)).join(""), expected[name], `${name} ${key}`);
        }
    }
});

test("the web page offers the same new widgets and arrangements as the desktop", t => {
    const { client } = open(t, [box("a", 0, 0, 10, 10)], { web: true });
    const commands = [];
    client.getIpcManager().handleContextMenuCommand = command => commands.push(command);
    const menu = new ContextMenu(client);
    const entriesOfPage = widgetKey => {
        menu._widgetKeys = [widgetKey];
        return menu.getTemplate().flatMap(({ label, submenu }) => (submenu ?? []).filter(({ click }) => click).map(({ label: entry, click }) => {
            if (!/^(Create|Bring|Align|Distribute|Match)/.test(label)) return undefined;
            click();
            return [`${label} > ${entry}`, commands.pop()];
        })).filter(Boolean);
    };
    for (const widgetKey of ["Canvas", "Label_a"]) {
        const page = Object.fromEntries(entriesOfPage(widgetKey)), desktop = Object.fromEntries(desktopEntries("editing", widgetKey));
        assert.ok(Object.keys(page).length > 10);
        // a few widgets need programs or files that a browser does not have
        for (const [label, command] of Object.entries(page)) assert.deepEqual(command, desktop[label], label);
        for (const label of Object.keys(desktop)) if (!label.startsWith("Create Complex Widget")) assert.ok(label in page, label);
    }
});

test("a submenu of the web page opens under the mouse, and a click on its entry closes the menu", async t => {
    const display = open(t, [box("a", 0, 0, 10, 10)], { web: true });
    const { page, client } = display;
    const menu = new ContextMenu(client);
    page.act(() => menu.show("Canvas", [30, 40]));
    const entry = page.find("Create Static Widget");
    assert.equal(page.has("Rectangle"), false);
    page.send(entry, "mouseover");
    assert.equal(page.has("Rectangle"), true);

    // the mouse goes from the entry to the submenu, which is somewhere else on the page
    page.send(entry, "mouseout");
    page.send(page.find("Rectangle"), "mouseover");
    await delay(150);
    page.act(() => {});
    assert.equal(page.has("Rectangle"), true);

    // it goes away from both
    page.send(page.find("Rectangle"), "mouseout");
    for (let i = 0; i < 100 && page.has("Rectangle"); i++) {
        await delay(20);
        page.act(() => {});
    }
    assert.equal(page.has("Rectangle"), false);

    page.send(page.find("Create Static Widget"), "mouseover");
    page.click("Rectangle");
    assert.equal(document.getElementById("context-menu"), null);
    assert.equal(document.body.style.cursor, "crosshair");
    page.act(() => fire("keydown", { key: "Escape" }));
    assert.equal(document.body.style.cursor, "default");
});

test("the tools of a running display open with its PVs", t => {
    const display = open(t, [widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["loc://a"] }), widgetTdl("TextUpdate", "TextUpdate_2", { channelNames: ["loc://b"] })], { mode: operating });
    const { requests, run } = display;
    const requested = command => {
        requests.length = 0;
        run(command);
        assert.equal(requests.length, 1, command.command);
        const [{ event, data }] = requests;
        verifyIpcDispWinToMainProcEvent(event, JSON.parse(JSON.stringify(data)));
        return [event, data.utilityType, data.utilityOptions?.channelNames];
    };
    const open1 = (type, names) => ["create-utility-display-window", type, names];
    for (const [command, type] of [["probe", "Probe"], ["pv-monitor", "PvMonitor"], ["data-viewer", "DataViewer"], ["channel-graph", "ChannelGraph"], ["pv-table", "PvTable"]]) {
        assert.deepEqual(requested({ command, subcommand: ["TextUpdate_2"] }), open1(type, ["loc://b"]));
        assert.deepEqual(requested({ command, subcommand: [""] }), open1(type, []), "on the background");
    }
    for (const [command, type] of [["terminal", "Terminal"], ["seq-graph", "SeqGraph"], ["calculator", "Calculator"]]) assert.deepEqual(requested({ command }), open1(type, undefined));
    assert.deepEqual(requested({ command: "show-tdl-file-contents" }), open1("TdlViewer", undefined));
    assert.deepEqual(requested({ command: "help" })[0], "open-webpage");
    assert.deepEqual(requested({ command: "duplicate-display" })[0], "duplicate-display");
    assert.deepEqual(requests[0].data.options.tdl.TextUpdate_1.channelNames, ["loc://a"]);
    assert.deepEqual(requested({ command: "reload-display" })[0], "reload-tdl-file");
    run({ command: "toggle-title" });
    assert.deepEqual(display.calls, [["title"]]);
});

test("the names of the PVs and the contents of the display are copied", async t => {
    const display = open(t, [widgetTdl("TextUpdate", "TextUpdate_1", { channelNames: ["loc://a"] }), widgetTdl("TextUpdate", "TextUpdate_2", { channelNames: ["loc://b"] })], { mode: operating });
    const { page, run } = display;
    const copied = async command => {
        page.copied.length = 0;
        run(command);
        await delay(0);
        return page.copied;
    };
    assert.deepEqual((await copied({ command: "copy-widget-pv-names", subcommand: ["TextUpdate_2"] })).map(text => JSON.parse(text)), [["loc://b"]]);
    const channels = display.manager().getChannelsManager();
    channels.connectAllChannels();
    t.after(() => channels.destroyAllChannels());
    assert.deepEqual((await copied({ command: "copy-all-pv-names" })).map(text => JSON.parse(text).sort()), [["loc://a", "loc://b"]]);
    assert.deepEqual(await copied({ command: "copy-all-pv-values" }), ["{}"], "PVs that are not connected have no value");
    const [contents] = await copied({ command: "copy-display-contents" });
    assert.deepEqual(Object.keys(JSON.parse(contents)), ["Canvas", "TextUpdate_1", "TextUpdate_2"]);
});

test("the clipboard, the groups and the deletion of the selected widgets", async t => {
    const display = open(t, [box("a", 0, 0, 10, 10), box("b", 20, 0, 10, 10), box("c", 40, 0, 10, 10)]);
    const { page, run, tdl } = display;
    const labels = () => Object.keys(tdl()).filter(key => key !== "Canvas");
    navigator.clipboard.readText = async () => page.copied.at(-1);
    const settle = async action => {
        page.act(action);
        for (let i = 0; i < 5; i++) await delay(0);
        page.act(() => {});
    };
    display.select("Label_a", "Label_b");
    assert.equal(display.step(() => run({ command: "group-widgets" })).length, 2);
    const [group] = tdl().Label_a.groupNames;
    assert.deepEqual([tdl().Label_b.groupNames, tdl().Label_c.groupNames], [[group], []]);
    display.step(() => run({ command: "ungroup-widgets" }));
    assert.deepEqual(tdl().Label_a.groupNames, []);

    await settle(() => run({ command: "copy-widgets" }));
    assert.deepEqual(JSON.parse(page.copied.at(-1)).map(({ widgetKey }) => widgetKey), ["Label_a", "Label_b"]);
    await settle(() => run({ command: "duplicate-widgets" }));
    assert.equal(labels().length, 5);
    assert.deepEqual(display.manager().getSelectedWidgetKeys(), labels().slice(3), "the copies are selected");
    const copies = labels().slice(3).map(key => tdl()[key].style.left);
    assert.deepEqual(copies, [10, 30]);

    await settle(() => run({ command: "cut-widgets" }));
    assert.equal(labels().length, 3);
    run({ command: "select-all-widgets" });
    assert.equal(display.manager().getSelectedWidgetKeys().length, 3);
    run({ command: "delete-widgets" });
    assert.deepEqual(labels(), []);
    run({ command: "undo" });
    assert.equal(labels().length, 3);
    run({ command: "redo" });
    assert.deepEqual(labels(), []);
});
