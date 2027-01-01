const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { isBuiltin } = require("node:module");
const { tmpdir } = require("node:os");
const { dirname, join } = require("node:path");
const { removeFolder } = require("./support/remove-folder.cjs");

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

// Everything in dist/ is packaged. A database definition or a demo that was removed would come back with the next release.
test("a new build leaves nothing in dist/ that is no longer in the source", t => {
    const checkout = mkdtempSync(join(tmpdir(), "tdm-build-"));
    t.after(() => removeFolder(checkout));
    cpSync(join(root, "scripts"), join(checkout, "scripts"), { recursive: true });
    const write = name => {
        mkdirSync(dirname(join(checkout, name)), { recursive: true });
        writeFileSync(join(checkout, name), "");
    };
    const build = () => {
        // the output of tsc
        write("dist/mainProcess/mainProcess/WsPvClient.js");
        for (const name of ["remove-stale-output", "copy-assets"]) execFileSync(process.execPath, [join(checkout, "scripts", name + ".cjs")]);
        return readdirSync(join(checkout, "dist"), { recursive: true }).sort();
    };
    for (const name of ["MainWindow", "DisplayWindow", "HelpWindow"]) write(`src/mainProcess/windows/${name}/${name}.html`);
    for (const name of [
        "common/resources/dbd/ai.dbd", "common/resources/css/fonts/a.woff2", "common/resources/js/prism.js", "test/tdmDemo/main.tdl",
        "mainProcess/mainProcess/WsPvClient.ts", "mainProcess/mainProcess/WsPvClient.py",
    ]) write("src/" + name);
    const first = build();
    for (const name of ["common/resources/dbd/ai.dbd", "common/resources/js/prism.js", "webpack/resources/dbd/ai.dbd", "webpack/fonts/a.woff2", "test/tdmDemo/main.tdl", "mainProcess/mainProcess/WsPvClient.py"]) {
        assert.ok(first.includes(join(...name.split("/"))), name);
    }
    const removed = ["common/resources/dbd/menuOld.dbd", "common/resources/old/a.png", "common/resources/css/fonts/old.woff2", "test/tdmDemo/old.tdl", "mainProcess/mainProcess/Old.py"];
    removed.forEach(name => write("src/" + name));
    assert.ok(build().length > first.length);
    removed.forEach(name => rmSync(join(checkout, "src", name)));
    rmSync(join(checkout, "src/common/resources/old"), { recursive: true });
    assert.deepEqual(build(), first);
});
