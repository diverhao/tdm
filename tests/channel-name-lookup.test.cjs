const assert = require("node:assert/strict");
const { test } = require("node:test");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { openDisplay, widgetTdl } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");
const { ChannelNameLookup } = require("../dist/rendererProcess/helperWidgets/ChannelNameHint/ChannelNameLookup");
const { copyText } = require("../dist/rendererProcess/global/copyText");

/** A lookup whose requests are answered by the test, in any order. */
function createLookup(t) {
    openDisplay([]).root.getDisplayWindowClient().generateChannelLookupQuery = text => "http://lookup/" + text;
    const requests = {};
    t.mock.method(globalThis, "fetch", (query, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        requests[query.split("/").at(-1)] = {
            signal, answer: (names, status = 200) => resolve({ ok: status === 200, status, json: async () => Object.fromEntries(names.map(name => [name, {}])) }), reject,
        };
    }));
    const lookup = new ChannelNameLookup();
    const shown = [];
    return { lookup, requests, shown, type: text => lookup.search(text, names => shown.push(names)) };
}

test("only the answer for the latest text is shown", async t => {
    const { requests, shown, type } = createLookup(t);
    const first = type("ps");
    const second = type("psu1");
    assert.equal(requests.ps.signal.aborted, true);
    requests.psu1.answer(["psu1:volt", "psu1:current"]);
    requests.ps.answer(["psx"]);
    await Promise.all([first, second]);
    assert.deepEqual(shown, [["psu1:volt", "psu1:current"]]);
});

test("a short text, no match and a failed request give an empty list", async t => {
    const { requests, shown, type } = createLookup(t);
    await type("p");
    const noMatch = type("zz");
    requests.zz.answer([]);
    await noMatch;
    const failed = type("ab");
    requests.ab.reject(new Error("server is off"));
    await failed;
    const refused = type("cd");
    requests.cd.answer(["message", "error"], 503);
    await refused;
    assert.deepEqual(shown, [[], [], [], []]);
});

test("an answer after the input was left is ignored", async t => {
    const { lookup, requests, shown, type } = createLookup(t);
    const search = type("ab");
    lookup.cancel();
    requests.ab.answer(["abc"]);
    await search;
    assert.deepEqual(shown, []);
});

test("a browser without a clipboard does not break the copy buttons", async t => {
    const clipboard = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    t.after(() => Object.defineProperty(globalThis, "navigator", clipboard));
    const setClipboard = clipboard => Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard } });
    setClipboard(undefined);
    assert.equal(await copyText("a"), false);
    setClipboard({ writeText: async () => { throw new Error("not allowed"); } });
    assert.equal(await copyText("a"), false);
    let text;
    setClipboard({ writeText: async newText => { text = newText; } });
    assert.equal(await copyText("a"), true);
    assert.equal(text, "a");
});

test("a click on a suggested name shows this PV in every tool", async t => {
    const { page, load, receive, widgets, get } = openWindow(t);
    receive("selected-profile-contents", { contents: { "EPICS Custom Environment": { "Channel Lookup Server Address": { value: "http://lookup" } } } });
    const queries = [];
    t.mock.method(globalThis, "fetch", async query => {
        queries.push(query);
        return { ok: true, json: async () => ({ "psu1:volt": {}, "psu1:current": {} }) };
    });
    for (const [type, label] of [["Probe", "Probe for"], ["PvMonitor", "PV Monitor for"], ["ChannelGraph", "Channel Graph for"], ["PvTable", undefined]]) {
        load([widgetTdl(type, `${type}_1`, { channelNames: ["old"] })]);
        const graph = type === "ChannelGraph" ? t.mock.method(get("ChannelGraph_1"), "expandNode", async () => {}) : undefined;
        if (type === "PvTable") page.doubleClick("old");
        const box = label === undefined ? page.all("input").find(({ value }) => value === "old") : page.inputOf(label);
        page.type(box, "psu1");
        await page.settle();
        assert.ok(page.has("psu1:volt"), type);
        page.click("psu1:current");
        assert.equal(page.has("psu1:volt"), false, `${type}: the list is closed`);
        const isShown = graph ? graph.mock.calls.at(-1).arguments[0] === "psu1:current" : widgets().getChannelsManager().getChannels().has("ca://psu1:current");
        assert.ok(isShown, type);
    }
    assert.deepEqual(new Set(queries), new Set(["http://lookup/search?keyword1=psu1"]));
});

test("while the next answer is awaited, only the names that fit the new text can be selected", async t => {
    const { page, load, receive } = openWindow(t);
    receive("selected-profile-contents", { contents: { "EPICS Custom Environment": { "Channel Lookup Server Address": { value: "http://lookup" } } } });
    const answers = [];
    t.mock.method(globalThis, "fetch", () => new Promise(resolve => answers.push(names => resolve({ ok: true, json: async () => Object.fromEntries(names.map(name => [name, {}])) }))));
    load([widgetTdl("Probe", "Probe_1", { channelNames: ["old"] })]);
    const box = page.inputOf("Probe for");
    const shown = () => ["PSU:CURRENT", "PSU:VOLT", "VAC:PRESS"].filter(name => page.has(name));
    const answer = async names => { answers.at(-1)(names); await page.settle(); };
    page.type(box, "psu");
    await answer(["PSU:CURRENT", "PSU:VOLT"]);
    assert.deepEqual(shown(), ["PSU:CURRENT", "PSU:VOLT"]);
    page.type(box, "psu:c");
    assert.deepEqual(shown(), ["PSU:CURRENT"]);
    page.type(box, "vac");
    assert.deepEqual(shown(), []);
    await answer(["VAC:PRESS"]);
    assert.deepEqual(shown(), ["VAC:PRESS"]);
});
