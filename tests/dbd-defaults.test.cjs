const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DbdReader } = require("../dist/mainProcess/file/DbdReader");

const dbd = DbdReader.readAllDbdFiles();

test("the default of a field follows the DBD definition", () => {
    const defaults = { PREC: 0, HOPR: 0, VAL: 0, ASLO: 1, SDLY: -1, DISV: 1, SCAN: "Passive", STAT: "UDF", UDFS: "INVALID", SSCN: 65535, DESC: "", INP: "", DTYP: "" };
    for (const [field, value] of Object.entries(defaults)) assert.equal(dbd.getFieldDefaultValue("ai", field), value, field);
    // the initial value is given as the index of the choice
    assert.equal(dbd.getFieldDefaultValue("aSub", "EFLG"), "ON CHANGE");
    assert.equal(dbd.getFieldDefaultValue("aSub", "FTA"), "DOUBLE");
    assert.equal(dbd.getFieldDefaultValue("calc", "CALC"), "0");
    assert.equal(dbd.getFieldDefaultValue("ai", "NONE"), "");
    assert.equal(dbd.getFieldDefaultValue("none", "VAL"), "");
});

test("every default has the type of its field", () => {
    const texts = ["DBF_STRING", "DBF_INLINK", "DBF_OUTLINK", "DBF_FWDLINK", "DBF_DEVICE", "DBF_NOACCESS"];
    for (const record of Object.keys(dbd.getRecords())) {
        for (const field of dbd.getFieldNames(record)) {
            const value = dbd.getFieldDefaultValue(record, field), type = dbd.getFieldType(record, field);
            if (texts.includes(type)) assert.equal(typeof value, "string", `${record}.${field}`);
            else if (type === "DBF_MENU") assert.ok(value === 65535 || dbd.getFieldMenu(record, field).includes(value), `${record}.${field}`);
            else assert.ok(Number.isFinite(value), `${record}.${field}`);
        }
    }
});

test("link fields are listed by their direction", () => {
    assert.ok(dbd.getRecordInLinkFieldNames("ai").includes("INP"));
    assert.ok(dbd.getRecordOutLinkFieldNames("ao").includes("OUT"));
    assert.deepEqual(dbd.getRecordFwdLinkFieldNames("ai"), ["FLNK"]);
    assert.deepEqual(dbd.getRecordFwdLinkFieldNames("none"), []);
    assert.ok(dbd.fieldIsLink("ai", "FLNK") && !dbd.fieldIsLink("ai", "VAL") && !dbd.fieldIsLink("ai", "NONE"));
});
