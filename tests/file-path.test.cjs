const assert = require("node:assert/strict");
const { posix, win32 } = require("node:path");
const { test } = require("node:test");
const { getParentFolder, isAbsoluteFilePath, joinFilePath, toFileAddress } = require("../dist/common/filePath");

test("paths of both kinds of computers are recognized as absolute", () => {
    for (const path of ["/", "/a/b", "C:\\displays", "c:/displays", "\\\\server\\share\\a"]) assert.ok(isAbsoluteFilePath(path), path);
    for (const path of ["", "a", "./a", "../a", "$HOME", "C:", "C:a", "\\a", "http://host/a.tdl"]) assert.ok(!isAbsoluteFilePath(path), path);
});

test("the parent folder is that of the path module of the computer", () => {
    for (const path of ["/", "/a", "/a/b", "/a/b/", "a", ""]) assert.equal(getParentFolder(path), posix.dirname(path), path);
    for (const path of ["C:\\", "C:\\a", "C:\\a\\b.tdl", "C:\\a\\b\\", "\\\\server\\share\\a\\b"]) assert.equal(getParentFolder(path), win32.dirname(path), path);
});

test("names are joined with the separator of the folder", () => {
    for (const [folder, name] of [["/a", "b"], ["/a/", "b"], ["/", "b"], ["/a/b", ".."], ["", "b"]]) {
        assert.equal(joinFilePath(folder, name), posix.join(folder, name));
    }
    for (const [folder, name] of [["C:\\a", "b"], ["C:\\", "b"], ["C:/a", "b/c"], ["C:\\a\\b", ".."], ["C:\\", ".."], ["\\\\server\\share", "a"]]) {
        assert.equal(joinFilePath(folder, name), win32.join(folder, name));
    }
});

test("the address of a file for the browser contains its whole name", () => {
    assert.equal(new URL(toFileAddress("/a/valve #1?.svg"), "file:///display.html").pathname, "/a/valve%20%231%3F.svg");
    assert.equal(toFileAddress("C:\\a\\valve #1.svg"), "C:\\a\\valve %231.svg");
    for (const name of ["/a/b c.png", "/a/50%.png", "data:image/svg+xml,<svg fill='#fff'/>", "http://host/a.png?size=2#top", ""]) assert.equal(toFileAddress(name), name);
});
