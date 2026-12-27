// What the page shows for the values of a PV: LED, LEDMultiState, ByteMonitor, Polyline and Meter.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl, operating, editing } = require("./support/renderer.cjs");
const { openDisplayPage } = require("./support/display-page.cjs");
const { ChannelSeverity } = require("../dist/common/Epics");

const [red, green, blue, pink, gray] = ["rgba(200,0,0,1)", "rgba(0,200,0,1)", "rgba(0,0,200,1)", "rgba(255,0,255,1)", "rgba(9,9,9,1)"];

/**
 * A widget on the page of a running display, with the PV "a".
 *
 * @param pv values of the PV: value, severity, unit, choices. Without a value the PV is not connected.
 */
function run(t, type, fields, pv = {}, mode = operating) {
    const key = `${type}_1`;
    const display = openDisplayPage(t, [widgetTdl(type, key, { channelNames: ["a"], ...fields })], { mode, values: {} });
    const channels = display.manager().getChannelsManager();
    Object.assign(channels, {
        getWidgetValue: () => pv.value,
        getWidgetSeverity: () => pv.value === undefined && mode === operating ? ChannelSeverity.NOT_CONNECTED : pv.severity ?? 0,
        getUnit: () => pv.unit, getNumerOfStringsUsed: () => pv.choices?.length, getEnumChoices: () => pv.choices ?? [],
    });
    const show = (newPv = {}) => {
        for (const name of Object.keys(pv)) delete pv[name];
        Object.assign(pv, newPv);
        display.page.act(() => { display.manager().markForRedraw(key); display.manager().getRoot().flushWidgets(); });
    };
    show({ ...pv });
    /** The attributes of all elements of this type, with names in lower case. */
    const drawn = name => display.page.all(name).map(({ attributes }) => Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key.toLowerCase(), value])));
    return { ...display, show, drawn, widget: display.get(key), text: () => display.page.text() };
}

test("an LED shows the color and the text of its state, or the fallback", t => {
    const states = { itemColors: [red, green], itemNames: ["Closed", "Open"], itemValues: [0, 1] };
    const style = { width: 40, height: 20 };
    for (const [shape, element] of [["round", "ellipse"], ["square", "rect"]]) {
        const led = run(t, "LED", { ...states, style, text: { shape, bit: -1, fallbackColor: pink, fallbackText: "?", lineWidth: 3, lineColor: gray, useChannelItems: false } });
        const shown = () => [led.drawn(element)[0].fill, led.text()];
        assert.deepEqual(shown(), [pink, "?"], "not connected");
        for (const [value, expected] of [[0, [red, "Closed"]], [1, [green, "Open"]], [2, [pink, "?"]], [NaN, [pink, "?"]], ["Open", [pink, "?"]]]) {
            led.show({ value });
            assert.deepEqual(shown(), expected, `${shape} ${value}`);
        }
        const { stroke, ...size } = led.drawn(element)[0];
        assert.deepEqual([stroke, size["stroke-width"]], [gray, "3"]);
        assert.deepEqual(shape === "round" ? [size.cx, size.cy, size.rx, size.ry] : [size.width, size.height], shape === "round" ? ["20", "10", "20", "10"] : ["40", "20"]);
    }
});

test("an LED can show one bit, also of a negative number", t => {
    const led = run(t, "LED", { itemColors: [red, green], itemValues: [0, 1], text: { bit: 2, fallbackColor: pink, useChannelItems: false } });
    for (const [value, color] of [[4, green], [0b1011, red], [-1, green], [-5, red], [2 ** 40 + 4, green], ["4", pink]]) {
        led.show({ value });
        assert.equal(led.drawn("ellipse")[0].fill, color, `${value}`);
    }
});

test("an LED takes its texts from an enum PV", t => {
    const states = { itemColors: [red, green], itemNames: ["x", "y"], itemValues: [5, 6] };
    const led = run(t, "LED", { ...states, text: { bit: -1, fallbackColor: pink, fallbackText: "?", useChannelItems: true } }, { value: 1, choices: ["CLOSED", "OPEN"] });
    assert.deepEqual([led.drawn("ellipse")[0].fill, led.text()], [green, "OPEN"]);
    led.show({ value: 0, choices: ["CLOSED", "OPEN"] });
    assert.deepEqual([led.drawn("ellipse")[0].fill, led.text()], [red, "CLOSED"]);
});

test("an LED with several states has the color of the state whose value the PV has", t => {
    const states = { itemColors: [red, green, blue], itemNames: ["Off", "Ramp", "Beam"], itemValues: [1, 5, -9] };
    for (const [shape, element] of [["round", "ellipse"], ["square", "rect"]]) {
        const led = run(t, "LEDMultiState", { ...states, text: { shape, fallbackColor: pink, fallbackText: "Err", useChannelItems: false } });
        for (const [value, ...expected] of [[1, red, "Off"], [5, green, "Ramp"], [-9, blue, "Beam"], [0, pink, "Err"], [undefined, pink, "Err"]]) {
            led.show({ value });
            assert.deepEqual([led.drawn(element)[0].fill, led.text()], expected, `${shape} ${value}`);
        }
    }
});

test("the color of a Text Symbol's state does not hide the alarm of the background", t => {
    const open = (text, mode) => run(t, "TextSymbol", {
        itemColors: [red, green], itemNames: ["a", "b"], itemValues: [0, 1],
        text: { alarmBackground: true, alarmLevel: "MAJOR", fallbackColor: pink, useChannelItems: false, ...text },
    }, { value: 1 }, mode);
    const colorOf = (symbol, pv) => {
        symbol.show(pv);
        return symbol.widget._ElementTextSymbol().props.style.backgroundColor;
    };
    const symbol = open();
    const major = { value: 1, severity: ChannelSeverity.MAJOR };
    assert.equal(colorOf(symbol, { value: 1, severity: ChannelSeverity.MINOR }), green);
    assert.equal(colorOf(symbol, major), "rgba(255,0,0,1)");
    assert.equal(colorOf(symbol, { ...major, value: 7 }), "rgba(255,0,0,1)", "nor does the fallback color");
    assert.equal(colorOf(symbol, { value: 1 }), green);
    // these show no alarm in the background
    assert.equal(colorOf(open({ alarmBackground: false }), major), green);
    assert.equal(colorOf(open({ invisibleInOperation: true }), major), green);
    assert.notEqual(colorOf(open({}, editing), major), "rgba(255,0,0,1)");
});

test("while it is edited, a square LED shows the colors of all states, and they fill the square", t => {
    const area = d => {
        const points = d.match(/-?[\d.]+ -?[\d.]+/g).map(point => point.split(" ").map(Number));
        return Math.abs(points.reduce((sum, [x, y], i) => { const [x2, y2] = points[(i + 1) % points.length]; return sum + x * y2 - x2 * y; }, 0)) / 2;
    };
    const colors = [red, green, blue, pink, gray];
    for (let numStates = 1; numStates <= 5; numStates++) {
        const itemColors = colors.slice(0, numStates);
        const led = run(t, "LEDMultiState", {
            itemColors, itemNames: itemColors.map(String), itemValues: itemColors.map((_, i) => i), style: { width: 120, height: 60 }, text: { shape: "square", useChannelItems: false },
        }, {}, editing);
        const sectors = led.drawn("path").filter(({ fill }) => colors.includes(fill));
        assert.deepEqual(sectors.map(({ fill }) => fill), itemColors);
        const total = sectors.reduce((sum, { d }) => sum + area(d), 0);
        assert.ok(Math.abs(total - 120 * 60) < 120, `${numStates} states cover ${total}`);
    }
    const led = run(t, "LED", { itemColors: [red, green], style: { width: 30, height: 50 }, text: { shape: "square" } }, {}, editing);
    assert.deepEqual(led.drawn("path").map(({ d, fill }) => [fill, area(d)]), [[red, 750], [green, 750]]);
});

test("a mistyped number of bits does not block the page", t => {
    const monitor = run(t, "ByteMonitor", { text: { bitLength: 1e9, shape: "square" }, style: { width: 60, height: 20 } }, { value: 1 });
    assert.equal(monitor.drawn("rect").length, 1000);
});

test("a Byte Monitor with an unusual start or length pairs each bit with its name and always ends", t => {
    const bitsAndNames = (text, value) => {
        const { widget } = run(t, "ByteMonitor", { itemColors: [red, green], bitNames: ["LSB", "MID", "MSB"], text: { bitStart: 0, sequence: "positive", ...text } }, { value });
        return [widget.calcBitValues(), widget.calcBitNames()];
    };
    assert.deepEqual(bitsAndNames({ bitLength: 2.5 }, 0b010), [[1, 0], ["MID", "LSB"]]);
    assert.deepEqual(bitsAndNames({ bitLength: -1 }, 1), [[], []]);
    assert.deepEqual(bitsAndNames({ bitStart: 2 ** 53, bitLength: 3 }, 5), [[0, 0, 0], ["MSB", "MID", "LSB"]]);
    assert.deepEqual(bitsAndNames({ bitStart: 31, bitLength: 3, sequence: "reverse" }, 2 ** 32), [[0, 1, 0], ["LSB", "MID", "MSB"]]);
});

test("a Byte Monitor shows its bits in both directions, with their names", t => {
    const fields = { itemColors: [red, green], bitNames: ["Ready", "Fault"], style: { width: 60, height: 20 } };
    for (const [shape, element] of [["round", "ellipse"], ["square", "rect"]]) {
        const text = { bitStart: 1, bitLength: 3, sequence: "positive", direction: "horizontal", shape, fallbackColor: pink };
        // the bits 3, 2 and 1 of 0b1010
        const monitor = run(t, "ByteMonitor", { ...fields, text }, { value: 0b1010 });
        const bits = () => monitor.drawn(element).map(({ fill }) => fill);
        assert.deepEqual([bits(), monitor.text()], [[green, red, green], "FaultReady"], shape);
        monitor.show({ value: 0b0100 });
        assert.deepEqual(bits(), [red, green, red]);
        monitor.show({ value: undefined });
        assert.deepEqual(bits(), [pink, pink, pink]);

        const reversed = run(t, "ByteMonitor", { ...fields, text: { ...text, sequence: "reverse", direction: "vertical" }, style: { width: 20, height: 60 } }, { value: 0b0010 });
        assert.deepEqual([reversed.drawn(element).map(({ fill }) => fill), reversed.text()], [[green, red, red], "ReadyFault"]);
        assert.equal(reversed.drawn("svg").at(-1).height, "20px", "each bit has its share of the height");
    }
});

test("a rule for the background colors the bits of a Byte Monitor, but not while there is no value", t => {
    const rules = [{ boolExpression: "true", propertyName: "Background Color", propertyValue: blue, id: "1" }];
    const monitor = run(t, "ByteMonitor", { rules, text: { bitStart: 0, bitLength: 2, fallbackColor: pink } }, { value: 1 });
    assert.deepEqual(monitor.drawn("ellipse").map(({ fill }) => fill), [blue, blue]);
    monitor.show({ value: undefined });
    assert.deepEqual(monitor.drawn("ellipse").map(({ fill }) => fill), [pink, pink]);
});

test("a line is drawn through its points, open, closed, filled and smooth", t => {
    const points = { pointsX: [0, 100, 100], pointsY: [0, 0, 50] };
    const draw = text => run(t, "Polyline", { ...points, text: { lineWidth: 2, lineColor: red, lineStyle: "dashed", fillColor: blue, fill: false, closed: false, smootherize: false, ...text } }).drawn;
    const [open] = draw({})("polyline");
    assert.deepEqual([open.points.trim(), open.stroke, open["stroke-width"], open["stroke-dasharray"], open.fill], ["0,0 100,0 100,50", red, "2", "8,4", "none"]);
    const [closed] = draw({ closed: true, fill: true })("polygon");
    assert.deepEqual([closed.points.trim(), closed.fill], ["0,0 100,0 100,50", blue]);
    const smooth = draw({ smootherize: true, closed: true, fill: true })("path").at(-1);
    assert.match(smooth.d, /^M 0,0 .* 100,0 .* 100,50 +z$/);
    assert.deepEqual([smooth.fill, smooth.stroke], [blue, red]);
});

test("the arrows of a line end where the line ended without them", t => {
    const draw = (text, points = { pointsX: [0, 100], pointsY: [30, 30] }) => {
        const { drawn } = run(t, "Polyline", { ...points, text: { lineWidth: 2, arrowLength: 10, arrowWidth: 4, showArrowHead: false, showArrowTail: false, ...text } });
        const [line] = drawn("polyline");
        const markers = Object.fromEntries(drawn("marker").map(marker => [marker.id, marker]));
        const marker = name => line[name] ? markers[line[name].match(/#(.*)\)/)[1]] : undefined;
        return { points: line.points.trim(), end: marker("marker-end"), start: marker("marker-start") };
    };
    // the head is 10 line widths long
    const head = draw({ showArrowHead: true });
    assert.deepEqual([head.points, head.end.markerwidth, head.start], ["0,30 80,30", "10", undefined]);
    const tail = draw({ showArrowTail: true });
    assert.deepEqual([tail.points, tail.end], ["20,30 100,30", undefined]);
    assert.equal(draw({ showArrowHead: true, showArrowTail: true }).points, "20,30 80,30");
    // the arrow follows the last part of the line
    assert.equal(draw({ showArrowHead: true }, { pointsX: [0, 50, 50], pointsY: [0, 0, 60] }).points, "0,0 50,0 50,40");

    // in a part of the line that is shorter than the arrow, the arrow goes back over the line: its tip, direction and size stay
    const tips = (text, pointsX, pointsY) => {
        const { points, end, start } = draw(text, { pointsX, pointsY });
        const xy = points.split(" ").map(point => point.split(",").map(Number));
        // sizes are in line widths, refX is the place of the end of the line in the arrow, the tip of the tail is at -10
        assert.deepEqual([start?.markerwidth ?? "20", end?.markerwidth ?? "10"], ["20", "10"]);
        const tip = ([x, y], [neighborX, neighborY], length) => {
            const distance = Math.hypot(x - neighborX, y - neighborY);
            assert.ok(distance > 0, "without a direction the browser draws the arrow to the right");
            return [x + (x - neighborX) / distance * length, y + (y - neighborY) / distance * length].map(value => Math.round(value * 1000) / 1000 + 0);
        };
        return [start && tip(xy[0], xy[1], (10 + Number(start.refx)) * 2), end && tip(xy.at(-1), xy.at(-2), (10 - end.refx) * 2)];
    };
    const [head1, both] = [{ showArrowHead: true }, { showArrowHead: true, showArrowTail: true }];
    assert.deepEqual(tips(both, [0, 30], [5, 5]), [[0, 5], [30, 5]]);
    assert.deepEqual(tips(both, [5, 5], [0, 30]), [[5, 0], [5, 30]]);
    assert.deepEqual(tips(head1, [0, 50, 50], [0, 0, 5]), [undefined, [50, 5]]);
    assert.deepEqual(tips(both, [0, 3, 50, 54], [4, 0, 0, 3]), [[0, 4], [54, 3]]);
    assert.deepEqual(tips(both, [0, 0, 50, 50, 50], [0, 0, 0, 60, 60]), [[0, 0], [50, 60]], "points that are there twice");
});

test("a line and a Meter show the color of the alarm, if this is set and the alarm is high enough", t => {
    const { MINOR, MAJOR } = ChannelSeverity;
    for (const [type, text, colorOf] of [
        ["Polyline", { lineColor: gray, alarmShape: true }, ({ drawn }) => drawn("polyline")[0].stroke],
        ["Polyline", { fillColor: gray, fill: true, alarmFill: true }, ({ drawn }) => drawn("polyline")[0].fill],
        ["Meter", { pointerColor: gray, alarmPointer: true }, ({ drawn }) => drawn("path").find(({ d }) => (d.match(/A /g) ?? []).length === 2).fill],
    ]) {
        const fields = type === "Polyline" ? { pointsX: [0, 50], pointsY: [0, 50] } : {};
        const [switchName] = Object.keys(text).filter(name => name.startsWith("alarm"));
        const shown = (alarmLevel, severity, isOn = true) => colorOf(run(t, type, { ...fields, text: { ...text, [switchName]: isOn, alarmLevel } }, { value: 1, severity }));
        assert.equal(shown("MAJOR", MINOR), gray, switchName);
        assert.equal(shown("MINOR", MAJOR, false), gray, switchName);
        assert.notEqual(shown("MINOR", MINOR), gray, switchName);
        assert.notEqual(shown("MAJOR", MAJOR), shown("MINOR", MINOR), switchName);
    }
});

test("a Meter shows the value below the dial, with the unit only together with the value", t => {
    const text = { showPvValue: true, showUnit: true, format: "default", scale: 1, minPvValue: 0, maxPvValue: 40, usePvLimits: false, numTickIntervals: 4, angleRange: 180 };
    const values = (more, pv = { value: 12.34, unit: "mA" }) => run(t, "Meter", { style: { width: 300, height: 200 }, text: { ...text, ...more } }, pv).text();
    assert.equal(values({}), "010203040 12.3 mA", "the numbers of the scale, then the value");
    assert.ok(values({ showUnit: false }).endsWith("12.3"));
    assert.ok(!/12\.3|mA/.test(values({ showPvValue: false })));
    assert.ok(!/NaN|undefined/.test(values({}, {})), "a PV that is not connected");
});
