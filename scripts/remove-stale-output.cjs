// tsc never deletes the output of a source file that was renamed or removed. Such a leftover would
// still be found by require() on this computer and be packaged, and the mistake would only show in a
// fresh checkout. This runs after a successful compilation, so a failed one leaves the last build alone.
const { existsSync, readdirSync, rmSync } = require("node:fs");
const { join, resolve } = require("node:path");

const root = resolve(__dirname, "..");
for (const folder of ["common", "mainProcess", "rendererProcess", "test"]) {
    const output = join(root, "dist", folder);
    if (!existsSync(output)) continue;
    for (const name of readdirSync(output, { recursive: true })) {
        if (!name.endsWith(".js")) continue;
        const source = join(root, "src", folder, name.slice(0, -".js".length));
        // .js: files that copy-assets.cjs copies as they are
        if ([".ts", ".tsx", ".js"].some(extension => existsSync(source + extension))) continue;
        rmSync(join(output, name));
    }
}
