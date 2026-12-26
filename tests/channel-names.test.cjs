const { test } = require("node:test");
const assert = require("node:assert/strict");
const { channelKey, ChannelProtocol, isNumericText, normalizeChannelName, parseIaChannelName } = require("../dist/common/Epics");
const { verifyIpcDispWinToMainProcEvent, verifyIpcMainProcToDispWinEvent } = require("../dist/common/types/IpcEventArgType");

const { CA, PVA, LOC, GLB } = ChannelProtocol;
const facilityNames = ["SR:C01{BPM:1}X-I", "XF:23ID1-OP{Slt:1-Ax:X}Mtr.VAL", "A+B", "A#1", "A=B", "A.DESC$", "A(1)", "A@B"];
const filteredNames = [
    'A:B.VAL{"dbnd":{"abs":1.5}}', 'A.{"ts": {}}', 'A.DESC${"ts":{}}', 'A.VAL[2:5]', 'A.VAL[2:5]{"dec":{"n":2}}',
];

test("CA and PVA accept every name that EPICS base accepts", () => {
    for (const name of [...facilityNames, ...filteredNames]) {
        assert.equal(channelKey(CA, name), "ca://" + name);
        assert.equal(channelKey(PVA, name), "pva://" + name);
        assert.equal(normalizeChannelName(`  ${name} `), "ca://" + name);
        verifyIpcDispWinToMainProcEvent("ca-monitor", { channelName: name });
        verifyIpcDispWinToMainProcEvent("pva-monitor", { channelName: name });
        verifyIpcMainProcToDispWinEvent("channel-disconnected", { channelName: "ca://" + name });
    }
});

test("names that cannot exist are refused before a search is sent", () => {
    for (const name of ["", " ", "A B", "A\tB", "A\nB", "A\u0007", 'A"B"', "A'B'", "$(P)A", "A.${FIELD}", "${P}:A", 'A{"dbnd":{}}',
        'A.VAL{"dbnd"', "ca://A", "http://host/A"]) {
        assert.equal(channelKey(CA, name), undefined, JSON.stringify(name));
        assert.equal(channelKey(PVA, name), undefined, JSON.stringify(name));
    }
});

test("a slash belongs to a CA name and separates the field path of a PVA name", () => {
    assert.equal(channelKey(CA, "A/B"), "ca://A/B");
    assert.equal(channelKey(CA, "A//B"), "ca://A//B");
    assert.equal(channelKey(PVA, "A/display/units"), "pva://A/display/units");
    for (const name of ["A//units", "/units", "A/"]) assert.equal(channelKey(PVA, name), undefined, name);
});

test("internal channels keep their narrow names, because a declaration may follow", () => {
    for (const name of facilityNames) {
        assert.equal(channelKey(LOC, name), undefined, name);
        assert.equal(channelKey(GLB, name), undefined, name);
        assert.throws(() => verifyIpcDispWinToMainProcEvent("local-channel-monitor", { channelName: name }), name);
        assert.throws(() => verifyIpcDispWinToMainProcEvent("global-channel-get", { channelName: name }), name);
    }
    assert.equal(channelKey(LOC, "row:[0]"), "loc://row:[0]");
    assert.equal(parseIaChannelName("loc://A = 5").value, 5);
    assert.equal(parseIaChannelName("loc://A{1} = 5"), undefined);
});

test("only a text that is a number as a whole is a constant", () => {
    for (const text of ["5", " -1.5e3 ", "+.5", "0"]) assert.equal(isNumericText(text), true, text);
    for (const text of ["", "  ", "5VPS:Current", "1.2.3", "12ID:A", "A5", "5 6"]) assert.equal(isNumericText(text), false, text);
});
