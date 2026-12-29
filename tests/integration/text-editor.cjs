const assert = require("node:assert/strict");
const { HiddenDisplay, runWithElectron } = require("../support/hidden-display.cjs");
const { clickText } = require("../support/plot-reading.cjs");

runWithElectron("Text Editor undo, redo and saved contents", async () => {
    const display = await HiddenDisplay.open();
    const fileName = "/notes.txt";
    const last = event => display.requests.findLast(request => request.event === event)?.data;
    await display.load([], { fileName: "", utilityType: "TextEditor", utilityOptions: { fileName } });
    const { displayWindowId, widgetKey } = last("open-text-file");
    display.agent.sendFromMainProcess("text-file-contents", {
        displayWindowId, widgetKey, fileName, fileContent: "alpha", readable: true, writable: true, encoding: "utf-8",
    });
    await display.settle();
    const lines = () => display.run(() => [...document.querySelectorAll(".cm-line")].map(line => line.textContent));
    const modified = () => last("set-window-title").newTitle.match(/ \[Modified\]$/)?.[0] ?? "";
    const [line] = await display.find(".cm-line");
    await display.click(line.x + 3, line.y + line.height / 2);
    await display.key("Home");
    await display.key("ArrowRight", { times: 2 });
    await display.key("Enter");
    assert.deepEqual(await lines(), ["al", "pha"]);
    assert.equal(modified(), " [Modified]");

    display.page.undo();
    await display.settle();
    assert.deepEqual(await lines(), ["alpha"]);
    assert.equal(modified(), "");

    display.page.redo();
    await display.settle();
    assert.deepEqual(await lines(), ["al", "pha"]);
    assert.equal(modified(), " [Modified]");

    const mac = process.platform === "darwin";
    await display.key("z", { modifiers: [mac ? "meta" : "ctrl"] });
    assert.deepEqual(await lines(), ["alpha"]);
    await display.key(mac ? "z" : "y", { modifiers: mac ? ["meta", "shift"] : ["ctrl"] });
    assert.deepEqual(await lines(), ["al", "pha"]);
    await clickText(display, "Save File");
    const saved = await display.until("save", () => last("save-text-file"));
    assert.equal(saved.fileContents, "al\npha");
    display.agent.sendFromMainProcess("update-text-editor-modified-status", { displayWindowId, widgetKey, saveId: saved.saveId });
    await display.settle();
    assert.equal(modified(), "");

    await display.key("z", { modifiers: [mac ? "meta" : "ctrl"] });
    assert.deepEqual(await lines(), ["alpha"]);
    assert.equal(modified(), " [Modified]");
    display.page.redo();
    await display.settle();
    assert.deepEqual(await lines(), ["al", "pha"]);
    assert.equal(modified(), "");
    display.page.undo();
    await display.settle();
    await display.key("Enter");
    assert.deepEqual(await lines(), ["al", "pha"]);
    assert.equal(modified(), "");

    await display.key("x");
    await clickText(display, "Save File");
    const next = await display.until("second save", () => {
        const request = last("save-text-file");
        return request.saveId !== saved.saveId && request;
    });
    assert.equal(next.fileContents, "al\nxpha");
    await display.key("y");
    display.agent.sendFromMainProcess("update-text-editor-modified-status", { displayWindowId, widgetKey, saveId: next.saveId });
    await display.settle();
    assert.equal(modified(), " [Modified]");
    await display.key("z", { modifiers: [mac ? "meta" : "ctrl"] });
    assert.deepEqual(await lines(), ["al", "xpha"]);
    assert.equal(modified(), "");
    display.close();
});
