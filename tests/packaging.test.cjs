const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { isBuiltin } = require("node:module");
const { join } = require("node:path");

const root = join(__dirname, "..");

// The installed application contains only "dependencies". The renderer is already bundled, so its libraries are
// "devDependencies". A library that the main process needs must not end up there: it would work from the checkout
// and fail in the installed application.
test("every package that the main process loads is a runtime dependency, and there are no others", () => {
    const loaded = new Set();
    for (const folder of ["common", "mainProcess"]) {
        for (const name of readdirSync(join(root, "dist", folder), { recursive: true })) {
            if (!name.endsWith(".js") || name.startsWith("resources")) continue;
            const code = readFileSync(join(root, "dist", folder, name), "utf8");
            for (const [, request] of code.matchAll(/(?:require|import)\("([^".][^"]*)"\)/g)) {
                if (isBuiltin(request) || request === "electron") continue;
                loaded.add(request.split("/").slice(0, request.startsWith("@") ? 2 : 1).join("/"));
            }
        }
    }
    const { dependencies } = require("../package.json");
    assert.deepEqual([...loaded].sort(), Object.keys(dependencies).sort());
});
