// Whether the operator sees the true value: every way in which a value can become old, for the widgets as they are on the
// page. The values come from a simulated IOC through the whole of TDM.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { openLiveDisplay, widgetTdl, definitions, editing, operating } = require("./support/live-display.cjs");
const { AlarmColor, AlarmOutlineStyle } = require("../dist/rendererProcess/widgets/BaseWidget/BaseWidget");
const { ChannelSeverity } = require("../dist/common/Epics");

/** The frame around a widget whose PV is not connected, and around one with a major alarm */
const lostFrame = AlarmOutlineStyle[ChannelSeverity.NOT_CONNECTED], alarmFrame = AlarmOutlineStyle[ChannelSeverity.MAJOR];

/** All that can be seen of a part of the page: texts, colors, sizes, positions and pictures */
const look = node => {
    if (node.nodeType === 3) return node.nodeValue;
    const styles = Object.entries(node.style).filter(([, value]) => typeof value === "string").map(([name, value]) => `${name}: ${value}`);
    const state = ["input", "select"].includes(node.localName) ? [node.value, node.checked] : [];
    return `<${node.localName} ${JSON.stringify([node.attributes, styles, state])}>${node.childNodes.map(look).join("")}`;
};
const place = (index = 0) => ({ left: 20, top: 30 + 500 * index });
const at = (type, channelNames, { text, style, ...fields } = {}) =>
    widgetTdl(type, type, { style: { ...place(), ...style }, channelNames, text: { alarmBorder: true, ...text }, ...fields });

const threeStates = { itemNames: ["", "", ""], itemValues: [0, 1, 2], itemColors: ["rgba(1,1,1,1)", "rgba(2,2,2,1)", "rgba(3,3,3,1)"] };
/** The widgets that show a value, with what they need to show it. */
const widgets = {
    TextUpdate: {}, TextEntry: {}, Spinner: {}, ScaledSlider: {}, Meter: {}, Tank: {}, Thermometer: {},
    ByteMonitor: {}, BinaryImage: {}, BooleanButton: {}, CheckBox: {}, SlideButton: {}, ChoiceButton: {}, RadioButton: {}, ComboBox: {},
    LED: {}, LEDMultiState: { ...threeStates, text: { useChannelItems: false } },
    TextSymbol: {}, Symbol: { itemNames: ["/a.svg", "/b.svg"], itemValues: [0, 1] },
    PvTable: { channelValues: [], channelSelects: [], fieldNames: ["severity"] }, Probe: {},
};

test("each widget follows its PV and its alarm, and shows nothing of the old value after the PV is gone", async t => {
    for (const [type, fields] of Object.entries(widgets)) {
        // the text of a picture, numbers are not a picture
        const isPicture = type === "BinaryImage";
        const [one, zero, none] = isPicture ? ["iVBORw0KGgo=", "R0lGODlhAQ==", ""] : [1, 0, NaN];
        for (const name of isPicture ? ["ca://A", "pva://A"] : ["ca://A", "pva://A", "ca://STATE", "pva://STATE"]) {
            const about = `${type}, ${name}`;
            const pv = { value: one, ...isPicture && { type: "STRING" }, ...name.endsWith("STATE") && { type: "ENUM", labels: ["Closed", "Open"] } };
            const { ioc, settle, element } = await openLiveDisplay(t, { [name]: pv }, [at(type, [name], fields)]);
            const shown = async (change = {}) => {
                ioc.set(name, change);
                await settle();
                // a Probe also shows the time
                return look(element(type)).replace(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}|17000000\d\d/g, "");
            };
            const lost = async () => {
                ioc.disconnect(name);
                return shown();
            };
            const first = await shown(), second = await shown({ value: zero });
            assert.notEqual(second, first, `${about}: another value`);
            const lostAtSecond = await lost();
            ioc.reconnect(name, { value: one });
            assert.equal(await shown(), first, `${about}: connected again`);
            const inAlarm = await shown({ severity: 2 });
            assert.notEqual(inAlarm, first, `${about}: alarm`);
            assert.notEqual(await shown({ value: none }), inAlarm, `${about}: not a number`);
            ioc.set(name, { value: one, severity: 0 });
            assert.equal(await shown(), first, `${about}: a number again`);

            const lostAtFirst = await lost();
            // the text of a Probe says it
            if (type !== "Probe") assert.ok(lostAtFirst.includes(lostFrame) && inAlarm.includes(alarmFrame), `${about}: the frames`);
            assert.ok(!first.includes(lostFrame) && !first.includes(alarmFrame), about);
            assert.equal(lostAtFirst, lostAtSecond, `${about}: the last value is still visible`);
        }
    }
});

test("each widget for states shows the one that the PV has", async t => {
    const itemColors = ["rgba(10,0,0,1)", "rgba(20,0,0,1)"], labels = ["Closed", "Open"], pictures = ["/closed.svg", "/open.svg"];
    const inputs = ({ page, element }) => page.all("input", element);
    /** The number of the only item whose color, text or picture is on the page, or which is chosen */
    const visible = names => ({ element }) => {
        const found = names.flatMap((name, index) => look(element).includes(name) ? [index] : []);
        return found.length === 1 ? found[0] : `${found}`;
    };
    const ways = {
        TextUpdate: [visible(labels)], TextSymbol: [visible(labels), visible(itemColors)], LEDMultiState: [visible(labels), visible(itemColors)],
        LED: [visible(labels), visible(itemColors)], CheckBox: [visible(labels), visible(itemColors), view => Number(inputs(view)[0].checked)],
        BooleanButton: [visible(labels), visible(itemColors)],
        SlideButton: [visible(labels), visible(itemColors), ({ page, element }) =>
            ["flex-start", "flex-end"].indexOf(page.all("div", element).find(({ style }) => style.flexDirection === "row").style.justifyContent)],
        ChoiceButton: [({ page }) => labels.findIndex(label => page.withText(label)[0].style.backgroundColor === itemColors[1])],
        RadioButton: [view => inputs(view).findIndex(({ checked }) => checked), visible(itemColors)],
        ComboBox: [({ page, element }) => labels.indexOf(page.all("select", element)[0].options.find(option => option.selected).textContent)],
        Symbol: [visible(pictures)],
    };
    const text = { useChannelItems: true, bit: -1, selectedBackgroundColor: itemColors[1], unselectedBackgroundColor: itemColors[0], appearance: "traditional" };
    for (const [type, checks] of Object.entries(ways)) {
        for (const name of ["ca://STATE", "pva://STATE"]) {
            const fields = { itemColors, itemNames: type === "Symbol" ? pictures : labels, itemValues: [0, 1], text };
            const { ioc, settle, page, element } = await openLiveDisplay(t, { [name]: { type: "ENUM", labels, value: 1 } }, [at(type, [name], fields)]);
            for (const state of [1, 0, 1]) {
                ioc.set(name, { value: state });
                await settle();
                assert.deepEqual(checks.map(check => check({ page, element: element(type) })), checks.map(() => state), `${type}, ${name}`);
            }
        }
    }
});

test("a severity that does not exist, or that is missing, is shown as invalid", async t => {
    const invalid = AlarmOutlineStyle[ChannelSeverity.INVALID];
    const { ioc, settle, element } = await openLiveDisplay(t, { "ca://A": {}, "pva://A": {} },
        [text("TextUpdate_1", "ca://A", 0), text("TextUpdate_2", "pva://A", 1)]);
    for (const severity of [4, 5, 7, -1, 1.5, "MAJOR"]) {
        for (const [key, name] of [["TextUpdate_1", "ca://A"], ["TextUpdate_2", "pva://A"]]) {
            if (severity === "MAJOR" && name === "ca://A") continue; // CA sends numbers
            ioc.set(name, { severity });
            await settle();
            assert.equal(element(key).style.outline, invalid, `${name}: ${severity}`);
        }
    }
});

const text = (key, channelName, index, fields) => widgetTdl("TextUpdate", key, { ...fields, style: { ...place(index), height: 20, ...fields?.style }, channelNames: [channelName] });

test("a formula and a rule do not use the value of a PV that is gone", async t => {
    const rules = [{ id: "1", boolExpression: "[ca://B] > 6", propertyName: "Background Color", propertyValue: "rgba(9,9,9,1)" }];
    const { ioc, settle, element, page } = await openLiveDisplay(t, { "ca://A": { value: 4 }, "ca://B": { value: 7 } }, [
        text("TextUpdate_1", "[ca://A] + [ca://B]", 0), widgetTdl("Rectangle", "Rectangle_1", { style: place(1), rules }),
    ]);
    const formula = () => page.text(element("TextUpdate_1"));
    const isColored = () => look(element("Rectangle_1")).includes("rgba(9,9,9,1)");
    assert.deepEqual([formula(), isColored()], ["11.00", true]);
    ioc.disconnect("ca://B");
    await settle();
    assert.deepEqual([formula(), isColored()], ["<ca://A>", false]);
    ioc.reconnect("ca://B", { value: 8 });
    await settle();
    assert.deepEqual([formula(), isColored()], ["12.00", true]);
    ioc.set("ca://B", { value: 5 });
    await settle();
    assert.deepEqual([formula(), isColored()], ["9.00", false]);
});

test("a formula shows no number while its waveform is empty", async t => {
    for (const name of ["ca://W", "pva://W"]) {
        const { ioc, settle, text: shown } = await openLiveDisplay(t, { [name]: { type: name === "pva://W" ? "DOUBLE_ARRAY" : "DOUBLE", count: 3, value: [9] } }, [text("TextUpdate_1", `[${name}] - 8`, 0)]);
        const texts = [];
        for (const value of [[9], [], [0]]) {
            ioc.set(name, { value });
            await settle();
            texts.push(shown("TextUpdate_1"));
        }
        assert.deepEqual(texts, ["1.00", `<${name}>`, "-8.00"]);
    }
});

test("a formula that has a result without one of its PVs does not look connected", async t => {
    const names = ["[ca://A] > 1 and [ca://B] == 1", "[ca://B] == 1 or [ca://A] > 1", "[ca://A] + ([ca://NONE] == 1)", "[ca://A] * [2]"];
    const { ioc, settle, element, text: shown } = await openLiveDisplay(t, { "ca://A": { value: 4 }, "ca://B": { value: 1 } },
        names.map((name, index) => text(`TextUpdate_${index}`, name, index)));
    const lost = AlarmOutlineStyle[ChannelSeverity.NOT_CONNECTED];
    const looksLost = () => names.map((_, index) => element(`TextUpdate_${index}`).style.outline === lost);
    assert.deepEqual(looksLost(), [false, false, true, false]);
    ioc.disconnect("ca://B");
    await settle();
    // the result is false, but nobody knows the state of B
    assert.equal(shown("TextUpdate_0"), "0.00");
    assert.deepEqual(looksLost(), [true, true, true, false]);
    ioc.reconnect("ca://B");
    await settle();
    assert.deepEqual(looksLost(), [false, false, true, false]);
});

test("a formula shows the highest alarm of all its PVs", async t => {
    const { NO_ALARM, MINOR, MAJOR, INVALID, NOT_CONNECTED } = ChannelSeverity;
    for (const protocol of ["ca", "pva"]) {
        const [a, b, rulePv] = ["A", "B", "RULE"].map(name => `${protocol}://${name}`);
        const rules = [{ id: "1", boolExpression: `[${rulePv}] > 100`, propertyName: "Text Color", propertyValue: "rgba(9,9,9,1)" }];
        const alarms = { text: { alarmBorder: true, alarmText: true, alarmBackground: true }, rules };
        const names = [`[${a}] + [${b}]`, `[${b}] * [2] + [${a}]`, `[${a}] * [2]`, "[5] * 2"];
        const { ioc, settle, element, get } = await openLiveDisplay(t, { [a]: { value: 4 }, [b]: { value: 1 }, [rulePv]: { value: 1, severity: MAJOR } },
            names.map((name, index) => text(`TextUpdate_${index}`, name, index, alarms)));
        const severities = () => names.map((_, index) => {
            const severity = get(`TextUpdate_${index}`)._getChannelSeverity();
            const { outline } = element(`TextUpdate_${index}`).style;
            assert.equal(outline, AlarmOutlineStyle[severity], `${names[index]}: ${ChannelSeverity[severity]}`);
            return severity;
        });
        const isColored = index => look(element(`TextUpdate_${index}`)).includes(AlarmColor[MAJOR]);
        assert.deepEqual(severities().slice(0, 3), [NO_ALARM, NO_ALARM, NO_ALARM], "the PV of a rule does not count");
        assert.equal(isColored(0), false);

        ioc.set(b, { severity: MAJOR });
        await settle();
        assert.deepEqual(severities().slice(0, 3), [MAJOR, MAJOR, NO_ALARM]);
        assert.deepEqual([isColored(0), isColored(2)], [true, false]);
        ioc.set(a, { severity: MINOR });
        await settle();
        assert.deepEqual(severities().slice(0, 3), [MAJOR, MAJOR, MINOR]);
        ioc.set(a, { severity: INVALID });
        await settle();
        assert.deepEqual(severities().slice(0, 3), [INVALID, INVALID, INVALID]);
        ioc.disconnect(b);
        await settle();
        assert.deepEqual(severities().slice(0, 3), [NOT_CONNECTED, NOT_CONNECTED, INVALID]);
        ioc.reconnect(b, { severity: NO_ALARM });
        ioc.set(a, { severity: NO_ALARM });
        await settle();
        assert.deepEqual(severities().slice(0, 3), [NO_ALARM, NO_ALARM, NO_ALARM]);
    }
});

test("a formula and a rule use the number of an enum state, over CA and PVA", async t => {
    for (const name of ["ca://STATE", "pva://STATE"]) {
        const rules = [{ id: "1", boolExpression: `[${name}] == 1`, propertyName: "X", propertyValue: `[${name}] * 200` }];
        const { ioc, settle, text: shown, get } = await openLiveDisplay(t, { [name]: { type: "ENUM", value: 1, labels: ["Closed", "Open"] } }, [
            text("TextUpdate_1", `[${name}] + 10`, 0), widgetTdl("Rectangle", "Rectangle_1", { style: place(1), rules }),
        ]);
        const state = () => [Number(shown("TextUpdate_1")), get("Rectangle_1").getAllStyle().left];
        assert.deepEqual(state(), [11, 200], name);
        ioc.set(name, { value: 0 });
        await settle();
        assert.deepEqual(state(), [10, place().left], name);
    }
});

test("after a restart of the IOC the new unit, precision, limits and labels are used", async t => {
    const labels = ["Closed", "Open"];
    const pvs = Object.fromEntries(["ca", "pva"].flatMap(protocol => [
        [`${protocol}://A`, { value: 5, units: "mm", precision: 1 }], [`${protocol}://STATE`, { type: "ENUM", value: 1, labels }],
    ]));
    const names = Object.keys(pvs);
    const display = await openLiveDisplay(t, pvs, [
        ...names.map((name, index) => text(`TextUpdate_${index}`, name, index, { text: { showUnit: true, scale: -1 } })),
        at("Meter", ["ca://A"], { style: place(5), text: { usePvLimits: true } }), at("ChoiceButton", ["pva://STATE"], { style: place(6) }),
    ]);
    const { ioc, settle, text: shown, operator, page } = display;
    const texts = () => names.map((_, index) => shown(`TextUpdate_${index}`));
    assert.deepEqual(texts(), ["5.0 mm", "Open", "5.0 mm", "Open"]);
    for (const name of names) {
        ioc.disconnect(name);
        ioc.reconnect(name, name.endsWith("A") ? { value: 6, units: "m", precision: 3, limits: [0, 1000] } : { value: 1, labels: ["Off", "On", "Fault"] });
    }
    await settle();
    assert.deepEqual(texts(), ["6.000 m", "On", "6.000 m", "On"]);
    assert.match(shown("Meter"), /1000/);
    assert.equal(shown("ChoiceButton"), "OffOnFault");
    operator.click(page.withText("Fault")[0]);
    assert.deepEqual(await display.writes(), [["pva://STATE", "value.index", 2]]);
});

test("the reply with the metadata does not bring back the value from before the IOC was away", async t => {
    const { ioc, channels, settle } = await openLiveDisplay(t, { "ca://A": { value: 5 } }, [text("TextUpdate_1", "ca://A", 0)]);
    ioc.disconnect("ca://A");
    await settle();
    // the window asks again for the metadata, the reply overtakes the first sample
    channels.handleIpcReconnected();
    await settle();
    ioc.reconnect("ca://A", { value: 9 });
    const values = new Set();
    for (let i = 0; i < 20; i++) {
        await nextTurn();
        values.add(channels.getWidgetValue("ca://A"));
    }
    assert.deepEqual([...values].filter(value => value !== undefined), [9]);
});

test("a scale uses the limits of the PV only if they are a range", async t => {
    const { ioc, settle, text: shown } = await openLiveDisplay(t, { "ca://A": { value: 5 }, "pva://A": { value: 5 } }, ["ca://A", "pva://A"].map((name, index) => ({
        ...at("Meter", [name], { style: place(index), text: { usePvLimits: true, minPvValue: 0, maxPvValue: 1000 } }), widgetKey: `Meter_${index}`,
    })));
    for (const [limits, highest] of [[[0, 500], "500"], [[NaN, NaN], "1000"], [[5, 5], "1000"], [[9, 1], "1000"], [[-Infinity, 500], "1000"], [[0, 0], "1000"]]) {
        for (const [index, name] of ["ca://A", "pva://A"].entries()) {
            ioc.disconnect(name);
            await settle();
            assert.match(shown(`Meter_${index}`), /1000/, "the limits of a PV that is gone are not used");
            ioc.reconnect(name, { limits });
            await settle();
            assert.ok(shown(`Meter_${index}`).includes(highest), `${name}, ${limits}: ${shown(`Meter_${index}`)}`);
        }
    }
});

test("a Probe shows what the IOC tells about the PV", async t => {
    const facts = { value: 5, severity: 1, units: "mm", precision: 3, limits: [1, 2], controlLimits: [3, 4], alarmLimits: [5, 6], access: 3 };
    const names = ["ca://A", "pva://A"];
    const probes = names.map((name, index) => ({ ...at("Probe", [name], { style: place(index) }), widgetKey: `Probe_${index}` }));
    const { ioc, settle, get } = await openLiveDisplay(t, { "ca://A": { ...facts, status: 3 }, "pva://A": facts }, probes);
    const info = index => {
        const { Time: time, "Server address": server, ...others } = get(`Probe_${index}`).getBasicInfoData();
        assert.equal(server, "127.0.0.1:1234");
        return [time.slice(-4), others];
    };
    const same = {
        Value: "5", "Value count": "1", Severity: "MINOR", "Access right": "READ_WRITE", Unit: "mm", Precision: "3", "Alarm lower limit": "5", "Alarm upper limit": "6",
        "Display lower limit": "1", "Display upper limit": "2", "Control lower limit": "3", "Control upper limit": "4",
    };
    assert.deepEqual(info(0), [".250", { ...same, "Alarm status": "HIHI", "DBR type": "DBR_DOUBLE" }]);
    assert.deepEqual(info(1), [".250", { ...same, "Alarm status": "NONE", "DBR type": "" }]);
    for (const [status, name] of ["NONE", "DEVICE", "DRIVER", "RECORD", "DB", "CONF", "UNDEFINED", "CLIENT", "UNDEFINED"].entries()) {
        ioc.set("pva://A", { status });
        await settle();
        assert.equal(info(1)[1]["Alarm status"], name);
    }
    for (const [index, name] of names.entries()) {
        ioc.disconnect(name);
        await settle();
        assert.deepEqual([info(index)[1].Value, info(index)[1].Severity], [`<${name}>`, "INVALID"]);
    }
});

test("the columns of a PV table show the unit, the alarm, the time and the fields of each PV", async t => {
    const all = { "ca://A": { value: 5, units: "mm", severity: 1 }, "pva://A": { value: 6, units: "V" }, "ca://A.DESC": { type: "STRING", value: "pump" } };
    const table = at("PvTable", ["ca://A", "pva://A"], { channelValues: [], channelSelects: [], fieldNames: ["value", "units", "severity", "DESC", "time"] });
    const { ioc, settle, page, element } = await openLiveDisplay(t, all, [table]);
    /** The texts behind the name and the snapshot of a PV */
    const cells = name => {
        let line = page.withText(name, element("PvTable"))[0];
        while (line.childNodes.length < 5) line = line.parentNode;
        return line.childNodes.slice(5).map(cell => page.text(cell));
    };
    const [value, unit, severity, description, time] = cells("ca://A");
    assert.deepEqual([value, unit, severity, description], ["5", "mm", "MINOR", "pump"]);
    assert.match(time, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.250$/);
    assert.deepEqual(cells("pva://A").slice(0, 4), ["6", "V", "NO_ALARM", ""]);
    ioc.disconnect("ca://A");
    await settle();
    assert.deepEqual(cells("ca://A").slice(0, 3), ["", "mm", "NOT_CONNECTED"]);
});

test("a display that is opened while the IOC is away shows no value, and gets it later", async t => {
    const { ioc, settle, text: shown, element } = await openLiveDisplay(t, { "ca://A": { value: 5, online: false }, "pva://A": { value: 5, online: false } },
        [text("TextUpdate_1", "ca://A", 0), text("TextUpdate_2", "pva://A", 1)]);
    for (const [key, name] of [["TextUpdate_1", "ca://A"], ["TextUpdate_2", "pva://A"]]) {
        assert.equal(shown(key), `<${name}>`);
        assert.ok(look(element(key)).includes(lostFrame));
        ioc.reconnect(name, { value: 6 });
        await settle();
        assert.equal(shown(key), "6.00");
        assert.ok(!look(element(key)).includes(lostFrame));
    }
});

test("while a display is edited it shows names, afterwards the present values", async t => {
    const { ioc, setMode, text: shown } = await openLiveDisplay(t, { "ca://A": { value: 5 }, "ca://B": { value: 1 } },
        [text("TextUpdate_1", "ca://A", 0), text("TextUpdate_2", "ca://B", 1)]);
    const texts = () => [shown("TextUpdate_1"), shown("TextUpdate_2")];
    assert.deepEqual(texts(), ["5.00", "1.00"]);
    await setMode(editing);
    assert.deepEqual(texts(), ["ca://A", "ca://B"]);
    ioc.set("ca://A", { value: 7 });
    ioc.disconnect("ca://B");
    await setMode(operating);
    assert.deepEqual(texts(), ["7.00", "<ca://B>"]);
});

test("after the window has lost its connection to the main process it shows what has changed meanwhile", async t => {
    const names = ["ca://A", "pva://A", "ca://B"];
    const display = await openLiveDisplay(t, { "ca://A": { value: 5 }, "pva://A": { value: 5 }, "ca://B": { value: 5 } },
        names.map((name, index) => text(`TextUpdate_${index}`, name, index)));
    const { ioc, agent, socket, server, channels, settle } = display;
    const texts = () => names.map((_, index) => display.text(`TextUpdate_${index}`));
    agent.isConnected = false;
    socket.readyState = WebSocket.CLOSED;
    ioc.set("ca://A", { value: 6 });
    ioc.set("pva://A", { value: 7 });
    ioc.disconnect("ca://B");
    await settle();
    agent.isConnected = true;
    socket.readyState = WebSocket.OPEN;
    // the page does this as soon as it is connected, before the first message arrives
    channels.handleIpcReconnected();
    server.resendAfterReconnect();
    await settle();
    assert.deepEqual(texts(), ["6.00", "7.00", "<ca://B>"]);
    ioc.set("ca://A", { value: 8 });
    ioc.reconnect("ca://B", { value: 9 });
    await settle();
    assert.deepEqual(texts(), ["8.00", "7.00", "9.00"]);
});

test("an internal PV that others can change looks lost while the window has no connection, a local one that only its page changes does not", async t => {
    const { NO_ALARM, NOT_CONNECTED } = ChannelSeverity;
    for (const [declaration, script, change, texts] of [
        // another window writes to the same global PV
        ['glb://MODE:["Off", "On", "Auto"] = 1', "", server => server.getChannelAgent("glb://MODE").put(2), ["On", "<glb://MODE>", "Auto"]],
        ["loc://SUM = 4", "/displays/calculate.py", server => server.putFromScript("loc://SUM", 42), ["4", "<loc://SUM>", "42"]],
        ["loc://PAGE = 3", "", () => {}, ["3", "3", "3"]],
    ]) {
        const display = await openLiveDisplay(t, {}, [text("TextUpdate_1", declaration, 0)], { canvas: { script } });
        const { channels, server, agent, settle, page } = display;
        const name = declaration.split(/:\[| =/)[0];
        const shown = () => [display.text("TextUpdate_1"), channels.getWidgetSeverity(name)];
        const before = shown();
        agent.isConnected = false;
        page.act(() => channels.handleIpcLost());
        await change(server);
        await settle();
        const cutOff = shown();
        agent.isConnected = true;
        channels.handleIpcReconnected();
        server.resendAfterReconnect();
        await settle();
        const severities = [NO_ALARM, texts[1].startsWith("<") ? NOT_CONNECTED : NO_ALARM, NO_ALARM];
        assert.deepEqual([before, cutOff, shown()], texts.map((shownText, index) => [shownText, severities[index]]));
    }
});

test("a display that is loaded again shows the values and the alarms of now", async t => {
    const widgets = [text("TextUpdate_1", "ca://A", 0), text("TextUpdate_2", "pva://A", 1), text("TextUpdate_3", "ca://B", 2)];
    const display = await openLiveDisplay(t, { "ca://A": { value: 1 }, "pva://A": { value: 2 }, "ca://B": { value: 3 } }, widgets);
    const { ioc, load, settle } = display;
    const texts = () => widgets.map(({ widgetKey }) => display.text(widgetKey));
    assert.deepEqual(texts(), ["1.00", "2.00", "3.00"]);
    ioc.set("ca://A", { value: 4 });
    ioc.set("pva://A", { value: 5 });
    ioc.disconnect("ca://B");
    await load(widgets);
    assert.deepEqual(texts(), ["4.00", "5.00", "<ca://B>"]);
    ioc.set("pva://A", { value: 6 });
    ioc.reconnect("ca://B", { value: 7 });
    await settle();
    assert.deepEqual(texts(), ["4.00", "6.00", "7.00"]);
});

test("an empty PV name has no alarm border, even when a rule monitors another PV", async t => {
    const blanks = [[], [""], ["   "], ["$(EMPTY)"]].map((channelNames, index) =>
        widgetTdl("TextUpdate", "TextUpdate_" + index, { style: place(index), channelNames, text: { alarmBorder: true } }));
    const label = widgetTdl("Label", "Label_1", {
        style: place(4), channelNames: [], text: { text: "Off", alarmBorder: true },
        rules: [{ id: "1", boolExpression: "[ca://RULE] == 1", propertyName: "Text", propertyValue: "On" }],
    });
    const display = await openLiveDisplay(t, {
        "ca://RULE": { value: 1, severity: 2 }, "ca://STRING": { type: "STRING", value: "", severity: 2 },
    }, [...blanks, label, text("TextUpdate_named", "ca://STRING", 5, { text: { alarmBorder: true } })],
    { externalMacros: [["EMPTY", ""]] });
    for (const widget of blanks) assert.equal(display.element(widget.widgetKey).style.outline, "none", JSON.stringify(widget.channelNames));
    assert.equal(display.element("TextUpdate_named").style.outline, alarmFrame, "a named PV can have an empty value");
    const labelOutline = () => display.find("Label_1", "div", ({ style }) => style.display === "inline-flex").style.outline;
    assert.equal(display.text("Label_1"), "On");
    assert.equal(labelOutline(), "none");
    display.ioc.disconnect("ca://RULE");
    await display.settle();
    assert.equal(labelOutline(), "none");
});

test("an alarm is shown from the chosen severity on, in the chosen parts, a lost connection always", async t => {
    const colors = { style: { color: "rgba(1,1,1,1)", backgroundColor: "rgba(2,2,2,1)" } };
    const plain = ["none", "rgba(1,1,1,1)", "rgba(2,2,2,1)"];
    const [minor, major, invalid] = ["MINOR", "MAJOR", "INVALID"].map(severity => [AlarmOutlineStyle, AlarmColor, AlarmColor].map(names => names[ChannelSeverity[severity]]));
    for (const [alarmLevel, expected] of [["MINOR", [plain, minor, major, invalid]], ["MAJOR", [plain, plain, major, invalid]], ["INVALID", [plain, plain, plain, invalid]]]) {
        const parts = { alarmBorder: true, alarmText: true, alarmBackground: false };
        const { ioc, settle, element } = await openLiveDisplay(t, { "ca://A": {} }, [
            text("TextUpdate_1", "ca://A", 0, { ...colors, text: { ...parts, alarmLevel } }),
            text("TextUpdate_2", "ca://A", 1, { ...colors, text: { alarmBorder: false, alarmText: false, alarmBackground: false, alarmLevel } }),
            text("TextUpdate_3", "ca://A", 2, { ...colors, text: { ...parts, alarmBackground: true, alarmLevel } }),
        ]);
        const shown = key => ["outline", "color", "backgroundColor"].map(name => element(key).style[name]);
        for (const [severity, look] of expected.entries()) {
            ioc.set("ca://A", { severity });
            await settle();
            const [outline, color] = look;
            assert.deepEqual(shown("TextUpdate_1"), [outline, color, plain[2]], `level ${alarmLevel}, severity ${severity}`);
            // a text in the color of its background could not be read
            assert.deepEqual(shown("TextUpdate_3"), [outline, plain[1], look[2]], `level ${alarmLevel}, severity ${severity}`);
            assert.deepEqual(shown("TextUpdate_2"), plain, `level ${alarmLevel}, severity ${severity}`);
        }
        ioc.disconnect("ca://A");
        await settle();
        for (const key of ["TextUpdate_1", "TextUpdate_2", "TextUpdate_3"]) assert.equal(shown(key)[0], lostFrame);
    }
});

test("the text and the background of a Slide Button show the alarm, its switch keeps the color of its state", async t => {
    const style = { color: "rgba(1,1,1,1)", backgroundColor: "rgba(2,2,2,1)" }, itemColors = ["rgba(3,3,3,1)", "rgba(4,4,4,1)"], none = "rgba(0,0,0,0)";
    const button = (key, index, text) => widgetTdl("SlideButton", key, { style: { ...place(index), ...style }, channelNames: ["ca://A"], itemColors, text: { alarmBorder: false, alarmLevel: "MAJOR", ...text } });
    const { ioc, settle, element, page, load } = await openLiveDisplay(t, { "ca://A": { value: 1 } }, [
        button("SlideButton_1", 0, { alarmText: true }), button("SlideButton_2", 1, { alarmBackground: true }), button("SlideButton_3", 2, { alarmText: true, alarmBackground: true }), button("SlideButton_4", 3),
    ]);
    const shown = key => {
        const [area, , slot] = page.all("div", element(key));
        assert.deepEqual([slot, element(key)].map(node => node.style.backgroundColor), [itemColors[1], style.backgroundColor]);
        return [area.style.color, area.style.backgroundColor];
    };
    for (const severity of [0, 1, 2, 3, 0]) {
        ioc.set("ca://A", { severity });
        await settle();
        const alarm = severity >= 2 ? AlarmColor[severity] : undefined;
        assert.deepEqual(["SlideButton_1", "SlideButton_2", "SlideButton_3", "SlideButton_4"].map(shown), [
            [alarm ?? style.color, none], [style.color, alarm ?? none], [style.color, alarm ?? none], [style.color, none],
        ], `severity ${severity}`);
    }
    // a file from before these settings has none of them
    const old = button("SlideButton_1", 0);
    for (const name of ["alarmText", "alarmBackground", "alarmLevel"]) delete old.text[name];
    await load([old]);
    ioc.set("ca://A", { severity: 3 });
    await settle();
    assert.deepEqual(shown("SlideButton_1"), [style.color, none]);
});

test("a Combo Box shows its fallback text for a value without an item, but not without a value", async t => {
    const fields = { channelNames: ["ca://A"], itemNames: ["STOP", "RUN"], itemValues: [0, 1] };
    const box = (index, text) => widgetTdl("ComboBox", `ComboBox_${index}`, { ...fields, style: place(index), text: { useChannelItems: false, ...text } });
    const { ioc, settle, element, page, setMode } = await openLiveDisplay(t, { "ca://A": { value: 1 } }, [box(0, { fallbackText: "UNKNOWN" }), box(1), box(2, { phoebus: true, fallbackText: "UNKNOWN" })]);
    const shown = async change => {
        if (change) ioc.set("ca://A", change);
        await settle();
        return [0, 1, 2].map(index => page.all("select", element(`ComboBox_${index}`))[0].options.find(option => option.selected).textContent);
    };
    assert.deepEqual(await shown(), ["RUN", "RUN", "RUN"]);
    // a widget from Phoebus shows the value itself
    assert.deepEqual(await shown({ value: 7 }), ["UNKNOWN", "", "7"]);
    assert.deepEqual(await shown({ value: 0 }), ["STOP", "STOP", "STOP"]);
    assert.deepEqual(await shown({ value: 7 }), ["UNKNOWN", "", "7"]);
    ioc.disconnect("ca://A");
    assert.deepEqual((await shown()).slice(0, 2), ["", ""]);
    ioc.reconnect("ca://A", { value: 7 });
    assert.deepEqual(await shown(), ["UNKNOWN", "", "7"]);
    await setMode(editing);
    assert.deepEqual((await shown()).slice(0, 2), ["", ""]);
});

test("a Combo Box finds the item with a number for a PV with a text, a click on this item writes the same text", async t => {
    const box = widgetTdl("ComboBox", "ComboBox_1", { channelNames: ["ca://S"], itemNames: ["STOP", "RUN"], itemValues: [0, 1], style: place(0), text: { useChannelItems: false, fallbackText: "UNKNOWN" } });
    const { ioc, settle, element, page, operator, writes } = await openLiveDisplay(t, { "ca://S": { type: "STRING", value: "7" } }, [box]);
    const select = () => page.all("select", element("ComboBox_1"))[0], shown = () => select().options.find(option => option.selected).textContent;
    assert.equal(shown(), "UNKNOWN");
    operator.choose(select(), "RUN");
    assert.deepEqual(await writes(), [["ca://S", "1"]]);
    assert.equal(shown(), "RUN");
    ioc.set("ca://S", { value: "0" });
    await settle();
    assert.equal(shown(), "STOP");
});

test("a widget on a hidden tab shows the present value when its tab is opened", async t => {
    const items = [["TextUpdate_1"], ["TextUpdate_2", "TextUpdate_3"]].map((widgetKeys, index) => ({ name: `tab ${index}`, backgroundColor: "red", widgetKeys }));
    const { ioc, page, get, text: shown, findElement, settle } = await openLiveDisplay(t, { "ca://A": { value: 5 }, "ca://B": { value: 5 } }, [
        text("TextUpdate_1", "ca://A", 1), text("TextUpdate_2", "ca://A", 2), text("TextUpdate_3", "ca://B", 3),
        widgetTdl("Group", "Group_1", { style: { ...place(0), width: 900, height: 1900 }, items }),
    ]);
    const open = async index => {
        const group = get("Group_1");
        page.act(() => { group.setSelectedItem(group.getItems()[index]); group.updateAppearance(true); });
        await settle();
    };
    await open(1);
    assert.deepEqual([shown("TextUpdate_2"), shown("TextUpdate_3")], ["5.00", "5.00"]);
    await open(0);
    ioc.set("ca://A", { value: 6 });
    ioc.disconnect("ca://B");
    await settle();
    assert.equal(shown("TextUpdate_1"), "6.00");
    assert.equal(findElement("TextUpdate_2")?.style.display ?? "none", "none");
    await open(1);
    assert.deepEqual([shown("TextUpdate_2"), shown("TextUpdate_3")], ["6.00", "<ca://B>"]);
});

test("the rows of a Repeater and the tabs of an Embedded Display show the values of their own PVs", async t => {
    const row = widgetTdl("TextUpdate", "TextUpdate_1", { style: { left: 10, top: 10, width: 10, height: 10 }, channelNames: ["ca://$(PV)"] });
    const rows = ["A", "B"].map(name => [["PV", name]]);
    const repeater = widgetTdl("Repeater", "Repeater_1", { style: { left: 0, top: 0, width: 100, height: 100 }, widgetKeys: ["TextUpdate_1"], widgetsMacros: rows });
    const tabs = rows.map(macros => ({ name: "", tdlFileName: "row.tdl", macros, isWebpage: false }));
    const embedded = widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_1", { style: { left: 0, top: 400, width: 100, height: 100 }, displays: tabs });
    const { ioc, page, manager, requests, settle, get } = await openLiveDisplay(t, { "ca://A": { value: 1 }, "ca://B": { value: 2 } }, [repeater, row, embedded]);
    const answer = async () => {
        for (const { data: { currentTdlFolder, ...request } } of requests.splice(0).filter(({ event }) => event === "read-embedded-display-tdl")) {
            const tdl = structuredClone({ Canvas: definitions.defaultCanvasTdl, TextUpdate_1: row });
            page.act(() => manager.getWidget(request.widgetKey).loadDisplayFromTdl({ ...request, tdl, fullTdlFileName: "/displays/row.tdl" }));
        }
        await settle();
    };
    /** Both rows from top to bottom, then the open tab */
    const values = () => [...manager.getBaseWidgets().values()].filter(widget => widget?.getType() === "TextUpdate")
        .sort((a, b) => a.getAllStyle().top - b.getAllStyle().top)
        .map(widget => page.text(page.all().find(({ style }) => style.left === `${widget.getAllStyle().left}px` && style.top === `${widget.getAllStyle().top}px`)));
    await answer();
    assert.deepEqual(values(), ["1.00", "2.00", "1.00"]);
    ioc.set("ca://A", { value: 5 });
    ioc.disconnect("ca://B");
    await settle();
    assert.deepEqual(values(), ["5.00", "<ca://B>", "5.00"]);
    page.act(() => get("EmbeddedDisplay_1").selectTab(1));
    ioc.reconnect("ca://B", { value: 6 });
    await answer();
    assert.deepEqual(values(), ["5.00", "6.00", "6.00"]);
    ioc.set("ca://B", { value: 7 });
    ioc.disconnect("ca://A");
    await settle();
    assert.deepEqual(values(), ["<ca://A>", "7.00", "7.00"]);
});

test("a table and the plots show it when their PV is gone", async t => {
    for (const type of ["Table", "XYPlot", "Image"]) {
        const { ioc, settle, element } = await openLiveDisplay(t, { "pva://A": { value: 5 } }, [at(type, ["pva://A"])]);
        const hasFrame = () => look(element(type)).includes(lostFrame);
        assert.equal(hasFrame(), false, type);
        ioc.disconnect("pva://A");
        await settle();
        assert.equal(hasFrame(), true, type);
        ioc.reconnect("pva://A");
        await settle();
        assert.equal(hasFrame(), false, type);
    }
});
