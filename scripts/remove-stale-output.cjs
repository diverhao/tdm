// tsc never deletes the output of a source file that was renamed or removed. Such a leftover would
// still be found by require() on this computer and be packaged, and the mistake would only show in a
// fresh checkout. This runs after a successful compilation, so a failed one leaves the last build alone.
const { existsSync, readdirSync, rmSync } = require("node:fs");
const { join, parse, resolve } = require("node:path");

const root = resolve(__dirname, "..");
for (const folder of ["common", "mainProcess", "rendererProcess", "test"]) {
    const output = join(root, "dist", folder);
    if (!existsSync(output)) continue;
    for (const name of readdirSync(output, { recursive: true })) {
        const { dir, name: stem, ext } = parse(name);
        // copy-assets.cjs copies .js and .py files as they are
        const extensions = { ".js": [".ts", ".tsx", ".js"], ".py": [".py"] }[ext];
        if (extensions === undefined || extensions.some(extension => existsSync(join(root, "src", folder, dir, stem + extension)))) continue;
        rmSync(join(output, name));
    }
}
