// Run with Electron: what TDM needs from Electron itself, in a hidden display with the real settings and the preload script
// of its windows. The file dialogs are answered here, and the menus wait for the test.
const { takeMenu } = require("../support/hidden-electron.cjs");
const assert = require("node:assert/strict");
const { dialog } = require("electron");
const { mkdtempSync, readFileSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { HiddenDisplay, widget, runWithElectron } = require("../support/hidden-display.cjs");
const { dist, built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { getWebPreferences } = built("mainProcess/windows/windowOptions");
const { createWebPageWindow } = built("mainProcess/windows/DisplayWindow/createWebPageWindow");

/** All entries of a menu and its submenus, without the lines between them */
const listItems = ({ items }) => items.filter(({ type }) => type !== "separator").flatMap(item => item.submenu ? [item, ...listItems(item.submenu)] : [item]);

runWithElectron("electron-features", async () => {
    const folder = mkdtempSync(join(tmpdir(), "tdm-features-"));
    const d = await HiddenDisplay.open({}, { webPreferences: getWebPreferences(join(dist, "mainProcess/windows/DisplayWindow/preload.js")) });
    d.agent.getDisplayWindowLifeCycleManager().setBrowserWindow(d.window);
    const utilities = d.agent.getDisplayWindowUtilities();
    await d.load([widget("Label", "Label_1", { place: [20, 20, 200, 40], text: { text: "Pump" } })]);
    const chooseMenu = async (label, show) => {
        show();
        const items = listItems(takeMenu());
        const item = items.find(item => item.label === label);
        assert.ok(item, `${label} in ${items.map(({ label }) => label)}`);
        item.click();
    };

    // ---- the page and its preload script ----
    assert.deepEqual(await d.run(() => [typeof require, typeof process, Object.keys(electronAPI).sort()]), ["undefined", "undefined", ["getFilePath", "getZoomFactor"]]);

    // files that are dropped on a display are opened, this needs their full names
    const files = ["a.tdl", "b c.tdl"].map(name => join(folder, name));
    files.forEach(file => writeFileSync(file, "{}"));
    d.requests.length = 0;
    for (const type of ["dragEnter", "dragOver", "drop"]) {
        await d.devtools("Input.dispatchDragEvent", { type, x: 300, y: 300, data: { items: [], files, dragOperationsMask: 1 } });
    }
    const { data } = await d.until("the dropped files", () => d.requests.find(({ event }) => event === "open-tdl-file"));
    assert.deepEqual([data.tdlFileNames, data.mode, data.openedByHand], [files, "operating", true]);

    // ---- menus ----
    for (const [mode, widgetKeys, options] of [
        ["editing", ["Canvas"], {}], ["editing", ["Label_1"], {}], ["operating", ["Canvas"], {}], ["operating", ["Label_1"], {}],
        ...["DataViewer", "Table", "TextEditor", "PvMonitor"].map(widgetType => ["operating", [`${widgetType}_1`], { widgetType, hasSelection: true }]),
    ]) {
        utilities.showContextMenu(mode, widgetKeys, options);
        const items = listItems(takeMenu());
        assert.ok(items.length > 4 && items.every(({ label }) => label !== ""), `${mode}, ${widgetKeys}`);
    }
    utilities.showContextMenuSidebar({ hasSelection: true });
    assert.deepEqual(listItems(takeMenu()).map(({ role, enabled }) => [role, enabled]), [["copy", true], ["cut", true], ["paste", true]]);

    const operatingMenu = () => utilities.showContextMenu("operating", ["Canvas"], {});
    await chooseMenu("150%", operatingMenu);
    await d.until("the zoomed page", async () => await d.run(() => electronAPI.getZoomFactor()) === 1.5);
    operatingMenu();
    assert.ok(takeMenu().items.some(({ label }) => label === "Zoom (150%)"));
    await chooseMenu("100%", operatingMenu);
    await d.until("the normal page", async () => await d.run(() => electronAPI.getZoomFactor()) === 1);

    // ---- files ----
    const dialogs = [];
    for (const [label, name, signature] of [["Save to pdf File", "a.pdf", "%PDF-"], ["Save to Image File", "a.png", "\x89PNG"]]) {
        dialog.showSaveDialog = async options => {
            dialogs.push(options.defaultPath);
            return { canceled: false, filePath: join(folder, name) };
        };
        await chooseMenu(label, operatingMenu);
        const contents = await d.until(name, () => {
            const bytes = readFileSync(join(folder, name), { flag: "a+" });
            return bytes.length > 500 && bytes;
        });
        assert.ok(contents.toString("latin1").startsWith(signature), name);
    }
    // the second dialog begins where the first file was saved
    assert.deepEqual(dialogs, ["", folder]);

    // ---- the window of a web page ----
    const webPage = createWebPageWindow();
    const title = () => webPage.webContents.getTitle();
    const pages = ["first", "second"].map(name => join(folder, `${name}.html`));
    for (const [index, name] of ["first", "second"].entries()) {
        writeFileSync(pages[index], `<title>${name}</title>${name}`);
        await webPage.loadFile(pages[index]);
    }
    const webPageMenu = () => webPage.webContents.emit("context-menu", { preventDefault() {} });
    for (const [label, expected] of [["Back", "first"], ["Back", "first"], ["Forward", "second"], ["Forward", "second"], ["Reload", "second"]]) {
        await chooseMenu(label, webPageMenu);
        await d.until(`${expected} after ${label}`, () => title() === expected && !webPage.webContents.isLoading());
    }
    webPage.destroy();
    removeFolder(folder);
});
