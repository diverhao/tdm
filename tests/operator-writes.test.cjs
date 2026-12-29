// What reaches the PVs of an IOC when an operator uses the controls on the page, through the whole of TDM: the widget, the
// channels of the window, the messages and the channels of the main process.
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { join, resolve, sep } = require("node:path");
const { test } = require("node:test");
const { openLiveDisplay, widgetTdl, definitions, editing, operating } = require("./support/live-display.cjs");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");

const { READ_ONLY, WRITE_ONLY, READ_WRITE, NO_ACCESS } = Channel_ACCESS_RIGHTS;

/** A number and an enum, over both protocols */
const pvs = fields => {
    const number = { value: 5, units: "mm", ...fields }, state = { type: "ENUM", value: 0, labels: ["Closed", "Open"], ...fields };
    return { "ca://A": { ...number }, "pva://A": { ...number }, "ca://STATE": { ...state }, "pva://STATE": { ...state } };
};
const lists = { PvTable: { channelValues: [], channelSelects: [], fieldNames: [] } };
const widget = (type, channelName, text) => widgetTdl(type, type, { style: { left: 20, top: 30 }, channelNames: [channelName], text, ...lists[type] });
/** A display with one control */
const openControl = (t, type, channelName, { text, ...fields } = {}) => openLiveDisplay(t, pvs(fields), [widget(type, channelName, text)]);

/** Type a text into the input box for the value, which is the last one but for a Probe */
const typeText = (display, text) => {
    const [type] = display.manager.getBaseWidgets().keys();
    display.operator.enter(display.page.all("input", display.element(type)).at(type === "Probe" ? 1 : -1), text);
};
/** What the window has asked the main process to write */
const putMessages = display => display.sent.filter(event => event.endsWith("-put"));
const click = (display, type, name, matches, properties) => display.operator.click(display.find(type, name, matches), properties);
/** The arrows of a Spinner are triangles in a box, up is the first one */
const isArrow = ({ style, childNodes }) => style.height === "50%" && childNodes.length === 1;
const isSecondItem = node => node.style.borderRadius !== undefined && node.parentNode.childNodes[1] === node;
const isBlock = ({ style, parentNode }) => takesKeys(parentNode) && style.position === "absolute";
/** The element of a Spinner or a slider that gets the keys */
const takesKeys = ({ attributes }) => attributes.tabindex === "0";

/** All that an operator can do to change a PV from 5 to another number: the action and what must be written */
const numberControls = {
    TextEntry: { "typed text": [d => typeText(d, "7.5"), 7.5] },
    Spinner: {
        "typed text": [d => typeText(d, "-2"), -2],
        "arrow button": [d => click(d, "Spinner", "div", isArrow), 6],
        "arrow key": [d => d.operator.key(d.find("Spinner", "div", takesKeys), "ArrowDown"), 4],
    },
    ScaledSlider: {
        "arrow key": [d => d.operator.key(d.find("ScaledSlider", "div", takesKeys), "ArrowRight"), 6],
        "click beside the block": [d => click(d, "ScaledSlider", "div", takesKeys, { clientX: 2000 }), 6],
        drag: [d => {
            // the way of the middle of the block stands for the 100 units of the scale
            const oneTenth = (d.get("ScaledSlider").getAllStyle().width - d.get("ScaledSlider").getBlockWidth()) / 10;
            d.page.send(d.find("ScaledSlider", "div", isBlock), "mousedown", { buttons: 1 });
            for (const [type, buttons] of [["mousemove", 1], ["mouseup", 0]]) d.page.send(d.page.all()[0], type, { buttons, clientX: oneTenth });
        }, 15],
    },
    PvTable: { "typed text": [d => typeText(d, "8"), 8] },
    Probe: { "typed text": [d => typeText(d, "9"), 9] },
};
/** The same for a PV that changes from Closed to Open */
const stateControls = {
    TextEntry: { "typed label": [d => typeText(d, "Open"), 1], "typed number": [d => typeText(d, "1"), 1] },
    Spinner: { "typed label": [d => typeText(d, "Open"), 1] },
    ChoiceButton: { click: [d => click(d, "ChoiceButton", "div", isSecondItem), 1] },
    RadioButton: { click: [d => click(d, "RadioButton", "input", input => !input.checked), 1] },
    ComboBox: { choice: [d => d.operator.choose(d.find("ComboBox", "select"), "Open"), 1] },
    BooleanButton: { click: [d => click(d, "BooleanButton", "div", ({ style }) => style.overflow === "hidden"), 1] },
    CheckBox: { click: [d => click(d, "CheckBox", "input"), 1] },
    SlideButton: { click: [d => click(d, "SlideButton", "div", ({ style }) => style.flexDirection === "row"), 1] },
    PvTable: { "typed label": [d => typeText(d, "Open"), 1] },
    Probe: { "typed label": [d => typeText(d, "Open"), 1] },
};
const allWays = [["A", numberControls], ["STATE", stateControls]].flatMap(([pv, controls]) => Object.entries(controls).flatMap(([type, ways]) =>
    Object.entries(ways).map(([name, [act, expected]]) => ({ pv, type, act, expected, name: `${type}, ${name}` }))));

test("what an operator does at a control reaches its PV over CA and PVA, once and with the right value", async t => {
    for (const { pv, type, act, expected, name } of allWays) {
        for (const [channelName, path] of [[`ca://${pv}`], [`pva://${pv}`, pv === "A" ? "value" : "value.index"]]) {
            const display = await openControl(t, type, channelName);
            assert.deepEqual(await display.writes(), [], name);
            act(display);
            assert.deepEqual(await display.writes(), [path ? [channelName, path, expected] : [channelName, expected]], `${name}, ${channelName}`);
        }
    }
});

test("a PV with a text takes every text, also the name of a property of an array", async t => {
    for (const channelName of ["ca://TEXT", "pva://TEXT"]) {
        const display = await openLiveDisplay(t, { [channelName]: { type: "STRING", value: "" } }, [widget("TextEntry", channelName)]);
        for (const text of ["length", "__proto__", "at"]) {
            typeText(display, text);
            assert.deepEqual((await display.writes()).map(write => write.at(-1)), [text], channelName);
        }
        // the main process releases the button when the page is gone
        display.channels.holdPushButton("a button", channelName, "length");
        display.server.getHeldPushButtons().releaseAll();
        assert.deepEqual((await display.writes()).map(write => write.at(-1)), ["length"], channelName);
    }
});

test("local and global variables get the same values", async t => {
    for (const { pv, type, act, expected, name } of allWays) {
        for (const channelName of ["loc://x", "glb://x"]) {
            if (type === "Probe") continue; // it is only for PVs of an IOC
            const display = await openControl(t, type, `${channelName}${pv === "A" ? " = 5" : ':["Closed", "Open"] = 0'}`);
            act(display);
            assert.deepEqual(await display.writes(), []);
            assert.equal(display.channels.getWidgetValue(channelName, true), expected, `${name}, ${channelName}`);
        }
    }
});

test("a local variable is not written if the profile forbids it", async t => {
    for (const channelName of ["loc://x", "glb://x"]) {
        const display = await openControl(t, "TextEntry", `${channelName} = 5`);
        display.ioc.profile.disablePut = "Yes";
        typeText(display, "7");
        await display.settle();
        assert.equal(display.channels.getWidgetValue(channelName), 5);
        assert.deepEqual(putMessages(display), []);
    }
});

test("a text that is being typed does not change with the PV, and is written only with the Enter key", async t => {
    for (const type of ["TextEntry", "Spinner", "PvTable", "Probe"]) {
        for (const channelName of ["ca://A", "pva://A"]) {
            const display = await openControl(t, type, channelName);
            const { ioc, page, settle, writes } = display;
            const box = () => page.all("input", display.element(type)).at(type === "Probe" ? 1 : -1);
            const [first] = box().value.split(" ");
            const about = `${type}, ${channelName}`;
            page.type(box(), "12");
            ioc.set(channelName, { value: 77 });
            await settle();
            assert.equal(box().value, "12", about);
            page.leave();
            await settle();
            assert.match(box().value, /^77/, `${about}: the text is given up`);
            page.type(box(), "13");
            page.press("Escape");
            page.leave();
            await settle();
            assert.match(box().value, /^77/, `${about}: Escape`);
            assert.deepEqual(await writes(), [], about);
            page.type(box(), "14");
            page.press("Enter");
            assert.deepEqual((await writes()).map(write => write.at(-1)), [14], about);
            page.leave();
            assert.match(box().value, /^14/, about);
            // without the permission nothing can be typed
            ioc.setAccess(channelName, READ_ONLY);
            await settle();
            if (channelName === "ca://A" && type !== "PvTable") {
                if (!box().readOnly) page.type(box(), "15");
                assert.match(box().value, /^14/, about);
            }
            assert.match(first, /^5/);
        }
    }
});

test("an input box that was entered while a text PV was away does not change this PV afterwards", async t => {
    for (const type of ["TextEntry", "PvTable", "Probe"]) {
        for (const channelName of ["ca://NAME", "pva://NAME"]) {
            const display = await openLiveDisplay(t, { [channelName]: { type: "STRING", value: "abc" } }, [widget(type, channelName)]);
            const { ioc, page, settle } = display;
            const box = () => page.all("input", display.element(type)).at(type === "Probe" ? 1 : -1);
            ioc.disconnect(channelName);
            await settle();
            page.focus(box());
            ioc.reconnect(channelName);
            await settle();
            page.press("Enter");
            page.leave();
            // a table writes the present value again
            assert.deepEqual((await display.writes()).map(write => write.at(-1)).filter(value => value !== "abc"), [], `${type}, ${channelName}`);
            assert.match(box().value, /^abc/, `${type}, ${channelName}`);
        }
    }
});

test("a control for a field that only describes the value of a PV writes nothing and asks nobody", async t => {
    for (const type of ["TextEntry", "Spinner", "PvTable", "Probe"]) {
        const display = await openLiveDisplay(t, { "pva://A": { value: 5, typeName: "epics:nt/NTScalar:1.0" } }, [widget(type, "pva://A/display/limitHigh")]);
        assert.equal(display.channels.getAccessRight("pva://A/display/limitHigh"), READ_ONLY, type);
        typeText(display, "7");
        assert.deepEqual(await display.writes(), [], type);
        assert.deepEqual(putMessages(display), [], type);
    }
});

test("a control that shows a formula is read-only", async t => {
    for (const { pv, type, act, name } of allWays) {
        // the rows of a table are PVs
        if (type === "PvTable") continue;
        for (const protocol of ["ca", "pva"]) {
            // the last one is the value of the PV, but Phoebus and EDM do not write to it either
            for (const formula of [`[${protocol}://${pv}] * 1`, `=[2] - [2] + [${protocol}://${pv}]`, `[${protocol}://${pv}]`]) {
                for (const confirmOnWrite of [false, true]) {
                    const display = await openControl(t, type, formula, { text: { confirmOnWrite } });
                    assert.equal(display.get(type)._getChannelAccessRight(), READ_ONLY, `${name}, ${formula}`);
                    act(display);
                    assert.deepEqual(await display.writes(), [], `${name}, ${formula}`);
                    assert.deepEqual(putMessages(display), [], `${name}, ${formula}`);
                    assert.deepEqual(display.dialogs, [], `${name}, ${formula}`);
                }
            }
        }
    }
});

/** What makes a PV unwritable while the display is open. PV Access does not tell the client what it may do. */
const obstacles = {
    "the IOC is away": [["ca", "pva"], ({ ioc }, key) => ioc.disconnect(key)],
    "the display is edited": [["ca", "pva"], ({ setMode }) => setMode(editing)],
    "the profile forbids it": [["ca", "pva"], ({ ioc }) => ioc.profile.disablePut = "Yes"],
    "the IOC takes the permission away": [["ca"], ({ ioc }, key) => ioc.setAccess(key, READ_ONLY)],
    "nobody may read or write it": [["ca"], ({ ioc }, key) => ioc.setAccess(key, NO_ACCESS)],
};
test("nothing is written, and the main process is not even asked, while a PV cannot be written", async t => {
    for (const { pv, type, act, name } of allWays) {
        for (const [reason, [protocols, prevent]] of Object.entries(obstacles)) {
            // a Probe has no input box while the display is edited
            if (type === "Probe" && reason === "the display is edited") continue;
            for (const protocol of protocols) {
                const channelName = `${protocol}://${pv}`;
                const display = await openControl(t, type, channelName);
                await prevent(display, channelName);
                await display.settle();
                act(display);
                assert.deepEqual(await display.writes(), [], `${name}, ${channelName}: ${reason}`);
                // the table leaves the decision about the permission to the main process
                if (type !== "PvTable") assert.deepEqual(putMessages(display), [], `${name}, ${channelName}: ${reason}`);
            }
        }
    }
});

test("a PV that can be written but not read takes only what was typed", async t => {
    for (const { pv, type, act, expected, name } of allWays) {
        const display = await openControl(t, type, `ca://${pv}`);
        display.ioc.setAccess(`ca://${pv}`, WRITE_ONLY);
        await display.settle();
        act(display);
        assert.deepEqual(await display.writes(), name.includes("typed") ? [[`ca://${pv}`, expected]] : [], name);
    }
});

test("a control that asks for a confirmation writes after Yes and not before, and never after No", async t => {
    for (const { pv, type, act, expected, name } of allWays) {
        if (["PvTable", "Probe"].includes(type)) continue; // they do not have this option
        for (const answer of ["No", "Yes"]) {
            const display = await openControl(t, type, `ca://${pv}`, { text: { confirmOnWrite: true } });
            act(display);
            assert.deepEqual(await display.writes(), [], name);
            assert.equal(display.dialogs.length, 1, name);
            assert.match(display.dialogs[0].humanReadableMessages[0], new RegExp(`You are about to change ca://${pv} to `));
            display.dialogs[0].buttons.find(({ text }) => text === answer).handleClick();
            assert.deepEqual(await display.writes(), answer === "Yes" ? [[`ca://${pv}`, expected]] : [], `${name}: ${answer}`);
        }
    }
});

test("a question that is answered too late writes nothing", async t => {
    const tooLate = {
        "the display was replaced": ({ load }) => load([widget("CheckBox", "ca://A")]),
        "the display is edited": ({ setMode }) => setMode(editing),
        "the IOC is away": ({ ioc }) => ioc.disconnect("ca://STATE"),
        "the permission is gone": ({ ioc }) => ioc.setAccess("ca://STATE", READ_ONLY),
    };
    for (const { type, act, name } of allWays.filter(({ pv, type }) => pv === "STATE" && !["PvTable", "Probe"].includes(type))) {
        for (const [reason, change] of Object.entries(tooLate)) {
            const display = await openControl(t, type, "ca://STATE", { text: { confirmOnWrite: true } });
            act(display);
            await change(display);
            await display.settle();
            display.dialogs[0].buttons.find(({ text }) => text === "Yes").handleClick();
            assert.deepEqual(await display.writes(), [], `${name}: ${reason}`);
        }
    }
});

test("a write that could not be done at once is not done later", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const display = await openControl(t, "TextEntry", "ca://A");
    const { ioc, server, socket, channels, settle } = display;
    // the window has lost its connection to the main process
    socket.readyState = WebSocket.CLOSED;
    typeText(display, "6");
    await settle();
    socket.readyState = WebSocket.OPEN;
    channels.handleIpcReconnected();
    assert.deepEqual(await display.writes(), []);

    // the main process waits one second for a PV that is away
    ioc.disconnect("ca://A");
    const writing = [server.put("ca://A", 7), server.put("pva://A", 8)];
    ioc.disconnect("pva://A");
    await settle();
    t.mock.timers.tick(1000);
    assert.equal(await writing[0], false);
    for (const key of ["ca://A", "pva://A"]) ioc.reconnect(key);
    assert.deepEqual((await display.writes()).filter(([key]) => key === "ca://A"), []);
    assert.equal(display.text("TextEntry"), "");
    typeText(display, "9");
    assert.deepEqual(await display.writes(), [["ca://A", 9]]);
});

const writeAction = (channelName, channelValue, fields) => ({
    type: "WritePV", label: `${channelName} to ${channelValue}`, channelName, channelValue,
    confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "", ...fields,
});
const actionButton = actions => widgetTdl("ActionButton", "ActionButton", { style: { left: 20, top: 30 }, channelNames: [], actions });

test("an Action Button writes to its PV when it is pressed, and tells when it cannot", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const display = await openLiveDisplay(t, { ...pvs(), "ca://GONE": { online: false } }, [actionButton([writeAction("ca://STATE", "Open")])]);
    const press = () => display.operator.click(display.page.withText("Action Button")[0] ?? display.element("ActionButton"));
    press();
    assert.deepEqual(await display.writes(), [["ca://STATE", 1]]);
    display.operator.click(display.element("ActionButton"), { button: 2 });
    await display.setMode(editing);
    press();
    assert.deepEqual(await display.writes(), []);
    await display.setMode(operating);
    display.ioc.setAccess("ca://STATE", READ_ONLY);
    press();
    assert.deepEqual(await display.writes(), []);
    assert.deepEqual(display.dialogs.map(({ humanReadableMessages: [text] }) => text), ["Failed to change ca://STATE to Open: the PV is read-only."]);
});

test("a single Write PV without a readback marks a disconnected target and ignores an empty PV name", async t => {
    const outline = () => {
        const { outline, outlineStyle, outlineWidth, outlineColor } = display.element("ActionButton").style;
        assert.equal(outline, undefined, "it would clear the other three when it is taken away");
        return [outlineStyle, outlineWidth, outlineColor];
    };
    const button = actionButton([writeAction("ca://GONE", "1")]);
    const display = await openLiveDisplay(t, { "ca://GONE": { online: false } }, [{ ...button, style: { ...button.style, outlineWidth: 2, outlineColor: "rgba(1,2,3,1)" } }]);
    assert.deepEqual(outline(), ["dotted", "1.5px", "rgba(200,0,200,1)"]);
    display.ioc.reconnect("ca://GONE");
    await display.settle();
    assert.deepEqual(outline(), ["none", "2px", "rgba(1,2,3,1)"], "the outline of the widget is back");
    await display.load([actionButton([writeAction("   ", "1")])]);
    assert.equal(outline()[0], "none");
});

test("the target of a single Write PV does not give its alarm to the button", async t => {
    const colors = { backgroundColor: "rgba(1,2,3,1)", color: "rgba(4,5,6,1)" };
    const button = (key, fields) => ({
        ...actionButton([writeAction("ca://A", "1")]), widgetKey: key, key, ...fields, text: { ...actionButton([]).text, alarmBackground: true, alarmBorder: true },
    });
    const ruleOn = name => [{ boolExpression: `[${name}] == 99`, propertyName: "Text", propertyValue: "x", id: "1" }];
    for (const [fields, expected] of [
        [{}, colors.backgroundColor], [{ rules: ruleOn("ca://STATE") }, colors.backgroundColor],
        // the PV of a rule or of the button itself does
        [{ rules: ruleOn("ca://ALARM") }, "rgba(255,0,0,1)"], [{ channelNames: ["ca://ALARM"] }, "rgba(255,0,0,1)"], [{ channelNames: ["ca://STATE"] }, colors.backgroundColor],
    ]) {
        const display = await openLiveDisplay(t, { "ca://A": { severity: 2 }, "ca://STATE": {}, "ca://ALARM": { severity: 2 } }, [button("ActionButton", { ...fields, style: { ...actionButton([]).style, ...colors } })]);
        const widget = display.get("ActionButton");
        assert.equal(widget._getElementAreaRawBackgroundStyle(), expected, JSON.stringify(fields));
        assert.equal(widget.isDisabled(), false);
        display.ioc.disconnect("ca://A");
        await display.settle();
        assert.equal(widget.isDisabled(), true);
    }
});

test("a Write PV button does not create a local PV before the widget that declares its initial value", async t => {
    for (const name of ["loc://page", "glb://page"]) {
        const display = await openLiveDisplay(t, {}, [
            actionButton([writeAction(name, "2")]),
            widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_1", { style: { left: 300, top: 30 }, displays: [{ tdlFileName: "a.tdl", name: "", macros: [], isWebpage: false }] }),
        ]);
        assert.equal(display.get("ActionButton").isDisabled(), false);
        const { currentTdlFolder, ...request } = display.requests.find(({ event }) => event === "read-embedded-display-tdl").data;
        const child = widgetTdl("TextUpdate", "TextUpdate_1", { style: { left: 5, top: 5 }, channelNames: [`${name} = 7`] });
        display.page.act(() => display.get("EmbeddedDisplay_1").loadDisplayFromTdl({ ...request, tdl: { Canvas: definitions.defaultCanvasTdl, TextUpdate_1: child }, fullTdlFileName: "/displays/a.tdl" }));
        await display.settle();
        const [childKey] = display.get("EmbeddedDisplay_1").getChildWidgetKeys();
        assert.equal(display.get(childKey)._getChannelValue(true), 7, name);
        display.get("ActionButton").executeAction(0);
        await display.settle();
        assert.equal(display.get(childKey)._getChannelValue(true), 2, name);
    }
});

test("a single Write PV follows its target and never replays a disconnected click", async t => {
    for (const target of ["ca://A", "pva://A"]) {
        const display = await openLiveDisplay(t, { ...pvs(), [target]: { value: 0, online: false } }, [{
            ...actionButton([writeAction("$(P)A", "67")]),
            channelNames: ["ca://STATE"],
            rules: [{ boolExpression: "[ca://STATE] == 1", propertyName: "Disabled", propertyValue: "true", id: "1" }],
        }], { externalMacros: [["P", target.slice(0, -1)]] });
        const { ioc, settle, writes, dialogs } = display;
        const button = display.get("ActionButton");
        assert.deepEqual(button.getTdlCopy(false).channelNames, ["ca://STATE"]);
        assert.equal(button.getTdlCopy(false).actions[0].channelName, "$(P)A");
        assert.ok(display.channels.findChannel(target).getWidgetKeys().has("ActionButton"));
        assert.equal(button.isDisabled(), true);
        button.executeAction(0);
        ioc.reconnect(target);
        await settle();
        assert.deepEqual(await writes(), []);
        assert.equal(button.isDisabled(), false);
        button.executeAction(0);
        assert.deepEqual((await writes()).map(write => [write[0], write.at(-1)]), [[target, 67]]);

        ioc.disconnect(target);
        await settle();
        assert.equal(button.isDisabled(), true);
        button.executeAction(0);
        ioc.set("ca://STATE", { value: 1 });
        await settle();
        ioc.reconnect(target);
        await settle();
        assert.equal(button.isDisabled(), true, "the rule still disables the button");
        ioc.set("ca://STATE", { value: 0 });
        await settle();
        assert.equal(button.isDisabled(), false);
        assert.deepEqual([await writes(), dialogs], [[], []]);
        await display.setMode(editing);
        assert.equal(button.isDisabled(), false);
        assert.equal(display.channels.findChannel(target), undefined);
    }
});

test("a disconnected single write cannot ask for confirmation or write on a late Yes", async t => {
    const display = await openLiveDisplay(t, pvs(), [actionButton([writeAction("ca://A", "1", { confirmOnWrite: true })])]);
    const button = display.get("ActionButton");
    button.executeAction(0);
    const yes = display.dialogs.shift().buttons.find(({ text }) => text === "Yes");
    display.ioc.disconnect("ca://A");
    await display.settle();
    button.executeAction(0);
    assert.equal(display.dialogs.length, 0);
    yes.handleClick();
    await display.settle();
    display.ioc.reconnect("ca://A");
    assert.deepEqual(await display.writes(), []);
    assert.match(display.dialogs[0].humanReadableMessages[0], /disabled/);
});

test("a menu of actions writes only to the PV of the chosen entry, and not later when this PV was away", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const actions = [writeAction("ca://A", "1"), writeAction("ca://GONE", "2"), writeAction("pva://STATE", "Open")];
    const display = await openLiveDisplay(t, { ...pvs(), "ca://GONE": { online: false } }, [actionButton(actions)]);
    display.page.act(() => t.mock.timers.tick(1000));
    const choose = entry => display.operator.choose(display.find("ActionButton", "select"), entry);
    choose("pva://STATE to Open");
    assert.deepEqual(await display.writes(), [["pva://STATE", "value.index", 1]]);
    choose("ca://GONE to 2");
    await display.settle();
    t.mock.timers.tick(3000);
    await display.settle();
    assert.deepEqual(display.dialogs.map(({ humanReadableMessages: [text] }) => text), ["Failed to change ca://GONE to 2: the PV is not connected."]);
    display.ioc.reconnect("ca://GONE");
    assert.deepEqual(await display.writes(), []);
});

test("a menu write that waits is given up when the button is disabled or leaves the display", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const disable = async ({ ioc, settle }) => { ioc.set("ca://STATE", { value: 1 }); await settle(); };
    const remove = ({ manager }) => manager.removeBaseWidget("ActionButton", false);
    const isDisabled = ["Failed to change ca://A to 67: the button is disabled now."], isGone = ["Failed to change ca://A to 67: the button is not on the display any more."];
    for (const [confirmOnWrite, whileAsked, whileSearched, message] of [
        [false, undefined, undefined, undefined], [true, undefined, undefined, undefined],
        [false, undefined, disable, isDisabled], [false, undefined, remove, isGone], [true, undefined, remove, isGone], [true, disable, undefined, isDisabled], [true, remove, undefined, isGone],
    ]) {
        const button = {
            ...actionButton([writeAction("ca://A", "67", { confirmOnWrite }), writeAction("ca://STATE", "Open")]),
            rules: [{ boolExpression: "[ca://STATE] == 1", propertyName: "Disabled", propertyValue: "true", id: "1" }],
        };
        const display = await openLiveDisplay(t, pvs(), [button]);
        display.ioc.disconnect("ca://A");
        display.get("ActionButton").executeAction(0);
        await whileAsked?.(display);
        if (confirmOnWrite) display.dialogs.splice(0)[0].buttons.find(({ text }) => text === "Yes").handleClick();
        await display.settle();
        await whileSearched?.(display);
        display.ioc.reconnect("ca://A");
        await display.settle();
        assert.deepEqual(await display.writes(), message === undefined ? [["ca://A", 67]] : []);
        assert.deepEqual(display.dialogs.map(({ humanReadableMessages }) => humanReadableMessages), message === undefined ? [] : [message]);
    }
});

test("nothing writes to a part of an array, the IOC would replace all of it", async t => {
    const table = name => widgetTdl("PvTable", "PvTable", { style: { left: 20, top: 100 }, channelNames: [name], channelValues: [7], channelSelects: [true], fieldNames: [] });
    for (const [name, isPart] of [
        ["ca://WF.VAL[2]", true], ["ca://WF.VAL[0:1]", true], ['ca://WF.VAL{"arr":{"s":2,"e":2}}', true], ['ca://WF.VAL[2]{"dbnd":{"d":1}}', true], ["pva://WF.VAL[2]", true],
        ["pva://WF.VAL[2]/value", true], ['pva://WF.VAL{"arr":{"s":2}}/value', true],
        // the brackets belong to the name of the record, or the filter leaves out samples and no elements
        ["ca://DEV[2]", false], ["ca://DEV[2].VAL", false], ['ca://WF.VAL{"dbnd":{"d":1}}', false],
    ]) {
        const display = await openLiveDisplay(t, { [name.replace("/value", "")]: { value: 33 } }, [actionButton([writeAction(name, "7")]), table(name)]);
        const written = async () => (await display.writes()).map(write => write.at(-1));
        const messages = () => display.dialogs.splice(0).map(({ humanReadableMessages: [text], rawMessages: [problem] }) => problem ?? text);
        display.get("ActionButton").executeAction(0);
        const byAction = [await written(), messages()];
        display.operator.enter(display.page.all("input", display.element("PvTable")).at(-1), "7");
        const byEnter = [await written(), messages()];
        display.page.click("Restore value snapshot");
        const byRestore = [await written(), messages()];
        for (const [values, texts] of [byAction, byEnter, byRestore]) {
            assert.deepEqual([values, texts.length], isPart ? [[], 1] : [[7], 0], name);
            if (isPart) assert.match(texts[0], /it is a part of an array, a write would replace the whole array/);
        }
    }
    const entry = await openLiveDisplay(t, { 'ca://WF.VAL{"arr":{"s":2}}': { value: 33 } }, [widget("TextEntry", 'ca://WF.VAL{"arr":{"s":2}}')]);
    assert.equal(entry.get("TextEntry")._getChannelAccessRight(), READ_ONLY);
    // an internal PV can have a point and brackets in its name
    for (const name of ["loc://axis.pos[1]", "glb://axis.pos[2:3]"]) {
        const local = await openLiveDisplay(t, {}, [widget("TextEntry", name)]);
        await local.settle();
        local.operator.enter(local.page.all("input", local.element("TextEntry"))[0], "7");
        await local.settle();
        assert.deepEqual([local.channels.getWidgetValue(name), local.dialogs], [7, []], name);
    }
});

test("a snapshot is restored for the checked PVs that had a number, also when they have changed since", async t => {
    const all = { ...pvs(), "ca://B": { value: 8 }, "ca://TEXT": { type: "STRING", value: "12" }, "ca://GONE": { value: 1, online: false }, "ca://NAN": { value: NaN } };
    const names = ["ca://A", "ca://B", "ca://STATE", "pva://A", "ca://TEXT", "ca://GONE", "ca://NAN"];
    const table = widgetTdl("PvTable", "PvTable", {
        style: { left: 20, top: 30 }, channelNames: names, channelValues: [], channelSelects: names.map(name => name !== "ca://B"), fieldNames: [],
    });
    const { ioc, page, writes, settle, dialogs } = await openLiveDisplay(t, all, [table]);
    page.click("Take value snapshot");
    ioc.reconnect("ca://GONE");
    for (const name of ["ca://A", "ca://B", "pva://A"]) ioc.set(name, { value: 99 });
    ioc.set("ca://STATE", { value: 1 });
    await settle();
    assert.deepEqual(await writes(), []);
    page.click("Restore value snapshot");
    assert.deepEqual((await writes()).sort(), [["ca://A", 5], ["ca://STATE", 0], ["pva://A", "value", 5]]);
    // a read-only PV beside the others needs no message
    ioc.setAccess("ca://STATE", READ_ONLY);
    await settle();
    page.click("Restore value snapshot");
    assert.deepEqual((await writes()).sort(), [["ca://A", 5], ["pva://A", "value", 5]]);
    ioc.setAccess("ca://STATE", READ_WRITE);
    ioc.disconnect("ca://A");
    await settle();
    assert.deepEqual(dialogs, []);
    page.click("Restore value snapshot");
    assert.deepEqual((await writes()).sort(), [["ca://STATE", 0], ["pva://A", "value", 5]]);
    assert.deepEqual(dialogs.map(({ humanReadableMessages, rawMessages }) => [humanReadableMessages, rawMessages]),
        [[["Failed to restore 1 of 3 values."], ["ca://A: the PV is not connected"]]]);
});

test("a snapshot is not written to a PV that came back with another kind of value, and only once to each PV", async t => {
    const names = ["ca://A", "ca://B", "ca://C", "ca://RO", "ca://D.PROC", "D.PROC", "$(D)", "pva://D"];
    const all = Object.fromEntries(names.filter(name => name.includes("://")).map(name => [name, { value: 12 }]));
    const table = widgetTdl("PvTable", "PvTable", {
        style: { left: 20, top: 30 }, macros: [["D", "ca://D.PROC"]], channelNames: names, channelValues: [], channelSelects: names.map(() => true), fieldNames: [],
    });
    const { ioc, page, writes, settle, dialogs } = await openLiveDisplay(t, all, [table]);
    page.click("Take value snapshot");
    for (const name of ["ca://A", "ca://B", "ca://RO"]) ioc.disconnect(name);
    await settle();
    ioc.reconnect("ca://A", { count: 3, value: [6, 7, 8] });
    ioc.reconnect("ca://B", { type: "STRING", value: "text" });
    ioc.reconnect("ca://RO", { access: READ_ONLY });
    await settle();
    page.click("Restore value snapshot");
    assert.deepEqual((await writes()).sort(), [["ca://C", 12], ["ca://D.PROC", 12], ["pva://D", "value", 12]]);
    assert.deepEqual(dialogs.map(({ humanReadableMessages, rawMessages }) => [humanReadableMessages, rawMessages]), [[["Failed to restore 3 of 6 values."], [
        "ca://A: it has 3 elements, this would replace all of them by one value", "ca://B: its value is a text now", "ca://RO: the PV is read-only",
    ]]]);
});

test("a program notices a short pulse, and that a PV is lost and comes back", async t => {
    const code = `connect("ca://A", "ca://B");
        ss pulse {
            state wait { when (value_is_changed("ca://A")) { caput("pva://STATE", "Open"); } state done }
            state done { }
        }
        ss watch {
            state online { when (severity_of("ca://B") == 4) { print("lost"); } state offline }
            state offline { when (severity_of("ca://B") != 4) { print("back"); } state online }
        }`;
    const graph = widgetTdl("SeqGraph", "SeqGraph", { style: { left: 20, top: 30 }, text: { seqContent: code } });
    const { ioc, get, settle } = await openLiveDisplay(t, { ...pvs(), "ca://A": { value: 0 }, "ca://B": { value: 9 } }, [graph]);
    const program = get("SeqGraph").getSeqProgram();
    const states = () => program.getStateSets().map(set => set.getCurrentState().getName());
    void get("SeqGraph").startSeqProgram();
    await settle();
    assert.deepEqual(states(), ["wait", "online"]);
    ioc.disconnect("ca://B");
    await settle();
    assert.deepEqual(states(), ["wait", "offline"]);
    ioc.reconnect("ca://B", { value: 9 });
    await settle();
    assert.deepEqual(states(), ["wait", "online"]);
    // the same value again is no change, also after the PV was away
    ioc.disconnect("ca://A");
    await settle();
    ioc.reconnect("ca://A", { value: 0 });
    ioc.set("ca://A", { value: 0 });
    await settle();
    assert.deepEqual(states(), ["wait", "online"]);
    // both arrive together
    ioc.set("ca://A", { value: 1 });
    ioc.set("ca://A", { value: 0 });
    await settle();
    assert.deepEqual(states(), ["done", "online"]);
    get("SeqGraph").stopSeqProgram();
    ioc.disconnect("ca://B");
    await settle();
    assert.equal(program.getLog().filter(line => line.includes("lost")).length, 1);
});

test("a program writes while it runs, and not after Stop, in editing mode or without the permission", async t => {
    const code = `connect("ca://A", "ca://B", "pva://STATE");
        ss a {
            state low { when (value_of("ca://A") > 6) { caput("pva://STATE", "Open"); caput("ca://B", 3); } state high }
            state high { when (value_of("ca://A") < 6) { caput("ca://B", 0); } state low }
        }`;
    const graph = widgetTdl("SeqGraph", "SeqGraph", { style: { left: 20, top: 30 }, text: { seqContent: code } });
    const display = await openLiveDisplay(t, { ...pvs(), "ca://B": { value: 9 } }, [graph]);
    const { ioc, writes, setMode, get, settle } = display;
    const change = async value => {
        ioc.set("ca://A", { value });
        return writes();
    };
    assert.deepEqual(await change(7), [], "the program does not start by itself");
    void get("SeqGraph").startSeqProgram();
    assert.deepEqual((await writes()).sort(), [["ca://B", 3], ["pva://STATE", "value.index", 1]]);
    assert.deepEqual(await change(5), [["ca://B", 0]]);
    get("SeqGraph").stopSeqProgram();
    assert.deepEqual(await change(7), []);

    void get("SeqGraph").startSeqProgram();
    await settle();
    writes();
    ioc.setAccess("ca://B", READ_ONLY);
    ioc.profile.disablePut = "Yes";
    assert.deepEqual(await change(5), []);
    ioc.profile.disablePut = "No";
    assert.deepEqual(await change(7), [["pva://STATE", "value.index", 1]], "the other PV is read-only");
    ioc.setAccess("ca://B", READ_WRITE);
    await setMode(editing);
    assert.deepEqual(await change(5), []);
    await setMode(operating);
    assert.deepEqual(await change(7), []);
});

test("the tcaput command of a Terminal writes once, and tells when it cannot", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const terminal = widgetTdl("Terminal", "Terminal", { style: { left: 20, top: 30 }, channelNames: [] });
    const { ioc, writes, get } = await openLiveDisplay(t, { ...pvs(), "ca://GONE": { online: false } }, [terminal]);
    const printed = [];
    const commands = get("Terminal")._commands;
    commands.write = text => printed.push(text.trim());
    const run = async line => {
        printed.length = 0;
        commands.executeLine(line);
        const written = await writes();
        // the read and the write have one second each
        for (let i = 0; i < 3; i++) {
            t.mock.timers.tick(1000);
            written.push(...await writes());
        }
        return written;
    };
    assert.deepEqual(await run("tcaput ca://A 7.5"), [["ca://A", 7.5]]);
    assert.ok(printed.some(text => /^ca:\/\/A +7\.5$/.test(text)), printed.join());
    assert.deepEqual(await run("tcaput pva://STATE Open"), [["pva://STATE", "value.index", 1]]);
    ioc.setAccess("ca://A", READ_ONLY);
    for (const line of ["tcaput ca://A 8", "tcaput ca://GONE 8", "tcaput ca://A", "tcaput ca://STATE Fault", "tcaput"]) {
        assert.deepEqual(await run(line), [], line);
        assert.ok(printed.some(text => /failed|syntax/i.test(text)), `${line}: ${printed}`);
    }
    // Ctrl-c while the command still waits for the PV
    commands.executeLine("tcaput ca://GONE 8");
    assert.deepEqual(await writes(), []);
    commands.handleKey("\x03");
    ioc.reconnect("ca://GONE");
    assert.deepEqual(await writes(), []);
    assert.deepEqual(await run("tcaput ca://GONE 9"), [["ca://GONE", 9]]);
});

test("tcamonitor also shows the present value of a PV that is used in the display, and its loss, but not in a copy", async t => {
    const terminal = widgetTdl("Terminal", "Terminal", { style: { left: 20, top: 30 }, channelNames: ["ca://OLD"] });
    const { ioc, settle, get, channels } = await openLiveDisplay(t, pvs(), [widget("TextUpdate", "ca://A"), terminal]);
    const printed = [];
    const commands = get("Terminal")._commands;
    commands.write = text => printed.push(text.trim());
    const lines = async pattern => {
        await settle();
        return printed.splice(0).filter(text => pattern.test(text)).map(text => text.replace(/  .*?   /, " ").replace(/ +/g, " "));
    };
    commands.executeLine("tcamonitor ca://A");
    assert.deepEqual(await lines(/^ca:/), ["ca://A 5 NO_ALARM"]);
    ioc.disconnect("ca://A");
    assert.deepEqual(await lines(/^ca:/), ["ca://A NOT_CONNECTED"]);
    ioc.reconnect("ca://A", { value: 6 });
    assert.deepEqual(await lines(/^ca:/), ["ca://A 6 NO_ALARM"]);
    assert.deepEqual(get("Terminal").getTdlCopy().channelNames, []);
    // this PV has no other widget, its first value comes from the IOC
    commands.executeLine("tcamonitor pva://A");
    assert.deepEqual(await lines(/^p?v?c?a:/), ["pva://A 5 NO_ALARM"]);
    ioc.set("ca://A", { value: 7 });
    assert.deepEqual(await lines(/^p?v?c?a:/), []);
    assert.equal(channels.getChannel("ca://OLD"), undefined);
});

/** They need a real browser, or data that no display file has. */
const notDrawn = ["Canvas", "GroupSelection2", "MouseSelectionRegion", "ErrorBox", "FileConverter", "ProfilesViewer", "TdlViewer", "TextEditor", "ChannelGraph"];

test("a display writes nothing by itself, whatever happens to its PVs", async t => {
    const types = Object.keys(definitions.type_widget_tdl_schema_registry).filter(type => !notDrawn.includes(type));
    assert.ok(types.length > 40);
    for (const type of types) {
        const display = await openLiveDisplay(t, pvs(), [
            widget(type, "ca://A"), { ...widget(type, "pva://STATE"), widgetKey: `${type}_2`, style: { ...widget(type).style, top: 500 } },
        ]);
        const { ioc, setMode, settle, get } = display;
        assert.equal(get(type).getType(), type, "not an error box");
        for (const value of [6, NaN, 1e300]) ioc.set("ca://A", { value, severity: 3 });
        ioc.set("pva://STATE", { value: 1 });
        await settle();
        for (const key of ["ca://A", "pva://STATE"]) ioc.disconnect(key);
        await settle();
        for (const key of ["ca://A", "pva://STATE"]) ioc.reconnect(key, { value: 1 });
        ioc.setAccess("ca://A", READ_ONLY);
        await setMode(editing);
        await setMode(operating);
        assert.deepEqual(await display.writes(), [], type);
        // the tools for the network traffic count the packets in a variable of their own window
        assert.deepEqual(putMessages(display).filter(event => event !== "local-channel-put"), [], type);
    }
});

test("a drag of a slider ends without a write when its PV goes away or gets another scale", async t => {
    const text = { usePvLimits: true };
    for (const channelName of ["ca://A", "pva://A"]) {
        const interruptions = {
            nothing: async () => {},
            "the PV goes away and comes back": async ({ ioc, settle }) => {
                ioc.disconnect(channelName);
                await settle();
                ioc.reconnect(channelName, { value: 5 });
            },
            "it comes back with another scale": async ({ ioc, settle }) => {
                ioc.disconnect(channelName);
                await settle();
                ioc.reconnect(channelName, { value: 500, limits: [0, 1000] });
            },
            "the display takes other limits from the PV": async ({ channels }) => {
                channels.findChannel(channelName).getUpperDisplayLimit = () => 1000;
            },
        };
        for (const [name, interrupt] of Object.entries(interruptions)) {
            const display = await openControl(t, "ScaledSlider", channelName, { text });
            const slider = display.get("ScaledSlider"), oneTenth = (slider.getAllStyle().width - slider.getBlockWidth()) / 10;
            const block = () => display.find("ScaledSlider", "div", isBlock);
            const color = block().style.backgroundColor;
            const send = (type, clientX) => display.page.send(display.page.all()[0], type, { buttons: type === "mouseup" ? 0 : 1, clientX });
            display.page.send(block(), "mousedown", { buttons: 1 });
            await interrupt(display);
            await display.settle();
            send("mousemove", oneTenth);
            send("mouseup", oneTenth);
            assert.deepEqual((await display.writes()).map(write => write.at(-1)), name === "nothing" ? [15] : [], `${name}, ${channelName}`);
            assert.equal(block().style.backgroundColor, color, name);
        }
    }
});

test("the last value of a drag is not written after the scale has changed", async t => {
    const display = await openControl(t, "ScaledSlider", "ca://A", { text: { usePvLimits: true } });
    t.mock.timers.enable({ apis: ["setTimeout"] });
    display.page.send(display.find("ScaledSlider", "div", isBlock), "mousedown", { buttons: 1 });
    for (const clientX of [20, 40]) display.page.send(display.page.all()[0], "mousemove", { buttons: 1, clientX });
    assert.equal((await display.writes()).length, 1);
    // the second value waits, because a drag must not write too often
    display.channels.findChannel("ca://A").getUpperDisplayLimit = () => 1000;
    t.mock.timers.tick(1000);
    display.page.send(display.page.all()[0], "mouseup", { buttons: 0, clientX: 40 });
    assert.deepEqual(await display.writes(), []);
});

test("each part of the page that writes to a PV is known here", () => {
    const folder = resolve(__dirname, "../src/rendererProcess");
    const writers = readdirSync(folder, { recursive: true }).filter(name => /\.tsx?$/.test(name))
        .filter(name => /\.(put|putText|writeOnce|writeAndReadChannel)\(|getChannelsManager\(\)\.write\(|\bputChannelValue\(/.test(readFileSync(join(folder, name), "utf-8")))
        .map(name => name.split(sep).at(-1).split(".")[0]);
    assert.deepEqual(writers.sort(), [
        "ActionButton", "BaseWidget", "ChannelsManager", "PvTable", "Probe", "ScaledSlider", "SeqGraph", "Spinner", "TerminalCommands",
        "valueDraft", // the input boxes of TextEntry and Spinner
        "twoStateWrite", // BooleanButton, CheckBox, SlideButton, ChoiceButton, ComboBox and RadioButton
        "ImageRoi", // see image-widget.test.cjs
        "packetTool", // CaSnooper, Casw and ProfilesViewer, only a variable of their own window
    ].sort(), "test the new way to write here, then add it to this list");
});

test("a region of interest cannot be dragged while one of its PVs is away", async t => {
    const roi = { xPv: "ca://X", yPv: "ca://Y", widthPv: "ca://W", heightPv: "ca://H", color: "red" };
    const pvs = Object.fromEntries(["X", "Y", "W", "H"].map((name, index) => [`ca://${name}`, { value: 10 + index }]));
    const display = await openLiveDisplay(t, pvs, [widgetTdl("Image", "Image_1", { channelNames: ["pva://IMG"], regionsOfInterest: [roi] })]);
    const region = display.get("Image_1").getPlot().getRoi();
    assert.equal(region.hasRoiValues(roi), true);
    display.ioc.disconnect("ca://W");
    await display.settle();
    // the others would be written and the width not: the region would move when its edge is dragged
    assert.equal(region.hasRoiValues(roi), false);
    assert.equal(region.hasRoiValues({ ...roi, widthPv: "ca://NEVER_CONNECTED" }), false);
});
