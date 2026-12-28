// Meter, Tank, Thermometer and slider: the level, the pointer and the numbers of the scale must belong together.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { openLiveDisplay } = require("./support/live-display.cjs");
const { calcScaleFraction, calcTickPositions } = require("../dist/rendererProcess/global/PlotHelpers");
const { ThermometerScale } = require("../dist/rendererProcess/widgets/Thermometer/ThermometerScale");
const { calcDialTicks, MeterDialNumbers } = require("../dist/rendererProcess/widgets/Meter/MeterDial");
const { fixedLabelSpace, Scale } = require("../dist/rendererProcess/helperWidgets/SharedElements/Scale");
const { elementsOf } = require("./support/mount.cjs");

const close = (actual, expected, message = "") => assert.ok(Math.abs(actual - expected) < 1e-4, `${message} ${actual}, expected ${expected}`);

function open(type, value, { text, style, rules = [], precision } = {}) {
    const { root, get } = openDisplay([widgetTdl(type, `${type}_1`, { channelNames: ["a"], text, style, rules })], { values: { a: value } });
    root.getChannelsManager().getPrecision = () => precision;
    return get(`${type}_1`);
}

test("the position of a value on a scale", () => {
    const linear = [
        [25, 0, 100, 0.25], [25, 100, 0, 0.75], [-5, 0, 100, 0], [200, 0, 100, 1], [200, 100, 0, 0],
        [NaN, 0, 100, 0], [Infinity, 0, 100, 1], [-Infinity, 0, 100, 0], [5, 5, 5, 0], [0, -10, 10, 0.5],
    ];
    for (const [value, min, max, expected] of linear) close(calcScaleFraction(value, min, max), expected, `${value} in ${min}..${max}`);
    const log10 = [
        [10, 1, 1000, 1 / 3], [10, 1000, 1, 2 / 3], [0.1, 1, 1000, 0], [1e4, 1, 1000, 1], [NaN, 1, 1000, 0],
        // no logarithm: the end of the smaller limit
        [0, 1e-9, 1000, 0], [-3, 1e-9, 1000, 0], [0, 1000, 1e-9, 1],
        // a limit without a logarithm is 1, or 3 decades below the other one if this is small
        [0, 0, 100, 0], [10, 0, 100, 0.5], [100, -5, 100, 1], [-5, -5, 0, 0], [0.05, 0, 5, 1 / 3], [0.05, 5, 0, 2 / 3],
    ];
    for (const [value, min, max, expected] of log10) close(calcScaleFraction(value, min, max, "Log10"), expected, `log ${value} in ${min}..${max}`);
    // the logarithms of these limits are the same number
    for (const [value, expected] of [[1e9, 0], [1e9 + 5e-7, 0.5], [1e9 + 1e-6, 1], [0, 0], [2e9, 1]]) {
        assert.ok(Math.abs(calcScaleFraction(value, 1e9, 1e9 + 1e-6, "Log10") - expected) < 0.1, `log ${value} in a narrow range`);
        assert.ok(Math.abs(calcScaleFraction(value, 1e9 + 1e-6, 1e9, "Log10") - (1 - expected)) < 0.1, `log ${value} in a narrow reversed range`);
    }
    assert.deepEqual(calcTickPositions([5, 5], 5, 5, 100, { scale: "Linear" }, "vertical"), [100, 100]);
});

/** Ticks and labels of a Thermometer with a tube of 600 pixels, or with other properties: their distance from the top */
function thermometerScale(props) {
    const elements = [...elementsOf(ThermometerScale.type({ minPvValue: 0, maxPvValue: 100, numTickIntervals: 5, displayScale: "Linear", length: 600, fontSize: 14, ...props }))];
    const ticks = elements.filter(({ type, props }) => type === "path" && /^M 2 \S+ L 10 /.test(props.d)).map(({ props }) => Number(props.d.split(" ")[2]));
    const labels = elements.filter(({ props }) => props.justifyContent !== undefined).map(({ props }) => props);
    assert.equal(labels.length, ticks.length);
    return ticks.map((tick, index) => ({ tick, label: labels[index].children, position: labels[index].position, align: labels[index].justifyContent }));
}

test("each tick of the Thermometer is at the height of its number", () => {
    for (const [minPvValue, maxPvValue, numTickIntervals] of [[0, 100, 5], [0, 7, 5], [-10, 60, 5], [0, 100, 4], [0, 70, 10], [20, 80, 5], [-50, 50, 5], [100, 0, 5], [3, 97, 5]]) {
        const ticks = thermometerScale({ minPvValue, maxPvValue, numTickIntervals });
        const limits = `${minPvValue}..${maxPvValue}`;
        assert.ok(ticks.length >= 4, limits);
        for (const { tick, label, position, align } of ticks) {
            assert.notEqual(label, "", limits);
            close(tick, 600 * (1 - (Number(label) - minPvValue) / (maxPvValue - minPvValue)), `${label} on ${limits}`);
            if (align === "center") close(position, tick);
            else assert.ok(Math.abs(position - tick) < 14, `${label} on ${limits}`);
        }
    }
    assert.deepEqual(thermometerScale({ minPvValue: 1, maxPvValue: 1000, displayScale: "Log10", length: 300 }).map(({ label, tick }) => [label, Math.round(tick)]),
        [["1", 300], ["10", 200], ["100", 100], ["1000", 0]]);
});

test("a Thermometer shows the numbers in the middle from the start, if they fit beside the tube", () => {
    const labels = height => thermometerScale(open("Thermometer", 5, { style: { height } })._ElementScale().props).map(({ label }) => label);
    assert.deepEqual(labels(120), ["0", "", "40", "", "", "100"]);
    // "40100" would be another number
    assert.deepEqual(labels(80), ["0", "", "", "", "", "100"]);
});

test("the value in the middle of a compact Thermometer does not touch the limits", () => {
    const numbers = (compactText, props) => {
        const labels = [...elementsOf(ThermometerScale.type({ minPvValue: 0, maxPvValue: 100, numTickIntervals: 5, displayScale: "Linear", length: 100, fontSize: 14, compactText, ...props }))];
        return labels.filter(({ props }) => props.justifyContent !== undefined && props.children !== "").map(({ props }) => props.children);
    };
    assert.deepEqual(numbers("40"), ["0", "100", "40"]);
    assert.deepEqual(numbers("40.1234"), ["0", "40.1234"]);
    assert.deepEqual(numbers("40.12", { length: 52 }), ["40.12"]);
    assert.deepEqual(numbers("40.12", { minPvValue: 3, maxPvValue: 97, length: 200 }), ["20", "80", "40.12"]);
});

test("the level of Tank and Thermometer follows the Linear or Log10 setting", () => {
    const log = { minPvValue: 1, maxPvValue: 1000, displayScale: "Log10" };
    const tank = open("Tank", 10, { text: log, style: { height: 300 } });
    close(tank.calcWaterLevel(), 100);
    assert.equal(tank.calcScaleParam().scale, "Log10");
    close(open("Thermometer", 10, { text: log }).calcMercuryLevel(), 100 / 3);
    close(open("Tank", 10, { style: { height: 300 } }).calcWaterLevel(), 30);
    for (const value of [0, NaN, "text", undefined]) {
        assert.equal(open("Tank", value, { text: { ...log, minPvValue: 1e-9 }, style: { height: 300 } }).calcWaterLevel(), 0);
    }
});

/** Tank, Thermometer and Meter with one PV and a scale from 0. */
async function openGauges(t, name, fields, maxPvValue) {
    const { ioc, settle, get } = await openLiveDisplay(t, { [name]: fields }, ["Tank", "Thermometer", "Meter"].map((type, index) => widgetTdl(type, type, {
        style: { left: 20, top: 30 + 300 * index, width: 200, height: 200 }, channelNames: [name],
        text: { minPvValue: 0, maxPvValue, usePvLimits: false, angleRange: 180, displayScale: "Linear" },
    })));
    /** What the three show in percent of the scale */
    const levels = async (change = () => {}) => {
        change();
        await settle();
        return [get("Tank").calcWaterLevel() / 2, get("Thermometer").calcMercuryLevel(), 100 - get("Meter").calcPointerAngle() / Math.PI * 100].map(Math.round);
    };
    return { ioc, levels, levelsFor: value => levels(() => ioc.set(name, { value })) };
}

test("a gauge shows the only element of a waveform like a number", async t => {
    for (const [name, fields] of [["ca://W", { value: [90], count: 12 }], ["pva://W", { type: "DOUBLE_ARRAY", value: [90] }]]) {
        const { levels, levelsFor } = await openGauges(t, name, fields, 100);
        assert.deepEqual(await levels(), [90, 90, 90], name);
        assert.deepEqual(await levelsFor([10]), [10, 10, 10], name);
        // no number: empty, and the pointer is upright
        for (const value of [[], [90, 80]]) assert.deepEqual(await levelsFor(value), [0, 0, 50], `${name} ${value}`);
    }
});

test("a gauge or a slider marks a value that is not a number like an invalid one, also if the PV has no alarm for it", async t => {
    const invalid = "dashed 1.5px rgba(255,0,255,1)", minor = "solid 1.5px red", away = "dotted 1.5px rgba(200,0,200,1)";
    const outlinesOf = async (name, pvs, text) => {
        const types = ["Tank", "Thermometer", "Meter", "ScaledSlider"];
        const { ioc, settle, find } = await openLiveDisplay(t, pvs, types.map((type, index) => widgetTdl(type, type, {
            style: { left: 20, top: 30 + 300 * index, width: 200, height: 200 }, channelNames: [name], text: { minPvValue: 0, maxPvValue: 100, usePvLimits: false, ...text },
        })));
        return async (change = () => {}) => {
            change(ioc);
            await settle();
            const outlines = new Set(types.map(type => find(type, "div", ({ style }) => Boolean(style.outline)).style.outline));
            assert.equal(outlines.size, 1, [...outlines].join());
            return [...outlines][0];
        };
    };
    for (const name of ["ca://A", "pva://A"]) {
        const outlines = await outlinesOf(name, { [name]: { value: 5 } });
        assert.equal(await outlines(), "none", name);
        assert.equal(await outlines(ioc => ioc.set(name, { value: NaN })), invalid, name);
        assert.equal(await outlines(ioc => ioc.set(name, { value: 0 })), "none", name);
        assert.equal(await outlines(ioc => ioc.set(name, { value: 5, severity: 1 })), minor, name);
        assert.equal(await outlines(ioc => ioc.disconnect(name)), away, name);
    }
    const quotient = await outlinesOf("[ca://A] / [ca://B]", { "ca://A": { value: 0 }, "ca://B": { value: 0 } });
    assert.equal(await quotient(), invalid);
    assert.equal(await quotient(ioc => ioc.set("ca://B", { value: 2 })), "none");
    // the author has switched off the outline for alarms
    const withoutBorder = await outlinesOf("ca://A", { "ca://A": { value: NaN, severity: 3 } }, { alarmBorder: false });
    assert.equal(await withoutBorder(), "none");
});

test("a gauge shows a 64-bit integer that does not fit into a number", async t => {
    const { ioc, levels, levelsFor } = await openGauges(t, "pva://N", { type: "INT64", value: 9007199254740991n }, 1e16);
    assert.deepEqual(await levels(), [90, 90, 90]);
    assert.deepEqual(await levelsFor(9007199254740992n), [90, 90, 90]);
    assert.deepEqual(await levelsFor(10000000000000000n), [100, 100, 100]);
    assert.deepEqual(await levels(() => ioc.disconnect("pva://N")), [0, 0, 50]);
    // digits in a text are no number
    assert.deepEqual(await (await openGauges(t, "pva://S", { type: "STRING", value: "90" }, 100)).levels(), [0, 0, 50]);
});

test("the pointer of a Meter points to the number of its value, also with reversed limits", () => {
    for (const [minPvValue, maxPvValue] of [[0, 100], [100, 0]]) {
        for (const value of [0, 25, 100, 170]) {
            const angle = open("Meter", value, { text: { minPvValue, maxPvValue, angleRange: 180 } }).calcPointerAngle() * 180 / Math.PI;
            close(angle, minPvValue === 0 ? Math.max(180 - value * 1.8, 0) : Math.min(value * 1.8, 180), `${value} on ${minPvValue}..${maxPvValue}`);
        }
        const [first] = calcDialTicks(minPvValue, maxPvValue, 5, 180), last = calcDialTicks(minPvValue, maxPvValue, 5, 180).at(-1);
        assert.deepEqual([first, last], [{ value: minPvValue, angle: 180 }, { value: maxPvValue, angle: 0 }]);
    }
    const noRange = open("Meter", 5, { text: { minPvValue: 5, maxPvValue: 5, angleRange: 180 } });
    close(noRange.calcPointerAngle() * 180 / Math.PI, 180);
});

test("a Meter with more than a full turn shows each value at one place", () => {
    const angleOf = (value, angleRange) => open("Meter", value, { text: { angleRange, minPvValue: 0, maxPvValue: 100 } }).calcPointerAngle() * 180 / Math.PI;
    for (const angleRange of [360, 400, 720]) {
        assert.deepEqual([25, 50, 75].map(value => Math.round(angleOf(value, angleRange))), [180, 90, 0], `${angleRange}`);
        const [ticks] = [...elementsOf(open("Meter", 0, { text: { angleRange } })._ElementMeter())].filter(({ type }) => type === MeterDialNumbers);
        assert.equal(ticks.props.angleRange, 360);
    }
});

test("a Meter has as many intervals as its setting says", () => {
    const values = (min, max, numIntervals) => calcDialTicks(min, max, numIntervals, 180).map(({ value }) => value);
    assert.deepEqual(values(0, 60, 4), [0, 20, 40, 60]);
    assert.deepEqual(values(0, 60, 6), [0, 10, 20, 30, 40, 50, 60]);
    assert.deepEqual(values(0, 100, 5), [0, 20, 40, 60, 80, 100]);
    assert.deepEqual(values(0, 100, 10), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
});

test("a Thermometer whose tube is wider than its bulb is still drawn", () => {
    for (const value of [0, 1, 50, 100]) {
        const thermometer = open("Thermometer", value, { text: { bulbDiameter: 50, tubeWidth: 60 } });
        // the end of the tube is the bulb
        assert.equal(thermometer.calcTubeLength(), 80 - 60 + 30);
        for (const element of [thermometer._ElementMercury(), thermometer._ElementMercuryContainer()]) {
            assert.doesNotMatch(element.props.children.props.d, /NaN/);
        }
    }
});

test("the column of a Thermometer that is not higher than its bulb moves with the value", () => {
    for (const [height, bulbDiameter, tubeWidth] of [[20, 30, 30], [20, 30, 15], [30, 30, 15], [40, 40, 20], [20, 20, 30]]) {
        const heights = [0, 20, 40, 60, 80, 100].map(value => {
            const { d } = open("Thermometer", value, { style: { height }, text: { bulbDiameter, tubeWidth, showLabels: false } })._ElementMercury().props.children.props;
            return Number(d.split(" ")[2]);
        });
        assert.ok(heights.every((top, index) => top > 0 && top < height && (index === 0 || top < heights[index - 1])), `${height}: ${heights}`);
    }
    // a higher one has the sizes of its settings
    assert.equal(open("Thermometer", 5, { style: { height: 31 }, text: { bulbDiameter: 30, tubeWidth: 15 } })._ElementMercuryContainer().props.width, "15");
});

test("the column of a Thermometer ends at the tick of its value", () => {
    const sizes = [{}, { bulbDiameter: 40, tubeWidth: 12 }, { bulbDiameter: 30, tubeWidth: 20 }];
    for (const size of sizes) {
        for (const [value, text] of [[0], [20], [40], [100], [-5], [170], [10, { minPvValue: 1, maxPvValue: 1000, displayScale: "Log10" }]]) {
            const thermometer = open("Thermometer", value, { text: { ...size, ...text }, style: { height: 300 } });
            // the path starts at the left end of the round top
            const [, y, radius] = thermometer._ElementMercury().props.children.props.d.match(/^M \S+ (\S+) [aA] (\S+)/).map(Number);
            const { minPvValue, maxPvValue, displayScale, length } = thermometer._ElementScale().props;
            const [tick] = calcTickPositions([value], minPvValue, maxPvValue, length, { scale: displayScale }, "vertical");
            close(y - radius, tick, `${value} with ${JSON.stringify(size)}`);
        }
    }
});

test("a Thermometer whose tube is as wide as its bulb shows small values, too", () => {
    for (const [bulbDiameter, tubeWidth, height] of [[60, 60, 200], [30, 60, 200], [40, 38, 200], [60, 60, 50]]) {
        for (const value of [0, 5, 10, 16, 50, 100]) {
            const thermometer = open("Thermometer", value, { text: { bulbDiameter, tubeWidth }, style: { height } });
            const { d } = thermometer._ElementMercury().props.children.props;
            // the highest point of the column, or of the bulb, which is always full
            const circles = [...d.matchAll(/M \S+ (\S+) [aA] (\S+)/g)].map(([, y, radius]) => y - radius);
            const [tick] = calcTickPositions([value], 0, 100, thermometer._ElementScale().props.length, { scale: "Linear" }, "vertical");
            close(Math.min(...circles), tick, `${value} with a bulb of ${bulbDiameter}, a tube of ${tubeWidth} and a height of ${height}:`);
        }
    }
});

test("a larger font shows fewer numbers on a scale and gets more space", () => {
    const scaleOf = (type, fontSize) => {
        const widget = open(type, 5, { style: { fontSize, height: 120, width: 120 }, text: { scalePosition: "left", showLabels: true } });
        const { props } = [...elementsOf(type === "Tank" ? widget._ElementAreaRaw({}) : widget._ElementScale({ position: "bottom" }))]
            .find(({ type, props }) => type === Scale && props.show);
        assert.equal(props.fontSize, fontSize);
        const side = Scale.type(props), labels = [...elementsOf(side.type(side.props))].find(({ props }) => props.tickLabels).props;
        return [labels.tickLabels.filter(({ text }) => text !== "").length, labels.space];
    };
    assert.deepEqual(scaleOf("Tank", 14), [5, 24]);
    // the scale of the slider is shorter, it has space for the block at both ends
    assert.deepEqual(scaleOf("ScaledSlider", 14), [4, 24]);
    for (const type of ["Tank", "ScaledSlider"]) {
        assert.deepEqual(scaleOf(type, 6), [6, 16], type);
        assert.deepEqual(scaleOf(type, 36), [2, 46], type);
        // "0" and "100" do not fit side by side any more
        assert.deepEqual(scaleOf(type, 60), [1, 70], type);
    }
    // a plot reserves a fixed space
    const side = Scale.type({ position: "left", show: true, min: 0, max: 100, numIntervals: 5, length: 120, scale: "Linear", fontSize: 40, labelSpace: fixedLabelSpace, showLabels: true });
    assert.equal([...elementsOf(side.type(side.props))].find(({ props }) => props.tickLabels).props.space, 24);
});

test("Meter and Thermometer use the settings Scale and Format for the shown value", () => {
    for (const type of ["Meter", "Thermometer"]) {
        const shown = (text, precision, value = 0.1 + 0.2) => open(type, value, { text, precision }).getFormattedChannelValue();
        assert.equal(shown({ scale: 3 }), "0.300");
        assert.equal(shown({ format: "exponential", scale: 1 }), "3.0e-1");
        assert.equal(shown({}, 1), "0.3");
        // nothing tells the number of digits
        assert.equal(shown({}), "0.30");
        assert.equal(shown({}, undefined, 7), "7");
    }
});

test("the rules for the color of the tank and the tube work", () => {
    for (const [type, propertyName] of [["Tank", "Tank Color"], ["Thermometer", "Tube Color"]]) {
        const rules = [{ id: "1", boolExpression: "[a] > 5", propertyName, propertyValue: "rgba(255,0,0,1)" }];
        const color = value => {
            const widget = open(type, value, { rules });
            widget.updateAllStyleAndText();
            return widget._getElementAreaRawContainerStyle();
        };
        assert.equal(color(9), "rgba(255,0,0,1)");
        assert.equal(color(1), "rgba(210,210,210,1)");
    }
});

test("the rule 'Use Log Scale' switches Tank and Thermometer and is not offered for a Meter", () => {
    const limits = { minPvValue: 1, maxPvValue: 1000 };
    const rule = propertyValue => [{ id: "1", boolExpression: "[a] > 5", propertyName: "Use Log Scale", propertyValue }];
    const level = (type, value, propertyValue, displayScale) => {
        const widget = open(type, value, { text: { ...limits, displayScale }, style: { height: 100 }, rules: rule(propertyValue) });
        widget.updateAllStyleAndText();
        return type === "Tank" ? widget.calcWaterLevel() : widget.calcMercuryLevel();
    };
    for (const type of ["Tank", "Thermometer"]) {
        close(level(type, 10, "true", "Linear"), 100 / 3, type);
        close(level(type, 10, "false", "Log10"), 100 * 9 / 999, type);
        // the condition is false
        close(level(type, 4, "true", "Linear"), 100 * 3 / 999, type);
        const [component] = open(type, 10, { text: { displayScale: "Log10" }, rules: rule("true") }).getRules().getRules().map(rule => rule.getRuleComponent());
        assert.equal(component.getWidgetValue(), true, "a new rule starts with the setting of the widget");
    }
    const offered = rules => open("Meter", 10, { rules }).getRules().getRules()[0].getRuleComponentTypes();
    assert.ok(!offered([{ id: "1", boolExpression: "", propertyName: "X", propertyValue: "1" }]).includes("Use Log Scale"));
    assert.ok(offered(rule("true")).includes("Use Log Scale"), "a saved rule keeps its type");
});
