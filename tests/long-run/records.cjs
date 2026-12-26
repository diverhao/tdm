// The records of one IOC of the long run. All values are made from one counter and the number of the record, so that
// everybody who knows the counter knows what a display must show.

/** Seconds between two values of a record. The records take turns, the last ones never change. */
const scans = [".1", ".5", ".5", "1", "1", "1", "1", "2", "2", "2", "2", undefined];
/** After this time [ms] without a new count, all records have their last value. */
const slowestScan = 2000;

const states = ["Off", "Ramping", "On", "Trip"];
const switchStates = ["Closed", "Open"];

/** The unit changes when an IOC starts again, as after a change of its database. */
const unitOf = generation => generation % 2 === 0 ? "mm" : "cm";

const counts = { numbers: 1500, states: 60, switches: 60, texts: 60, waves: 12, setpoints: 40 };

/** The fields that a changing record needs */
const scan = i => scans[i % scans.length] === undefined ? 'field(PINI, "YES")' : `field(SCAN, "${scans[i % scans.length]} second")`;
const record = (type, name, ...fields) => `record(${type}, "${name}") { ${fields.join(" ")} }`;
const many = (count, create) => Array.from({ length: count }, (_, i) => create(i));

/**
 * @param prefix the start of all names, for example "LR:A:"
 * @param generation how often this IOC was started before
 * @returns {string} an EPICS database
 */
function createDatabase(prefix, generation) {
    const p = prefix, unit = unitOf(generation);
    const limits = 'field(HIHI, "96") field(HIGH, "88") field(LOW, "8") field(LOLO, "2") field(HHSV, "MAJOR") field(HSV, "MINOR") field(LSV, "MINOR") field(LLSV, "MAJOR")';
    const range = 'field(HOPR, "100") field(LOPR, "0") field(PREC, "2")';
    return [
        record("bo", p + "RUN", 'field(VAL, "1") field(PINI, "YES")'),
        record("calc", p + "SEQ", `field(SCAN, ".1 second") field(INPA, "${p}RUN") field(CALC, "A?(VAL+1)%1000000:VAL")`),
        record("calc", p + "STATE", `field(SCAN, "1 second") field(INPA, "${p}SEQ") field(CALC, "FLOOR(A/20)%4")`),
        record("calc", p + "SWITCH", `field(SCAN, "1 second") field(INPA, "${p}SEQ") field(CALC, "FLOOR(A/30)%2")`),
        ...many(counts.numbers, i => record("calc", `${p}N${i}`, scan(i), `field(INPA, "${p}SEQ") field(INPB, "${i}")`,
            `field(CALC, "${scans[i % scans.length] === undefined ? "((B*7)%1000)/10" : "((A+B*7)%1000)/10"}") field(EGU, "${unit}")`, range, limits)),
        ...many(counts.states, i => record("mbbi", `${p}E${i}`, `field(SCAN, "1 second") field(INP, "${p}STATE") field(THSV, "MAJOR")`,
            ...["ZR", "ON", "TW", "TH"].map((name, k) => `field(${name}VL, "${k}") field(${name}ST, "${states[k]}")`))),
        ...many(counts.switches, i => record("bi", `${p}B${i}`, `field(SCAN, "1 second") field(INP, "${p}SWITCH") field(ZNAM, "${switchStates[0]}") field(ONAM, "${switchStates[1]}")`)),
        ...many(counts.texts, i => record("stringin", `${p}S${i}`, `field(SCAN, "2 second") field(INP, "${p}N${i}")`)),
        // the last 1000 values of a number. They stay as they are while the counter is stopped.
        ...many(counts.waves, i => record("compress", `${p}W${i}`, `field(SCAN, "1 second") field(INP, "${p}N${i * 12}") field(ALG, "Circular Buffer") field(NSAM, "1000") field(EGU, "${unit}") field(SDIS, "${p}RUN") field(DISV, "0")`)),
        ...many(counts.setpoints, i => [
            record("ao", `${p}AO${i}`, `field(VAL, "${i}") field(EGU, "V") field(DRVH, "100") field(DRVL, "0") field(PINI, "YES")`, range),
            record("longout", `${p}LO${i}`, `field(VAL, "${i}") field(DRVH, "100") field(DRVL, "0") field(HOPR, "100") field(PINI, "YES")`),
            record("bo", `${p}BO${i}`, `field(VAL, "${i % 2}") field(ZNAM, "Off") field(ONAM, "On") field(PINI, "YES")`),
            record("mbbo", `${p}MO${i}`, `field(VAL, "${i % 4}") field(PINI, "YES")`, ...["ZR", "ON", "TW", "TH"].map((name, k) => `field(${name}VL, "${k}") field(${name}ST, "${states[k]}")`)),
            record("stringout", `${p}SO${i}`, 'field(VAL, "start") field(PINI, "YES")'),
        ]).flat(),
        // the first camera is a large one
        createImage(p, prefix.includes("A") ? 512 : 200),
    ].join("\n") + "\n";
}

/** A camera that sends a picture each second, and its size changes. PVXS has the program that draws it. */
function createImage(p, height) {
    const group = (record, entries) => `info(Q:group, {"${p}IMAGE":{${entries}}})`;
    const plain = (name, channel) => `"${name}":{+type:"plain", +channel:"${channel}", +putorder:0}`;
    return [
        record("calc", p + "WIDTH", `field(SCAN, "1 second") field(INPA, "${p}SWITCH") field(CALC, "${height - 40}-A*${height / 2}") field(FLNK, "${p}SIZE0")`),
        record("longout", p + "SIZE0", `field(OMSL, "closed_loop") field(DOL, "${p}WIDTH") field(FLNK, "${p}SIZE1")`, group("SIZE0", `+atomic:true, ${plain("dimension[0].size", "VAL")}`)),
        record("longout", p + "SIZE1", `field(VAL, "${height}") field(FLNK, "${p}DRAW")`, group("SIZE1", plain("dimension[1].size", "VAL"))),
        record("aSub", p + "DRAW", 'field(SNAM, "QSRV2_image_demo") field(FTA, "ULONG") field(FTB, "ULONG") field(FTVA, "USHORT")', `field(NOVA, "${height * height}")`,
            `field(INPA, "${p}SIZE0 NPP") field(INPB, "${p}SIZE1 NPP") field(OUTA, "${p}PIXELS PP")`),
        record("waveform", p + "PIXELS", `field(FTVL, "USHORT") field(NELM, "${height * height}")`,
            group("PIXELS", `+id:"epics:nt/NTNDArray:1.0", "value":{+type:"any", +channel:"VAL", +putorder:0, +trigger:"*"}, "":{+type:"meta", +channel:"SEVR"}`)),
        record("stringin", p + "COLOR_", 'field(VAL, "ColorMode") field(PINI, "YES")', group("COLOR_", plain("attribute[0].name", "VAL"))),
        record("mbbi", p + "COLOR", 'field(ZRST, "Mono") field(PINI, "YES")', group("COLOR", '"attribute[0].value":{+type:"any", +channel:"VAL"}')),
    ].join("\n");
}

/**
 * The text of a record that a Text Update shows with its unit
 *
 * @param record name without the prefix of the IOC, for example "N17"
 * @param seq the counter of the IOC, when all records have their last value
 */
function expectedText(record, seq, generation) {
    const kind = record.replace(/\d+$/, ""), i = Number(record.slice(kind.length));
    const number = i => ((((scans[i % scans.length] === undefined ? 0 : seq) + i * 7) % 1000) / 10).toFixed(2);
    switch (kind) {
        case "N": return `${number(i)} ${unitOf(generation)}`;
        case "S": return number(i);
        case "E": return states[Math.floor(seq / 20) % 4];
        case "B": return switchStates[Math.floor(seq / 30) % 2];
        default: throw new Error("no text for " + record);
    }
}

module.exports = { createDatabase, expectedText, counts, slowestScan };
