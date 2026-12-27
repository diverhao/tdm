// TypeScript and webpack emit the JavaScript. Stage the non-JS files required
// by desktop and web displays, including on a checkout with no dist directory.
const { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } = require("node:fs");
const { join, resolve } = require("node:path");

const src = resolve(__dirname, "../src"), dist = resolve(__dirname, "../dist");

/** Copy a file or a folder. What was removed from the folder is removed from the copy, too, else it would be packaged. */
function copy(source, destination = source) {
    const from = join(src, source), to = join(dist, destination);
    cpSync(from, to, { recursive: true });
    if (!statSync(from).isDirectory()) return;
    for (const name of readdirSync(to, { recursive: true })) {
        if (!existsSync(join(from, name))) rmSync(join(to, name), { recursive: true, force: true });
    }
}

mkdirSync(join(dist, "webpack"), { recursive: true });
for (const name of ["MainWindow", "DisplayWindow", "HelpWindow"]) {
    const html = "mainProcess/windows/" + name + "/" + name + ".html";
    copy(html);
    copy(html, "webpack/" + name + ".html");
}
copy("common/resources");
copy("common/resources", "webpack/resources");
// The KaTeX style asks for fonts/... next to the page: one folder for desktop mode, one for web mode.
copy("common/resources/css/fonts", "mainProcess/windows/DisplayWindow/fonts");
copy("common/resources/css/fonts", "webpack/fonts");
copy("test/tdmDemo");
for (const name of readdirSync(join(src, "mainProcess/mainProcess"))) {
    if (name.endsWith(".py")) copy("mainProcess/mainProcess/" + name);
}
writeFileSync(join(dist, "build-date.txt"), new Date().toISOString());
