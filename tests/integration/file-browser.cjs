// The renderer sees delayed folder replies. All file commands stay in the test window's request list.
const assert = require("node:assert/strict");
const { HiddenDisplay, runWithElectron, widget } = require("../support/hidden-display.cjs");
const { clickText } = require("../support/plot-reading.cjs");

runWithElectron("File Browser rename", async () => {
    const display = await HiddenDisplay.open();
    const path = "/fixture/day", widgetKey = "FileBrowser_1";
    const last = event => display.requests.findLast(request => request.event === event)?.data;
    const listing = async (folderPath, success) => {
        assert.equal(last("fetch-folder-content").folderPath, folderPath);
        const folderContent = success ? [{ name: "unit.db", type: "file", size: 5, timeModified: 1000 }] : [];
        display.agent.sendFromMainProcess("fetch-folder-content-reply", { widgetKey, folderPath, folderContent, success });
        await display.settle();
    };
    const click = async selector => {
        const [box] = await display.find(selector);
        await display.click(box.x + 8, box.y + box.height / 2);
    };
    for (const edit of [false, true]) {
        await display.load([widget("FileBrowser", widgetKey, { place: [0, 0, 1050, 630], text: { path } })]);
        await listing(path, true);
        await click("input[type=text]");
        assert.equal(await display.run(() => document.activeElement.value), path);
        await display.key("End");
        await display.type("/new");
        await display.key("Enter");
        await display.until("new directory request", () => last("fetch-folder-content").folderPath === path + "/new");
        // The parent row is still visible while the new directory is pending.
        await click("tbody tr td");
        await clickText(display, "Rename");
        assert.deepEqual(await display.find("table input"), []);
        await listing(path + "/new", false);
        await clickText(display, "Rename");
        assert.equal((await display.find("input[type=text]"))[0].value, path);
        await click("table input");
        await display.key("Home");
        await display.type("new");
        if (edit) await display.edit();
        await display.key("Enter");
        await display.settle();
        const request = last("file-browser-command");
        if (edit) {
            assert.equal(request, undefined, "switching to layout editing cancels the file rename");
        } else {
            assert.deepEqual([request.command, request.folder, request.oldName, request.newName], ["change-item-name", path, "unit.db", "newunit.db"]);
        }
    }
    assert.deepEqual(display.problems, []);
    display.close();
});
