const assert = require("node:assert/strict");
const { test } = require("node:test");
const { StpConverter } = require("../dist/mainProcess/file/StpConverter");

function convert(lines) {
    const tdl = {};
    StpConverter.parseStp(StpConverter.convertStpToJSON(lines), tdl);
    return Object.values(tdl)[1];
}

test("StripTool colors are red, green, blue", () => {
    const viewer = convert([
        "Strip.Color.Background           0     65535     0",
        "Strip.Color.Foreground           0     0         65535",
        "Strip.Color.Color1               65535 0         0",
        "Strip.Color.Color2               0     65535     0",
        "Strip.Curve.0.Name               a",
        "Strip.Curve.1.Name               b",
    ]);
    assert.deepEqual([viewer.style.backgroundColor, viewer.style.color], ["rgba(0, 255, 0, 100)", "rgba(0, 0, 255, 100)"]);
    assert.deepEqual(viewer.yAxes.map(axis => axis.lineColor), ["rgba(255, 0, 0, 100)", "rgba(0, 255, 0, 100)"]);
    assert.deepEqual(viewer.channelNames, ["a", "b"]);
});

test("each StripTool trace is labeled with its PV, the plot uses the label to connect", () => {
    const viewer = convert(["Strip.Time.NumSamples 7200", "Strip.Curve.0.Name a", "Strip.Curve.2.Name c"]);
    assert.deepEqual(viewer.yAxes.map(axis => axis.label), ["a", "", "c"]);
    assert.deepEqual(viewer.yAxes.map(axis => axis.bufferSize), [7200, 7200, 7200]);
});

test("a StripTool file does not need to have a color for each curve", () => {
    const viewer = convert(["Strip.Curve.0.Name a", "Strip.Curve.0.Min -1.5", "Strip.Curve.2.Name c", "Strip.Color.Color3 bad"]);
    assert.deepEqual(viewer.channelNames, ["a", "", "c"]);
    assert.equal(viewer.yAxes[0].valMin, -1.5);
    assert.ok(viewer.yAxes.every(axis => /^rgba\(\d/.test(axis.lineColor)));
});
