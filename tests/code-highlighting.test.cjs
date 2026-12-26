const assert = require("node:assert/strict");
const { test } = require("node:test");

test("the code colouring is added to the page once, from the base path of the web server", t => {
    const added = [];
    globalThis.window = globalThis;
    globalThis.basePath = "/tdm";
    globalThis.document = {
        createElement: tagName => ({ tagName }),
        getElementById: id => added.find(element => element.id === id) ?? null,
        head: { appendChild: element => added.push(element) },
    };
    t.after(() => { for (const name of ["window", "basePath", "document", "Prism"]) delete globalThis[name]; });
    const { highlightCode } = require("../dist/rendererProcess/global/highlightCode");

    highlightCode();
    // a second viewer while the script is still being loaded
    highlightCode();
    assert.deepEqual(added.map(({ href, src }) => href ?? src), ["/tdm/webpack/resources/css/prism.css", "/tdm/webpack/resources/js/prism.js"]);

    // the script colours the page only once by itself
    let highlighted = 0;
    globalThis.Prism = { highlightAll: () => { highlighted++; } };
    highlightCode();
    assert.equal(highlighted, 1);
    assert.equal(added.length, 2);
});
