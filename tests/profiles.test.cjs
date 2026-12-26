const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { built } = require("./support/main.cjs");
const { Profile } = built("mainProcess/profile/Profile");
const { Profiles } = built("mainProcess/profile/Profiles");

const environment = entries => ({ "EPICS Custom Environment": Object.fromEntries(Object.entries(entries).map(([name, value]) => [name, { value }])) });

test("profile getters use the defaults when a category, an entry or a value is missing", () => {
    const id = "DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830";
    for (const contents of [{}, { "EPICS Custom Environment": { [id]: "text" } }, environment({ "Default Mode": undefined, "Macros": undefined, "Editable": undefined })]) {
        const profile = new Profile("A", contents);
        assert.equal(profile.getSearchPaths(), undefined);
        assert.deepEqual(profile.getMacros(), []);
        assert.equal(profile.getMode(), "operating");
        assert.equal(profile.getManuallyOpenedTdlMode(), "operating");
        assert.equal(profile.getEditable(), false);
        assert.equal(profile.getManuallyOpenedTdlEditable(), false);
        assert.equal(profile.getEntry("Archive", "Oracle database password"), undefined);
    }
    const profile = new Profile("A", environment({
        "Default Search Paths": ["/a"], "Macros": [["S", "1"]], "Default Mode": "editing",
        "Manually Opened TDL Mode": "editing", "Editable": "Yes", "Manually Opened TDL Editable": "Yes",
    }));
    assert.deepEqual(profile.getSearchPaths(), ["/a"]);
    assert.deepEqual(profile.getMacros(), [["S", "1"]]);
    assert.equal(profile.getMode(), "editing");
    assert.equal(profile.getManuallyOpenedTdlMode(), "editing");
    assert.equal(profile.getEditable(), true);
    assert.equal(profile.getManuallyOpenedTdlEditable(), true);
});

test("the EPICS settings are texts, entries without a value are not set", () => {
    const contents = {
        "EPICS CA Settings": {
            "DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830": "text",
            "EPICS_CA_ADDR_LIST": { value: [" 10.0.0.1 ", "DO NOT SET", null] },
            "EPICS_CA_AUTO_ADDR_LIST": { DESCRIPTION: "no value" },
            "EPICS_CA_CONN_TMO": { value: 30 },
            "Other": { value: ["DO NOT SET"] },
        },
    };
    const original = structuredClone(contents);
    const settings = new Profile("A", contents).convertToTcaInput()["EPICS CA Settings"];
    assert.deepEqual({ ...settings, EPICS_CA_ADDR_LIST: settings.EPICS_CA_ADDR_LIST.split(/\s+/) }, {
        EPICS_CA_ADDR_LIST: ["10.0.0.1", "0.0.0.0.0"], EPICS_CA_CONN_TMO: "30", Other: "DO NOT SET",
    });
    assert.deepEqual(contents, original);
});

test("the first profile is never the one with the common settings", () => {
    const first = names => new Profiles("", Object.fromEntries(names.map(name => [name, {}]))).getFirstProfileName();
    assert.equal(first(["For All Profiles", "A", "B"]), "A");
    assert.equal(first(["A", "For All Profiles", "B"]), "A");
    assert.equal(first(["A"]), "A");
    // names that are numbers come first in a JavaScript object
    assert.equal(first(["For All Profiles", "2025"]), "2025");
    assert.equal(first(["For All Profiles"]), "");
    assert.equal(first([]), "");
});

test("a missing profiles file is created, an invalid one is reported and not changed", t => {
    const path = mkdtempSync(join(tmpdir(), "tdm-profiles-"));
    t.after(() => rmSync(path, { recursive: true, force: true }));
    const profiles = new Profiles("", {});

    const created = join(path, "folder", "new.json");
    assert.equal(Profiles.readProfilesJsonSync(created), undefined);
    profiles.createProfiles(created);
    assert.equal(profiles.getFilePath(), created);
    assert.ok("For All Profiles" in JSON.parse(readFileSync(created, "utf8")));
    profiles.createProfiles(created);
    assert.deepEqual(profiles.getProfileNames(), ["For All Profiles"]);

    const invalid = join(path, "invalid.json");
    for (const [contents, reason] of [[`{"A": {},}`, /JSON/], [`{"A": 5}`, /Profile A is not an object/], ["null", /not a valid profiles file/]]) {
        writeFileSync(invalid, contents);
        assert.throws(() => profiles.createProfiles(invalid), error => error.message.includes(invalid) && reason.test(error.message));
        assert.equal(readFileSync(invalid, "utf8"), contents);
        assert.equal(profiles.getFilePath(), created);
    }

    const impossible = join(invalid, "below-a-file.json");
    assert.throws(() => profiles.createProfiles(impossible), /does not exist and cannot be created: /);
    assert.ok(!existsSync(impossible));
});
