const { test } = require("node:test");
const assert = require("node:assert/strict");
const { getTypeCheckError } = require("../dist/common/types/type_checker");
const { typeSchemaAdditionalProperties } = require("../dist/common/types/type_schema");

const schema = {
    name: "string",
    limit: ["number", "undefined"],
    style: { width: "number" },
    tags: "string[]",
    scale: { literalUnion: ["Linear", "Log10"] },
    range: { tuple: ["number", "string"] },
    macros: { arrayOfTuple: ["string", "string"] },
    items: { arrayOf: { label: "string" } },
    values: { arrayOf: ["number", "undefined"] },
    actions: { arrayOfUnion: [{ file: "string" }, { command: "string" }] },
    pages: { dictionaryOf: { title: "string" } },
};
const valid = {
    name: "A", limit: undefined, style: { width: 1 }, tags: ["a"], scale: "Log10", range: [1, "a"], macros: [["P", "x"]],
    items: [{ label: "a" }], values: [1, undefined], actions: [{ command: "ls" }, { file: "a.tdl" }], pages: { first: { title: "a" } }, notDeclared: 1,
};

test("the first wrong field is reported with its path, the expected and the received type", () => {
    assert.equal(getTypeCheckError(valid, schema), undefined);
    const cases = [
        [{ name: 5 }, "name", "string", "number", "5"],
        [{ limit: "5" }, "limit", "number | undefined", "string", '"5"'],
        [{ style: undefined }, "style", "object {width}", "undefined", "undefined"],
        [{ style: null }, "style", "plain object", "null", "null"],
        [{ style: { width: "1" } }, "style.width", "number", "string", '"1"'],
        [{ tags: ["a", 1] }, "tags", "string[]", "array", '["a",1]'],
        [{ scale: "Log2" }, "scale", '"Linear" | "Log10"', "string", '"Log2"'],
        [{ range: [1] }, "range", "[number, string]", "array", "[1]"],
        [{ range: [1, 2] }, "range[1]", "string", "number", "2"],
        [{ macros: [["P", "x"], ["Q"]] }, "macros[1]", "Array<[string, string]>", "array", '["Q"]'],
        [{ macros: [["P", 1]] }, "macros[0][1]", "string", "number", "1"],
        [{ items: [{ label: "a" }, {}] }, "items[1].label", "string", "undefined", "undefined"],
        [{ values: [1, null] }, "values[1]", "number | undefined", "null", "null"],
        [{ actions: [{ file: "a" }, { url: "x" }] }, "actions[1]", "Array<object {file} | object {command}>", "object", '{"url":"x"}'],
        [{ actions: undefined }, "actions", "Array<object {file} | object {command}>", "undefined", "undefined"],
        [{ pages: { first: { title: "a" }, second: {} } }, "pages.second.title", "string", "undefined", "undefined"],
    ];
    for (const [change, path, expected, received, valuePreview] of cases) {
        const { message, ...error } = getTypeCheckError({ ...valid, ...change }, schema);
        assert.deepEqual(error, { path, expected, received, valuePreview });
        assert.ok(message.includes(`"${path}"`));
    }
    assert.equal(getTypeCheckError([], schema).path, "(root)");
});

test("a dictionary at the root and undeclared properties are checked", () => {
    const records = { dictionaryOf: { NAME: "string", [typeSchemaAdditionalProperties]: ["string", "undefined"] } };
    assert.equal(getTypeCheckError({ VAL: { NAME: "VAL", prompt: "Value" } }, records), undefined);
    assert.equal(getTypeCheckError({ VAL: { NAME: "VAL", prompt: 1 } }, records).path, "VAL.prompt");
    assert.equal(getTypeCheckError({ VAL: 1 }, records).path, "VAL");
});
