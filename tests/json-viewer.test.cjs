const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./support/renderer.cjs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { openPage } = require("./support/browser-page.cjs");
const { ElementJsonViewer } = require("../dist/rendererProcess/helperWidgets/SharedElements/JsonViewer");

const lines = json => renderToStaticMarkup(React.createElement(ElementJsonViewer, { json, topLevel: true }))
    .replace(/<img[^>]*>/g, "").split(/<[^>]*>/).map(line => line.trim()).filter(line => line !== "");

test("the viewer shows every kind of PVA value", () => {
    assert.deepEqual(lines({
        value: 1.5, name: "", active: false, lowAlarmLimit: NaN, highAlarmLimit: Infinity, missing: null, lost: undefined,
        alarm: { severity: 0, status: null },
    }), [
        "value : 1.5", "name :", "active : false", "lowAlarmLimit : NaN", "highAlarmLimit : Infinity", "missing : null", "lost : null",
        "alarm", "severity : 0", "status : null",
    ]);
});

test("the viewer shows the first 10 elements of an array", () => {
    assert.deepEqual(lines({ value: [1, null, undefined, NaN, true, "a", [2, null], { x: 3 }] }),
        ["value : [", "1", "null", "null", "NaN", "true", "a", "2", "null", "x : 3", "]"]);
    assert.deepEqual(lines({ value: Array.from({ length: 12 }, (_, i) => i) }),
        ["value : [", ...Array.from({ length: 10 }, (_, i) => `${i}`), "2 more elements ...", "]"]);
});

test("only the left mouse button folds a structure", t => {
    const page = openPage(t, React.createElement(ElementJsonViewer, { json: { alarm: { severity: 0 } }, topLevel: true }));
    const isUnfolded = () => page.text().includes("severity");
    for (const button of [1, 2]) {
        page.click("alarm", { button });
        assert.ok(isUnfolded(), `button ${button}`);
    }
    page.click("alarm");
    assert.ok(!isUnfolded());
});
