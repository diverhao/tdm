const assert = require("node:assert/strict");
const { test } = require("node:test");
const { PacketBuffer } = require("../dist/rendererProcess/helperWidgets/PacketBuffer/PacketBuffer");

const packets = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => ({ msSinceEpoch: (first + i) * 1000, value: first + i }));
const isEven = packet => packet.value % 2 === 0;
const shown = buffer => Array.from({ length: buffer.getShownCount() }, (_, line) => buffer.getPackets()[buffer.getShownIndex(line)].value);

test("the filter result stays with its packet when the oldest packets are dropped", () => {
    const buffer = new PacketBuffer();
    buffer.setFilter(isEven);
    assert.equal(buffer.add(packets(1, 6), 5), 1);
    assert.deepEqual(shown(buffer), [2, 4, 6]);
    assert.equal(buffer.getShownIndex(0), 0);
    assert.equal(buffer.add(packets(7, 9), 5), 3);
    assert.deepEqual(buffer.getPackets().map(packet => packet.value), [5, 6, 7, 8, 9]);
    assert.deepEqual(shown(buffer), [6, 8]);
    assert.equal(buffer.add(packets(10, 21), 5), 12);
    assert.deepEqual(shown(buffer), [18, 20]);
    buffer.setFilter(() => true);
    assert.deepEqual(shown(buffer), [17, 18, 19, 20, 21]);
});

test("a packet keeps its running number, also after the buffer was cleared", () => {
    const buffer = new PacketBuffer();
    buffer.add(packets(0, 9), 10);
    assert.equal(buffer.getRunningNumber(4), 4);
    buffer.add(packets(10, 12), 10);
    assert.equal(buffer.getPackets()[1].value, 4);
    assert.equal(buffer.getRunningNumber(1), 4);
    buffer.setFilter(isEven);
    buffer.clear();
    assert.equal(buffer.getShownCount(), 0);
    buffer.add(packets(13, 16), 10);
    assert.equal(buffer.getRunningNumber(0), 13);
    assert.deepEqual(shown(buffer), [14, 16]);
});

test("hidden and missing packets are left out of a selection and of the newest packets", () => {
    const buffer = new PacketBuffer();
    buffer.setFilter(isEven);
    buffer.add(packets(1, 6), 10);
    assert.deepEqual(buffer.getShownPacketsAt([0, 1, 2, 3, 9]).map(packet => packet.value), [2, 4]);
    assert.deepEqual(buffer.getShownPacketsAfter(3000).map(packet => packet.value), [4, 6]);
    assert.deepEqual(buffer.getShownPacketsAfter(4000).map(packet => packet.value), [6]);
    assert.deepEqual(buffer.getShownPacketsAfter(6000), []);
    assert.equal(buffer.getShownPacketsAfter(0).length, 3);
});
