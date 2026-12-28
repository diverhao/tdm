const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { built } = require("./support/main.cjs");
const { DbdReader } = built("mainProcess/file/DbdReader");
const { DbParser } = built("mainProcess/file/DbParser");
const { FileReader } = built("mainProcess/file/FileReader");
const { StpConverter } = built("mainProcess/file/StpConverter");
const { parseDb } = FileReader;

test("the demo database has all its records and fields", () => {
    const records = parseDb(readFileSync(join(__dirname, "../src/test/tdmDemo/tdm-demo.db"), "utf8"));
    assert.equal(records.length, 7);
    assert.equal(records.reduce((sum, record) => sum + Object.keys(record).length - 2, 0), 29);
    assert.ok(records.every(record => record.RTYP && record.NAME));
});

test("database field values keep commas, brackets, quotes and comment signs", () => {
    assert.deepEqual(parseDb(`
        record(ai, "A:B") { # comment with "quote
            field(INP, "@asyn(PORT,0,1)TEMP")
            field(DESC, "Temp, \\"in\\" # record(ao, \\\\x)")
            field(CALC, "A?1:2,B")
            field(EGU,  "  C ")
            # field(PREC, "3")
            field(FLNK, "$(NEXT="C,D") CP")
        }`), [{
        RTYP: "ai", NAME: "A:B", INP: "@asyn(PORT,0,1)TEMP", DESC: `Temp, "in" # record(ao, \\x)`,
        CALC: "A?1:2,B", EGU: "  C ", FLNK: "$(NEXT=C,D) CP",
    }]);
});

test("the quoted value of a field has its blanks and escaped characters, names have none", () => {
    const [record, ...others] = parseDb(String.raw`
        record(calc, " C ") {
            field(CALC, " A+\x42 ") field(DESC, "A\tB\\n\'x\' \q\x4") field(EGU, "\xzm\101")
            field(INPA, {pva:{pv:"a\tb"}}) field(INPB, "$(P="x")\"") alias(" D ")
        }
        record(ai, "E") { field(DESC, "end\") }`);
    assert.deepEqual(record, {
        RTYP: "calc", NAME: "C", CALC: " A+B ", DESC: "A\tB\\n'x' q\x04", EGU: "zm101", INPA: String.raw`{pva:{pv:"a\tb"}}`, INPB: `$(P=x)"`,
    });
    // the quotation marks are not closed
    assert.deepEqual(others, [{ RTYP: "ai", NAME: "E", DESC: `end") }` }]);
});

test("records with aliases, info, macros, JSON links or without a body are found", () => {
    assert.deepEqual(parseDb([
        `record(ai,$(P)A){alias("X") info(archive, "Monitor, 1, VAL") field(DESC,$(D))}`,
        `grecord("bo", "B")`,
        `record(calc, "C") {`,
        `    field(INPA, {pva:{`,
        `        pv:"x", field:"y"}})`,
        `    field(SCAN, "1 second")`,
        `}`,
        `alias("C", "D")`,
        `record(ao, "E") { field(VAL, 5) }`,
    ].join("\r\n")), [
        { RTYP: "ai", NAME: "$(P)A", DESC: "$(D)" },
        { RTYP: "bo", NAME: "B" },
        { RTYP: "calc", NAME: "C", INPA: `{pva:{        pv:"x", field:"y"}}`, SCAN: "1 second" },
        { RTYP: "ao", NAME: "E", VAL: "5" },
    ]);
});

test("texts in single quotes, and square brackets in the name of a record, do not swallow the next record", () => {
    assert.deepEqual(parseDb([
        `record(ai,A) { field(INP,'B PP') field(DESC,'#1 "x" isn\\'t') }`,
        `record(ai,STATION[) { field(INP,"B PP") field(FLNK, {pva:{pv:'x)'}}) }`,
        `record(waveform,LAST) { field(INP, [1, 2]) }`,
    ].join("\n")), [
        { RTYP: "ai", NAME: "A", INP: "B PP", DESC: `#1 "x" isn't` },
        { RTYP: "ai", NAME: "STATION[", INP: "B PP", FLNK: "{pva:{pv:'x)'}}" },
        { RTYP: "waveform", NAME: "LAST", INP: "[1, 2]" },
    ]);
});

test("a record that is changed or deleted later in the file is there as the IOC has it", () => {
    assert.deepEqual(parseDb(`
        record(ai, A) { field(INP, "B PP") field(EGU, "C") }
        record("*", A) { field(INP, "C PP") }
        record(ai, A) { field(EGU, "K") }
        record(ao, A) { field(OUT, "of another type") }
        record(ai, RETIRED) {} record("#", RETIRED)
        record("*", ELSEWHERE) { field(PREC, 1) }
        record(ai, PRIMARY) { field(NAME, "SECONDARY") field(RTYP, "ao") field(INP, "LINK") }`), [
        { RTYP: "ai", NAME: "A", INP: "C PP", EGU: "K" },
        { RTYP: "*", NAME: "ELSEWHERE", PREC: "1" },
        { RTYP: "ai", NAME: "PRIMARY", INP: "LINK" },
    ]);
});

test("a record is also found by its aliases", () => {
    const text = `record(ai,PRIMARY){alias("ALIAS") field(INP,"SOURCE PP")} alias("PRIMARY","ALSO") alias(ALSO, "THIRD")
        record(ai,OTHER){field(INP,"ALIAS PP")} alias("NOBODY", "NOTHING") alias("PRIMARY", "OTHER")`;
    assert.deepEqual(parseDb(text).map(({ NAME }) => NAME), ["PRIMARY", "OTHER"]);
    assert.deepEqual(new DbParser(text).parseWithAliases().map(({ NAME, INP }) => [NAME, INP]),
        [["PRIMARY", "SOURCE PP"], ["OTHER", "ALIAS PP"], ["ALIAS", "SOURCE PP"], ["ALSO", "SOURCE PP"], ["THIRD", "SOURCE PP"]]);
});

test("a file can give an alias to a record of an earlier file, and add fields to this record afterwards", () => {
    const text = `alias("$(I)WF", "$(P)IWF") alias("$(P)IWF", "THIRD") alias("NOBODY", "NOTHING")
        record(aai, "$(I)WF") { info(archive, "x") } record(ao, "$(P)A") { field(DOL, "$(P)IWF") }`;
    assert.deepEqual(new DbParser(text).parseWithAliases().map(({ NAME, RTYP }) => `${NAME} ${RTYP}`), ["$(I)WF aai", "$(P)A ao", "$(P)IWF aai", "THIRD aai"]);
});

test("a record can be changed and deleted under its aliases, too", () => {
    const read = text => new DbParser(`record(ai, P) { field(INP, "OLD") alias(X) } alias(P, Y) ${text}`).parseWithAliases()
        .map(({ NAME, RTYP, INP }) => `${NAME} ${RTYP} ${INP}`);
    for (const type of ['"*"', "ai"]) {
        assert.deepEqual(read(`record(${type}, X) { field(INP, "NEW") }`), ["P ai NEW", "X ai NEW", "Y ai NEW"]);
    }
    assert.deepEqual(read('record(bo, X) { field(INP, "NEW") }'), ["P ai OLD", "X ai OLD", "Y ai OLD"], "another type");
    assert.deepEqual(read('record("#", X)'), ["P ai OLD", "Y ai OLD"]);
    // the names of a deleted record are free again
    assert.deepEqual(read('record("#", P) record(bo, P) record(ao, X)'), ["P bo undefined", "X ao undefined"]);
});

test("a record without its closing bracket does not take the fields of the next one", () => {
    const expected = [{ RTYP: "ai", NAME: "P", VAL: "3" }, { RTYP: "bo", NAME: "Q", VAL: "1", FLNK: "R" }];
    for (const keyword of ["record", "grecord"]) {
        assert.deepEqual(parseDb(`record(ai, P) { field(VAL, 3)\n${keyword}(bo, Q) { field(VAL, 1) field(FLNK, R) }`), expected);
    }
    // the word alone does not begin a record
    const text = `record(ai, P) { include "record.db" info(record, "record(bo, Q)") field(DESC, "record(bo, Q) {") field(VAL, 3) }`;
    assert.deepEqual(parseDb(text), [{ RTYP: "ai", NAME: "P", DESC: "record(bo, Q) {", VAL: "3" }]);
});

test("an incomplete database does not hang or throw", () => {
    const text = `record(ai, "A") { field(DESC, "x\\"y$(M="z") , {a:"b"}) info(c, d) } # end`;
    for (let length = 0; length <= text.length; length++) {
        assert.ok(parseDb(text.substring(0, length)).length <= 1);
    }
    assert.deepEqual(parseDb("record(ai) {} record { field( ) } } ) ("), []);
});

test("the bundled record definitions are complete", () => {
    const dbd = DbdReader.readAllDbdFiles();
    assert.equal(Object.keys(dbd.getRecords()).length, 34);
    assert.equal(Object.keys(dbd.getMenus()).length, 31);
    assert.equal(dbd.getMenuChoices("menuScan").length, 10);
    assert.equal(dbd.getFieldType("ai", "VAL"), "DBF_DOUBLE");
    // from dbCommon.dbd, which each record type has its own copy of
    const records = dbd.getRecords();
    assert.equal(records.ai.fields.SCAN.menu, "menuScan");
    assert.notEqual(records.ai.fields.SCAN, records.ao.fields.SCAN);
    for (const [type, record] of Object.entries(records)) {
        for (const [name, field] of Object.entries(record.fields)) {
            assert.equal(field.NAME, name);
            if (field.TYPE === "DBF_MENU") assert.ok(field.menu, type + "." + name);
        }
    }
    // brackets inside the texts
    assert.equal(records.longout.fields.OOCH.prompt, "Output Exec. On Change (Opt)");
    assert.equal(records.calc.fields.RPCL.extra, "char\trpcl[INFIX_TO_POSTFIX_SIZE(80)]");
});

test("StripTool lines become a name and a value", () => {
    assert.deepEqual(
        StpConverter.convertStpToJSON(["StripConfig   1.2", "", "   ", "single", "Strip.Curve.0.Name \t A:B  C"]),
        { "StripConfig": "1.2", "Strip.Curve.0.Name": "A:B C" },
    );
});
