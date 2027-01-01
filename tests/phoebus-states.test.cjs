// How converted buttons and LEDs of Phoebus choose their state and change their PV, where the widgets of TDM do it in
// another way. The numbers are those of BoolButtonRepresentation, CheckBoxRepresentation and the like in Phoebus.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { FileReader } = require("../dist/mainProcess/file/FileReader");
const { Channel_ACCESS_RIGHTS } = require("../dist/common/Epics");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");

const xml = properties => Object.entries(properties).map(([name, value]) => `<${name}>${value}</${name}>`).join("");
const color = (red, green, blue) => `<color red="${red}" green="${green}" blue="${blue}"/>`;
const [off, on] = ["rgba(1, 2, 3, 1)", "rgba(4, 5, 6, 1)"];
const twoStates = { off_label: "Closed", off_color: color(1, 2, 3), on_label: "Open", on_color: color(4, 5, 6) };

async function convert(t, type, properties) {
    const folder = mkdtempSync(join(tmpdir(), "tdm-phoebus-"));
    t.after(() => removeFolder(folder));
    const file = join(folder, "a.bob");
    writeFileSync(file, `<display version="2.0.0"><widget type="${type}" version="2.0.0">${xml({ x: 20, y: 30, ...properties })}</widget></display>`);
    return Object.values((await FileReader.readTdlFile(file)).tdl)[1];
}

const press = {
    bool_button: ({ find, widgetKey }) => find(widgetKey, "div", ({ style }) => style.overflow === "hidden"),
    checkbox: ({ find, widgetKey }) => find(widgetKey, "input"),
    slide_button: ({ find, widgetKey }) => find(widgetKey, "div", ({ style }) => style.flexDirection === "row"),
};
/** A display with one converted widget, or with the widget of a .tdl file that has the same settings */
async function open(t, type, properties, pvs = {}, isTdl = false) {
    const tdl = await convert(t, type, properties);
    if (isTdl) {
        assert.equal(tdl.text.phoebus, true);
        delete tdl.text.phoebus;
    }
    const display = await openLiveDisplay(t, pvs, [tdl]);
    const { widgetKey } = tdl;
    const { operator, settle, get } = display;
    return {
        ...display, tdl, widgetKey, widget: () => get(widgetKey),
        /** What a click writes to the PV of the IOC */
        click: async () => {
            operator.click(press[type]({ ...display, widgetKey }));
            await settle();
            return (await display.writes()).map(write => write.at(-1));
        },
        shown: () => [display.text(widgetKey), get(widgetKey).calcItemColor()],
    };
}

test("a control that is disabled for ever does not change a local PV", async t => {
    const isOnOff = type => type in press;
    for (const type of ["bool_button", "checkbox", "slide_button", "choice", "combo", "radio", "spinner", "scaledslider", "scrollbar"]) {
        for (const enabled of [true, false]) {
            const display = await open(t, type, { pv_name: "loc://R(0)", enabled });
            const value = () => display.channels.getWidgetValue("loc://R", true);
            assert.deepEqual([display.tdl.channelNames, display.tdl.text.disabled], [["loc://R = 0"], enabled ? undefined : true], type);
            const { READ_WRITE, READ_ONLY } = Channel_ACCESS_RIGHTS;
            assert.equal(display.widget()._getChannelAccessRight(), enabled ? READ_WRITE : READ_ONLY, type);
            if (isOnOff(type)) await display.click();
            else display.widget().putChannelValue("loc://R", 1);
            await display.settle();
            assert.equal(value(), enabled ? 1 : 0, type);
            // it still shows the PV
            await display.channels.put("loc://R", 3);
            await display.settle();
            assert.equal(display.widget()._getChannelValue(true), 3, type);
            assert.equal(display.widget().getTdlCopy(false).text.disabled, enabled ? undefined : true, type);
        }
    }
});

test("a converted LED uses the disconnected alarm color and recovers its configured states", async t => {
    for (const pv_name of ["ca://HV", "pva://HV"]) {
        const display = await open(t, "led", { pv_name, ...twoStates, border_alarm_sensitive: false }, { [pv_name]: { value: 7 } });
        assert.deepEqual(display.shown(), ["Open", on]);
        display.ioc.disconnect(pv_name);
        await display.settle();
        assert.deepEqual(display.shown(), ["", "rgba(200, 0, 200, 0.7843137254901961)"]);
        display.ioc.reconnect(pv_name, { value: 0 });
        await display.settle();
        assert.deepEqual(display.shown(), ["Closed", off]);
    }
});

test("a disconnected Phoebus slide button shows the dimmed OFF color until its PV reconnects", async t => {
    const defaults = await convert(t, "slide_button", { pv_name: "HV", label: "Power" });
    assert.equal(defaults.text.fallbackColor, "rgba(210,210,210,0.4)");
    const display = await open(t, "slide_button", {
        pv_name: "HV", label: "Power", off_color: color(5, 105, 205), on_color: color(4, 5, 6),
    }, { "ca://HV": { type: "LONG", value: 1 } });
    const check = async expected => {
        await display.settle();
        assert.deepEqual(display.shown(), ["Power", expected]);
        assert.equal(press.slide_button(display).style.backgroundColor, expected);
    };
    await check(on);
    display.ioc.disconnect("ca://HV");
    await check("rgba(5,105,205,0.4)");
    display.ioc.reconnect("ca://HV", { value: 0 });
    await check("rgba(5, 105, 205, 1)");
});

test("a Boolean button for the whole value changes only the lowest bit", async t => {
    for (const pv_name of ["ca://W", "pva://W"]) {
        const clicks = async (mode, value, isTdl) => {
            const { click, shown } = await open(t, "bool_button", { pv_name, bit: -1, mode, ...twoStates }, { [pv_name]: { type: "LONG", value } }, isTdl);
            return [await click(), shown()[0]];
        };
        // it is on for each number but 0
        for (const [value, written, text] of [[0, 1, "Open"], [1, 0, "Closed"], [2, 3, "Open"], [3, 2, "Open"], [-1, -2, "Open"]]) {
            assert.deepEqual(await clicks(0, value), [[written], text], `${pv_name} = ${value}`);
        }
        assert.deepEqual(await clicks(1, 2), [[3, 2], "Open"], "push");
        assert.deepEqual(await clicks(2, 3), [[2, 3], "Open"], "inverted push");
        // the widget of TDM writes the whole value
        assert.deepEqual((await clicks(0, 2, true))[0], [0]);
        assert.deepEqual((await clicks(1, 2, true))[0], [1, 0]);
    }
    // the others write the whole value in Phoebus, too
    for (const type of ["checkbox", "slide_button"]) {
        const { click } = await open(t, type, { pv_name: "W", bit: -1 }, { "ca://W": { type: "LONG", value: 2 } });
        assert.deepEqual([await click(), await click()], [[0], [1]], type);
    }
});

test("a widget with a bit number shows this bit of a 64-bit integer and of a waveform with one element", async t => {
    for (const type of Object.keys(press)) {
        for (const [bit, pv, state] of [
            // 2 ** 60, 2 ** 60 + 1 and - 2 ** 60 - 1
            [0, { type: "INT64", value: "1152921504606846976" }, 0], [0, { type: "INT64", value: "1152921504606846977" }, 1], [0, { type: "INT64", value: "-1152921504606846977" }, 1],
            [3, { type: "INT64", value: "1152921504606846984" }, 1], [-1, { type: "INT64", value: "1152921504606846976" }, 1],
            [3, { type: "DOUBLE_ARRAY", value: [3] }, 0], [1, { type: "DOUBLE_ARRAY", value: [3] }, 1], [-1, { type: "DOUBLE_ARRAY", value: [3] }, 1], [1, { type: "DOUBLE_ARRAY", value: [3, 3] }, undefined],
        ]) {
            const value = pv.type === "INT64" ? BigInt(pv.value) : pv.value;
            const display = await open(t, type, { pv_name: "pva://W", bit }, { "pva://W": { ...pv, value } });
            assert.equal(display.widget().calcItemIndex(), state, `${type}, bit ${bit} of ${pv.value}`);
        }
    }
});

test("bit 31 makes a number negative as in a signed 32-bit integer", async t => {
    const clicks = async (type, pv, isTdl) => {
        const { click } = await open(t, type, { pv_name: "W", bit: 31 }, { "ca://W": pv }, isTdl);
        return [...await click(), ...await click()];
    };
    for (const type of Object.keys(press)) {
        for (const pvType of ["DOUBLE", "LONG"]) {
            assert.deepEqual(await clicks(type, { type: pvType, value: 1 }), [-2147483647, 1], `${type}, ${pvType}`);
            assert.deepEqual(await clicks(type, { type: pvType, value: -2147483647 }), [1, -2147483647], `${type}, ${pvType}`);
        }
        // in a .tdl file a positive number stays positive, but a negative one was always a signed word
        assert.deepEqual(await clicks(type, { value: 1 }, true), [2147483649, 1], type);
        assert.deepEqual((await clicks(type, { value: -2147483647 }, true))[0], 1, type);
        const local = await open(t, type, { pv_name: "loc://W(1)", bit: 31 });
        await local.click();
        assert.equal(local.channels.getWidgetValue("loc://W", true), -2147483647, type);
    }
});

test("the decimals of a number do not count for a widget with two states", async t => {
    for (const pv_name of ["ca://A", "pva://A"]) {
        for (const type of ["led", ...Object.keys(press)]) {
            const display = await open(t, type, { pv_name, bit: -1, ...twoStates }, { [pv_name]: { value: 0 } });
            const isWithText = type === "led" || type === "bool_button";
            for (const [value, state, written] of [[0.25, 0, 1], [-0.75, 0, 1], [1, 1, 0], [1.75, 1, 0], [2, 1, type === "bool_button" ? 3 : 0], [-3.5, 1, type === "bool_button" ? -4 : 0]]) {
                display.ioc.set(pv_name, { value });
                await display.settle();
                const what = `${type}, ${pv_name} = ${value}`;
                assert.equal(display.widget().calcItemIndex(), state, what);
                if (isWithText) assert.deepEqual(display.shown(), [["Closed", "Open"][state], [off, on][state]], what);
                if (type !== "led") assert.deepEqual(await display.click(), [written], what);
            }
            // nobody knows whether this is on or off
            display.ioc.set(pv_name, { value: NaN });
            await display.settle();
            assert.equal(display.widget().calcItemIndex(), undefined, type);
        }
        const tdl = await open(t, "checkbox", { pv_name, bit: -1 }, { [pv_name]: { value: 0.25 } }, true);
        assert.deepEqual([tdl.widget().calcItemIndex(), await tdl.click()], [undefined, [0]]);
    }
});

test("the decimals of a number do not count for a multi-state LED", async t => {
    const states = [["Idle", 1], ["Run", 2], ["Fault", -1]].map(([label, value]) => `<state>${xml({ value, label, color: color(4, 5, 6) })}</state>`).join("");
    const properties = { pv_name: "A", states, fallback_label: "Other" };
    const display = await open(t, "multi_state_led", properties, { "ca://A": { value: 0 } });
    for (const [value, text] of [[0.99, "Other"], [1, "Idle"], [1.75, "Idle"], [2.1, "Run"], [-1.9, "Fault"], [3, "Other"]]) {
        display.ioc.set("ca://A", { value });
        await display.settle();
        assert.equal(display.text(display.widgetKey), text, `${value}`);
    }
    assert.equal((await open(t, "multi_state_led", properties, { "ca://A": { value: 1.75 } }, true)).shown()[0], "Other");
});

test("a symbol finds its picture or text by the number or the text of its PV", async t => {
    const symbols = names => names.map(name => `<symbol>${name}</symbol>`).join("");
    const showEach = async (display, read, cases) => {
        for (const [value, expected] of cases) {
            display.ioc.set("ca://A", { value });
            await display.settle();
            assert.equal(read(display), expected, `${value}`);
        }
    };
    const picture = ({ page, element, widgetKey }) => {
        const [image] = page.all("img", element(widgetKey));
        return image?.getAttribute("src").split("/").at(-1) ?? (page.all("svg", element(widgetKey)).length > 0 ? "no image" : "nothing");
    };
    const properties = { pv_name: "A", symbols: symbols(["off.png", "on.png", ""]), fallback_symbol: "over.png" };
    const symbol = await open(t, "symbol", properties, { "ca://A": { value: 0 } });
    await showEach(symbol, picture, [[0, "off.png"], [1.9, "on.png"], [2, "nothing"], [7, "over.png"], [-1, "no image"], [1, "on.png"]]);
    const text = await open(t, "symbol", properties, { "ca://A": { value: "1", type: "STRING" } });
    await text.settle();
    assert.equal(picture(text), "on.png");
    // in a .tdl file only the exact value counts
    const native = await open(t, "symbol", properties, { "ca://A": { value: 1 } }, true);
    await showEach(native, picture, [[1, "on.png"], [1.9, "over.png"], [-1, "over.png"]]);

    const shown = display => display.text(display.widgetKey);
    const words = await open(t, "text-symbol", { pv_name: "A", symbols: symbols(["Closed", "Open"]) }, { "ca://A": { value: 0 } });
    await showEach(words, shown, [[0, "Closed"], [1.9, "Open"], [5, "Open"], [-1, "Closed"]]);
    // without a value, and without a PV
    for (const pv_name of ["B", ""]) assert.equal(shown(await open(t, "text-symbol", { pv_name, symbols: symbols(["Closed", "Open"]) })), "Closed");
});

test("a symbol without a PV shows the picture that the file selects", async t => {
    const symbols = "<symbol>off.png</symbol><symbol>on.png</symbol>";
    const lists = async properties => {
        const { itemNames, itemValues } = await convert(t, "symbol", { symbols, ...properties });
        return [itemNames, itemValues];
    };
    assert.deepEqual(await lists({ initial_index: 1 }), [["on.png", "off.png"], [1, 0]]);
    for (const properties of [{}, { initial_index: 5 }, { initial_index: 1, pv_name: "A" }]) {
        assert.deepEqual(await lists(properties), [["off.png", "on.png"], [0, 1]]);
    }
});

test("the text of an LED has the color for the state that is shown", async t => {
    // white can be read on the first color, black on the second one
    const colors = { foreground_color: color(255, 255, 255), off_color: color(0, 0, 60), on_color: color(250, 250, 250) };
    const states = [["Off", 0, colors.off_color], ["On", 1, colors.on_color]].map(([label, value, color]) => `<state>${xml({ value, label, color })}</state>`).join("");
    for (const [type, properties] of [
        ["led", { ...twoStates, ...colors, bit: -1 }], ["led", { ...twoStates, ...colors, bit: 0 }],
        ["multi_state_led", { foreground_color: colors.foreground_color, states, fallback_color: colors.on_color }],
    ]) {
        const display = await open(t, type, { pv_name: "A", ...properties }, { "ca://A": { value: 0 } });
        const textColorAt = async value => {
            display.ioc.set("ca://A", { value });
            await display.settle();
            return display.widget().getAllStyle().color;
        };
        const [offColor, onColor] = [await textColorAt(0), await textColorAt(1)];
        assert.notEqual(offColor, onColor);
        for (const [value, expected] of [[0.25, offColor], [-0.75, offColor], [1.75, onColor]]) {
            assert.equal(await textColorAt(value), expected, `${type}, bit ${properties.bit}, ${value}`);
        }
    }
});

test("other item values than 0 and 1 are compared as in a .tdl file", async t => {
    const tdl = widgetTdl("LED", "LED", { channelNames: ["A"], style: { left: 20, top: 30 }, itemValues: [3, 7], text: { bit: -1, phoebus: true, useChannelItems: false } });
    const display = await openLiveDisplay(t, { "ca://A": { value: 0 } }, [tdl]);
    for (const [value, index] of [[3.5, 0], [7, 1], [1, undefined]]) {
        display.ioc.set("ca://A", { value });
        await display.settle();
        assert.equal(display.get("LED").calcItemIndex(), index, `${value}`);
    }
});

test("on and off take their names from the PV only if it has two states", async t => {
    const three = ["Idle", "Run", "Stop"], two = ["Safe", "Busy"];
    for (const pv_name of ["ca://M", "pva://M"]) {
        for (const type of ["led", "bool_button"]) {
            for (const [bit, labels, texts, tdlTexts] of [
                [-1, three, ["Closed", "Open", "Open"], three], [0, three, ["Closed", "Open", "Closed"]],
                [-1, two, two, two], [0, two, two, two],
            ]) {
                const properties = { pv_name, bit, labels_from_pv: true, ...twoStates };
                const show = async isTdl => {
                    const display = await open(t, type, properties, { [pv_name]: { type: "ENUM", value: 0, labels } }, isTdl);
                    const shown = [];
                    for (const value of labels.keys()) {
                        display.ioc.set(pv_name, { value });
                        await display.settle();
                        shown.push(display.shown()[0]);
                    }
                    return shown;
                };
                assert.deepEqual(await show(), texts, `${type}, ${pv_name}, bit ${bit}, ${labels}`);
                if (tdlTexts) assert.deepEqual(await show(true), tdlTexts, `${type}, bit ${bit}, ${labels}, .tdl`);
            }
        }
    }
});

test("a spinner and a slider from a .bob file stay within the control limits of the PV, or within their own", async t => {
    const pv = { value: 5, limits: [0, 100], controlLimits: [0, 5] };
    const press = async (type, properties, fields, isTdl = false) => {
        const display = await open(t, type, { pv_name: "X", increment: 2, ...properties }, { "ca://X": { ...pv, ...fields } }, isTdl);
        const written = async action => {
            action();
            await display.settle();
            return (await display.writes()).splice(0).map(write => write.at(-1));
        };
        return { display, up: () => written(() => display.widget().changeChannelValue("positive")), enter: text => written(() => display.operator.enter(display.find(display.widgetKey, "input"), text)) };
    };
    const own = { limits_from_pv: false, minimum: 1, maximum: 7 };
    for (const [properties, fields, isTdl, step, typed] of [
        [{}, {}, false, 5, [5, 0, 3]], [{}, { controlLimits: [0, 0] }, false, 7, [15, 0, 3]], [own, {}, false, 7, [7, 1, 3]],
        [{ ...own, minimum: 9 }, {}, false, 7, [15, 0, 3]], [{}, {}, true, 7, [15, -4, 3]],
    ]) {
        const name = JSON.stringify([properties, fields, isTdl]);
        assert.deepEqual(await (await press("spinner", properties, fields, isTdl)).up(), [step], name);
        const { enter } = await press("spinner", properties, { ...fields, value: 2 }, isTdl);
        assert.deepEqual([(await enter("15")).at(-1), (await enter("-4")).at(-1), (await enter("3")).at(-1)], typed, name);
    }
    for (const type of ["scaledslider", "scrollbar"]) {
        // a slider at its end does not write again
        assert.deepEqual(await (await press(type, {}, {})).up(), [], type);
        assert.deepEqual(await (await press(type, {}, { controlLimits: [0, 6] })).up(), [6], type);
        assert.deepEqual(await (await press(type, {}, { controlLimits: [0, 0] })).up(), [7], type);
        assert.deepEqual(await (await press(type, {}, {}, true)).up(), [7], type);
    }
});
