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

/** A buffer whose clocks belong to the test, and that gets each packet as soon as it arrives */
function openBuffer(t, maxCount = 100) {
    const clocks = { date: 1e12, now: 500 };
    t.mock.method(Date, "now", () => clocks.date);
    t.mock.method(performance, "now", () => clocks.now);
    const buffer = new PacketBuffer();
    return {
        buffer, clocks,
        /** The page works on, so both clocks go on. */
        wait: seconds => { clocks.date += seconds * 1000; clocks.now += seconds * 1000; },
        receive: (...newPackets) => { buffer.noteArrival(newPackets); buffer.add(newPackets, maxCount); },
        newest: seconds => buffer.getShownPacketsOfLast(seconds).map(packet => packet.value),
    };
}

test("hidden and missing packets are left out of a selection and of the newest packets", t => {
    const { buffer, receive, wait, newest } = openBuffer(t);
    buffer.setFilter(isEven);
    for (const packet of packets(1, 6)) {
        wait(1);
        receive(packet);
    }
    assert.deepEqual(buffer.getShownPacketsAt([0, 1, 2, 3, 9]).map(packet => packet.value), [2, 4]);
    assert.deepEqual(newest(3), [4, 6]);
    assert.deepEqual(newest(2), [6]);
    assert.deepEqual(newest(0), []);
    assert.equal(newest(100).length, 3);
});

test("the newest packets are those that arrived last, also when a clock is set or the computer sleeps", t => {
    const { clocks, receive, wait, newest } = openBuffer(t);
    const packet = value => ({ value, msSinceEpoch: clocks.date });
    receive(packet(1));
    wait(5);
    // the clock of the packets goes back by an hour, then by a day
    receive({ value: 2, msSinceEpoch: clocks.date - 3600000 });
    wait(1);
    receive({ value: 3, msSinceEpoch: clocks.date - 86400000 });
    assert.deepEqual(newest(10), [1, 2, 3]);
    wait(5);
    assert.deepEqual(newest(10), [2, 3]);
    wait(20);
    assert.deepEqual(newest(10), []);
    clocks.date -= 3600000;
    assert.deepEqual(newest(10), []);
    receive(packet(4));
    assert.deepEqual(newest(10), [4]);
    // only one of the two clocks goes on while the computer sleeps
    clocks.date += 60000;
    assert.deepEqual(newest(10), []);
});

test("the rate is the number of packets per second, also when nobody has asked for it for a while", t => {
    const { buffer, receive, wait } = openBuffer(t);
    receive(...packets(1, 5));
    wait(1.004);
    assert.equal(buffer.takeRate(), 5);
    wait(1);
    assert.equal(buffer.takeRate(), 0);
    for (let i = 0; i < 5; i++) {
        wait(1);
        receive(...packets(i, i));
    }
    assert.equal(buffer.takeRate(), 1);
    receive(...packets(1, 3));
    wait(60);
    assert.equal(buffer.takeRate(), 0.05);
});

test("uneven sample intervals give the same rate for steady traffic", t => {
    const { buffer, receive, wait } = openBuffer(t);
    for (const count of [140, 150, 60]) {
        receive(...packets(1, count));
        wait(count / 100);
        assert.equal(buffer.takeRate(), 100);
    }
});

test("a timer that is a little early or late does not change the rate, any other rate has few digits", t => {
    const { buffer, receive, wait } = openBuffer(t);
    for (const [seconds, count, rate] of [[0.98, 10, 10], [1.03, 10, 10], [2.01, 20, 10], [1.4, 9, 6.429], [61, 1, 0.016]]) {
        receive(...packets(1, count));
        wait(seconds);
        assert.equal(buffer.takeRate(), rate, `${count} packets in ${seconds} s`);
    }
});

test("a sample before the clock advances leaves the packets for the next one", t => {
    const { buffer, receive, wait } = openBuffer(t);
    receive(...packets(1, 3));
    assert.equal(buffer.takeRate(), 0);
    wait(0.25);
    assert.equal(buffer.takeRate(), 12);
});

test("it is known for how long the buffer has all packets", t => {
    const { buffer, receive, wait, newest } = openBuffer(t, 3);
    receive(...packets(1, 3));
    assert.equal(buffer.getCompleteSeconds(), Infinity);
    wait(2);
    receive(...packets(4, 5));
    wait(3);
    assert.equal(buffer.getCompleteSeconds(), 5);
    assert.deepEqual([newest(5), newest(6)], [[4, 5], [3, 4, 5]]);
    receive(...packets(6, 9));
    assert.equal(buffer.getCompleteSeconds(), 0);
    buffer.clear();
    assert.equal(buffer.getCompleteSeconds(), Infinity);
});
