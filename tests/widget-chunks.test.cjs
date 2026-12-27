// The widgets of a large display are divided into groups, each with an element of its own in the page.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { WidgetChunks } = require("../dist/rendererProcess/helperWidgets/Root/WidgetChunks");

const mapOf = keys => new Map(keys.map(key => [key, { key }]));
const keysOf = chunks => chunks.map(({ id, widgets }) => [id, widgets.map(({ key }) => key)]);
const numbers = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);
/** The group of each widget */
const placesOf = chunks => new Map(chunks.flatMap(({ id, widgets }) => widgets.map(({ key }) => [key, id])));

/** All widgets are there in their order, and no group has two elements. */
function check(chunks, keys) {
    assert.deepEqual(chunks.flatMap(({ widgets }) => widgets.map(({ key }) => key)), keys);
    assert.equal(new Set(chunks.map(({ id }) => id)).size, chunks.length);
}

test("a display is divided into groups in the order of its widgets", () => {
    assert.deepEqual(keysOf(new WidgetChunks().arrange(new Map())), []);
    assert.deepEqual(keysOf(new WidgetChunks().arrange(mapOf([1, 2]))), [[0, [1, 2]]]);
    const chunks = new WidgetChunks().arrange(mapOf(numbers(0, 2520)));
    check(chunks, numbers(0, 2520));
    assert.ok(chunks.length > 40 && Math.max(...chunks.map(({ widgets }) => widgets.length)) <= 50, `${chunks.length} groups`);
});

test("a widget keeps its group while others come, go and are selected", () => {
    const chunks = new WidgetChunks();
    const places = placesOf(chunks.arrange(mapOf(numbers(0, 200))));
    const staysIn = (result, keys) => {
        check(result, keys);
        for (const [key, id] of placesOf(result)) if (places.has(key)) assert.equal(id, places.get(key), `widget ${key}`);
    };
    // removed ones
    let keys = numbers(0, 200).filter(key => key % 7 !== 0 && (key < 60 || key > 110));
    staysIn(chunks.arrange(mapOf(keys)), keys);
    // new ones at the end and in between
    keys = [...keys.slice(0, 20), "a", "b", ...keys.slice(20), ...numbers(200, 330)];
    staysIn(chunks.arrange(mapOf(keys)), keys);
    // a selected widget has no value, but it comes back to the same place
    const selected = new Map([...mapOf(keys)].map(([key, widget], index) => [key, index % 3 === 0 ? undefined : widget]));
    staysIn(chunks.arrange(selected), keys.filter((_, index) => index % 3 !== 0));
    staysIn(chunks.arrange(new Map(keys.map(key => [key, undefined]))), []);
    staysIn(chunks.arrange(mapOf(keys)), keys);
});

test("the order counts when widgets are moved to the front or to the back", () => {
    const chunks = new WidgetChunks();
    let keys = numbers(0, 300);
    const before = placesOf(chunks.arrange(mapOf(keys)));
    keys = [250, ...keys.filter(key => key !== 250 && key !== 10), 10];
    const after = chunks.arrange(mapOf(keys));
    check(after, keys);
    // most of the others are not touched
    const moved = [...placesOf(after)].filter(([key, id]) => before.get(key) !== id).length;
    assert.ok(moved <= 60, `${moved} widgets moved`);
    // any order
    let seed = 1;
    for (let i = 0; i < 30; i++) {
        keys = keys.map(key => [(seed = seed * 16807 % 2147483647), key]).sort(([a], [b]) => a - b).map(([, key]) => key).slice(i % 5).concat(1000 + i);
        check(chunks.arrange(mapOf(keys)), keys);
    }
    keys.reverse();
    check(chunks.arrange(mapOf(keys)), keys);
    check(chunks.arrange(mapOf([])), []);
    check(chunks.arrange(mapOf(keys)), keys);
});

test("many widgets that are sent to the back get groups of their own", () => {
    const largest = chunks => Math.max(...chunks.map(({ widgets }) => widgets.length));
    let keys = numbers(0, 2500);
    const chunks = new WidgetChunks();
    let places = placesOf(chunks.arrange(mapOf(keys)));
    for (let from = 1000; from < 2000; from += 100) {
        const moved = keys.slice(from, from + 500);
        keys = [...moved, ...keys.filter(key => !moved.includes(key))];
        const result = chunks.arrange(mapOf(keys));
        check(result, keys);
        assert.ok(largest(result) <= 150, `${largest(result)} widgets in a group`);
        const newPlaces = placesOf(result);
        const others = keys.slice(500).filter(key => newPlaces.get(key) !== places.get(key));
        assert.ok(others.length <= 150, `${others.length} other widgets moved, too`);
        places = newPlaces;
    }
    // in the middle of a group
    keys = [...keys.slice(0, 1025), ...numbers(5000, 5400), ...keys.slice(1025)];
    const result = chunks.arrange(mapOf(keys));
    check(result, keys);
    assert.ok(largest(result) <= 150, `${largest(result)} widgets in a group`);
});
