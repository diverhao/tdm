const assert = require("node:assert/strict");
const { test, mock } = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
// must be loaded without a page, it would add its style sheet to the stand-in
require("../dist/rendererProcess/lazy/visNetwork");
const { openDisplay, widgetTdl, editing, operating, fire, listenerCount } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
const { SeqRun } = require("../dist/rendererProcess/widgets/SeqGraph/SeqRun");

mock.timers.enable({ apis: ["setTimeout", "Date"] });
// the fake time does not include this clock
let clockOffset = 0;
mock.method(performance, "now", () => Date.now() + clockOffset);

/** Let the time go on. The program continues after each step as it would in the page. */
const pass = async (seconds) => {
    for (let ms = 0; ms < seconds * 1000; ms += 50) {
        mock.timers.tick(50);
        await nextTurn();
    }
};

/** A display with one Seq Graph. */
async function open(seqContent, values = {}, text = {}, externalMacros = []) {
    const display = openDisplay([widgetTdl("SeqGraph", "SeqGraph_1", { text: { seqContent, ...text } })], { values, externalMacros, mode: editing });
    const seq = display.get("SeqGraph_1");
    const puts = [], boxes = [], unhandled = [];
    display.root.getChannelsManager().put = async (name, value) => {
        puts.push(`${name}=${value}`);
        if (name.startsWith("slow")) await new Promise(resolve => setTimeout(resolve, 1000));
        return true;
    };
    display.root.getDisplayWindowClient().getIpcManager().handleDialogShowMessageBox = ({ info }) => boxes.push(info.humanReadableMessages.join(" "));
    // the program is built when all functions are replaced
    display.setMode(operating);
    await nextTurn();
    const program = seq.getSeqProgram();
    return {
        ...display, seq, program, boxes,
        /** The PVs that were written since the last call */
        puts: () => puts.splice(0),
        states: () => program.getStateSets().map(set => set.getCurrentState()?.getName()),
        run: async () => { void seq.startSeqProgram(); await nextTurn(); },
        rebuild: async (code = seqContent) => { seq.getText().seqContent = code; void seq.buildSeqProgram(); await nextTurn(); },
        change: async (newValues) => {
            Object.assign(values, newValues);
            seq.mapDbrDataWitNewData(Object.keys(newValues).map(name => "ca://" + name));
            await nextTurn();
        },
        setMode: async mode => { display.setMode(mode); await nextTurn(); },
        green: () => seq.networkData.nodes.get().filter(node => node.color.background === "rgba(0, 255, 0, 1)").map(node => node.label),
        greenEdges: () => seq.networkData.edges.get().filter(edge => edge.color.color === "rgba(0, 255, 0, 1)").map(edge => edge.label),
        log: () => program.getLog().map(line => line.replace(/^\[.*?\] /, "")),
    };
}

process.on("unhandledRejection", error => { throw error; });

const cycle = `ss cycle {
    state on { when (true) { caput("valve", 1); await delay(5); caput("heater", 1); } state off }
    state off { when (await delay(5)) { caput("valve", 0); } state on exit { print("off again"); } }
}`;

test("Stop ends the program in the middle of an action", async () => {
    const seq = await open(cycle);
    await seq.run();
    assert.deepEqual(seq.puts(), ["valve=1"]);
    await pass(2);
    seq.seq.stopSeqProgram();
    assert.equal(seq.program.getStatus(), "stopped");
    await pass(60);
    assert.deepEqual(seq.puts(), []);
    assert.deepEqual(seq.states(), [undefined]);
    assert.deepEqual(seq.log(), []);
});

test("Run after Stop starts one new chain, whatever the old one was waiting for", async () => {
    // user code can wait for something else than delay(), such as a fetch()
    const seq = await open(`ss a {
        state s { when (true) { await new Promise(resolve => setTimeout(resolve, 1000)); caput("late", 1); } state t }
        state t { }
    }`);
    await seq.run();
    await pass(0.5);
    seq.seq.stopSeqProgram();
    await seq.run();
    await pass(0.75);
    assert.deepEqual(seq.puts(), []);
    assert.deepEqual(seq.states(), ["s"]);
    await pass(0.5);
    assert.deepEqual(seq.puts(), ["late=1"]);
    assert.deepEqual(seq.states(), ["t"]);

    const cycling = await open(cycle);
    await cycling.run();
    await cycling.run();
    await pass(2);
    cycling.seq.stopSeqProgram();
    await cycling.run();
    assert.deepEqual(cycling.puts(), ["valve=1", "valve=1"]);
    await pass(5);
    assert.deepEqual(cycling.puts(), ["heater=1"]);
    await pass(5);
    assert.deepEqual(cycling.puts(), ["valve=0", "valve=1"]);
    cycling.seq.stopSeqProgram();
});

test("code of a stopped run cannot write, print or wait any more, also not in a loop without delay()", async () => {
    const seq = await open(`
        global.writeLater = async (name) => { await global.wait(); caput(name, 1); };
        ss a { state s { when (true) { await global.writeLater("helper"); } state s } }
        ss b { state s { when (true) { await global.wait(); print("b"); caput("b", 1); } state s } }
        ss c { state s { when (true) { while (true) { await caput("c", 1); await global.wait(); } } state s } }
        ss d { state s { when (true) { try { await delay(1); } catch (e) { caput("d", 1); } } state s } }
    `.replaceAll("global.wait()", "new Promise(resolve => setTimeout(resolve, 100))"));
    await seq.run();
    assert.deepEqual(seq.puts(), ["c=1"]);
    seq.seq.stopSeqProgram();
    await pass(1);
    assert.deepEqual(seq.puts(), []);
    assert.deepEqual(seq.log(), []);
});

test("a stopped action, its callbacks and the helpers that it waits for cannot write in the next run", async () => {
    const seq = await open(`
        global.round = 0;
        global.wait = () => new Promise(resolve => setTimeout(resolve, 500));
        global.send = (name, n) => caput(name, n);
        function write(n) { caput("local", n); }
        const sendLocal = n => write(n);
        global.later = async n => {
            await global.wait();
            global.send("helper", n);
            sendLocal(n);
        };
        ss a { state s { entry {
            const n = ++global.round;
            const send = global.send;
            const ready = global.wait();
            ready.then(() => send("promise", n));
            setTimeout(() => global.send("timer", n), 500);
            global.later(n);
            for await (const result of [ready]) global.send("loop", n);
            await ready;
            global.send("action", n);
        } } }
    `);
    await seq.run();
    await pass(0.25);
    seq.seq.stopSeqProgram();
    await seq.run();
    await pass(0.3);
    assert.deepEqual(seq.puts(), []);
    await pass(0.3);
    assert.deepEqual(seq.puts().sort(), [
        "action=2", "helper=2", "local=2", "loop=2", "promise=2", "timer=2",
    ]);
    seq.seq.stopSeqProgram();
});

test("a loop that catches all errors ends with the program and does not block the page", async () => {
    const seq = await open(`ss a { state s { when (true) {
        while (true) { global.rounds = (global.rounds ?? 0) + 1; print(global.rounds); try { caput("x", 1); await delay(1); } catch (e) { } }
    } state s } }`);
    await seq.run();
    await pass(2.5);
    assert.equal(seq.puts().length, 3);
    seq.seq.stopSeqProgram();
    await pass(5);
    assert.deepEqual(seq.puts(), []);
    assert.deepEqual(seq.log(), ["3", "2", "1"]);
});

for (const [name, leave] of [
    ["switching to editing mode", async seq => seq.setMode(editing)],
    ["a new build", async seq => seq.rebuild("")],
    ["removing the widget", async seq => seq.root.getWidgetsManager().getWidgetCreator().removeBaseWidget("SeqGraph_1", false)],
    ["replacing the display", async seq => seq.root.dispose()],
]) {
    test(`${name} stops the program`, async () => {
        const seq = await open(cycle);
        await seq.run();
        await pass(1);
        seq.puts();
        await leave(seq);
        assert.equal(seq.program.getStatus(), "stopped");
        await pass(30);
        assert.deepEqual(seq.puts(), []);
    });
}

test("the program is built once, also after switching the mode", async () => {
    const seq = await open(`connect("x"); connect("y", "x");
        ss a { state wait { when (value_of("x") > 3) { caput("out", 1); } state done } state done { } }`, { x: 1 });
    for (let i = 0; i < 3; i++) {
        await seq.setMode(editing);
        assert.equal(seq.seq.networkData.nodes.length, 2, "the graph is visible in editing mode");
        await seq.setMode(operating);
    }
    assert.deepEqual(seq.boxes, []);
    assert.equal(seq.program.getStateSets().length, 1);
    assert.equal(seq.seq.networkData.edges.length, 1);
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), ["x", "y"]);
    await seq.run();
    await seq.change({ x: 5 });
    assert.deepEqual(seq.puts(), ["out=1"]);
    seq.seq.stopSeqProgram();
    await seq.setMode(editing);
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), []);
    seq.seq.getChannelNamesLevel0().push("alarm"); // the channel name in the sidebar
    await seq.setMode(operating);
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), ["alarm", "x", "y"]);
    await seq.rebuild("ss b { state s { } }");
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), ["alarm"]);
});

test("an edit during a slow preamble leaves only the new program", async () => {
    const seq = await open(`await delay(1); caput("old", 1); ss a { state s { } }`.replace(" ss", "\nss"));
    await seq.rebuild(`caput("new", 1);\nss b { state t { } }`);
    void seq.seq.startSeqProgram();
    await pass(2);
    assert.deepEqual(seq.puts(), ["new=1"]);
    assert.deepEqual(seq.states(), ["t"]);
    assert.deepEqual(seq.boxes, []);
    seq.seq.stopSeqProgram();
});

test("code of the previous build has no effect on the new program", async () => {
    // it waits for something else than delay(), such as a fetch()
    const later = "await new Promise(resolve => setTimeout(resolve, 1000));";
    const seq = await open(`
        global.write = async () => { ${later} caput("old", 1); };
        global.write();
        ${later} caput("old", 2); connect("old"); print("old");
        ss a { state s { } }`);
    await seq.rebuild(`${later} ${later} connect("new");\nss b { state t { } }`);
    await pass(3);
    assert.deepEqual(seq.puts(), []);
    assert.deepEqual(seq.log(), []);
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), ["new"]);
    assert.deepEqual(seq.program.getStateSets().map(set => set.getName()), ["b"]);
});

test("Run waits for the preamble", async () => {
    const seq = await open(`await delay(1); global.start = 7;\nss a { state s { entry { caput("x", global.start); } } }`);
    await seq.run();
    assert.equal(seq.program.getStatus(), "stopped");
    await pass(1);
    assert.equal(seq.program.getStatus(), "running");
    assert.deepEqual(seq.puts(), ["x=7"]);
    seq.seq.stopSeqProgram();
});

test("state sets run side by side", async () => {
    const seq = await open(`connect("pressure");
        ss ramp { state up { when (await delay(30)) { caput("ramp", 1); } state up2 } state up2 { when (await delay(30)) { } state up } }
        ss interlock { state watch { when (value_of("pressure") > 3) { caput("valve", 0); } state closed } state closed { } }`, { pressure: 1 });
    await seq.run();
    assert.deepEqual(seq.states(), ["up", "watch"]);
    assert.deepEqual(seq.green(), ["up", "watch"]);
    await pass(1);
    await seq.change({ pressure: 9 });
    assert.deepEqual(seq.puts(), ["valve=0"]);
    assert.deepEqual(seq.green(), ["up", "closed"]);
    assert.deepEqual(seq.greenEdges(), ['[1] (value_of("pressure") > 3)']);
    await pass(30);
    assert.deepEqual(seq.puts(), ["ramp=1"]);
    seq.seq.stopSeqProgram();
    assert.deepEqual([seq.green(), seq.greenEdges()], [[], []]);
});

test("a PV that changes while a state set is busy is not forgotten", async () => {
    const seq = await open(`connect("ready", "wave");
        ss a {
            state prepare { when (true) { await delay(2); } state wait }
            state wait {
                when (value_is_changed("wave")) { caput("wave", 1); } state wait
                when (value_of("ready") == 1 && await delay(0)) { caput("go", 1); } state done
            }
            state done { }
        }`, { ready: 0, wave: [1, 2] });
    await seq.change({ wave: [1, 2] });
    await seq.run();
    await pass(1);
    await seq.change({ ready: 1 });
    await seq.change({ wave: [1, 2] });
    await pass(2);
    // an array with the same elements has not changed
    assert.deepEqual(seq.puts(), ["go=1"]);
    assert.deepEqual(seq.states(), ["done"]);
    seq.seq.stopSeqProgram();
});

test("value_is_changed() is true for one check", async () => {
    const seq = await open(`connect("x");
        ss toggle {
            state one { when (value_is_changed("x")) { caput("state", 2); } state two }
            state two { when (value_is_changed("x")) { caput("state", 1); } state one }
        }`, { x: 0 });
    await seq.change({ x: 0 });
    await seq.run();
    await seq.change({ x: 1 });
    assert.deepEqual(seq.puts(), ["state=2"]);
    await seq.change({ x: 1 });
    assert.deepEqual(seq.puts(), []);
    await seq.change({ x: 3 });
    assert.deepEqual(seq.puts(), ["state=1"]);
    assert.deepEqual(seq.boxes, []);
    seq.seq.stopSeqProgram();
});

for (const delay of ["delay", "await delay"]) {
    const waitForReady = `connect("ready", "other");
        ss a {
            state wait {
                when (value_of("ready") == 1) { caput("go", 1); } state done
                when (${delay}(10)) { caput("timeout", 1); } state done
            }
            state done { }
        }`;

    test(`${delay}() in a condition does not wait: a PV wins against a longer timeout`, async () => {
        const seq = await open(waitForReady, { ready: 0 });
        await seq.run();
        await pass(1);
        await seq.change({ ready: 1 });
        assert.deepEqual(seq.puts(), ["go=1"]);
        assert.deepEqual(seq.states(), ["done"]);
        await pass(20);
        assert.deepEqual(seq.puts(), []);
        seq.seq.stopSeqProgram();
    });

    test(`${delay}() in a condition ends at its time, also when PVs change in the meantime`, async () => {
        const seq = await open(waitForReady, { ready: 0 });
        await seq.run();
        for (let i = 0; i < 9; i++) {
            await pass(1);
            await seq.change({ other: i });
        }
        await pass(0.9);
        assert.deepEqual(seq.puts(), []);
        await pass(0.1);
        assert.deepEqual(seq.puts(), ["timeout=1"]);
        await pass(20);
        assert.deepEqual(seq.puts(), []);
        seq.seq.stopSeqProgram();
    });

    test(`Stop ends the time of ${delay}() in a condition, and Run starts it again`, async () => {
        const seq = await open(waitForReady, { ready: 0 });
        await seq.run();
        await pass(9);
        seq.seq.stopSeqProgram();
        await pass(5);
        assert.deepEqual(seq.puts(), []);
        await seq.run();
        await pass(9.9);
        assert.deepEqual(seq.puts(), []);
        await pass(0.1);
        assert.deepEqual(seq.puts(), ["timeout=1"]);
        seq.seq.stopSeqProgram();
    });
}

test("delay() in a condition tells the time since the end of the entry code", async () => {
    const seq = await open(`connect("x");
        ss a {
            state s {
                entry { await delay(3); }
                when (value_of("x") == 1 && delay(2)) { caput("x", 0); } state t
                when (delay(5)) { caput("late", 1); } state t
            }
            state t { }
        }`, { x: 0 });
    await seq.run();
    await pass(4.9);
    await seq.change({ x: 1 });
    assert.deepEqual(seq.puts(), []);
    await pass(0.1);
    // the time counts from the state and not from the moment when x became 1
    assert.deepEqual(seq.puts(), ["x=0"]);
    seq.seq.stopSeqProgram();
    await seq.change({ x: 0 });
    await seq.run();
    await pass(7.9);
    assert.deepEqual(seq.puts(), []);
    await pass(0.1);
    assert.deepEqual(seq.puts(), ["late=1"]);
    seq.seq.stopSeqProgram();
});

test("the conditions are checked once for each open delay, and not at all without one", async () => {
    const seq = await open(`global.checks = 0;
        ss a { state s { when (print("a"), delay(3)) { } state t  when (delay(2) && delay(60)) { } state t } state t { when (print("t"), false) { } state s } }`);
    await seq.run();
    assert.deepEqual(seq.log(), ["a"]);
    await pass(2.5);
    assert.deepEqual(seq.log(), ["a", "a"]);
    await pass(100);
    assert.deepEqual(seq.log(), ["t", "a", "a", "a"]);
    seq.seq.stopSeqProgram();
});

test("the first true condition wins, also when a delay ends between two conditions", async () => {
    const seq = await open(`connect("x");
        ss a {
            state wait {
                when (delay(1) && value_of("x") == 1) { caput("first", 1); } state done
                when (value_of("slow"), delay(1)) { caput("second", 1); } state done
            }
            state done { }
        }`, { x: 1, get slow() { clockOffset += 100; return 0; } });
    await seq.run();
    await pass(0.85);
    await seq.change({ x: 1 });
    await pass(0.05);
    assert.deepEqual(seq.puts(), ["first=1"]);
    seq.seq.stopSeqProgram();
});

test("a time that is not a number does not end, a new PV value counts", async () => {
    const seq = await open(`connect("time"); ss a { state s { when (delay(value_of("time"))) { caput("x", 1); } state t } state t { } }`);
    await seq.run();
    await pass(5);
    assert.deepEqual(seq.puts(), []);
    await seq.change({ time: 6 });
    await pass(1);
    assert.deepEqual(seq.puts(), ["x=1"]);
    seq.seq.stopSeqProgram();
});

test("delay() still waits in actions and in the functions of the preamble", async () => {
    const seq = await open(`global.slow = async () => { await delay(2); return true; };
        ss a { state s { when (await global.slow()) { await delay(1); caput("x", 1); } state t } state t { } }`);
    await seq.run();
    await pass(2.9);
    assert.deepEqual(seq.puts(), []);
    await pass(0.1);
    assert.deepEqual(seq.puts(), ["x=1"]);
    seq.seq.stopSeqProgram();
});

test("a transition to the same state enters it again, without its entry and exit code", async () => {
    const seq = await open(`connect("stop");
        ss a {
            state blink {
                entry { print("entry"); }
                when (value_of("stop") == 1) { } state end
                when (delay(1)) { caput("tick", 1); } state blink
                exit { print("exit"); }
            }
            state end { }
        }`, { stop: 0 });
    await seq.run();
    await pass(0.95);
    assert.deepEqual(seq.puts(), []);
    await pass(3.1);
    assert.deepEqual(seq.puts(), ["tick=1", "tick=1", "tick=1", "tick=1"]);
    assert.deepEqual(seq.greenEdges(), ["[2] (delay(1))"]);
    assert.deepEqual(seq.log(), ["entry"]);
    await seq.change({ stop: 1 });
    await pass(5);
    assert.deepEqual(seq.puts(), []);
    assert.deepEqual(seq.states(), ["end"]);
    assert.deepEqual(seq.log(), ["exit", "entry"]);
    seq.seq.stopSeqProgram();
});

for (const condition of ['value_of("x") > 3', "true", 'value_of("x")', "delay(0)", "await delay(0)", 'delay(100) || value_of("x") > 3']) {
    test(`a transition to the same state with a condition that stays true (${condition}) is done once for each PV update`, async () => {
        const seq = await open(`connect("x", "other"); ss a { state s { when (${condition}) { caput("y", 1); } state s } }`, { x: 5, other: 0 });
        await seq.run();
        assert.deepEqual(seq.puts(), ["y=1"]);
        await pass(60);
        assert.deepEqual(seq.puts(), []);
        for (let i = 0; i < 400; i++) {
            await seq.change(i % 2 ? { x: 5 + i } : { other: i });
            await pass(0.1);
            assert.deepEqual(seq.puts(), ["y=1"]);
        }
        assert.equal(seq.program.getStatus(), "running");
        assert.deepEqual(seq.boxes, []);
        seq.seq.stopSeqProgram();
    });
}

test("after a transition to the same state, each delay() in the conditions counts from then on", async () => {
    // the second delay() is not reached before the transition, the third one ends while the conditions are searched for delays
    const seq = await open(`connect("x"); global.slow = async () => { await delay(3); return true; };
        ss a { state s { when (value_of("x") > 3) { caput("a", 1); } state s  when (delay(5)) { caput("a", 2); } state t } state t { } }
        ss b { state s { when (value_is_changed("x")) { caput("b", 1); } state s  when (delay(5)) { caput("b", 2); } state s } }
        ss c { state s { when (value_of("x") > 3) { caput("c", 1); } state s  when (await global.slow() && delay(1)) { caput("c", 2); } state t } state t { } }`, { x: 5 });
    const puts = () => seq.puts().sort();
    await seq.change({ x: 5 });
    await seq.run();
    assert.deepEqual(puts(), ["a=1", "c=1"]);
    await pass(4);
    puts();
    await seq.change({ x: 1 });
    assert.deepEqual(puts(), ["b=1"]);
    await seq.change({ x: 6 });
    assert.deepEqual(puts(), ["a=1", "b=1"]);
    await pass(4.9);
    await seq.change({ x: 2 });
    assert.ok(puts().includes("b=1"));
    await pass(0.05);
    assert.ok(!puts().includes("a=2"), "the transition has started the time again");
    await pass(5);
    // a value that has changed once is not new again when a delay ends
    assert.deepEqual(puts(), ["a=2", "b=2", "c=2"]);
    seq.seq.stopSeqProgram();
});

test("a condition that stays true next to a delay() is done again when the delay ends, but not faster than new values come", async () => {
    const count = async (seconds) => {
        const seq = await open(`connect("x"); ss a { state s { when (value_of("x") > 3) { caput("y", 1); } state s  when (delay(${seconds})) { caput("tick", 1); } state s } }`, { x: 5 });
        await seq.run();
        await pass(12.1);
        const puts = seq.puts();
        seq.seq.stopSeqProgram();
        assert.ok(puts.every(put => put === "y=1"));
        return puts.length;
    };
    assert.equal(await count(4), 4);
    assert.equal(await count(0.01), 13);
});

test("delay() in a transition to the same state repeats at its own pace", async () => {
    const seq = await open(`ss a { state s { when (print("check"), delay(2)) { caput("tick", 1); } state s } }`);
    await seq.run();
    await pass(1.95);
    assert.deepEqual(seq.puts(), []);
    await pass(8.1);
    assert.deepEqual(seq.puts(), Array(5).fill("tick=1"));
    // each time once after the transition and once at the end of the delay
    assert.equal(seq.log().length, 11);
    seq.seq.stopSeqProgram();

    const tooFast = await open(`ss a { state s { when (delay(0.001)) { caput("tick", 1); } state s } }`);
    await tooFast.run();
    for (let i = 0; i < 400; i++) {
        mock.timers.tick(5);
        await nextTurn();
    }
    assert.equal(tooFast.program.getStatus(), "stopped");
    assert.equal(tooFast.puts().length, 301);
    assert.match(tooFast.boxes.pop(), /more than 300 state switches/);
});

/**
 * Connect the PVs of the program. As in a real display, the new value comes 0.1 s after the write, except from a PV in "refusing".
 *
 * @returns a function that changes a PV from outside
 */
const connectPvs = (seq, refusing = []) => {
    const channels = seq.root.getChannelsManager(), write = channels.put;
    const pvs = { ...seq.values };
    const send = (name, value) => {
        // the next test replaces the display
        channels.findChannel(name)?.handleMonitorResult({ value });
        return seq.change({ [name]: value });
    };
    for (const name of Object.keys(pvs)) {
        void send(name, pvs[name]);
    }
    channels.put = (name, value) => {
        if (name in pvs && !refusing.includes(name) && pvs[name] !== value) {
            pvs[name] = value;
            setTimeout(() => void send(name, value), 100);
        }
        return write(name, value);
    };
    return (name, value) => {
        pvs[name] = value;
        return send(name, value);
    };
};

for (const reset of ['caput("start", 0)', 'await caput("start", 0)', "global.reset()", "await global.reset()"]) {
    test(`an action that resets its PV with ${reset} runs once, also if it leads to the same state`, async () => {
        const seq = await open(`connect("start"); global.reset = () => caput("start", 0);
            ss a { state idle { when (value_of("start") == 1) { caput("go", 1); ${reset}; } state idle } }`, { start: 0 });
        const update = connectPvs(seq);
        await seq.run();
        for (let i = 0; i < 3; i++) {
            await update("start", 1);
            await pass(3);
            assert.deepEqual(seq.puts(), ["go=1", "start=0"]);
        }
        // Stop while the program waits for the new value, then a new run
        await update("start", 1);
        seq.puts();
        seq.seq.stopSeqProgram();
        await pass(3);
        await seq.run();
        await pass(3);
        assert.deepEqual(seq.puts(), []);
        await update("start", 1);
        assert.deepEqual(seq.puts(), ["go=1", "start=0"]);
        seq.seq.stopSeqProgram();
    });
}

for (const [name, states] of Object.entries({
    "a short delay() in another condition": 'state idle { when (value_of("start") == 1) { caput("go", 1); caput("start", 0); } state idle  when (delay(0.05)) { } state idle }',
    "a short delay() in another condition, if the IOC resets the PV": 'state idle { when (value_of("start") == 1) { caput("go", 1); caput("done", 1); } state idle  when (delay(0.05)) { } state idle }',
    "a short delay() in the same condition": 'state idle { when (value_of("start") == 1 && delay(0.05)) { caput("go", 1); caput("start", 0); } state idle }',
    "a long action that resets the PV at the end": 'state idle { when (value_of("start") == 1) { caput("go", 1); await delay(2); caput("start", 0); } state idle }',
    "a delay() in a second state": 'state idle { when (value_of("start") == 1) { caput("go", 1); caput("start", 0); } state wait } state wait { when (delay(1)) { } state idle }',
})) {
    test(`an action that resets its PV runs once with ${name}`, async () => {
        const seq = await open(`connect("start", "other"); ss a { ${states} }`, { start: 0, other: 0 });
        const update = connectPvs(seq);
        await seq.run();
        for (let i = 0; i < 3; i++) {
            await update("start", 1);
            await pass(0.3);
            if (states.includes("done")) await update("start", 0);
            await update("other", i + 1); // during the long action
            await pass(5);
            assert.deepEqual(seq.puts().filter(put => put === "go=1"), ["go=1"]);
        }
        assert.deepEqual(seq.boxes, []);
        seq.seq.stopSeqProgram();
    });
}

test("the new values of PVs that a waiting action has written do not start it again", async () => {
    const seq = await open(`connect("jog", "position"); ss a { state s { when (value_of("jog") == 1) { caput("position", value_of("position") + 1); await delay(2); } state s } }`, { jog: 0, position: 0 });
    const update = connectPvs(seq);
    await seq.run();
    await update("jog", 1);
    await pass(20);
    assert.deepEqual(seq.puts(), ["position=1"]);
    await update("jog", 0);
    await update("jog", 1);
    await pass(20);
    assert.deepEqual(seq.puts(), ["position=2"]);
    seq.seq.stopSeqProgram();
});

test("an echo during a waiting action is new for a different condition only", async () => {
    for (const externalUpdate of [false, true]) {
        const seq = await open(`connect("go", "output", "other");
            ss a { state waiting {
                when (value_is_changed("go") || value_is_changed("output")) {
                    caput("output", 7); await delay(0.3);
                } state waiting
                when (value_is_changed("output")) { caput("ack", 1); } state done
            } state done { } }`, { go: 0, output: 0, other: 0 });
        const post = connectPvs(seq);
        await seq.run();
        await post("go", 1);
        await pass(0.2);
        if (externalUpdate) await post("other", 1);
        await pass(3);
        assert.deepEqual(seq.puts(), ["output=7", "ack=1"]);
        seq.seq.stopSeqProgram();
    }
});

test("a command that comes again during its action is done again", async () => {
    const seq = await open(`connect("command"); ss a { state s { when (value_of("command") == 1) { caput("command", 0); await delay(2); caput("done", 1); } state s } }`, { command: 0 });
    const update = connectPvs(seq);
    await seq.run();
    await update("command", 1);
    await pass(1);
    await update("command", 1);
    await pass(20);
    assert.deepEqual(seq.puts(), ["command=0", "done=1", "command=0", "done=1"]);
    seq.seq.stopSeqProgram();
});

test("a PV that changes during the action of a transition to the same state is not forgotten", async () => {
    for (const condition of ['value_of("x") > 3', "delay(1)"]) {
        const seq = await open(`connect("x", "stop"); ss a { state s {
            when (value_of("stop") == 1) { caput("stopped", 1); } state t
            when (value_is_changed("stop")) { caput("changed", 1); } state t
            when (${condition}) { await delay(3); caput("y", 1); } state s
        } state t { } }`, { x: 5, stop: 0 });
        await seq.change({ stop: 0 });
        await seq.run();
        await pass(2);
        await seq.change({ stop: 1 });
        await pass(3.1);
        assert.deepEqual(seq.puts(), ["y=1", "stopped=1"], condition);
        seq.seq.stopSeqProgram();
    }
});

test("a delay() next to a transition to the same state ends in time", async () => {
    // the value is taken over when it has not changed for 0.3 s
    const seq = await open(`connect("x"); ss a { state s { when (value_is_changed("x")) { caput("busy", 1); } state s  when (delay(0.3)) { caput("apply", value_of("x")); } state t } state t { when (value_is_changed("x")) { } state s } }`, { x: 0 });
    await seq.change({ x: 0 });
    await seq.run();
    seq.puts();
    await pass(1);
    assert.deepEqual(seq.puts(), ["apply=0"]);
    await seq.change({ x: 1 });
    for (const x of [2, 3]) {
        await pass(0.2);
        await seq.change({ x });
        assert.deepEqual(seq.puts(), ["busy=1"]);
    }
    await pass(0.25);
    assert.deepEqual(seq.puts(), []);
    await pass(0.05);
    assert.deepEqual(seq.puts(), ["apply=3"]);
    seq.seq.stopSeqProgram();
});

for (const [name, action, puts] of [
    ["one value", 'caput("p", value_of("p") + 1); await delay(2);', ["p=1"]],
    ["a pulse", 'caput("p", 1); caput("p", 0); await delay(2);', ["p=1", "p=0"]],
    ["a pulse that is shorter than the way of the new values", 'caput("p", 1); await delay(0.05); caput("p", 0); await delay(2);', ["p=1", "p=0"]],
    ["a PV that is connected with a macro", 'caput("IOC:m", value_of("IOC:m") + 1); await delay(2);', ["IOC:m=1"]],
]) {
    for (const condition of ['value_of("go") == 1', 'value_is_changed("go") || value_is_changed("p")']) {
        test(`a waiting action that writes ${name} is done once for when (${condition})`, async () => {
            const seq = await open(`connect("go", "p", "other", "$(P):m"); ss a { state s { when (${condition}) { ${action} } state s } }`,
                { go: 0, p: 0, other: 0, "IOC:m": 0 }, {}, [["P", "IOC"]]);
            const update = connectPvs(seq);
            await seq.run();
            await pass(5);
            seq.puts();
            await update("go", 1);
            await pass(20);
            assert.deepEqual(seq.puts(), puts);
            if (condition.includes("changed")) {
                // the values that the program has written are not new for the update of another PV
                await update("other", 1);
                await pass(20);
                assert.deepEqual(seq.puts(), []);
            }
            seq.seq.stopSeqProgram();
        });
    }
}

test("a short delay() does not repeat an action when another PV changes before the new value comes", async () => {
    const seq = await open(`connect("start", "other"); ss a { state s { when (value_of("start") == 1 && delay(0.05)) { caput("go", 1); caput("start", 0); } state s } }`, { start: 0, other: 0 });
    const update = connectPvs(seq);
    await seq.run();
    await update("start", 1);
    await pass(0.05);
    await update("other", 1);
    await pass(5);
    assert.deepEqual(seq.puts(), ["go=1", "start=0"]);
    seq.seq.stopSeqProgram();
});

test("a pulse in a transition to the same state keeps the pace of its delay()", async () => {
    // both writes come back as one update without a new value
    const seq = await open(`connect("p"); ss a { state s { when (delay(0.5)) { caput("p", 1); caput("p", 0); } state s } }`, { p: 0 });
    const { put } = seq.root.getChannelsManager();
    await seq.change({ p: 0 });
    seq.root.getChannelsManager().findChannel("p").handleMonitorResult({ value: 0 });
    seq.root.getChannelsManager().put = (name, value) => {
        if (value === 0) setTimeout(() => void seq.change({ p: 0 }), 100);
        return put(name, value);
    };
    await seq.run();
    await pass(5.02);
    assert.equal(seq.puts().length, 20);
    seq.seq.stopSeqProgram();
});

test("a PV that changes together with the end of a delay() is not overlooked by the conditions after it", async () => {
    for (const condition of ['value_of("stop") == 1', 'value_is_changed("stop")']) {
        const start = async (action, seconds) => {
            const seq = await open(`connect("stop", "beat"); ss a { state s { when (delay(${seconds})) { ${action} } state s  when (${condition}) { caput("stopped", 1); } state t } state t { } }`, { stop: 0, beat: 0 });
            const update = connectPvs(seq);
            await seq.run();
            return { ...seq, update };
        };
        const during = await start('caput("tick", 1); await delay(0.5);', 1);
        await pass(1.2);
        await during.update("stop", 1);
        await pass(5);
        assert.deepEqual(during.puts(), ["tick=1", "stopped=1"], condition);
        during.seq.stopSeqProgram();

        // the timer of the browser is late
        const late = await start('caput("tick", 1);', 1);
        clockOffset += 1000;
        await late.update("stop", 1);
        await pass(5);
        assert.deepEqual(late.puts(), ["tick=1", "stopped=1"], condition);
        late.seq.stopSeqProgram();

        // the delay is shorter than the way of the new values
        const fast = await start('caput("beat", 1 - value_of("beat")); await delay(0.05);', 0.05);
        await pass(1);
        await fast.update("stop", 1);
        await pass(0.5);
        assert.equal(fast.puts().at(-1), "stopped=1", condition);
        fast.seq.stopSeqProgram();
    }
});

test("a new alarm during the action of a transition to the same state is not forgotten", async () => {
    const seq = await open(`connect("x"); ss a { state s { when (severity_of("x") == 3) { caput("close", 1); } state t  when (value_of("x") > 3) { caput("y", 1); await delay(2); } state s } state t { } }`, { x: 5 });
    const severities = { x: 0 };
    seq.root.getChannelsManager().getWidgetSeverity = name => severities[name];
    await seq.change({ x: 5 });
    await seq.run();
    await pass(0.5);
    await seq.change({ x: 5 });
    await pass(20);
    assert.deepEqual(seq.puts(), ["y=1"], "neither the value nor the alarm is new");
    await seq.change({ x: 6 });
    await pass(1);
    severities.x = 3;
    await seq.change({ x: 6 });
    await pass(2.1);
    assert.deepEqual(seq.puts(), ["y=1", "close=1"]);
    seq.seq.stopSeqProgram();
});

test("two states that take turns with delay() keep their pace", async () => {
    const seq = await open(`ss a { state on { when (delay(1)) { caput("lamp", 0); } state off } state off { when (await delay(0.5)) { caput("lamp", 1); } state on } }`);
    await seq.run();
    await pass(6.02);
    assert.deepEqual(seq.puts(), Array(4).fill(["lamp=0", "lamp=1"]).flat());
    seq.seq.stopSeqProgram();
});

test("delay() in a transition to the same state keeps its time when the action writes a PV of the program", async () => {
    const count = async (value, refusing) => {
        const seq = await open(`connect("pv"); global.n = 0;
            ss a { state s { when (delay(0.2)) { global.n++; caput("pv", ${value}); } state s } }`, { pv: 7 });
        connectPvs(seq, refusing);
        await seq.run();
        await pass(4.1);
        seq.seq.stopSeqProgram();
        return seq.puts().length;
    };
    assert.equal(await count("global.n"), 20, "each write changes the PV");
    assert.equal(await count("7"), 20, "the PV has this value already, no update comes");
    // the program waits up to 1 s for the update
    assert.equal(await count("8", ["pv"]), 4, "the PV does not accept the value");
});

test("value_is_changed() in a function of the preamble answers for the state set that calls the function", async () => {
    for (const call of ["global.changed()", "await global.changed()", "(await 1) && global.changed()"]) {
        const seq = await open(`connect("x", "y"); global.changed = () => value_is_changed("x");
            ss a { state s { when (${call}) { caput("a", 1); } state s } }
            ss b { state s { when (global.changed()) { caput("b", 1); } state t } state t { when (global.changed()) { caput("b", 2); } state s } }`, { x: 0, y: 0 });
        await seq.run();
        assert.deepEqual(seq.puts(), []);
        await seq.change({ x: 1 });
        assert.deepEqual(seq.puts().sort(), ["a=1", "b=1"], call);
        await seq.change({ y: 1 });
        assert.deepEqual(seq.puts(), [], call);
        await seq.change({ x: 2 });
        assert.deepEqual(seq.puts().sort(), ["a=1", "b=2"], call);
        assert.equal(seq.program.getStatus(), "running");
        seq.seq.stopSeqProgram();
    }
});

test("a number other than 0 is true in a condition, a text is not", async () => {
    const isTrue = async (condition, values) => {
        const seq = await open(`ss a { state s { when (${condition}) { } state t } state t { } }`, values);
        await seq.run();
        const [state] = seq.states();
        seq.seq.stopSeqProgram();
        return state === "t";
    };
    for (const condition of ['value_of("flag")', "true", "2 && 3", "-0.5", "await 1", 'value_of("flag") && delay(0)']) {
        assert.equal(await isTrue(condition, { flag: 1 }), true, condition);
    }
    // "OFF" is what value_of() gives for an enum PV, and a PV without a value makes a calculation NaN
    for (const condition of ['value_of("flag")', 'value_of("flag") - 1', "0", "-0", "0 / 0", '"1"', '"OFF"', "[1]", "{}", "null", "undefined"]) {
        assert.equal(await isTrue(condition, {}), false, condition);
    }
    assert.equal(await isTrue('value_of("switch")', { switch: "OFF" }), false);
});

for (const [name, helper, action] of [
    ["a helper function", 'async () => { await caput("slow", 1); caput("next", 1); }', "await global.help();"],
    ["an action", '() => caput("next", 1)', 'await caput("slow", 1); await global.help();'],
]) {
    test(`${name} that waits for the end of a write does not go on after Stop and Run`, async () => {
        const seq = await open(`global.help = ${helper}; ss a { state s { when (true) { ${action} } state t } state t { } }`);
        await seq.run();
        await pass(0.5);
        seq.seq.stopSeqProgram();
        await seq.run();
        assert.deepEqual(seq.puts(), ["slow=1", "slow=1"]);
        await pass(0.75); // the end of the first write
        assert.deepEqual(seq.puts(), []);
        await pass(0.5);
        assert.deepEqual(seq.puts(), ["next=1"]);
        seq.seq.stopSeqProgram();
    });
}

test("an error in a condition is shown once and the next PV event checks again", async () => {
    const seq = await open(`connect("pv");
        ss a { state s { when (value_of("pv").length > 3) { caput("out", 1); } state t } state t { } }
        ss b { state s { entry { caput("b", 1); } } }`);
    await seq.run();
    assert.deepEqual(seq.puts(), ["b=1"]);
    await seq.change({ pv: undefined });
    assert.deepEqual(seq.log(), ["Error in state set a, state s: TypeError: Cannot read properties of undefined (reading 'length')"]);
    await seq.change({ pv: "ready" });
    assert.deepEqual(seq.puts(), ["out=1"]);
    seq.seq.stopSeqProgram();
});

test("an action that fails is not repeated until the program is started again", async () => {
    const seq = await open(`connect("pv");
        ss a { state s { when (true) { caput("step", 1); value_of("pv").toFixed(1); caput("done", 1); } state t } state t { } }
        ss empty { }`);
    await seq.run();
    await seq.change({ pv: undefined });
    assert.deepEqual(seq.puts(), ["step=1"]);
    assert.equal(seq.log().length, 2);
    assert.ok(seq.log().some(line => line.includes("the program is started again")));
    assert.ok(seq.log().includes("No Seq State defined in state set empty"));
    await seq.change({ pv: 5 });
    assert.deepEqual(seq.puts(), []);
    seq.seq.stopSeqProgram();
    await seq.run();
    assert.deepEqual(seq.puts(), ["step=1", "done=1"]);
    seq.seq.stopSeqProgram();
});

test("too many state switches stop the program, and it can be started again", async () => {
    const seq = await open(`ss a { state s { when (true) { caput("x", 1); } state t } state t { when (true) { } state s } }`);
    for (let i = 0; i < 2; i++) {
        await seq.run();
        await pass(1);
        assert.equal(seq.program.getStatus(), "stopped");
        assert.equal(seq.puts().length, 151);
        assert.match(seq.boxes.pop(), /more than 300 state switches/);
        assert.deepEqual(seq.green(), []);
    }
});

test("a few state switches do not stop the program after the clock was set back", async t => {
    const seq = await open(`ss a { state s { when (false) { } state s } }`);
    await seq.run();
    let elapsed = 0;
    t.mock.method(performance, "now", () => elapsed);
    const clock = Date.now();
    t.mock.method(Date, "now", () => clock + elapsed - (elapsed > 5000 ? 3600e3 : 0));
    for (; elapsed < 400e3; elapsed += 1000) seq.program.increaseStateSwitchCount();
    assert.deepEqual([seq.program.getStatus(), seq.program.getStateSwitchCount(), seq.boxes], ["running", 11, []]);
    seq.seq.stopSeqProgram();
});

test("entry, exit and conditions are built from their own code", async () => {
    const seq = await open(`ss a {
        state s1 { when () { } state s2 exit { print("bye"); } }
        state s2 { entry { print("hello"); } when (false) { } state nowhere exit { print("end"); } }
    }`);
    assert.deepEqual(seq.boxes, []);
    const [s1, s2] = seq.program.getStateSets()[0].getStates();
    assert.match(s1.getContentStr(), /exit \{\n    print\("bye"\);\n\}/);
    assert.match(s2.getContentStr(), /entry \{\n    print\("hello"\);\n\}\n\nexit \{\n    print\("end"\);\n\}/);
    assert.deepEqual(seq.log(), ['State set a, state s2: the next state "nowhere" does not exist, this transition is ignored']);
    await seq.run();
    assert.deepEqual(seq.states(), ["s2"]);
    assert.deepEqual(seq.log().slice(0, 2), ["hello", "bye"]);
    seq.seq.stopSeqProgram();
});

test("a syntax error leaves no part of the program", async () => {
    const seq = await open(`ss a { state s { entry { caput("x", 1); } } }\nss b { state s { entry { caput(; } } }`);
    assert.equal(seq.boxes.length, 1);
    await seq.run();
    assert.deepEqual(seq.puts(), []);
    assert.equal(seq.program.getStateSets().length, 0);
});

test("the graph gets only the colors that change, and a selection keeps the marks", async () => {
    const seq = await open(`connect("x");
        ss a { state s1 { when (value_of("x") == 2) { } state s2 } state s2 { when (value_of("x") == 3) { } state s1 } }
        ss b { state s3 { } }`, { x: 1 });
    await seq.run();
    const { nodes, edges } = seq.seq.networkData;
    const events = [];
    nodes.on("update", (_, { data }) => events.push(...data));
    edges.on("update", (_, { items }) => events.push(...items));
    await seq.change({ x: 1 });
    assert.deepEqual(events, []);
    await seq.change({ x: 2 });
    assert.equal(events.length, 3); // two states and one transition
    assert.ok(events.every(item => item.physics === undefined));
    const s2 = nodes.get().find(node => node.label === "s2").id;
    seq.seq.handleClickEdge({ nodes: [s2], edges: [] }, false);
    assert.deepEqual(seq.greenEdges(), ['[1] (value_of("x") == 2)']);
    assert.deepEqual(edges.get().map(edge => edge.color.highlight), ["rgba(255,0,255,1)", "rgba(255,0,0,1)"]);
    seq.seq.handleClickEdge({ nodes: [12345], edges: [] });
    seq.seq.stopSeqProgram();
});

test("the log keeps the newest lines", async () => {
    const seq = await open("");
    for (let i = 0; i < 5010; i++) seq.program.prependLog(`line ${i}`);
    assert.equal(seq.log().length, 5000);
    assert.equal(seq.log()[0], "line 5009");
    assert.equal(seq.program.getLogLineCount(), 5010);
});

test("Copy Log works, also in a browser without a clipboard", async t => {
    const seq = await open("");
    seq.program.prependLog("one");
    seq.program.prependLog("two");
    const { find } = mount(t, seq.seq._logPanel._Element);
    find("div", ({ children }) => children === "Show Log").onClick();
    const copy = async clipboard => {
        Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard } });
        find("div", ({ children }) => children === "Copy Log").onClick();
        await nextTurn();
    };
    const page = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    t.after(() => Object.defineProperty(globalThis, "navigator", page));
    // an error that nobody handles would end this test
    await copy(undefined);
    await copy({ writeText: async () => { throw new Error("refused"); } });
    let copied;
    await copy({ writeText: async text => { copied = text; } });
    assert.match(copied, /^\[.*\] two\n\[.*\] one$/);
});

test("an edit of the code is one undo step", async () => {
    const seq = await open("ss a { state s { } }");
    seq.seq.getText().seqContent = "ss b { state s { } }";
    seq.seq.registerSeqContent();
    seq.seq.registerSeqContent();
    assert.equal(seq.history.getModified(), true);
    assert.equal(seq.history.popTdl().SeqGraph_1.text.seqContent, "ss a { state s { } }");
    assert.equal(seq.history.popTdl(), undefined);
});

test("code that is saved while it is being edited is not modified afterwards", async () => {
    const seq = await open("ss a { state s { } }");
    seq.seq.getText().seqContent = "ss b { state s { } }";
    await new DisplayWindowFile(seq.root.getDisplayWindowClient()).saveTdl("/a.tdl");
    assert.equal(seq.requests.at(-1).event, "save-tdl-file");
    seq.history.finishSaving(seq.requests.at(-1).data.saveId);
    seq.seq.registerSeqContent(); // the text area loses the focus
    assert.equal(seq.history.getModified(), false);
    assert.equal(seq.history.popTdl().SeqGraph_1.text.seqContent, "ss a { state s { } }");
});

test("the emulation mode is saved with the display and is one undo step", async () => {
    const snl = "program p\nss a { int i; state s { when (i && delay(1)) { i = pvPut(x); } exit } }";
    const seq = await open("");
    assert.equal(seq.seq.getEmulateMode(), false, "an old display has no such field");
    assert.equal("emulateMode" in JSON.parse(JSON.stringify(seq.seq.getTdlCopy(false).text)), false);
    await seq.rebuild(snl);
    assert.equal(seq.boxes.length, 1);
    seq.seq.setEmulateMode(true);
    assert.equal(seq.history.getModified(), true);
    assert.equal(seq.seq.getTdlCopy(false).text.emulateMode, true);
    assert.notEqual(seq.history.popTdl().SeqGraph_1.text.emulateMode, true);

    const saved = await open(snl, {}, { emulateMode: true });
    assert.deepEqual(saved.boxes, []);
    assert.equal(saved.seq.getEmulateMode(), true);
    assert.equal(saved.seq.networkData.edges.length, 1);
});

test("in emulation mode a transition with 'exit' leads to an end node", async () => {
    const seq = await open(`ss a {
            state s1 { when (x) { stop(); } exit  when (delay(1)) { } state s2 }
            state s2 { when (y) { } exit exit { bye(); } }
        }
        ss b { state s3 { when () { } state s3 } }
        exit { done(); }`, {}, { emulateMode: true });
    assert.deepEqual(seq.boxes, []);
    const { nodes, edges } = seq.seq.networkData;
    assert.deepEqual(nodes.get().map(node => node.label), ["s1", "s2", "exit", "s3"]);
    const [s1, s2, end, s3] = nodes.get();
    assert.deepEqual(edges.get().map(({ from, to, label }) => [from, to, label]), [
        [s1.id, end.id, "[1] (x)"], [s1.id, s2.id, "[2] (delay(1))"], [s2.id, end.id, "[1] (y)"], [s3.id, s3.id, "[1] ()"],
    ]);
    assert.match(s1.content, /when \(x\) \{\n    stop\(\);\n\} exit\n/);
    assert.match(end.content, /^\/\/ ----- conditions that end the program -----\n\n\/\/ ----- state s1 -----\n\nwhen \(x\)[^]*state s2 -----\n\nwhen \(y\)/);
});

test("the height of the log follows the position of the mouse", async () => {
    const seq = await open("");
    const before = listenerCount("mousemove");
    const heights = [];
    const press = button => seq.seq._logPanel.handleMouseDownOnTitle({ button, clientX: 0, clientY: 400 }, 200, height => heights.push(height));
    for (const button of [1, 2]) press(button);
    assert.equal(listenerCount("mousemove"), before, "the other buttons are for the page");
    press(0);
    // in a window with 200 % zoom movementY is twice as large
    fire("mousemove", { clientY: 380, movementY: -40 });
    fire("mousemove", { clientY: 370, movementY: -20 });
    fire("mousemove", { clientY: 0 });
    fire("mousemove", { clientY: 590 });
    fire("mousemove", { clientY: 410 });
    assert.deepEqual(heights, [220, 230, 360, 40, 190]);
    fire("mouseup", { clientY: 410 });
    assert.equal(listenerCount("mousemove"), before);

    // the page has not seen the release
    press(0);
    fire("mousemove", { clientX: 0, clientY: 430, buttons: 0 });
    assert.deepEqual([heights.length, listenerCount("mousemove")], [5, before]);
    // another display comes while the title is dragged
    press(0);
    seq.root.dispose();
    assert.equal(listenerCount("mousemove"), before);
});

test("a Seq Graph adds no listener to the window", async () => {
    const before = listenerCount("mousedown");
    const seq = await open("");
    assert.equal(listenerCount("mousedown"), before);
    seq.root.dispose();
});

/** A promise that the user's code can wait for as "gate", and the function that ends the wait. */
const openGate = t => {
    const { promise, resolve } = Promise.withResolvers();
    globalThis.gate = promise;
    t.after(() => delete globalThis.gate);
    return async value => { resolve(value); await nextTurn(); };
};

test("a function of the preamble works for the state set that has called it across waits", async () => {
    for (const wait of [
        "await delay(0.5);",
        'await caput("slow", 1);',
        "const wait = async () => { await delay(0.5); }; await wait();",
        "await new Promise(resolve => setTimeout(resolve, 500));",
        "try { await new Promise((_, reject) => setTimeout(reject, 500)); } catch { }",
    ]) {
        const seq = await open(`connect("x"); global.isChanged = async () => { ${wait} return value_is_changed("x"); };
            ss a { state s { when (value_of("x") == 1 && await global.isChanged()) { caput("a", 1); } state t } state t { } }
            ss b { state s { when (value_is_changed("x")) { caput("b", 1); } state t } state t { when (value_is_changed("x")) { caput("b", 2); } state s } }`, { x: 0 });
        await seq.change({ x: 0 });
        await seq.run();
        await seq.change({ x: 1 });
        await pass(2);
        assert.deepEqual(seq.puts().filter(put => !put.startsWith("slow")), ["b=1", "a=1"], wait);
        assert.deepEqual(seq.states(), ["t", "t"]);
        seq.seq.stopSeqProgram();
    }
});

test("the values in 'global' and the functions of the preamble survive Stop and Run", async () => {
    const seq = await open(`global.count = 0; global.write = async () => { global.count++; await delay(0.1); caput("x", global.count); };
        ss a { state s { entry { await global.write(); } } }`);
    for (const expected of ["x=1", "x=2"]) {
        await seq.run();
        await pass(0.2);
        assert.deepEqual(seq.puts(), [expected]);
        seq.seq.stopSeqProgram();
    }
});

test("the user's code runs as it is written", async () => {
    const seq = await open(`global.later = async value => value;
        ss a { state s { entry {
            for await (const value of [1, global.later(2)]) print(value);
            print(await 1 + await global.later(2) * 2);
            print(\`\${[\`please await b now\`].join()}\`);
            if (true) /await b/.test("await b") && print("found");
        } } }`);
    await seq.run();
    await pass(0.1);
    assert.deepEqual(seq.log().reverse(), ["1", "2", "5", "please await b now", "found"]);
    seq.seq.stopSeqProgram();
});

test("guarded awaits keep expression boundaries, names, and template interpolation", async () => {
    const seq = await open(`ss a { state s { entry {
        const __seqWait = 2;
        const values = { await: 5 };
        const twice = async n => n * 2;
        print(await (await twice(__seqWait) + 1) * 3);
        print(await await twice(values.await));
        print(\`answer \${await twice(3)}\`);
        if (true) /[}]/.test("}") && print("await matches");
    } } }`);
    await seq.run();
    assert.deepEqual(seq.log().reverse(), ["15", "10", "answer 6", "await matches"]);
    seq.seq.stopSeqProgram();
});

test("helper bindings preserve parameters, local names, strict code and shared functions", async () => {
    const seq = await open(`
        const __seqCapture = 2;
        global.send = n => caput("out", n);
        global.object = async ({print}, delay = 1) => ({ result: await /* a */ print + delay + __seqCapture });
        global.check = function (x) {
            "use strict"
            const caput = n => n * 2;
            return this === undefined && new.target === undefined && caput(x) === 8;
        };
        ss a { state s { entry {
            const check = global.check;
            global.copy ??= global.send;
            if (check(4)) global.copy((await global.object({ print: 5 })).result);
        } } }
    `);
    for (let i = 0; i < 2; i++) {
        await seq.run();
        assert.deepEqual(seq.puts(), ["out=8"]);
        seq.seq.stopSeqProgram();
    }
});

test("a preamble function keeps its identity in values and in callback registrations", async () => {
    const seq = await open(`
        function send() { caput("unregistered", 1); }
        const identity = x => x;
        global.send = send;
        global.check = () => {
            const callbacks = new Set();
            callbacks.add(send);
            print(callbacks.has(send));
            print(new Map([[send, true]]).get(send));
            print(identity(send) === send);
            const target = new EventTarget();
            target.addEventListener("fire", send);
            target.removeEventListener("fire", global.send);
            target.dispatchEvent(new Event("fire"));
        };
        ss a { state s { entry { global.check(); } } }
    `);
    await seq.run();
    assert.deepEqual(seq.boxes, []);
    assert.deepEqual(seq.log(), ["true", "true", "true"]);
    assert.deepEqual(seq.puts(), []);
    seq.seq.stopSeqProgram();
});

test("a failed preamble releases channels it connected", async () => {
    const seq = await open('connect("FIRST"); await delay(0.3); throw new Error("stop");');
    const channels = seq.root.getChannelsManager();
    assert.ok(channels.findChannel("FIRST"));
    await pass(0.5);
    assert.equal(channels.findChannel("FIRST"), undefined);
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), []);
    assert.equal(seq.boxes.length, 1);
});

test("a program that cannot be built does not run, and its preamble cannot write any more", async t => {
    const release = openGate(t);
    const preamble = 'void (async () => { await gate; caput("x", 1); })();';
    const seq = await open(`${preamble} caput("early", 1); ss a { state s { entry { caput(; } } }`);
    assert.deepEqual(seq.puts(), [], "the states are compiled before the preamble runs");
    await seq.rebuild(`${preamble} missing(); ss a { state s { entry { caput("entry", 1); } } }`);
    assert.equal(seq.boxes.length, 2);
    await release();
    await seq.run();
    assert.deepEqual(seq.puts(), []);
    assert.equal(seq.program.getStatus(), "stopped");
    assert.equal(seq.boxes[2], seq.boxes[1], "Run tells why there is no program");
    await seq.rebuild('ss a { state s { entry { caput("entry", 1); } } }');
    await seq.run();
    assert.deepEqual(seq.puts(), ["entry=1"]);
    seq.seq.stopSeqProgram();
});

test("Run that waits for the preamble does not start the program after a change to the emulation mode", async t => {
    const release = openGate(t);
    const seq = await open('await gate; ss a { state s { entry { caput("x", 2); } } }');
    await seq.run();
    seq.seq.setEmulateMode(true);
    await release();
    assert.equal(seq.program.getStatus(), "stopped");
    assert.deepEqual(seq.puts(), []);
});

test("Run tells in the log that the program was changed after the last build", async () => {
    const seq = await open('ss a { state s { entry { caput("x", 2); } } }');
    await seq.run();
    assert.deepEqual(seq.log(), []);
    seq.seq.stopSeqProgram();
    seq.seq.getText().seqContent = 'ss a { state s { entry { caput("y", 8); } } }';
    await seq.run();
    assert.deepEqual(seq.puts(), ["x=2", "x=2"]);
    assert.match(seq.log().join(), /changed after the last build/);
    seq.seq.stopSeqProgram();
});

for (const macro of ["$(S)", "${S}"]) {
    test(`an edited macro ${macro} counts from the next build on, until then the program stays with its PVs`, async () => {
        const seq = await open(`connect("T:${macro}", "go"); ss a {
            state s { entry { print(value_of("T:${macro}")); } when (value_of("go") == 1) { connect("U:${macro}"); caput("T:${macro}", 42); } state t }
            state t { } }`, { "T:SET": 14, "T:WORD": 23, go: 1 });
        const macros = seq.seq.getMacros().getArr();
        const connected = () => [...seq.root.getChannelsManager().getChannels().keys()].sort();
        macros.push(["S", "SET"]);
        await seq.rebuild();
        // the table in "Edit Program Code" changes the macros in place
        macros[0][1] = "WORD";
        await seq.run();
        assert.deepEqual(seq.puts(), ["T:SET=42"]);
        assert.deepEqual(connected(), ["ca://T:SET", "ca://U:SET", "ca://go"]);
        assert.equal(seq.log()[0], "14");
        assert.match(seq.log()[1], /changed after the last build/);
        await seq.rebuild();
        await seq.run();
        assert.deepEqual(seq.puts(), ["T:WORD=42"]);
        assert.deepEqual(connected(), ["ca://T:WORD", "ca://U:WORD", "ca://go"]);
        assert.equal(seq.log()[0], "23");
        seq.seq.stopSeqProgram();
    });
}

test("the log tells when two states of a state set have the same name", async () => {
    const seq = await open(`ss a { state s { when (false) { } state t }  state s { when (true) { caput("x", 9); } state t }  state t { } }
        ss b { state s { } }`);
    assert.deepEqual(seq.boxes, []);
    assert.deepEqual(seq.log(), ['State set a: there is more than one state "s", the first one gets the transitions of all of them']);
    await seq.run();
    assert.deepEqual(seq.puts(), ["x=9"]);
    assert.deepEqual(seq.states(), ["t", "s"]);
    seq.seq.stopSeqProgram();

    const blocks = await open('ss a { state s { entry { caput("x", 1); } entry { caput("x", 2); } } }');
    assert.match(blocks.log().join(), /State set a, state s: only the first entry block is used/);
    await blocks.run();
    assert.deepEqual(blocks.puts(), ["x=1"]);
    blocks.seq.stopSeqProgram();
});

test("an alarm of a PV that a waiting action has written is not forgotten", async () => {
    const seq = await open(`connect("x", "y"); ss a { state online {
        when (severity_of("x") == 3) { caput("close", 1); } state alarm
        when (value_is_changed("y")) { caput("x", 8); await delay(0.3); } state online } state alarm { } }`, { x: 0, y: 0 });
    const update = connectPvs(seq, ["x"]);
    const severities = { x: 0 };
    seq.root.getChannelsManager().getWidgetSeverity = name => severities[name];
    await update("x", 0);
    await seq.run();
    await update("y", 1);
    await pass(0.1);
    severities.x = 3;
    await seq.change({ x: 0 });
    await pass(3);
    assert.deepEqual(seq.puts(), ["x=8", "close=1"]);
    assert.deepEqual(seq.states(), ["alarm"]);
    seq.seq.stopSeqProgram();
});

for (const condition of ['severity_of("x") == 3', 'value_of("x") == 8']) {
    test(`the other conditions see what a waiting action has written: when (${condition})`, async () => {
        const seq = await open(`connect("x", "go"); ss a { state online {
            when (${condition}) { caput("close", 1); } state alarm
            when (value_is_changed("go")) { caput("x", 8); await delay(0.3); } state online } state alarm { } }`, { x: 0, go: 0 });
        const update = connectPvs(seq);
        // the IOC sends the alarm together with the value
        seq.root.getChannelsManager().getWidgetSeverity = name => name === "x" && seq.values.x === 8 ? 3 : 0;
        await seq.run();
        await update("go", 1);
        await pass(3);
        assert.deepEqual(seq.puts(), ["x=8", "close=1"]);
        assert.deepEqual(seq.states(), ["alarm"]);
        seq.seq.stopSeqProgram();
    });
}

test("two waiting actions that undo each other run once for each update from outside", async () => {
    const seq = await open(`connect("x", "go"); ss a { state s {
        when (value_of("x") == 1) { caput("x", 0); await delay(0.3); } state s
        when (value_of("go") == 1) { caput("x", 1); await delay(0.3); } state s } }`, { x: 0, go: 0 });
    const update = connectPvs(seq);
    await seq.run();
    for (let i = 0; i < 2; i++) {
        await update("go", 1);
        await pass(30);
        assert.deepEqual(seq.puts(), ["x=1", "x=0"]);
    }
    seq.seq.stopSeqProgram();
});

test("a waiting action whose condition stays true is only repeated when the delay() beside it ends", async () => {
    const seq = await open(`connect("x", "go"); ss a { state s {
        when (value_of("go") == 1) { caput("x", value_of("x") + 1); await delay(0.5); } state s
        when (delay(5)) { } state s } }`, { x: 0, go: 0 });
    const update = connectPvs(seq);
    await seq.run();
    await update("go", 1);
    await pass(5.4);
    assert.deepEqual(seq.puts(), ["x=1"]);
    await pass(0.1);
    assert.deepEqual(seq.puts(), ["x=2"]);
    seq.seq.stopSeqProgram();
});

for (const [name, before, after] of [
    ["another PV has changed", 'when (value_is_changed("other"))', ""],
    ["its state is entered again", "when (delay(5)) { global.again = true; } state t  when (global.again)", "state t { when (delay(1)) { } state s }"],
]) {
    test(`a waiting action whose condition stays true runs again when ${name}, also after another waiting action`, async () => {
        const seq = await open(`connect("go", "other", "x", "y"); ss a { state s {
            ${before} { global.again = false; caput("y", 1); await delay(0.3); } state s
            when (value_of("go") == 1) { caput("x", value_of("x") + 1); await delay(0.3); } state s } ${after} }`, { go: 0, other: 0, x: 0, y: 0 });
        const update = connectPvs(seq);
        await seq.run();
        await pass(2);
        seq.puts();
        await update("go", 1);
        await pass(0.5);
        if (after === "") await update("other", 1);
        await pass(10);
        assert.deepEqual(seq.puts(), ["x=1", "y=1", "x=2"]);
        seq.seq.stopSeqProgram();
    });
}

test("a change of a PV during an action counts when the write of the action was refused", async () => {
    const seq = await open(`connect("x", "y"); ss a { state s {
        when (value_of("x") == 5) { caput("close", 1); } state t
        when (value_is_changed("y")) { caput("x", 8); await delay(0.3); } state s } state t { } }`, { x: 0, y: 0 });
    const update = connectPvs(seq);
    const write = seq.root.getChannelsManager().put;
    seq.root.getChannelsManager().put = async (name, value) => name === "x" ? false : write(name, value);
    await seq.run();
    await update("y", 1);
    await pass(0.1);
    await update("x", 5);
    await pass(3);
    assert.deepEqual(seq.puts(), ["close=1"]);
    seq.seq.stopSeqProgram();
});

test("the channel of the sidebar is saved, the channels of the program are not", async () => {
    const seq = await open('connect("x", "y"); ss a { state s { } }');
    seq.setMode(editing);
    seq.seq.getChannelNamesLevel0().push("ALARM");
    assert.deepEqual(seq.seq.getTdlCopy(false).channelNames, ["ALARM"]);
    await seq.setMode(operating);
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), ["ALARM", "x", "y"]);
    assert.deepEqual(seq.seq.getTdlCopy(false).channelNames, ["ALARM"]);
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), ["ALARM", "x", "y"]);
});

test("a macro without a name does not replace empty braces", async () => {
    const seq = await open("");
    seq.seq.getMacros().getArr().push(["", ""], ["N", "1"]);
    assert.equal(seq.seq.replaceMacros("ss a{state t{}} {N}"), "ss a{state t{}} 1");
});

test("connect() in a state connects the PV", async () => {
    const seq = await open(`connect("x"); ss a { state s { entry { connect("k", "x"); } when (value_is_changed("k")) { caput("y", 1); } state t } state t { } }`, { x: 0, k: 1 });
    const channels = seq.root.getChannelsManager();
    assert.equal(channels.findChannel("k"), undefined);
    await seq.run();
    assert.ok(channels.findChannel("k").getWidgetKeys().has("SeqGraph_1"));
    await seq.change({ k: 2 });
    assert.deepEqual(seq.puts(), ["y=1"]);
    seq.seq.stopSeqProgram();
    await seq.rebuild("ss a { state s { } }");
    assert.deepEqual(seq.seq.getChannelNamesLevel0(), []);
});

test("a PV with the name delay does not repeat a condition", async () => {
    const seq = await open(`connect("motor:delay"); ss a { state s { when ((caput("x", 1), value_of("motor:delay") === 1)) { } state s } }`, { "motor:delay": 1 });
    await seq.run();
    assert.deepEqual(seq.puts(), ["x=1"]);
    seq.seq.stopSeqProgram();
});

test("delay() can be longer than a timer of the browser", async () => {
    const run = new SeqRun();
    let isOver = false;
    void run.delay(30 * 24 * 3600).then(() => isOver = true);
    const longest = 2 ** 31 - 1;
    for (const [ms, expected] of [[longest, false], [30 * 24 * 3600 * 1000 - longest - 1, false], [1, true]]) {
        mock.timers.tick(ms);
        await nextTurn();
        assert.equal(isOver, expected);
    }
});

test("a helper in an object, a class or a closure belongs to the present run, also after Stop and Run", async () => {
    const preamble = `connect("GO", "OUT");
        const makeSetter = name => value => caput(name, value);
        global.valve = { open: async () => { caput("object", 1); await delay(0.2); caput("after", 1); } };
        global.setter = makeSetter("closure");
        class Pump { start() { return caput("class", 1); } }
        global.pump = new Pump();`;
    const seq = await open(`${preamble} ss a { state s { entry { await global.valve.open(); global.setter(1); global.pump.start(); print("done"); } when (false) { } state s } }`);
    for (const run of ["first", "second", "third"]) {
        await seq.run();
        await pass(1);
        assert.deepEqual(seq.puts(), ["object=1", "after=1", "closure=1", "class=1"], `${run} run`);
        seq.seq.stopSeqProgram();
        await pass(1);
    }
    assert.deepEqual([seq.log(), seq.boxes], [["done", "done", "done"], []]);
});

test("the write of a helper in an object does not start its own action again", async () => {
    const program = `connect("go", "out"); global.io = { set: value => caput("out", value) };
        ss a { state s { when (value_is_changed("go") || value_is_changed("out")) { global.io.set(value_of("out") + 1); await delay(0.3); } state s } }`;
    const seq = await open(program, { go: 0, out: 0 });
    const update = connectPvs(seq);
    await seq.run();
    await update("go", 1);
    await pass(10);
    assert.deepEqual(seq.puts(), ["out=1"]);
    seq.seq.stopSeqProgram();
});

test("an error in the JavaScript of a program is told in the words of the browser", async () => {
    const seq = await open(`ss a { state s { entry { await delay(1; } when (false) { } state s } }`);
    await seq.run();
    assert.match(seq.boxes.join(), /missing \) after argument list/);
});

test("the functions that a helper returns work for the code that calls them, also in another run", async () => {
    const seq = await open(`connect("pos", "other"); global.makeMotor = pv => ({ changed: () => value_is_changed(pv), step: () => caput(pv, value_of(pv) + 1) });
        ss a { state s { entry { global.motor ??= global.makeMotor("pos"); } when (global.motor.changed()) { global.motor.step(); await delay(0.3); } state s } }`, { pos: 0, other: 0 });
    const update = connectPvs(seq);
    await seq.run();
    for (const value of [5, 10]) {
        await update("pos", value);
        for (let i = 0; i < 4; i++) {
            await pass(0.7);
            await update("other", value + i);
        }
        assert.deepEqual(seq.puts(), [`pos=${value + 1}`], "its own write does not start it again");
        seq.seq.stopSeqProgram();
        await seq.run();
        await pass(1);
        seq.puts();
    }
    seq.seq.stopSeqProgram();
});

test("a helper that is called behind delay() works for the state set that has waited", async () => {
    const seq = await open(`connect("jog", "pos"); global.motor = { step: () => caput("pos", value_of("pos") + 1) };
        ss a { state s { when (value_of("jog") == 1) { await delay(1).then(() => global.motor.step()); await delay(0.5); } state s } }
        ss b { state s { when (delay(0.3)) { } state s } }`, { jog: 0, pos: 0 });
    const update = connectPvs(seq);
    await seq.run();
    await update("jog", 1);
    await pass(20);
    assert.deepEqual(seq.puts(), ["pos=1"]);
    seq.seq.stopSeqProgram();
});

test("timers, loops and listeners of the preamble go on after Stop and Run", async () => {
    const seq = await open(`
        const sleep = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));
        const tick = () => { caput("timer", 1); setTimeout(tick, 1000); };
        setTimeout(tick, 1000);
        const poll = async () => { while (true) { await sleep(1); caput("loop", 1); } };
        poll();
        const bus = new EventTarget(), onFire = () => caput("event", 1);
        global.on = () => bus.addEventListener("fire", onFire);
        global.off = () => bus.removeEventListener("fire", onFire);
        global.fire = () => bus.dispatchEvent(new Event("fire"));
        Object.freeze(global);
        ss a { state s { entry { global.on(); global.on(); await delay(0.1); global.fire(); global.off(); global.fire(); } when (false) { } state s } }
    `);
    for (let i = 0; i < 3; i++) {
        await seq.run();
        await pass(2.6);
        const puts = seq.puts();
        assert.equal(puts.filter(put => put === "event=1").length, 1, puts.join());
        for (const name of ["timer=1", "loop=1"]) assert.ok(puts.filter(put => put === name).length >= 2, `${name} in run ${i + 1}: ${puts}`);
        seq.seq.stopSeqProgram();
        await pass(2);
        assert.deepEqual(seq.puts(), [], "nothing is written while the program is stopped");
    }
    assert.deepEqual(seq.boxes, []);
});
