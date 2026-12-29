const assert = require("node:assert/strict");
const { test } = require("node:test");
const { parseSeq } = require("../dist/rendererProcess/widgets/SeqGraph/SeqParser");
const { findInCode } = require("../dist/rendererProcess/widgets/SeqGraph/findInCode");

const oneState = body => `ss a { state s { ${body} } }`;
const parseState = (body, emulationMode = false) => parseSeq(oneState(body), emulationMode).stateSets[0].states[0];

test("a sequence is split into its preamble, state sets, states and code blocks", () => {
    const { preamble, stateSets } = parseSeq(`
        global.x = 1; // the first state set comes later
        connect("a");
        ss first {
            /* comment { */
            state one {
                option -t;
                entry { print("in"); }
                when (value_of("a") > (1 + 2)) { if (true) { caput("a", 0); } } state two
                exit { print("out"); }
            }
            state two { }
        }
        ss second { state only { when () { } state only } }
    `, false);
    assert.deepEqual(preamble.split("\n").map(line => line.trim()).filter(line => line), ["global.x = 1;", 'connect("a");']);
    assert.deepEqual(stateSets.map(({ name, states }) => [name, states.map(state => state.name)]), [["first", ["one", "two"]], ["second", ["only"]]]);
    const [one] = stateSets[0].states;
    assert.equal(one.entryBlocks[0].action.trim(), 'print("in");');
    assert.equal(one.exitBlocks[0].action.trim(), 'print("out");');
    assert.equal(one.conditions[0].booleanCondition, '(value_of("a") > (1 + 2))');
    assert.match(one.conditions[0].action, /^if \(true\) \{caput\("a", 0\);/);
    assert.equal(one.conditions[0].nextState, "two");
    assert.equal(stateSets[1].states[0].conditions[0].booleanCondition, "()");
});

test("strings may contain comment signs, braces and brackets", () => {
    for (const string of ['"loc://x"', "'pva://x'", '"/* x */"', '"}"', '"{"', '"(:"', '")"', "`}\n)`", '"\\"}"', "'\"}'"]) {
        for (const emulationMode of [false, true]) {
            const condition = parseState(`when (value_of(${string}) > 1) { caput(${string}, 1); } state s`, emulationMode).conditions[0];
            assert.equal(condition.booleanCondition, `(value_of(${string}) > 1)`);
            assert.equal(condition.action.trim(), `caput(${string}, 1);`);
        }
    }
    assert.equal(parseSeq(`connect("loc://x", "pva://y"); // don't stop\nglobal.a = 1;`, false).preamble, 'connect("loc://x", "pva://y"); \nglobal.a = 1;');
});

test("a comment separates the words around it", () => {
    const { conditions, entryBlocks } = parseSeq("ss/* set */a { state/*\n*/s { entry { x = x +/* add */+1; } when (x /* || y\n */ > 1) { } state s } }", false).stateSets[0].states[0];
    assert.equal(entryBlocks[0].action.trim(), "x = x + +1;");
    assert.equal(conditions[0].booleanCondition, "(x   > 1)");
});

test("a regular expression may contain quotes, slashes and brackets, a division is not one", () => {
    for (const code of [
        String.raw`/"/.test(x)`, String.raw`x.replace(/[/"{(]/g, "")`, String.raw`list.some(y => /http:\/\/\)/.test(y))`,
        "(a) / 2 > 1 / b", "a[0] / 2 + 'x'.length / 3",
    ]) {
        for (const emulationMode of [false, true]) {
            const condition = parseState(`when (${code}) { x = ${code}; // half } "\n } state s`, emulationMode).conditions[0];
            assert.equal(condition.booleanCondition, `(${code})`);
            assert.equal(condition.action.trim(), `x = ${code};`);
        }
    }
});

test("only a state set ends the preamble", () => {
    const parsed = parseSeq("ssMax = 5;\nssId = 3;\nss\n  a\n{ state s { } }", false);
    assert.equal(parsed.preamble, "ssMax = 5;\nssId = 3;\n");
    assert.equal(parsed.stateSets[0].name, "a");
    assert.deepEqual(parseSeq('connect("a");\nconnect("b");', false), { preamble: 'connect("a");\nconnect("b");', stateSets: [] });
    assert.deepEqual(parseSeq("// nothing\n", false).stateSets, []);
    const sameLine = parseSeq('print(`\nss b {`); ss a { state s { } }', true);
    assert.equal(sameLine.preamble, "print(`\nss b {`); ");
    assert.deepEqual(sameLine.stateSets.map(({ name }) => name), ["a"]);
});

test("state declaration ranges address the unexpanded source, skipping comments, literals and other sets", () => {
    const code = [
        '// state idle {',
        'connect("{P}:x"); print(`PV ${value_of(`ca://${global.area}:LEVEL`)}`);',
        'ss first { state idle { entry { if (true) /[}]/.test("}"); } } }',
        'ss second { state /* header */ {STATE} {// a comment',
        ' } }',
    ].join("\n");
    const { preamble, stateSets } = parseSeq(code, false, [["P", "PREFIX"], ["STATE", "idle"]]);
    assert.ok(preamble.includes('connect("PREFIX:x")'));
    assert.ok(preamble.includes('`ca://${global.area}:LEVEL`'));
    assert.equal(stateSets[0].states[0].entryBlocks[0].action.trim(), 'if (true) /[}]/.test("}");');
    const { name, declaration } = stateSets[1].states[0];
    assert.equal(name, "idle");
    assert.equal(code.slice(declaration.start, declaration.end), "state /* header */ {STATE} {");
});

test("emulation still accepts a non-JavaScript preprocessor directive", () => {
    const parsed = parseSeq('#include "x.h"\nss sample { state idle { when () { pvPut(x); } exit } }', true);
    assert.equal(parsed.stateSets[0].states[0].conditions[0].nextState, null);
});

test("the emulation mode skips SNL statements, also when a name contains a keyword", () => {
    const code = `program valve("P=x")
        ss a {
            int pressure; char *message = "state"; double status;
            state one {
                string whenever;
                when (delay(1.0) && pressure > 3) { pvPut(message); } state two
            }
            state two { }
        }
        ss b { state only { } }`;
    assert.throws(() => parseSeq(code, false));
    const { stateSets } = parseSeq(code, true);
    assert.deepEqual(stateSets.map(({ name, states }) => [name, states.map(state => state.name)]), [["a", ["one", "two"]], ["b", ["only"]]]);
    assert.equal(stateSets[0].states[0].conditions[0].nextState, "two");
});

test("only the emulation mode knows 'exit' as the end of the program", () => {
    const code = `ss a { state s { when (delay(1)) { exit(0); } exit exit { bye(); } } }
        exit { if (x) { done(); } }`;
    const { stateSets } = parseSeq(code, true);
    const [{ conditions, exitBlocks }] = stateSets[0].states;
    assert.deepEqual(conditions.map(({ action, nextState }) => [action.trim(), nextState]), [["exit(0);", null]]);
    assert.equal(exitBlocks[0].action.trim(), "bye();");
    assert.equal(parseState("when (x) { } state exit_all", true).conditions[0].nextState, "exit_all");
    assert.throws(() => parseState("when (x) { } exiting", true));
    assert.throws(() => parseSeq(code, false));
    assert.throws(() => parseState("when (x) { } exit", false));
});

test("the code search takes the text as it is before it tries a regular expression", () => {
    const code = 'delay(1);\ncaput("x", 1);\nDELAY(2);';
    const find = (pattern, startPos = 0) => {
        const found = findInCode(code, pattern, startPos);
        return found && [found.start, code.slice(found.start, found.end)];
    };
    assert.deepEqual(find("delay("), [0, "delay("]);
    assert.deepEqual(find("delay(", 6), [25, "DELAY("]);
    assert.deepEqual(find('caput("x", 1)', 20), [10, 'caput("x", 1)']);
    assert.deepEqual(find("^caput.*;$"), [10, 'caput("x", 1);']);
    assert.deepEqual(find(/caput\(/), [10, "caput("]);
    assert.equal(find("a[0"), undefined);
});
