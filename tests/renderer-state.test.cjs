const assert = require("node:assert/strict");
const { test } = require("node:test");
const { parseInternalInput } = require("../dist/rendererProcess/channel/parseInternalInput");
const { TerminalIos } = require("../dist/rendererProcess/widgets/Terminal/TerminalIos");
const { SeqProgram } = require("../dist/rendererProcess/widgets/SeqGraph/SeqProgram");
const { SeqStateSet } = require("../dist/rendererProcess/widgets/SeqGraph/SeqStateSet");
const { SeqState } = require("../dist/rendererProcess/widgets/SeqGraph/SeqState");
const { Condition } = require("../dist/rendererProcess/widgets/SeqGraph/Condition");

test("terminals isolate overlapping request IDs and ignore late or duplicate replies", async () => {
    const a = new TerminalIos();
    const b = new TerminalIos();
    const calls = [];
    const first = a.addIo("os.homedir", 1, () => calls.push("a"));
    const second = b.addIo("os.userInfo", 1, () => calls.push("b"));
    const aResult = a.getIoPromise(first);
    const bResult = b.getIoPromise(second);
    // a may be a terminal that was replaced by b, its answer goes to the widget with the same key
    b.resolveIo(first, ["/home/user"]);
    assert.equal(b.getIo(second).command, "os.userInfo");
    b.resolveIo(second, ["user"]);
    b.resolveIo(second, ["duplicate"]);
    assert.deepEqual(await bResult, ["user"]);
    assert.deepEqual(calls, ["b"]);
    a.resolveIo(first, ["/home/user"]);
    assert.deepEqual(await aResult, ["/home/user"]);
    assert.deepEqual(calls, ["b", "a"]);

    const timeout = a.addIo("os.homedir", 0.005);
    await assert.rejects(a.getIoPromise(timeout), /timeout/);
    const closing = b.addIo("os.userInfo", 1, () => calls.push("closed"));
    const cancelled = b.getIoPromise(closing);
    b.rejectAllIos();
    await assert.rejects(cancelled, /rejected/);
    b.resolveIo(closing, ["late"]);
    assert.deepEqual(calls, ["b", "a"]);
    assert.deepEqual(a.getAllIos(), {});
    assert.deepEqual(b.getAllIos(), {});
});

test("the local and global input parser preserves value types, array elements and enum indices", () => {
    assert.equal(parseInternalInput(" 001 ", "", []), " 001 ");
    assert.equal(parseInternalInput(" 001 ", 0, []), 1);
    assert.deepEqual(parseInternalInput("1, -2, 3.5", [0], []), [1, -2, 3.5]);
    assert.deepEqual(parseInternalInput('["x,y", ""]', ["a"], []), ["x,y", ""]);
    assert.deepEqual(parseInternalInput(" one, two ", ["a"], []), ["one", "two"]);
    assert.equal(parseInternalInput("On", 0, ["Off", "On"]), 1);
    assert.equal(parseInternalInput("0", 1, ["Off", "On"]), 0);
    assert.throws(() => parseInternalInput("2", 0, ["Off", "On"]));
    assert.throws(() => parseInternalInput("1, , 3", [0], []));
    assert.throws(() => parseInternalInput('[0, "bad"]', [0], []));
    assert.throws(() => parseInternalInput("[1]", ["a"], []));
});

test("sequence components share graph IDs and preserve transition order and state", async () => {
    const events = [];
    const program = new SeqProgram({ updateLogElement() {}, showCurrentStates() {}, showProgramStatus() {} });
    let ready = false;
    const set = new SeqStateSet(program, "test");
    const initial = new SeqState(set, "initial", () => events.push("enter"), () => events.push("exit"), "", "");
    const done = new SeqState(set, "done", () => events.push("done"), () => {}, "", "");
    const condition = new Condition(done, () => ready, () => events.push("action"), "", "");
    initial.addCondition(condition);
    set.addState(initial);
    set.addState(done);
    program.addStateSet(set);
    assert.equal(new Set([initial, done, condition].map(node => node.getId())).size, 3);
    await program.start();
    assert.equal(set.getCurrentState(), initial);
    ready = true;
    await program.checkCurrentStates();
    assert.deepEqual(events, ["enter", "action", "exit", "done"]);
    assert.equal(set.getCurrentState(), done);
    assert.equal(set.getPreviousCondition(), condition);
    assert.equal(program.getStateSwitchCount(), 1);
    program.prependLog("finished");
    assert.match(program.getLog()[0], /finished$/);
    program.pause();
    assert.equal(set.getCurrentState(), undefined);
    assert.equal(set.getPreviousCondition(), undefined);
});
