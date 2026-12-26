const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

// the folders below src, dist and the unpacked files of the installed application are the same
test("the demo scripts find the Python client", () => {
    const folder = join(__dirname, "../src/test/tdmDemo");
    const scripts = readdirSync(folder).filter(name => name.endsWith(".py"));
    assert.notEqual(scripts.length, 0);
    for (const name of scripts) {
        const added = readFileSync(join(folder, name), "utf8").match(/sys\.path\.append\(os\.path\.join\(base_path, "([^"]+)"\)\)/);
        assert.ok(added, name);
        assert.ok(existsSync(join(folder, added[1], "WsPvClient.py")), `${name}: ${added[1]}`);
    }
});
