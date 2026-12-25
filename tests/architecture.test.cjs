const assert = require("node:assert/strict");
const { dirname, join, parse, relative, resolve, sep } = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

const root = resolve(__dirname, "..");
const src = join(root, "src");
const files = ts.sys.readDirectory(src, [".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs"], ["**/resources/**", "**/test/**"]);

test("main and renderer depend only on their own code and shared modules, including types", () => {
    const config = ts.readConfigFile(join(root, "tsconfig.json"), ts.sys.readFile);
    const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
    const cache = ts.createModuleResolutionCache(root, ts.sys.useCaseSensitiveFileNames ? s => s : s => s.toLowerCase(), options);
    const layer = file => relative(src, file).split(sep)[0];
    const violations = [];
    for (const file of files) {
        // Include re-exports, import types, dynamic imports, require and triple-slash references.
        const { importedFiles, referencedFiles } = ts.preProcessFile(ts.sys.readFile(file), true, true);
        for (const { fileName } of [...importedFiles, ...referencedFiles]) {
            const module = ts.resolveModuleName(fileName, file, options, ts.sys, cache).resolvedModule;
            const target = module?.resolvedFileName ?? resolve(dirname(file), fileName);
            const destination = layer(target);
            if (["mainProcess", "rendererProcess"].includes(destination) && layer(file) !== destination) {
                violations.push(relative(root, file) + " -> " + fileName);
            }
        }
    }
    assert.deepEqual(violations, [], "Move shared contracts and helpers into src/common");
});

test("channel classes are concrete and independent, each in its own named file", () => {
    for (const file of files) {
        if (parse(dirname(file)).base !== "channel") continue;
        const source = ts.createSourceFile(file, ts.sys.readFile(file), ts.ScriptTarget.Latest);
        const classes = source.statements.filter(ts.isClassDeclaration);
        if (!classes.length) continue; // Functions and types need no class.
        assert.deepEqual(classes.map(c => c.name?.text), [parse(file).name], file);
        const [declaration] = classes;
        assert.ok(!declaration.modifiers?.some(m => m.kind === ts.SyntaxKind.AbstractKeyword), file);
        assert.ok(!declaration.heritageClauses?.some(c => c.token === ts.SyntaxKind.ExtendsKeyword), file);
    }
});
