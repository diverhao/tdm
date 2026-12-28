const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { join, relative } = require("node:path");
const { test } = require("node:test");
require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { Help } = require("../dist/rendererProcess/helperWidgets/Help/Help");
const { CODE, parseTree } = require("../dist/rendererProcess/helperWidgets/Help/Elements");
const { generateDefaultProfile } = require("../dist/common/ProfileCategoryGenerators");

const src = join(__dirname, "../src");
const helpFolder = join(src, "rendererProcess/helperWidgets/Help");
/** The text of an article as it is in the source code */
const readArticle = name => readFileSync(join(helpFolder, "contents", name + ".tsx"), "utf-8");

const articlesOf = help => help.data.flatMap(content => content.articles ?? [content]);

test("every link in the help leads to an article", () => {
    const paths = articlesOf(new Help()).map(article => article.linkPath);
    assert.equal(new Set(paths).size, paths.length);
    const folder = join(helpFolder, "contents");
    const links = readdirSync(folder).flatMap(file => {
        return [...readFileSync(join(folder, file), "utf-8").matchAll(/ to=\{?"([^"]*)"/g)].map(match => [file, match[1]]);
    });
    assert.ok(links.length > 10);
    for (const [file, link] of links) assert.ok(paths.includes(link), `${file}: ${link}`);
});

test("the names of buttons, menus, settings and commands in the help are those of the program", () => {
    const program = readdirSync(src, { recursive: true, withFileTypes: true })
        .filter(file => /\.tsx?$/.test(file.name) && !file.parentPath.startsWith(helpFolder))
        .map(file => readFileSync(join(file.parentPath, file.name), "utf-8")).join("\n");
    // these are explained in the text
    const ownNames = ["Python Script", "Virtual PVs"];
    let numNames = 0;
    for (const file of readdirSync(join(helpFolder, "contents"))) {
        const article = readArticle(file.replace(".tsx", ""));
        for (const [, code] of article.matchAll(/<code>([^<{&]*)<\/code>/g)) {
            const name = code.trim().replace(/\s+/g, " ");
            if (!/^[A-Z]\w*( [\w]+)+$/.test(name) || ownNames.includes(name)) continue;
            numNames++;
            assert.ok(program.includes(name), `${file}: ${name}`);
        }
        for (const [option] of article.matchAll(/--[a-z][a-z-]+/g)) assert.ok(program.includes(option), `${file}: ${option}`);
    }
    assert.ok(numNames > 20);
    const { scripts } = JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf-8"));
    for (const [, script] of readArticle("TechnicalOverview").matchAll(/npm run ([\w:-]+)/g)) assert.ok(scripts[script], script);
    for (const category of Object.keys(generateDefaultProfile())) assert.ok(readArticle("Profile").includes(`<code>${category}</code>`), category);
});

test("the sidebar follows the article that is shown", t => {
    const help = new Help();
    const redrawn = [];
    for (const name of ["/Overview", "/Tools/Probe", "Tools", "Web Server"]) help.navigationUpdaters[name] = () => redrawn.push(name);
    const show = linkPath => {
        const article = articlesOf(help).find(article => article.linkPath === linkPath);
        mount(t, help._ElementArticle, article).render();
        return [help.selectedLinkPath, help.expandedChapter, redrawn.splice(0).sort()];
    };
    assert.deepEqual(show("/Overview"), ["/Overview", "", []]);
    assert.deepEqual(show("/Tools/Probe"), ["/Tools/Probe", "Tools", ["/Overview", "/Tools/Probe", "Tools"]]);
    assert.deepEqual(show("/Overview"), ["/Overview", "", ["/Overview", "/Tools/Probe", "Tools"]]);
});

test("a source tree gives the same result each time", () => {
    const text = `
├── common
│   ├── Epics.ts
│   └── types
│       └── Tdl.ts
├── empty
└── test
    ├── old.ts~
    └── a.ts

3 directories, 4 files            
`;
    const tree = { common: { "Epics.ts": "", types: { "Tdl.ts": "" } }, empty: "", test: { "a.ts": "" } };
    assert.deepEqual(parseTree(text), tree);
    assert.deepEqual(parseTree(text), tree);
});

test("the source tree in the Technical Overview has all files", () => {
    const listPaths = (tree, folder = "") => Object.entries(tree).flatMap(([name, content]) => content === "" ? [folder + name] : listPaths(content, `${folder}${name}/`));
    const [, text] = readArticle("TechnicalOverview").split("`");
    const files = readdirSync(src, { recursive: true, withFileTypes: true }).filter(file => file.isFile() && !file.name.startsWith("."))
        .map(file => relative(src, join(file.parentPath, file.name)).replaceAll("\\", "/"));
    assert.deepEqual(listPaths(parseTree(text)).sort(), files.sort());
});

test("the copy button says so only when the text is copied", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const copied = [];
    const navigator = {};
    t.mock.getter(globalThis, "navigator", () => navigator);
    const code = mount(t, CODE, { children: "a\n\nb" });
    const button = () => code.find("div", props => props.onClick !== undefined);
    // a page over plain http has no clipboard
    await button().onClick();
    assert.equal(button().children, "Copy");
    navigator.clipboard = { writeText: async text => copied.push(text) };
    await button().onClick();
    assert.deepEqual(copied, ["a\nb"]);
    assert.equal(button().children, "Copied");
    t.mock.timers.tick(1000);
    assert.equal(button().children, "Copy");
});
