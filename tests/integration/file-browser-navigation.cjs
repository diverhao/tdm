const assert = require("node:assert/strict");
const { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { HiddenDisplay, runWithElectron, widget } = require("../support/hidden-display.cjs");
const { clickText } = require("../support/plot-reading.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");

async function checkBookmarkAndRename(folder) {
    const archive = join(folder, "Archive.tdl");
    mkdirSync(archive);
    writeFileSync(join(archive, "Panel.db"), "record");
    const otherCase = join(folder, "ARCHIVE.tdl");
    const bookmark = existsSync(otherCase) ? otherCase : archive;

    const display = await HiddenDisplay.open();
    display.allowed.add("file-browser-command");
    display.allowed.add("fetch-folder-content");
    display.agent.sendFromMainProcess("selected-profile-contents", {
        contents: { "EPICS Custom Environment": { "File Browser Bookmarks": { value: [[bookmark, "Yes"], [bookmark, "No"]] } } },
    });
    await display.load([widget("FileBrowser", "FileBrowser_1", { place: [0, 0, 1000, 600], text: { modal: true } })]);
    const select = async () => {
        const [first] = await display.find("tbody td");
        await display.click(first.x + 8, first.y + first.height / 2);
    };
    assert.equal((await display.find("tbody tr")).length, 1);
    await select();
    await display.key("Enter");
    await display.until("the contents of the bookmarked folder", async () => (await display.text()).includes("Panel.db"));
    assert.deepEqual(display.requests.filter(({ event }) => ["fetch-thumbnail", "open-tdl-file", "close-window"].includes(event)), []);
    await select();
    await clickText(display, "Rename");
    await display.run(() => document.querySelector("table input").select());
    await display.type("panel.db");
    await display.key("Enter");
    await display.until("the new spelling", async () => (await display.text()).includes("panel.db"));
    assert.deepEqual(readdirSync(archive), ["panel.db"]);
    display.close();
}

runWithElectron("File Browser navigation and renaming", async () => {
    const display = await HiddenDisplay.open();
    const widgetKey = "FileBrowser_1", folderPath = "/fixture";
    await display.load([widget("FileBrowser", widgetKey, { place: [0, 0, 1000, 600], text: { path: folderPath } })]);
    const folderContent = Array.from({ length: 100 }, (_, index) => ({
        name: "A" + String(index).padStart(3, "0") + ".db", type: "file", timeModified: 1000, size: 1,
    }));
    display.agent.sendFromMainProcess("fetch-folder-content-reply", { widgetKey, folderPath, folderContent, success: true });
    await display.settle();

    const isVisible = selector => display.run(selector => {
        const viewport = document.querySelector("table").parentElement;
        const { top, bottom } = document.querySelector(selector).getBoundingClientRect();
        const start = viewport.getBoundingClientRect().top;
        return top >= start - 1 && bottom <= start + viewport.clientHeight + 1;
    }, selector);
    const [first] = await display.find("tbody td");
    await display.click(first.x + 8, first.y + first.height / 2);
    await display.move(900, 500);
    await display.key("ArrowDown", { times: 35 });
    assert.ok(await isVisible("tbody tr:nth-child(36)"));
    await display.key("Enter");
    const opened = display.requests.find(({ event }) => event === "open-tdl-file");
    assert.deepEqual(opened.data.tdlFileNames, ["/fixture/A035.db"]);

    await display.key("ArrowUp", { times: 35 });
    assert.ok(await isVisible("tbody tr:first-child"));
    assert.ok(await isVisible("thead tr"), "the column titles are in view again");
    await clickText(display, "Rename");
    assert.ok(await isVisible("table input"));
    assert.equal((await display.find("table input"))[0].value, "A000.db");
    display.close();

    const folder = mkdtempSync(join(tmpdir(), "tdm-bookmarks-"));
    try {
        await checkBookmarkAndRename(folder);
    } finally {
        removeFolder(folder);
    }
});
