// The gallery in which the user chooses the picture of a widget
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");

/** The gallery of a widget. The test sends its pages. */
function openGallery(t) {
    const window = openWindow(t);
    const { page, client, load, receive, take } = window;
    load([widgetTdl("Symbol", "Symbol_1"), widgetTdl("Symbol", "Symbol_2")], { mode: "editing" });
    const chosen = [];
    const open = (widgetKey, current = "data:now") => page.act(() => client.getSymbolGallery().createElement((name, contents) => chosen.push([widgetKey, name, contents]), widgetKey, current));
    const reply = (page, names, widgetKey = "Symbol_1") => receive("get-symbol-gallery-reply", {
        displayWindowId: "1-1", widgetKey, page, pageNames: ["pumps", "valves"], pageImages: Object.fromEntries(names.map(name => [name, `data:${page}-${name}`])),
    });
    return {
        ...window, open, reply, chosen,
        isOpen: () => page.has("Symbol Gallery"),
        /** Click on the picture above this name */
        pick: name => page.click(page.all("img", page.find(name).parentNode)[0]),
        requests: () => take("get-symbol-gallery").map(({ page, widgetKey }) => [page, widgetKey]),
    };
}

test("a picture is chosen on one of the pages of the gallery", t => {
    const { page, open, reply, requests, pick, chosen, isOpen } = openGallery(t);
    open("Symbol_1");
    assert.deepEqual(requests(), [[0, "Symbol_1"]]);
    reply(0, ["a.svg", "b.svg"]);
    page.click("Select");
    assert.deepEqual([chosen, isOpen()], [[], true], "nothing is selected");
    page.click("pumps");
    assert.deepEqual(requests(), [], "this page is shown already");
    page.click("valves");
    assert.deepEqual(requests(), [[1, "Symbol_1"]]);
    reply(1, ["c.svg", "d.svg"]);
    assert.equal(page.has("a.svg"), false);
    pick("c.svg");
    pick("c.svg");
    page.click("Select");
    assert.deepEqual(chosen, [], "a second click ends the selection");
    pick("c.svg");
    pick("d.svg");
    page.click("Select");
    assert.deepEqual([chosen, isOpen()], [[["Symbol_1", "d.svg", "data:1-d.svg"]], false]);
});

test("Close and the Escape key leave the picture as it is, and a page that comes later is not shown", t => {
    const { page, open, reply, pick, chosen, isOpen } = openGallery(t);
    for (const leave of [() => page.click("Close"), () => page.press("Escape")]) {
        open("Symbol_1");
        reply(0, ["a.svg"]);
        pick("a.svg");
        leave();
        assert.equal(isOpen(), false);
        reply(0, ["a.svg"]);
        assert.equal(isOpen(), false);
    }
    assert.deepEqual(chosen, []);
    // the gallery of another widget starts without the selection and without the pictures of the last one
    open("Symbol_2");
    reply(1, ["late.svg"]);
    assert.equal(page.has("late.svg"), false);
    reply(0, ["a.svg"], "Symbol_2");
    page.click("Select");
    assert.deepEqual(chosen, []);
});

test("a picture that is selected while the next page is on its way is not taken from that page", t => {
    const { page, open, reply, pick, chosen } = openGallery(t);
    open("Symbol_1");
    reply(0, ["a.svg"]);
    page.click("valves");
    pick("a.svg");
    reply(1, ["a.svg", "b.svg"]);
    page.click("Select");
    assert.deepEqual(chosen, []);
});

test("the gallery reads the folders again when it opens, and closes when another display comes into the window", t => {
    const { open, reply, load, take, isOpen, client } = openGallery(t);
    open("Symbol_1");
    assert.deepEqual(take("get-symbol-gallery").map(({ update }) => update), [true]);
    reply(0, ["a.svg"]);
    assert.equal(isOpen(), true);
    load([widgetTdl("Symbol", "Symbol_1")], { mode: "editing" });
    assert.deepEqual([isOpen(), client.getSymbolGallery().getCurrentImage()], [false, ""]);
});

test("a picture that the browser cannot show is not taken", t => {
    const { page, open, reply, pick, chosen, isOpen } = openGallery(t);
    open("Symbol_1");
    reply(0, ["a.svg", "broken.png"]);
    const picture = page.all("img", page.find("broken.png").parentNode)[0];
    pick("broken.png");
    page.act(() => {
        for (const { type, listener } of picture.listeners) if (type === "error") listener.call(picture, { type, target: picture, timeStamp: 0 });
    });
    page.click("Select");
    pick("broken.png");
    page.click("Select");
    assert.deepEqual([chosen, isOpen()], [[], true]);
    pick("a.svg");
    page.click("Select");
    assert.deepEqual(chosen, [["Symbol_1", "a.svg", "data:0-a.svg"]]);
});
