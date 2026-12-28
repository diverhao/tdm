const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
    arrayBufferToBase64, deepMerge, insertToMapAfterKey, isValidRgbaColor, parseCSSAngle, replaceCSSAngle, rgbaArrayToRgbaStr, rgbaStrToRgbaArray,
} = require("../dist/common/GlobalMethods");
const { calcTimeMs, EpicsDate } = require("../dist/common/EpicsDate");
const { generateArchiveCategory_SNS, generateDefaultProfile } = require("../dist/common/ProfileCategoryGenerators");

const black = [0, 0, 0, 100];

test("a color survives the way from text to numbers and back for every alpha", () => {
    for (let percent = 0; percent <= 100; percent++) {
        const text = `rgba(10,100,200,${percent / 100})`;
        assert.equal(rgbaArrayToRgbaStr(rgbaStrToRgbaArray(text)), text);
        assert.ok(isValidRgbaColor(text));
    }
    assert.deepEqual(rgbaStrToRgbaArray("rgba(1, 2.5, 3, .5)"), [1, 2.5, 3, 50]);
    assert.deepEqual(rgbaStrToRgbaArray("rgba(1, 2, 3, 1.0)"), [1, 2, 3, 100]);
});

test("a wrong color is black", () => {
    for (const text of ["", "red", "rgb(1,2,3)", "rgba(256,0,0,1)", "rgba(-1,0,0,1)", "rgba(1,2,3,4,5)", 'rgba(1,2,"3",1)']) {
        assert.deepEqual(rgbaStrToRgbaArray(text), black, text);
    }
    for (const array of [[1, 2, 3], [1, 2, 3, 101], [1, 2, 256, 1], [NaN, 1, 2, 3], []]) assert.equal(rgbaArrayToRgbaStr(array), "rgba(0,0,0,1)");
});

test("item colors may be written with any CSS number as alpha", () => {
    for (const alpha of ["0", "1", "1.0", "0.50", ".5", "50"]) assert.ok(isValidRgbaColor(`rgba( 0, 200 ,0, ${alpha} )`), alpha);
    for (const color of ["rgba(0,0,256,1)", "rgba(0,0,0)", "rgba(0,0,0,)", "rgba(0,0,0,1.)", "rgba(0,0,0,-1)", "rgb(0,0,0)", "red", undefined]) {
        assert.ok(!isValidRgbaColor(color), color);
    }
});

test("the color picker and a running widget read the same color", () => {
    for (const [text, expected] of [["rgba(10.5,20,30,1)", [10.5, 20, 30, 100]], ["rgba(255,0,0,100)", [255, 0, 0, 100]], ["rgba(010, 020,000,.25)", [10, 20, 0, 25]]]) {
        assert.ok(isValidRgbaColor(text), text);
        assert.deepEqual(rgbaStrToRgbaArray(text), expected, text);
    }
});

test("rotation angles are rounded, not cut", () => {
    assert.equal(parseCSSAngle("rotate(-37.8deg)"), -38);
    assert.equal(parseCSSAngle("rotate( +12.9 deg )"), 13);
    assert.equal(parseCSSAngle("rotate(90deg)"), 90);
    assert.equal(parseCSSAngle("none"), 0);
    assert.equal(replaceCSSAngle(12.6, "translate(1) rotate(-38.6deg) scale(2)"), "translate(1) rotate(13deg) scale(2)");
    assert.equal(replaceCSSAngle(-5, "rotate(0 deg)"), "rotate(-5deg)");
    assert.equal(replaceCSSAngle(5, "none"), "rotate(5deg)");
});

test("the base64 text of large data is the same as from a Buffer", () => {
    for (const length of [0, 1, 2, 3, 32768, 100_001]) {
        const bytes = Uint8Array.from({ length }, (_, i) => (i * 7) % 256);
        assert.equal(arrayBufferToBase64(bytes.buffer), Buffer.from(bytes).toString("base64"));
    }
});

test("deepMerge merges a list at the top by index and replaces nested lists", () => {
    assert.deepEqual(deepMerge([1, 2, 3], [9]), [9, 2, 3]);
    const target = { a: { x: 1, list: [1, 2] }, b: 1 }, source = { a: { list: [3] }, c: 2 };
    const result = deepMerge(target, source);
    assert.deepEqual(result, { a: { x: 1, list: [3] }, b: 1, c: 2 });
    assert.notEqual(result.a.list, source.a.list);
    assert.equal(deepMerge(target, source, false).a.list, source.a.list);
    assert.deepEqual(target, { a: { x: 1, list: [1, 2] }, b: 1 });
    assert.throws(() => deepMerge([1], { a: 1 }), TypeError);
});

test("map entries are inserted after a key", () => {
    const map = new Map([["a", 1], ["b", 2]]);
    assert.deepEqual([...insertToMapAfterKey(map, "a", [["c", 3], ["d", 4]])], [["a", 1], ["c", 3], ["d", 4], ["b", 2]]);
    assert.deepEqual([...insertToMapAfterKey(map, "none", [["c", 3]])], [...map]);
});

test("Unix and EPICS time are converted in both directions", () => {
    const unixTimeMs = Date.UTC(2025, 3, 3, 4, 44, 53, 704);
    const date = EpicsDate.fromUnixTimeMs(unixTimeMs);
    assert.equal(EpicsDate.fromEpicsTimeMs(date.getEpicsTimeMs()).getUnixTimeMs(), unixTimeMs);
    const local = new Date(2025, 3, 3, 0, 44, 53, 7);
    assert.equal(EpicsDate.fromUnixTimeMs(local.getTime()).toString(), "2025-04-03 00:44:53.007");
    assert.equal(EpicsDate.fromUnixTimeMs(local.getTime()).toStringAsFileName(), "2025-04-03_00-44-53_007");
});

test("the last nanoseconds of a millisecond belong to it", () => {
    const seconds = Date.UTC(2024, 11, 31, 23, 59, 59) / 1000;
    for (const [nanoseconds, ms] of [[0, 0], [1, 0], [123999999, 123], [124000000, 124], [999000000, 999], [999999000, 999], [999999999, 999]]) {
        assert.equal(EpicsDate.fromUnixTimeMs(calcTimeMs(seconds, nanoseconds)).getUnixTimeMs(), seconds * 1000 + ms);
        assert.equal(EpicsDate.fromEpicsTimeMs(calcTimeMs(seconds - 631152000, nanoseconds)).getUnixTimeMs(), seconds * 1000 + ms);
    }
    assert.ok(calcTimeMs(seconds, 5000) > calcTimeMs(seconds, 4000), "samples of one millisecond keep their order");
});

test("a generated profile has the names and texts that TDM reads", () => {
    assert.deepEqual(Object.keys(generateArchiveCategory_SNS()), ["Archive"]);
    const texts = JSON.stringify(generateDefaultProfile());
    assert.ok(texts.includes("DO NOT SET") && !texts.includes("DO NO TUSE"));
});
