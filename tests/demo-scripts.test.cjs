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

test("the files that the demo displays refer to exist", () => {
    const folder = join(__dirname, "../dist/test/tdmDemo");
    for (const name of readdirSync(folder).filter(name => name.endsWith(".tdl"))) {
        for (const [, file] of readFileSync(join(folder, name), "utf8").matchAll(/"(\.\.?\/[^"]+)"/g)) {
            assert.ok(existsSync(join(folder, file)), `${name}: ${file}`);
        }
    }
});
