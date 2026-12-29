const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, operating, listenerCount } = require("./support/renderer.cjs");
const { openPage } = require("./support/browser-page.cjs");
const { compareNames, getFileKind, getFreeName, isDisplayFile } = require("../dist/rendererProcess/widgets/FileBrowser/folderItems");
const { findStartFolder } = require("../dist/rendererProcess/widgets/FileBrowser/findStartFolder");

const file = name => ({ name, type: "file", size: 1, timeModified: 1 });
const folder = name => ({ name, type: "folder", size: 1, timeModified: 1 });

/** A display with one File Browser. The test plays the main process. */
function openFileBrowser({ path = "", profile = {}, tdlFileName = "", mode = operating, modal = false } = {}) {
    const display = openDisplay([widgetTdl("FileBrowser", "FileBrowser_1", { text: { path, modal } })], { mode });
    Object.assign(display.root.getDisplayWindowClient(), {
        getProfileEntry: (category, entry) => profile[entry],
        getTdlFileName: () => tdlFileName,
    });
    const browser = display.get("FileBrowser_1");
    const pictures = [];
    browser.setThumbnail = image => pictures.push(image);
    const take = () => display.requests.splice(0).map(({ event, data }) => {
        const { widgetKey, displayWindowId, ...rest } = data;
        return { event, ...rest };
    });
    const reply = (folderPath, folderContent, extra = {}) =>
        browser.handleFetchFolderContentReply({ widgetKey: "FileBrowser_1", folderPath, folderContent, ...extra });
    const fail = folderPath => reply(folderPath, [], { success: false });
    const press = (key, modifiers = {}) => {
        let prevented = false;
        browser.handleKeyDownOnTable({ key, preventDefault: () => { prevented = true; }, ...modifiers });
        return prevented;
    };
    const names = () => browser.getFolderContent().filter(browser.isRowVisible).map(item => item.name);
    return { ...display, browser, pictures, take, reply, fail, press, names };
}

/** The File Browser shows the folder with these items. */
function openFolder(folderPath, items, options = {}) {
    const result = openFileBrowser({ path: folderPath, ...options });
    result.browser.openStartFolder();
    result.reply(folderPath, items);
    result.browser.sortFolderContent();
    result.take();
    return result;
}

const readRequest = folderPath => ({ event: "fetch-folder-content", folderPath });
const checkRequest = fullFileName => ({ event: "file-browser-command", command: "check-bookmark", fullFileName });
const checked = (browser, fullFileName, bookmarkType) =>
    browser.handleFileBrowserCommand({ command: "check-bookmark", fullFileName, bookmarkType, success: bookmarkType !== undefined });

test("browsing does not change the start folder of the saved display", () => {
    const { browser, reply } = openFolder("/opt/displays", [folder("sub")]);
    browser.openItem(folder("sub"));
    reply("/opt/displays/sub", []);
    assert.equal(browser.getFolderPath(), "/opt/displays/sub");
    assert.equal(browser.getTdlCopy().text.path, "/opt/displays");
    browser.goToBookmarks();
    assert.equal(browser.getTdlCopy().text.path, "/opt/displays");
});

test("a File Browser does not listen to the keys of the window", () => {
    const before = listenerCount("keydown");
    openFileBrowser();
    assert.equal(listenerCount("keydown"), before);
});

test("the start folder is searched only if there are no bookmarks and no path", () => {
    const start = options => {
        const { browser, take } = openFileBrowser(options);
        browser.openStartFolder();
        return { requests: take(), path: browser.getFolderPath() };
    };
    assert.deepEqual(start({ path: "/opt/displays", tdlFileName: "/home/a/main.tdl" }).requests, [readRequest("/opt/displays")]);
    assert.deepEqual(start({ tdlFileName: "/home/a/main.tdl" }).requests, [readRequest("/home/a")]);
    // saved by an older version while the bookmarks were shown
    assert.deepEqual(start({ path: "bookmarks-ABCD" }).requests, [readRequest("$HOME")]);

    const withBookmarks = start({ path: "/opt/displays", profile: { "File Browser Bookmarks": [["/a", "yes"]] } });
    assert.deepEqual(withBookmarks, { requests: [], path: "bookmarks-ABCD" });
    // the profile editor adds a blank row
    assert.deepEqual(start({ path: "/opt/displays", profile: { "File Browser Bookmarks": [["", ""]] } }).requests, [readRequest("/opt/displays")]);
});

test("the start folder is that of the display, the first default display, the first search path or the home folder", () => {
    const find = (tdlFileName, files, paths) => findStartFolder({
        getTdlFileName: () => tdlFileName,
        getProfileEntry: (_, entry) => ({ "Default TDL Files": files, "Default Search Paths": paths })[entry],
    });
    assert.equal(find("/a/b.tdl", ["/c/d.tdl"], ["/e"]), "/a");
    assert.equal(find("", ["d.tdl", "/c/d.tdl"], ["/e"]), "/c");
    assert.equal(find("", ["C:\\c\\d.tdl"], undefined), "C:\\c");
    assert.equal(find("b.tdl", [""], ["./", "/e"]), "/e");
    assert.equal(find("", undefined, ["./", "$HOME"]), "$HOME");
});

test("the home folder gets its real name when it is read", () => {
    const { browser, reply, take } = openFileBrowser();
    browser.openStartFolder();
    reply("$HOME", [file("a.tdl")], { resolvedFolderPath: "/home/me" });
    take();
    browser.createFolder();
    assert.equal(take()[0].fullFolderName, "/home/me/Untitled-Folder-1");
});

test("reading the present folder again leaves the text in the path box", () => {
    const { browser, reply } = openFolder("/a", []);
    const shown = [];
    browser.setFolderPathInput = text => shown.push(text);
    browser.handleFileBrowserCommand({ command: "create-folder", success: true });
    reply("/a", [folder("b")], { resolvedFolderPath: "/a" });
    assert.deepEqual(shown, []);
    browser.goToFolder("/a/b/..");
    reply("/a/b/..", [folder("b")], { resolvedFolderPath: "/a" });
    assert.deepEqual(shown, ["/a/b/..", "/a"]);
});

test("only the reply for the present folder is shown", () => {
    const { browser, reply, fail, names } = openFolder("/a", [folder("slow"), folder("fast")]);
    browser.goToFolder("/a/slow");
    browser.goToFolder("/a/fast");
    reply("/a/slow", [file("old.tdl")]);
    assert.deepEqual(names(), ["fast", "slow"]);
    fail("/a/slow");
    assert.equal(browser.getFolderPath(), "/a/fast");
    reply("/a/fast", [file("new.tdl")]);
    assert.deepEqual(names(), ["new.tdl"]);
});

test("an item belongs to the listed folder while the next folder is being read", () => {
    const { browser, take } = openFolder("/a", [file("x.tdl")]);
    browser.goToFolder("/b");
    take();
    browser.openItem(file("x.tdl"));
    assert.deepEqual(take()[0].tdlFileNames, ["/a/x.tdl"]);
});

test("after a failed read the widget goes back to the listed folder, or keeps the path if there is none", () => {
    const { browser, fail } = openFolder("/a", []);
    browser.goToFolder("/missing");
    fail("/missing");
    assert.equal(browser.getFolderPath(), "/a");

    const first = openFileBrowser({ path: "/not/mounted" });
    first.browser.openStartFolder();
    first.fail("/not/mounted");
    assert.equal(first.browser.getFolderPath(), "/not/mounted");
});

test("after a failed read the path box shows the listed folder again as soon as one of its items is used", () => {
    const { browser, fail } = openFolder("/a", [file("x.tdl")]);
    const shown = [];
    browser.setFolderPathInput = text => shown.push(text);
    browser.goToFolder("/missing");
    browser.selectItem(file("x.tdl"));
    assert.deepEqual(shown, ["/missing"], "this folder is still being read");
    fail("/missing");
    assert.deepEqual(shown, ["/missing"], "the user can correct it");
    browser.openItem(file("x.tdl"));
    assert.equal(shown.at(-1), "/a");
    browser.goToFolder("/missing");
    fail("/missing");
    browser.selectItem(file("x.tdl"));
    assert.equal(shown.at(-1), "/a");
});

test("the parent of the bookmarks is not a folder", () => {
    const { browser, press, take } = openFileBrowser({ profile: { "File Browser Bookmarks": [["/a", "yes"]] } });
    browser.openStartFolder();
    press("ArrowUp", { altKey: true });
    browser.fetchFolderContent();
    assert.deepEqual(take(), []);

    browser.openItem(browser.getFolderContent()[0]);
    assert.deepEqual(take(), [readRequest("/a")]);
});

test("going to another folder ends the selection", () => {
    const { browser, press, take } = openFolder("/a/b", [file("x.tdl")]);
    browser.selectItem(file("x.tdl"));
    take();
    press("ArrowUp", { altKey: true });
    assert.deepEqual(take(), [readRequest("/a")]);
    press("Enter");
    assert.deepEqual(take(), []);
});

test("what is chosen while the next folder is being read does not belong to that folder", () => {
    const { browser, take, reply, pictures, press } = openFolder("/day", [file("unit.tdl")], { modal: true });
    browser.goToFolder("/night");
    browser.selectItem(browser.getFolderContent()[0]);
    browser.changeSelectedItemName();
    reply("/night", [file("unit.tdl")]);
    assert.deepEqual([browser.getSelectedItem().name, browser.getItemNameBeingEdited()], ["", false]);
    browser.updateThumbnail({ widgetKey: "FileBrowser_1", tdlFileName: "/day/unit.tdl", image: "day" });
    assert.match(pictures.at(-1), /blank\.svg$/);
    take();
    press("Enter");
    assert.deepEqual(take(), []);

    // the present folder is read again
    browser.selectItem(browser.getFolderContent()[0]);
    reply("/night", [folder("unit.tdl")]);
    assert.deepEqual([browser.getSelectedItem().name, browser.getSelectedItem().type], ["unit.tdl", "folder"]);
    reply("/night", [file("other.tdl")]);
    assert.equal(browser.getSelectedItem().name, "");
});

test("a new item only comes into the folder that is listed, and the path box shows this folder", () => {
    const { browser, take, fail, reply } = openFolder("/a", [file("Untitled-1.tdl")]);
    const shown = [];
    browser.setFolderPathInput = text => shown.push(text);
    browser.goToFolder("/b");
    take();
    browser.createTdlFile();
    browser.createFolder();
    assert.deepEqual(take(), [], "nobody knows the names in the next folder yet");
    fail("/b");
    browser.createTdlFile();
    assert.deepEqual([take()[0].fullFileName, shown.at(-1)], ["/a/Untitled-2.tdl", "/a"]);
    browser.goToFolder("/b");
    reply("/b", []);
    take();
    browser.createFolder();
    assert.equal(take()[0].fullFolderName, "/b/Untitled-Folder-1");
});

test("the arrow keys visit every visible row and prevent the default scroll", () => {
    const { browser, press } = openFolder("/a", [file("a.tdl"), file("b.edl"), file("c.txt"), file("d.stp"), folder("e")]);
    const visited = [];
    for (let i = 0; i < 5; i++) {
        assert.equal(press("ArrowDown"), true);
        visited.push(browser.getSelectedItem().name);
    }
    assert.deepEqual(visited, ["a.tdl", "b.edl", "d.stp", "e", "e"]);
    press("ArrowUp");
    assert.equal(browser.getSelectedItem().name, "d.stp");
    browser.filterText = "A.";
    press("ArrowUp");
    assert.equal(browser.getSelectedItem().name, "a.tdl");
});

test("the keys in the rename box do not move the selection", () => {
    const { browser, press, take } = openFolder("/a", [file("a.tdl"), file("b.tdl")]);
    browser.selectItem(browser.getFolderContent()[0]);
    browser.changeSelectedItemName();
    take();
    assert.equal(press("ArrowDown"), false);
    press("Enter");
    assert.equal(browser.getSelectedItem().name, "a.tdl");
    assert.deepEqual(take(), []);

    // the box goes away with the folder, the keys are for the table again
    browser.goToFolder("/b");
    assert.equal(browser.getItemNameBeingEdited(), false);
});

test("Enter without a selected item does nothing", () => {
    const { press, take } = openFolder("/a", [file("a.tdl")]);
    press("Enter");
    assert.deepEqual(take(), []);
});

test("a click while the display is being edited opens and creates nothing", () => {
    const { browser, press, take, setMode } = openFolder("/a", [file("a.tdl"), folder("b")]);
    setMode(editing);
    browser.openItem(file("a.tdl"));
    browser.openItem(folder("b"));
    press("ArrowDown");
    assert.deepEqual(take(), []);
    assert.equal(browser.getSelectedItem().name, "");
});

test("a new item gets a name that is free on every disk", () => {
    const { browser, take, reply } = openFolder("/a", [file("untitled-1.TDL"), file("Untitled-3.tdl"), folder("Untitled-Folder-1")]);
    browser.createTdlFile();
    browser.createFolder();
    assert.deepEqual(take().map(({ fullFileName, fullFolderName }) => fullFileName ?? fullFolderName), ["/a/Untitled-2.tdl", "/a/Untitled-Folder-2"]);

    // the name was used by somebody else in the meantime, the list is out of date
    browser.handleFileBrowserCommand({ command: "create-tdl-file", success: false });
    assert.deepEqual(take(), [readRequest("/a")]);
    reply("/a", [1, 2, 3].map(index => file(`Untitled-${index}.tdl`)));
    assert.equal(getFreeName(browser.getFolderContent().map(item => item.name), "Untitled-", ".tdl"), "Untitled-4.tdl");
});

test("a renamed item stays selected, also if the folder was read again", () => {
    const { browser, reply, take } = openFolder("/a", [file("a.tdl"), file("b.tdl")]);
    browser.selectItem(browser.getFolderContent()[0]);
    reply("/a", [file("a.tdl"), file("b.tdl")]);
    const rename = { command: "change-item-name", folder: "/a", oldName: "a.tdl", newName: "c.tdl" };

    browser.handleFileBrowserCommand({ ...rename, success: false });
    browser.handleFileBrowserCommand({ ...rename, folder: "/other", success: true });
    assert.equal(browser.getSelectedItem().name, "a.tdl");
    browser.handleFileBrowserCommand({ ...rename, success: true });
    assert.equal(browser.getSelectedItem().name, "c.tdl");
    assert.deepEqual(browser.getFolderContent().map(item => item.name), ["c.tdl", "b.tdl"]);

    // it is moved if the name has a path in it
    take();
    browser.handleFileBrowserCommand({ ...rename, oldName: "c.tdl", newName: "sub/c.tdl", success: true });
    assert.deepEqual(take(), [readRequest("/a")]);
    reply("/a", [file("b.tdl"), folder("sub")]);
    assert.equal(browser.getSelectedItem().name, "");
});

test("the preview shows only the picture of the selected file", () => {
    const { browser, pictures, take } = openFolder("/a", [file("a.tdl"), file("b.tdl"), folder("c.tdl")]);
    const answer = tdlFileName => browser.updateThumbnail({ widgetKey: "FileBrowser_1", tdlFileName, image: tdlFileName });
    browser.selectItem(file("a.tdl"));
    browser.selectItem(file("b.tdl"));
    assert.deepEqual(take().map(request => request.tdlFileName), ["/a/a.tdl", "/a/b.tdl"]);
    answer("/a/a.tdl");
    answer("/a/b.tdl");
    assert.deepEqual(pictures.filter(image => image.endsWith(".tdl")), ["/a/b.tdl"]);

    browser.selectItem(folder("c.tdl"));
    answer("/a/b.tdl");
    assert.deepEqual(take(), []);
    assert.match(pictures.at(-1), /blank\.svg$/);
});

test("a bookmarked folder may have a dot in its path", () => {
    const bookmarks = [["/Users/john.smith/displays-v1.2", "yes"], ["/a/main.tdl", "no"], ["C:\\displays", "no"], "/b/flat.tdl", null];
    const { browser, names, take } = openFileBrowser({ profile: { "File Browser Bookmarks": bookmarks } });
    browser.openStartFolder();
    assert.deepEqual(browser.getFolderContent().map(item => item.type), ["folder", "file", "folder", "file"]);
    assert.deepEqual(names().slice(3), ["/b/flat.tdl"], "only the path is written in this row");
    browser.openItem(browser.getFolderContent()[1]);
    assert.deepEqual(take(), [checkRequest("/a/main.tdl")]);
    checked(browser, "/a/main.tdl", "file");
    assert.deepEqual(take()[0].tdlFileNames, ["/a/main.tdl"]);
    browser.openItem(browser.getFolderContent()[2]);
    assert.deepEqual(take(), [readRequest("C:\\displays")]);
});

test("duplicate bookmarks cannot trap the keyboard on a repeated row", () => {
    const bookmarks = [["/A", "yes"], ["/A", "no"], "/A", ["/B", "yes"]];
    const { browser, names, press } = openFileBrowser({ profile: { "File Browser Bookmarks": bookmarks } });
    browser.openStartFolder();
    assert.deepEqual(names(), ["/A", "/B"]);
    press("ArrowDown");
    press("ArrowDown");
    assert.equal(browser.getSelectedItem().name, "/B");
    press("ArrowUp");
    assert.equal(browser.getSelectedItem().name, "/A");
});

test("a bookmarked folder with a display extension is never previewed or opened as a file", () => {
    const path = "/a/ARCHIVE.tdl";
    for (const openEarly of [true, false]) {
        const { browser, press, take } = openFileBrowser({ modal: true, profile: { "File Browser Bookmarks": [[path, "yes"]] } });
        browser.openStartFolder();
        press("ArrowDown");
        if (openEarly) press("Enter");
        assert.deepEqual(take(), [checkRequest(path)]);
        checked(browser, path, "folder");
        if (!openEarly) {
            assert.deepEqual(take(), []);
            assert.equal(browser.getSelectedItem().type, "folder");
            press("Enter");
        }
        assert.deepEqual(take(), [readRequest(path)]);
        browser.goToBookmarks();
        assert.equal(browser.getFolderContent()[0].type, "folder", "the known type survives returning to bookmarks");
    }
});

test("the case and separators of a Windows bookmark may differ from the listing", () => {
    const path = "C:/ops/archive.db";
    const { browser, take, reply } = openFileBrowser({ profile: { "File Browser Bookmarks": [[path, "no"]] } });
    browser.openStartFolder();
    browser.openItem(browser.getFolderContent()[0]);
    assert.deepEqual(take(), [checkRequest(path)]);
    checked(browser, path, "folder");
    assert.deepEqual(take(), [readRequest(path)]);
    browser.goToFolder("C:\\ops");
    reply("C:\\ops", [folder("Archive.DB")]);
    browser.goToBookmarks();
    assert.equal(browser.getFolderContent()[0].type, "folder");
});

test("only the current bookmark can start a preview or complete a pending Open", () => {
    const paths = ["/a/first.tdl", "/a/second.bob"];
    const { browser, press, take } = openFileBrowser({ modal: true, profile: { "File Browser Bookmarks": paths } });
    browser.openStartFolder();
    press("ArrowDown");
    press("Enter");
    press("ArrowDown");
    assert.deepEqual(take(), paths.map(checkRequest));
    checked(browser, paths[0], "folder");
    assert.deepEqual(take(), []);
    checked(browser, paths[1], "file");
    assert.deepEqual(take(), [{ event: "fetch-thumbnail", tdlFileName: paths[1] }]);
    press("Enter");
    const [open, close] = take();
    assert.deepEqual([open.tdlFileNames, close.event], [[paths[1]], "close-window"]);
});

test("checking a missing bookmark stays quiet until Open", () => {
    const path = "/a/missing.tdl";
    const { browser, press, take } = openFileBrowser({ profile: { "File Browser Bookmarks": [path] } });
    browser.openStartFolder();
    press("ArrowDown");
    assert.deepEqual(take(), [checkRequest(path)]);
    checked(browser, path);
    assert.deepEqual(take(), []);
    press("Enter");
    assert.deepEqual(take(), [checkRequest(path)]);
    checked(browser, path);
    assert.deepEqual(take()[0].tdlFileNames, [path]);
});

test("a pending bookmark Open is cancelled by changing folders or editing the display", () => {
    const path = "/a/panel.db";
    for (const action of ["navigate", "edit"]) {
        const { browser, setMode, press, take } = openFileBrowser({ modal: true, profile: { "File Browser Bookmarks": [path] } });
        browser.openStartFolder();
        press("ArrowDown");
        press("Enter");
        assert.deepEqual(take(), [checkRequest(path)]);
        if (action === "navigate") {
            browser.goToFolder("/elsewhere");
            assert.deepEqual(take(), [readRequest("/elsewhere")]);
        } else {
            setMode(editing);
            setMode(operating);
        }
        checked(browser, path, "file");
        assert.deepEqual(take(), []);
    }
});

test("opening a web bookmark checks only the granted path and requests no preview", () => {
    const path = "/private/granted.tdl";
    const { browser, root, press, take } = openFileBrowser({ modal: true, profile: { "File Browser Bookmarks": [[path, "no"]] } });
    root.getDisplayWindowClient().getMainProcessMode = () => "web";
    browser.openStartFolder();
    press("ArrowDown");
    assert.deepEqual(take(), []);
    press("Enter");
    assert.deepEqual(take(), [checkRequest(path)]);
    checked(browser, path, "file");
    const requests = take();
    assert.deepEqual(requests.map(request => request.event), ["open-tdl-file", "close-window"]);
    assert.deepEqual(requests[0].tdlFileNames, [path]);
});

test("a display that was saved as .json can be opened, but not every .json file is listed as a display", () => {
    const { browser, take } = openFileBrowser({ profile: { "File Browser Bookmarks": [["/a/main.json", "yes"]] } });
    browser.openStartFolder();
    const [bookmark] = browser.getFolderContent();
    assert.deepEqual([bookmark.type, browser.isRowVisible(bookmark)], ["file", true]);
    browser.openItem(bookmark);
    assert.deepEqual(take(), [checkRequest("/a/main.json")]);
    checked(browser, "/a/main.json", "file");
    assert.deepEqual(take()[0].tdlFileNames, ["/a/main.json"]);
    assert.deepEqual([isDisplayFile("data.json"), getFileKind("data.json", "file"), isDisplayFile("MAIN.TDL")], [false, "File", true]);
});

test("a file is opened as the profile says for files opened by hand", () => {
    const open = (editable, mode) => {
        const { browser, take } = openFolder("/a", [file("a.tdl")], {
            profile: { "Manually Opened TDL Editable": editable, "Manually Opened TDL Mode": mode },
        });
        browser.openItem(file("a.tdl"));
        const [request] = take();
        return [request.editable, request.mode];
    };
    assert.deepEqual(open("Yes", "Editing"), [true, "editing"]);
    assert.deepEqual(open("No", "Operating"), [false, "operating"]);
    assert.deepEqual(open(undefined, undefined), [false, "operating"]);
});

test("the kind of a file is taken from its extension", () => {
    for (const name of ["a.tdl", "a.bob", "a.edl", "a.db", "a.template", "a.stp", "a.plt"]) {
        assert.ok(isDisplayFile(name), name);
        assert.notEqual(getFileKind(name, "file"), "File", name);
        assert.equal(getFileKind(name, "folder"), "Folder");
    }
    assert.equal(getFileKind("mystp", "file"), "File");
    assert.equal(getFileKind("notes.txt", "file"), "File");
});

test("names that differ only in upper and lower case keep their order", () => {
    const names = ["b", "main.tdl", "A", "Main.tdl"];
    const ascending = [...names].sort(compareNames);
    assert.deepEqual(ascending, ["A", "b", "Main.tdl", "main.tdl"]);
    assert.deepEqual([...ascending].sort(compareNames), ascending);
    assert.equal(compareNames("a", "a"), 0);
});

/** The File Browser on a page. It shows the folder with these items, or the bookmarks of the profile. */
function showFolder(t, folderPath, items, options) {
    const browser = openFileBrowser({ path: folderPath, ...options });
    const page = openPage(t, browser.root.getElement());
    const reply = (...args) => page.act(() => browser.reply(...args));
    reply(folderPath, items);
    browser.take();
    return {
        ...browser, page, reply,
        rows: () => page.all("tr").slice(1).map(row => page.text(row.childNodes[0])),
        pathBox: () => page.inputOf("File Browser for"),
        filterBox: () => page.inputOf("Filter:"),
    };
}

test("a path is only used after the Enter key, and Refresh reads the listed folder", t => {
    const { page, pathBox, take, reply, rows } = showFolder(t, "/a", [folder("b")]);
    assert.equal(pathBox().value, "/a");
    page.type(pathBox(), "/missing");
    page.leave();
    assert.deepEqual(take(), []);
    page.click("Refresh");
    assert.deepEqual(take(), [readRequest("/a")]);
    assert.equal(pathBox().value, "/a");

    page.enter(pathBox(), "/missing");
    assert.deepEqual(take(), [readRequest("/missing")]);
    reply("/missing", [], { success: false });
    assert.equal(pathBox().value, "/missing", "the user can correct it");
    assert.deepEqual(rows(), ["b"]);
    page.click("Refresh");
    assert.deepEqual(take(), [readRequest("/a")]);
    page.click("Up");
    assert.deepEqual(take(), [readRequest("/")]);
});

test("a normalized folder reply preserves a newer draft in the path box", t => {
    const { page, pathBox, browser, rows, take, reply } = showFolder(t, "/a", []);
    page.enter(pathBox(), "/new/sub/..");
    assert.deepEqual(take(), [readRequest("/new/sub/..")]);
    page.type(pathBox(), "/corrected");
    reply("/new/sub/..", [folder("listed")], { resolvedFolderPath: "/new" });
    assert.deepEqual([browser.getFolderPath(), rows(), pathBox().value], ["/new", ["listed"], "/corrected"]);
    page.press("Enter");
    assert.deepEqual(take(), [readRequest("/corrected")]);
    reply("/corrected", [], { resolvedFolderPath: "/resolved" });
    assert.equal(pathBox().value, "/resolved");
});

test("the list is sorted by the column that is clicked, and a second click turns the order around", t => {
    const items = [["b.tdl", 3, 100], ["a.tdl", 1, 3000], ["C.tdl", 2, 5e6]].map(([name, timeModified, size]) => ({ name, type: "file", timeModified, size }));
    const { page, rows } = showFolder(t, "/a", items);
    const orders = title => [0, 1].map(() => {
        page.click(title);
        return rows().map(name => name[0]).join("");
    });
    assert.equal(rows().join(" "), "a.tdl b.tdl C.tdl");
    assert.deepEqual(orders("Date Modified"), ["aCb", "bCa"]);
    assert.deepEqual(orders("Size"), ["baC", "Cab"]);
    assert.deepEqual(orders("Name"), ["abC", "Cba"]);
    assert.deepEqual(["C.tdl", "a.tdl", "b.tdl"].map(name => page.text(page.around(name, "tr").childNodes[2])), ["4.8 MB", "2.9 kB", "100 Bytes"]);
});

test("the filter and the check box choose the rows, a folder that is opened shows all of its rows", t => {
    const { page, browser, rows, filterBox, reply, take } = showFolder(t, "/a", [file("Main.tdl"), file("main.txt"), file("other.bob"), folder("mainframe")]);
    assert.deepEqual(rows(), ["Main.tdl", "mainframe", "other.bob"]);
    page.click(page.inputOf("Only show TDM related files:"));
    assert.deepEqual(rows(), ["Main.tdl", "main.txt", "mainframe", "other.bob"]);
    page.click("other.bob");
    page.type(filterBox(), "MAIN");
    assert.deepEqual(rows(), ["Main.tdl", "main.txt", "mainframe"]);
    assert.equal(browser.getSelectedItem().name, "", "nobody can see what would be opened");
    page.click("main.txt");
    assert.equal(browser.getSelectedItem().name, "main.txt");
    take();
    page.doubleClick("mainframe");
    assert.deepEqual(take(), [readRequest("/a/mainframe")]);
    reply("/a/mainframe", [file("x.tdl")]);
    assert.deepEqual([rows(), filterBox().value], [["x.tdl"], ""]);
});

test("a remounted filter shows the text still applied to the rows", t => {
    const { root, browser } = openFolder("/a", [file("unit.tdl"), file("other.tdl")]);
    browser.filterText = "unit";
    const page = openPage(t, root.getElement());
    assert.equal(page.inputOf("Filter:").value, "unit");
    assert.ok(page.has("unit.tdl") && !page.has("other.tdl"));
});

test("renaming waits for a consistent path and ends when the display is edited", t => {
    const { page, browser, pathBox, take, reply, setMode } = showFolder(t, "/a", [file("unit.db")]);
    page.enter(pathBox(), "/a/sub");
    page.click("unit.db");
    page.click("Rename");
    assert.equal(browser.getItemNameBeingEdited(), false);
    reply("/a/sub", [], { success: false });
    page.click("Rename");
    assert.deepEqual([pathBox().value, browser.getItemNameBeingEdited()], ["/a", true]);
    page.type(pathBox(), "/b");
    assert.equal(browser.getItemNameBeingEdited(), false, "the address can be edited using only the keyboard");
    page.click("Rename");
    assert.deepEqual([pathBox().value, browser.getItemNameBeingEdited()], ["/a", true]);
    take();
    setMode(editing);
    assert.equal(browser.getItemNameBeingEdited(), false);
    assert.deepEqual(take(), []);
});

test("a rename immediately clears hidden selections and obsolete previews", t => {
    const { page, browser, take, filterBox, reply } = showFolder(t, "/a", [file("day.tdl")], { modal: true });
    const rename = (oldName, newName) => page.act(() => browser.handleFileBrowserCommand({
        command: "change-item-name", folder: "/a", oldName, newName, success: true,
    }));
    const preview = () => page.act(() => browser.updateThumbnail({ tdlFileName: "/a/day.tdl", image: "data:old" }));
    page.click("day.tdl");
    preview();
    rename("day.tdl", "day.db");
    reply("/a", [file("day.db")]);
    preview();
    assert.match(page.all("img").at(-1).attributes.src, /blank\.svg$/);
    page.type(filterBox(), "day");
    rename("day.db", "night.db");
    take();
    page.click("Open");
    assert.deepEqual(take(), [], "the new listing has not arrived yet");
    assert.equal(browser.getSelectedItem().name, "");
});

test("a file is renamed after the Enter key, and a click beside the box ends the renaming", t => {
    const { page, take, browser, rows } = showFolder(t, "/a", [file("a.tdl"), file("b.tdl")]);
    page.click("Rename");
    assert.equal(browser.getItemNameBeingEdited(), false, "nothing is selected");
    const rename = () => {
        page.click("a.tdl");
        page.click("Rename");
        take();
        return page.all("input", page.all("table")[0])[0];
    };
    page.enter(rename(), "a.tdl");
    assert.deepEqual(take(), []);
    page.click(rename());
    assert.equal(browser.getItemNameBeingEdited(), true, "a click into the box");
    page.click("b.tdl");
    assert.equal(browser.getItemNameBeingEdited(), false);

    page.enter(rename(), "c.tdl");
    const request = { event: "file-browser-command", command: "change-item-name", folder: "/a", oldName: "a.tdl", newName: "c.tdl" };
    assert.deepEqual(take(), [request]);
    assert.deepEqual(rows(), ["a.tdl", "b.tdl"], "the file has its old name until the main process has changed it");
    page.act(() => browser.handleFileBrowserCommand({ ...request, success: true }));
    assert.deepEqual(rows(), ["b.tdl", "c.tdl"]);
});

test("the File Browser that asks for a file closes when a file is opened, not when a folder is", t => {
    const { page, take, reply } = showFolder(t, "/a", [file("a.tdl"), folder("b")], { modal: true });
    const events = () => take().map(({ event }) => event).filter(event => event !== "fetch-thumbnail");
    page.click("Open");
    assert.deepEqual(events(), []);
    page.click("b");
    page.click("Open");
    assert.deepEqual(events(), ["fetch-folder-content"]);
    reply("/a/b", [file("c.tdl")]);
    page.click("Open");
    assert.deepEqual(events(), [], "the folder is not selected any more");
    page.click("c.tdl");
    page.click("Open");
    const [request, ...others] = take().filter(({ event }) => event !== "fetch-thumbnail");
    assert.deepEqual([request.event, request.openedByHand, others.map(({ event }) => event)], ["open-tdl-file", true, ["close-window"]]);
    page.click("Cancel");
    assert.deepEqual(events(), ["close-window"]);
});

test("the bookmarks have no other columns and no buttons for a folder", t => {
    const { page, take, rows, pathBox, reply } = showFolder(t, "/a", [], { profile: { "File Browser Bookmarks": [["/b", "yes"], ["/c/d.tdl", "no"]] } });
    assert.deepEqual([pathBox().value, rows()], ["bookmarks", ["/b", "/c/d.tdl"]]);
    assert.equal(page.has("Size"), false);
    for (const button of ["Refresh", "Up", "Create Folder", "Create TDL File"]) page.click(button);
    page.focus(pathBox());
    page.press("Enter");
    assert.deepEqual(take(), []);
    page.enter(pathBox(), "/b");
    reply("/b", []);
    page.click("Create Folder");
    assert.deepEqual(take().map(({ fullFolderName }) => fullFolderName), [undefined, "/b/Untitled-Folder-1"]);
    page.click("Bookmarks");
    assert.deepEqual(rows(), ["/b", "/c/d.tdl"]);
});

test("a pending bookmark Open cannot replace a new address", t => {
    const path = "/a/Archive.tdl";
    const { page, pathBox, take, browser } = showFolder(t, "/a", [], { modal: true, profile: { "File Browser Bookmarks": [path] } });
    page.click(path);
    page.click("Open");
    assert.deepEqual(take(), [checkRequest(path)]);
    page.type(pathBox(), "/different");
    page.act(() => checked(browser, path, "folder"));
    assert.deepEqual([take(), pathBox().value], [[], "/different"]);
});

test("Refresh takes a new picture of the selected display", t => {
    const { page, take, browser, reply, filterBox } = showFolder(t, "/a", [file("a.tdl"), file("b.edl")]);
    const picture = () => page.all("img").at(-1).attributes.src;
    const pictureRequests = () => take().filter(({ event }) => event === "fetch-thumbnail").map(({ tdlFileName }) => tdlFileName);
    const answer = image => page.act(() => browser.updateThumbnail({ widgetKey: "FileBrowser_1", tdlFileName: "/a/a.tdl", image }));
    page.click("a.tdl");
    answer("data:old");
    take();
    page.click("Refresh");
    assert.match(picture(), /blank\.svg$/);
    assert.deepEqual(pictureRequests(), [], "the file may not be there any more");
    reply("/a", [{ ...file("a.tdl"), size: 2 }, file("b.edl")]);
    assert.deepEqual(pictureRequests(), ["/a/a.tdl"]);
    answer("data:new");
    assert.equal(picture(), "data:new");
    // only Refresh asks again
    page.type(filterBox(), "a");
    reply("/a", [file("a.tdl")]);
    assert.deepEqual([pictureRequests(), picture()], [[], "data:new"]);
    page.click("Refresh");
    reply("/a", [file("b.edl")]);
    assert.deepEqual(pictureRequests(), []);
});

test("a display has a picture, whatever letters its extension has", () => {
    const { browser, take } = openFolder("/a", []);
    for (const name of ["a.TDL", "b.TdL", "c.BOB", "d.EDL", "tdl"]) browser.selectItem(file(name));
    assert.deepEqual(take().map(({ tdlFileName }) => tdlFileName), ["/a/a.TDL", "/a/b.TdL", "/a/c.BOB"]);
});

test("the picture of a display is asked for in desktop mode only", t => {
    const { page, take, browser, root } = showFolder(t, "/a", [file("a.tdl"), file("b.edl")]);
    const picture = () => page.all("img").at(-1).attributes.src;
    page.click("a.tdl");
    assert.deepEqual(take().map(({ tdlFileName }) => tdlFileName), ["/a/a.tdl"]);
    page.act(() => browser.updateThumbnail({ widgetKey: "FileBrowser_1", tdlFileName: "/a/a.tdl", image: "data:a" }));
    assert.equal(picture(), "data:a");
    page.click("b.edl");
    assert.deepEqual(take(), []);
    assert.match(picture(), /blank\.svg$/);
    root.getDisplayWindowClient().getMainProcessMode = () => "web";
    page.click("a.tdl");
    assert.deepEqual(take(), []);
});
