// TypeScript and webpack emit the JavaScript. Stage the non-JS files required
// by desktop and web displays, including on a checkout with no dist directory.
const { cpSync, mkdirSync, readdirSync, writeFileSync } = require("node:fs");
const { resolve } = require("node:path");

function copy(source, destination = source) {
    cpSync(resolve(__dirname, "../src", source), resolve(__dirname, "../dist", destination), { recursive: true });
}

mkdirSync(resolve(__dirname, "../dist/webpack"), { recursive: true });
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
for (const name of readdirSync(resolve(__dirname, "../src/mainProcess/mainProcess"))) {
    if (name.endsWith(".py")) copy("mainProcess/mainProcess/" + name);
}
writeFileSync(resolve(__dirname, "../dist/build-date.txt"), new Date().toISOString());
