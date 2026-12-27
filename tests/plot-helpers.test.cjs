const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Worker } = require("node:worker_threads");
const { once } = require("node:events");
const path = require.resolve("../dist/rendererProcess/global/PlotHelpers");
const {
    calcLog10Limits, calcTickLabels, calcTicks, calcTickPositions, changeAxisLimits, mapPointToXy, mapXYsToPointsWebGl, mapXYsToSegmentsWebGl, minMax, minMaxOnScale,
} = require(path);

const log = { scale: "Log10" }, linear = { scale: "Linear" };

test("ticks are round numbers inside the range", () => {
    assert.deepEqual(calcTicks(0, 10, 11), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(calcTicks(0, 1, 6), [0, 0.2, 0.4, 0.6, 0.8, 1]);
    assert.deepEqual(calcTicks(4.5, 5.5, 6), [4.6, 4.8, 5, 5.2, 5.4]);
    assert.deepEqual(calcTicks(-22, 2, 6), [-20, -15, -10, -5, 0]);
    assert.deepEqual(calcTicks(1, 1000, 11, log), [1, 10, 100, 1000]);
    assert.deepEqual(calcTicks(5, 5), [5]);
    // one number alone does not tell where the others are
    assert.deepEqual(calcTicks(-5, 150, 2), [-5, 150]);
});

test("a mistyped number of intervals does not block the page", () => {
    for (const count of [1e7, 1e12, Infinity]) assert.ok(calcTicks(0, 100, count).length <= 1300, `${count}`);
});

test("reversed limits have the same ticks, from the larger to the smaller one", () => {
    assert.deepEqual(calcTicks(10, 0, 6), [10, 8, 6, 4, 2, 0]);
    assert.deepEqual(calcTicks(2, -22, 6), [0, -5, -10, -15, -20]);
    assert.deepEqual(calcTicks(1000, 1, 6, log), [1000, 100, 10, 1]);
    assert.deepEqual(calcTicks(5, 0, 6, log), [1, 0.1, 0.01]);
    assert.deepEqual(calcTickPositions(calcTicks(10, 0, 3), 10, 0, 200, linear, "horizontal"), [0, 100, 200]);
});

test("a very small or very large range has a few ticks inside the limits", async () => {
    // an endless loop must fail this test and not stop the test run
    const ranges = [
        [0, 1e-10], [0, 1e-13], [0, 1e-101], [0, 1e-310], [0.3, 0.1 + 0.2], [100, 100.00000000000003],
        [1e14, 1e14 + 0.1], [1e14 + 0.1, 1e14], [-1e14 - 0.1, -1e14], [1e16, 1.0000000000000002e16], [1e17, 1e17 + 48], [0, 1e300], [-1e308, 1.7e308], [NaN, 1], [0, Infinity],
    ];
    const logRanges = [[0, 1e-322], [1e-322, 0], [0, Number.MIN_VALUE], [1e308, Number.MAX_VALUE], [Number.MAX_VALUE, 1e308]];
    const worker = new Worker(`
        const { parentPort, workerData } = require("node:worker_threads");
        const { calcTicks } = require(workerData.path);
        parentPort.postMessage([
            workerData.ranges.map(([min, max]) => calcTicks(min, max, 11)),
            workerData.logRanges.flatMap(([min, max]) => [true, false].map(fillDecade => calcTicks(min, max, 11, { scale: "Log10", fillDecade }))),
        ]);
    `, { eval: true, workerData: { path, ranges, logRanges } });
    const timer = setTimeout(() => worker.terminate(), 5000);
    const [results] = await Promise.race([once(worker, "message"), once(worker, "exit")]);
    clearTimeout(timer);
    await worker.terminate();
    assert.ok(Array.isArray(results), "calcTicks() did not return");
    const [linearTicks, logTicks] = results;
    logTicks.forEach((ticks, index) => {
        assert.ok(ticks.length >= 1 && ticks.length <= 14 && ticks.every(tick => tick > 0 && tick < Infinity), `${logRanges[index >> 1]}: ${ticks}`);
    });
    linearTicks.forEach((ticks, index) => {
        const min = Math.min(...ranges[index]), max = Math.max(...ranges[index]);
        assert.ok(ticks.length >= 2 && ticks.length <= 14, `${min} to ${max}: ${ticks.length} ticks`);
        const tolerance = Math.min(1e-12 * Math.max(Math.abs(min), Math.abs(max)), 0.2 * (max - min));
        if (max - min < Infinity) assert.ok(ticks.every(tick => tick >= min - tolerance && tick <= max + tolerance), `${min} to ${max}: ${ticks}`);
        assert.equal(new Set(ticks).size, ticks.length, `${ticks}`);
    });
    assert.deepEqual(calcTicks(5e-12, 3e-8, 11, log), [1e-11, 1e-10, 1e-9, 1e-8]);
    assert.deepEqual(calcTicks(1, Infinity, 11, log), [1, Infinity]);
    // a limit without a logarithm, see calcLog10Limits()
    assert.deepEqual(calcTicks(0, 1000, 11, log), [1, 10, 100, 1000]);
});

test("tick positions count from the left and from the top", () => {
    assert.deepEqual(calcTickPositions([0, 5, 10], 0, 10, 200, linear, "vertical"), [200, 100, 0]);
    assert.deepEqual(calcTickPositions([0, 5, 10], 0, 10, 200, linear, "horizontal"), [0, 100, 200]);
    assert.deepEqual(calcTickPositions([1, 10, 100], 1, 100, 200, log, "horizontal"), [0, 100, 200]);
});

/** The labels of a scale with ticks at these values, which is `length` pixels long */
const labels = (values, length, fontSize = 14, min = values[0], max = values.at(-1), scale = "Linear", overhang) => calcTickLabels(values, min, max, scale, length, fontSize, overhang);
const texts = (...args) => labels(...args).map(({ text }) => text);

test("tick labels that would touch another one are left out", () => {
    assert.deepEqual(texts([0, 0.2, 0.4, 0.6, 0.8, 1], 100), ["0", "", "0.4", "", "", "1"]);
    assert.deepEqual(texts([0, 5, 10], 300), ["0", "5", "10"]);
    assert.deepEqual(texts([0, 1e-9], 300), ["0", "1e-9"]);
    // with a larger font "80" would be drawn over "100"
    const tens = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    assert.deepEqual(texts(tens, 240), ["0", "10", "20", "30", "40", "50", "60", "70", "80", "", "100"]);
    assert.deepEqual(texts(tens, 220), ["0", "", "20", "", "40", "", "60", "", "80", "", "100"]);
    assert.deepEqual(texts(tens, 240, 24), ["0", "", "20", "", "40", "", "60", "", "", "", "100"]);
    // "0100" would be another number
    assert.deepEqual(texts([0, 50, 100], 40), ["0", "", "100"]);
    assert.deepEqual(texts([0, 50, 100], 32), ["", "", "100"]);
    // the ticks may begin and end inside of the scale, then they are closer to each other
    assert.deepEqual(texts([20, 40, 60, 80], 100, 14, 3, 97), ["20", "", "60", "80"]);
    assert.deepEqual(texts([10, 20, 50], 100, 14, 9, 1000, "Log10"), ["10", "", "50"]);
    assert.deepEqual(labels([5], 100), [{ text: "5", position: 0, align: "flex-start" }]);
});

test("a tick label has its center at its tick, except where it would leave the scale", () => {
    const places = (...args) => labels(...args).map(({ position, align }) => [position, align]);
    assert.deepEqual(places([0, 50, 100], 300), [[0, "flex-start"], [150, "center"], [300, "flex-end"]]);
    assert.deepEqual(places([10, 50, 99], 300, 14, 0, 100), [[30, "center"], [150, "center"], [300, "flex-end"]]);
    assert.deepEqual(places([100, 50, 0], 300), [[0, "flex-start"], [150, "center"], [300, "flex-end"]]);
    // with space beside the scale, and with a number that needs more
    const beside = [14, 0, 10000, "Linear", 12];
    assert.deepEqual(places([0, 9999], 300, ...beside), [[0, "center"], [312, "flex-end"]]);
    assert.deepEqual(places([0, 5000, 9e3], 300, ...beside), [[0, "center"], [150, "center"], [270, "center"]]);
    // then there is also space for more of them
    const twenties = [0, 20, 40, 60, 80, 100];
    assert.deepEqual(texts(twenties, 126), ["0", "20", "40", "60", "", "100"]);
    assert.deepEqual(texts(twenties, 126, 14, 0, 100, "Linear", 12), ["0", "20", "40", "60", "80", "100"]);
});

test("a value that is not a number leaves a gap in the line", () => {
    const x = [0, 1, 2, 3, 4], y = [0, 1, NaN, 1, 0];
    assert.deepEqual([...mapXYsToSegmentsWebGl(x, y, 0, 4, 0, 1)], [-1, -1, 0, -0.5, 1, 0, 0.5, 1, 0, 1, -1, 0]);
    assert.deepEqual([...mapXYsToSegmentsWebGl(x, y, 0, 4, 0, 1, 3)], [0.5, 1, 0, 1, -1, 0]);
    assert.deepEqual([...mapXYsToSegmentsWebGl(x, y, 0, 4, 0, 1, 0, 2)], [-1, -1, 0, -0.5, 1, 0]);
    assert.deepEqual([...mapXYsToPointsWebGl(x, [0, NaN, Infinity, 1, 0], 0, 4, 0, 1)], [-1, -1, 0, 0.5, 1, 0, 1, -1, 0]);
    // an empty range has no positions, the points must not land in the middle of the plot
    assert.equal(mapXYsToSegmentsWebGl(x, [5, 5, 5, 5, 5], 0, 4, 5, 5).length, 0);
    assert.equal(mapXYsToSegmentsWebGl([], [], 0, 4, 0, 1).length, 0);
});

test("the range of the data skips what is not a finite number", () => {
    assert.deepEqual(minMax([-105, NaN, -100, Infinity]), [-105, -100]);
    assert.equal(minMax([]), undefined);
    assert.equal(minMax([NaN, -Infinity]), undefined);
    assert.deepEqual(minMax(new Float64Array(1e6).fill(3)), [3, 3]);
    assert.deepEqual(minMaxOnScale([-1, 0, 1e-9, NaN, 5, Infinity], "Linear"), [-1, 5]);
    assert.deepEqual(minMaxOnScale([-1, 0, 1e-9, NaN, 5, Infinity], "Log10"), [1e-9, 5]);
    assert.equal(minMaxOnScale([-1, 0], "Log10"), undefined);
});

test("a Log10 axis of a plot has readable ticks for each range", () => {
    const ticks = (min, max) => calcTicks(min, max, 6, { scale: "Log10", fillDecade: true });
    assert.deepEqual(ticks(1, 1000), [1, 10, 100, 1000]);
    assert.deepEqual(ticks(1.5, 60), [2, 5, 10, 20, 50]);
    assert.deepEqual(ticks(2e-7, 6e-7), [2e-7, 5e-7]);
    assert.deepEqual(ticks(2.1, 2.9), [2.2, 2.4, 2.6, 2.8]);
    // zoomed out far, the labels do not change when the axis is moved
    assert.equal(ticks(1e-6, 1e6).length, 13);
    assert.deepEqual(ticks(1e-7, 1e10), [1e-6, 1e-4, 1e-2, 1, 100, 1e4, 1e6, 1e8, 1e10]);
    assert.deepEqual(ticks(1e-8, 1e9), [1e-8, 1e-6, 1e-4, 1e-2, 1, 100, 1e4, 1e6, 1e8]);
    assert.ok(ticks(1e-300, 1e300).length <= 13);
    for (const numTicks of [0, 1, 2]) assert.deepEqual(calcTicks(0.5, 2e9, numTicks, { scale: "Log10", fillDecade: true }).slice(0, 1), [1]);
    // only the plots ask for it
    assert.deepEqual(calcTicks(1.5, 60, 6, log), [10]);
    assert.equal(calcTicks(1e-10, 1e10, 6, log).length, 21);
});

test("a Log10 axis has limits above 0", () => {
    const cases = [[[1e-9, 1e-5], [1e-9, 1e-5]], [[0, 100], [1, 100]], [[-10, 10], [1, 10]], [[0, 5], [0.005, 5]], [[0, 0.5], [5e-4, 0.5]],
        [[100, 0], [100, 1]], [[-5, -1], [1, 10]], [[0, 0], [1, 10]]];
    for (const [limits, expected] of cases) assert.deepEqual(calcLog10Limits(...limits), expected, `${limits}`);
});

test("zooming and moving an axis works with the logarithm on a Log10 scale", () => {
    const wider = (min, max) => [min - 1, max + 1];
    assert.deepEqual(changeAxisLimits(-5, 5, "Linear", wider), [-6, 6]);
    assert.deepEqual(changeAxisLimits(1, 100, "Log10", wider), [0.1, 1000]);
    assert.deepEqual(changeAxisLimits(0, 100, "Log10", wider), [0.1, 1000]);
    // there are no such numbers
    assert.deepEqual(changeAxisLimits(1e-3, 1e300, "Log10", wider), [1e-3, 1e300]);
    assert.deepEqual(changeAxisLimits(1, 10, "Log10", () => [NaN, 1]), [1, 10]);
});

test("a Log10 scale draws the logarithm and leaves a gap where there is none", () => {
    const x = [0, 1, 2, 3, 4], y = [1, 10, 0, 10, 100];
    assert.deepEqual([...mapXYsToSegmentsWebGl(x, y, 0, 4, 1, 100, undefined, undefined, "Log10")], [-1, -1, 0, -0.5, 0, 0, 0.5, 0, 0, 1, 1, 0]);
    assert.deepEqual([...mapXYsToPointsWebGl(x, [1, -10, 0, NaN, 10], 0, 4, 1, 100, "Log10")], [-1, -1, 0, 1, 0, 0]);
    assert.deepEqual(mapPointToXy(50, 100, 0, 4, 1, 100, 100, 200, "Log10"), [2, 10]);
    assert.deepEqual(mapPointToXy(50, 100, 0, 4, 1, 100, 100, 200), [2, 50.5]);
});
