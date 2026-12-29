// The writes of scripts do not pass through the widgets, so the main process decides by itself what may reach a PV.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createServer } = require("./support/display.cjs");
const { createIoc } = require("./support/ioc.cjs");
const { Channel_ACCESS_RIGHTS, canPutPvaField } = require("../dist/common/Epics");
const { Log } = require("../dist/common/Log");

/** The channels of one window in the main process, and what has been written to the PVs since the last call */
function open(t, pvs, id = "1-1", ioc = createIoc(pvs)) {
    const { server } = createServer(ioc, id, () => {});
    t.after(() => server.handleWindowClosed());
    return { ioc, server, writes: () => ioc.writes.splice(0) };
}

test("a 64-bit integer is written exactly or not at all", async t => {
    const { server, writes } = open(t, { "pva://L": { type: "INT64" }, "pva://W": { type: "INT64_ARRAY", value: [0] } });
    for (const [key, value, isExact] of [
        ["pva://L", 2 ** 53 - 1, true], ["pva://L", 2 ** 53, false], ["pva://L", 1.5, false], ["pva://L", "7", false],
        ["pva://W", [1, 2, -(2 ** 53) + 1], true], ["pva://W", [1, 2 ** 60], false], ["pva://W", [1, 0.5], false],
    ]) {
        assert.equal(await server.put(key, value), isExact, `${key} = ${value}`);
        assert.deepEqual(writes(), isExact ? [[key, "value", value]] : []);
    }
});

test("a field that is a structure, or that does not exist, is not written", async t => {
    const { server, writes } = open(t, { "pva://A": {} });
    assert.equal(await server.put("pva://A/alarm/severity", 2), true);
    assert.deepEqual(writes(), [["pva://A", "alarm.severity", 2]]);
    assert.equal(await server.put("pva://A/nothing", 2), false);
    assert.deepEqual(writes(), []);
});

test("a field that only describes the value of a PV is not written, because an IOC would write 0 to the record", async t => {
    const { server, writes } = open(t, {
        "pva://A": { typeName: "epics:nt/NTScalar:1.0" }, "pva://E": { typeName: "epics:nt/NTEnum:1.0", type: "ENUM", labels: ["a", "b"] },
    });
    for (const name of ["A/alarm/severity", "A/display/limitHigh", "A/control.limitLow", "E/alarm/severity", "E/value/choices"]) {
        assert.equal(await server.put(`pva://${name}`, name.endsWith("choices") ? ["x"] : 1), false, name);
    }
    assert.deepEqual(writes(), []);
    for (const [name, path] of [["A", "value"], ["A/value", "value"], ["E", "value.index"], ["E/value", "value.index"], ["E/value/index", "value.index"]]) {
        assert.equal(await server.put(`pva://${name}`, 1), true, name);
        assert.deepEqual(writes(), [[`pva://${name.split("/")[0]}`, path, 1]], name);
    }
    // a structure of several PVs: each of its fields can be a PV with a value
    const group = { fields: { x: { name: "epics:nt/NTScalar:1.0", fields: {} }, y: { typeIndex: "0x43" } } };
    for (const [path, expected] of [["x.value", true], ["x.alarm.severity", false], ["y", true]]) assert.equal(canPutPvaField(group, path), expected, path);
});

test("a local or global state is written by its number or its label, another one is refused", async t => {
    for (const key of ["loc://s", "glb://s"]) {
        const { server } = open(t, {});
        // a widget keeps the variable
        await server.getMeta(key, 0, 0, ["Off", "On"]);
        const value = async () => (await server.get(key, 0)).value;
        assert.equal(await server.put(key, "On"), true, key);
        assert.equal(await value(), 1);
        for (const wrong of ["Fault", 2, -1, 0.5, [0], undefined, { a: 1 }]) {
            assert.equal(await server.put(key, wrong), false, `${key} = ${wrong}`);
            assert.equal(await value(), 1, `${key} = ${wrong}`);
        }
        assert.equal(await server.put(key, 0), true);
        assert.equal(await value(), 0);
        // .PROC sends the present value again, whatever is written to it
        assert.equal(await server.put(key, 1, undefined, true), true);
        assert.equal(await value(), 0);
    }
});

test("a CA PV gets numbers and texts only, and nothing without the permission of the IOC and of the profile", async t => {
    const { ioc, server, writes } = open(t, { "ca://A": {}, "ca://GONE": { online: false } });
    for (const wrong of [undefined, null, { value: 1 }, true]) assert.equal(await server.put("ca://A", wrong), false);
    assert.equal(await server.put("not a name", 1), false);
    assert.deepEqual(writes(), []);
    for (const [access, isAllowed] of [["NO_ACCESS", false], ["READ_ONLY", false], ["WRITE_ONLY", true], ["READ_WRITE", true]]) {
        ioc.setAccess("ca://A", Channel_ACCESS_RIGHTS[access]);
        assert.equal(await server.put("ca://A", 3), isAllowed, access);
        assert.deepEqual(writes(), isAllowed ? [["ca://A", 3]] : [], access);
    }
    for (const setting of ["Yes", "yes"]) {
        ioc.profile.disablePut = setting;
        assert.equal(await server.put("ca://A", 4), false);
        assert.equal(await server.put("loc://x", 4), false);
    }
    assert.deepEqual(writes(), []);
});

test("a window that is closed writes nothing any more, the other window goes on", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { ioc, server, writes } = open(t, { "ca://A": {}, "ca://LATE": { online: false } });
    const other = open(t, {}, "1-2", ioc);
    const waiting = [server.put("ca://LATE", 1), other.server.put("ca://LATE", 2)];
    server.handleWindowClosed();
    assert.equal(await server.put("ca://A", 1), false);
    ioc.reconnect("ca://LATE");
    // both were requested before the window was closed
    assert.deepEqual(await Promise.all(waiting), [false, true]);
    assert.deepEqual(writes(), [["ca://LATE", 1], ["ca://LATE", 2]]);
    assert.equal(await server.put("ca://LATE", 3), false);
    assert.deepEqual(writes(), []);
});

test("a write that does not reach its PV leaves a line in the log", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const warnings = t.mock.method(Log, "warn", () => {}).mock;
    const { ioc, server } = open(t, { "ca://A": {}, "ca://GONE": { online: false }, "pva://GONE": { online: false } });
    const isLogged = async (key, value) => {
        const count = warnings.callCount();
        const writing = server.put(key, value);
        await new Promise(setImmediate);
        t.mock.timers.tick(1000);
        assert.equal(await writing, false, key);
        return warnings.calls.slice(count).some(call => call.arguments.includes(key));
    };
    assert.equal(await server.put("ca://A", 1), true);
    assert.equal(warnings.callCount(), 0);
    for (const key of ["ca://GONE", "pva://GONE"]) assert.ok(await isLogged(key, 1), key);
    assert.ok(await isLogged("ca://A", true));
    ioc.setAccess("ca://A", Channel_ACCESS_RIGHTS.READ_ONLY);
    assert.ok(await isLogged("ca://A", 1));
});

test("a text that is too long for a CA string is written, and the log has one warning for each PV", async t => {
    const warnings = t.mock.method(Log, "warn", () => {}).mock;
    const { ioc, server, writes } = open(t, {
        "ca://A": { type: "STRING" }, "ca://B": { type: "STRING" }, "ca://LIST": { type: "STRING", count: 3 }, "ca://N": {}, "pva://P": { type: "STRING" }, "ca://GONE": { type: "STRING", online: false },
    });
    const [fits, long] = ["x".repeat(39), "x".repeat(38) + "\u03a9"];
    const warned = async (key, value) => {
        const count = warnings.callCount();
        assert.equal(await server.putFromScript(key, value), true, key);
        assert.deepEqual(writes().map(write => write.at(-1)), [value]);
        return warnings.calls.slice(count).filter(call => call.arguments.includes(key)).length;
    };
    for (const [key, value, count] of [
        ["ca://A", fits, 0], ["ca://A", long, 1], ["ca://A", long, 0], ["ca://A", fits, 0], ["ca://A", `${long}y`, 0],
        ["ca://B", long, 1], ["ca://LIST", [fits, fits], 0], ["ca://LIST", [fits, long], 1], ["ca://N", 1, 0], ["pva://P", long, 0],
    ]) assert.equal(await warned(key, value), count, `${key} ${value}`);

    // nothing was written, so nothing was cut
    ioc.setAccess("ca://A", Channel_ACCESS_RIGHTS.READ_ONLY);
    const other = open(t, {}, "1-2", ioc), count = warnings.callCount();
    assert.equal(await other.server.putFromScript("ca://A", long), false);
    assert.equal(warnings.callCount(), count);
});

test("the writes of an operator are in the log, those of a script only for debugging", async t => {
    const lines = [];
    for (const level of ["info", "warn", "debug"]) t.mock.method(Log, level, (...args) => { lines.push([level, ...args].slice(0, 3).join(" ")); });
    const { ioc, server, writes } = open(t, { "ca://A": {} });
    const write = async operation => {
        lines.length = 0;
        ioc.setAccess("ca://A", Channel_ACCESS_RIGHTS.READ_WRITE);
        assert.equal(await server[operation]("ca://A", 1), true);
        ioc.setAccess("ca://A", Channel_ACCESS_RIGHTS.READ_ONLY);
        assert.equal(await server[operation]("ca://A", 2), false);
        ioc.profile.disablePut = "Yes";
        assert.equal(await server[operation]("ca://A", 3), false);
        ioc.profile.disablePut = "No";
        assert.deepEqual(writes(), [["ca://A", 1]]);
        return lines.map(line => line.replace("ca://A", "").trim());
    };
    assert.deepEqual(await write("put"), ["info CA PUT", "info CA PUT", "warn Nothing was written to", "warn PUT disabled by profile for"]);
    assert.deepEqual(await write("putFromScript"), ["debug CA PUT", "debug CA PUT", "debug Nothing was written to", "debug PUT disabled by profile for"]);
});
