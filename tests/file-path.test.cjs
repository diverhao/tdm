const assert = require("node:assert/strict");
const { posix, win32 } = require("node:path");
const { test } = require("node:test");
const { getLeafName, getParentFolder, isAbsoluteFilePath, joinFilePath, toFileAddress } = require("../dist/common/filePath");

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
    assert.equal(joinFilePath("https://a.org/page", "icons/valve.png"), "https://a.org/page/icons/valve.png");
    assert.equal(joinFilePath("https://a.org:8080/page", "/shared/child.tdl"), "https://a.org:8080/shared/child.tdl");
});

test("a file name without its folder", () => {
    for (const path of ["/a/b.tdl", "b.tdl", "/a/b\\c.tdl", ""]) assert.equal(getLeafName(path), posix.basename(path), path);
    for (const path of ["C:\\a\\b.tdl", "c:/a/b.tdl", "\\\\server\\share\\b.tdl"]) assert.equal(getLeafName(path), "b.tdl", path);
});

test("the address of a file for the browser contains its whole name", () => {
    for (const [name, file] of [
        ["/a/valve #1?.svg", "/a/valve #1?.svg"], ["/a/50%.svg", "/a/50%.svg"], ["/a/5%#1.svg", "/a/5%#1.svg"],
        // names that are written like an address, and names from a Windows computer
        ["/a/b%20c%2B.svg", "/a/b c+.svg"], ["/a/images\\b.svg", "/a/images/b.svg"],
    ]) assert.equal(decodeURIComponent(new URL(toFileAddress(name), "file:///display.html").pathname), file, name);
    for (const [name, address] of [
        ["C:\\a\\valve #1.svg", "file:///C:/a/valve%20%231.svg"], ["c:/a/50%.svg", "file:///c:/a/50%25.svg"],
        ["C:\\a\\b%20c.svg", "file:///C:/a/b%20c.svg"],
        ["\\\\server\\share\\a.svg", "file://server/share/a.svg"],
    ]) assert.equal(new URL(toFileAddress(name), "file:///C:/display.html").href, address, name);
    for (const name of ["/a/b c.png", "data:image/svg+xml,<svg fill='#fff'/>", "http://host/a.png?size=2#top", ""]) assert.equal(toFileAddress(name), name);
});
