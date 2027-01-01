const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, symlinkSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { WebSocket } = require("ws");
require("./support/electron.cjs");
const { until } = require("./support/tdm.cjs");
const { built } = require("./support/main.cjs");
const { removeFolder } = require("./support/remove-folder.cjs");
const { DisplayWindowIpc } = built("mainProcess/windows/DisplayWindow/DisplayWindowIpc");
const { DisplayWindowTerminal } = built("mainProcess/windows/DisplayWindow/DisplayWindowTerminal");
const { parseChannelData } = built("common/Epics");

function createIpc() {
    const texts = [];
    const client = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: text => texts.push(text) };
    const clients = { "1-1": client };
    const main = { getIpcManager: () => ({ getClients: () => clients }) };
    const ipc = new DisplayWindowIpc({ getId: () => "1-1", getWindowAgentsManager: () => ({ getMainProcess: () => main }) });
    return { ipc, client, clients, texts };
}

test("NaN, Infinity and 64-bit integers reach the window", () => {
    const { ipc, texts } = createIpc();
    ipc.sendFromMainProcess("new-channel-data", { newDbrData: { "ca://A": [{ value: NaN }, { value: [1, -Infinity] }], "pva://B": [9007199254740993n] } });
    assert.deepEqual(parseChannelData(texts[0]).data.newDbrData, {
        "ca://A": [{ value: NaN }, { value: [1, -Infinity] }], "pva://B": ["9007199254740993"],
    });
    for (const event of ["ca-get-result", "ca-get-meta-result", "ia-get-result", "pva-get-result", "pva-get-meta-result"]) {
        ipc.sendFromMainProcess(event, { value: Infinity });
        assert.equal(parseChannelData(texts.at(-1)).data.value, Infinity, event);
    }
});

test("a window that is not connected or does not read its messages takes no more samples", () => {
    const { ipc, client, clients } = createIpc();
    assert.equal(ipc.isReadyForChannelData(), true);
    client.bufferedAmount = 32 * 1024 * 1024;
    assert.equal(ipc.isReadyForChannelData(), false);
    client.bufferedAmount = 0;
    client.readyState = WebSocket.CLOSING;
    assert.equal(ipc.isReadyForChannelData(), false);
    delete clients["1-1"];
    assert.equal(ipc.isReadyForChannelData(), false);
});

test("the terminal gets an answer for a file that does not exist", async t => {
    const folder = mkdtempSync(join(tmpdir(), "tdm-terminal-"));
    t.after(() => removeFolder(folder));
    writeFileSync(join(folder, "a"), "");
    symlinkSync("missing", join(folder, "link"));
    const results = new Map();
    const terminal = new DisplayWindowTerminal({ sendFromMainProcess: (event, { ioId, result }) => results.set(ioId, result) });
    const run = async (command, fileName) => {
        const ioId = results.size;
        terminal.executeTerminalCommand({ displayWindowId: "1-1", widgetKey: "Terminal_1", ioId, command, args: [fileName] });
        await until("the answer", () => results.has(ioId));
        return results.get(ioId);
    };
    assert.deepEqual(await run("fs.readdir", folder), [["a", "link"]]);
    assert.deepEqual(await run("fs.isDirectory", folder), [true]);
    for (const command of ["fs.readdir", "fs.stat", "fs.isDirectory"]) {
        assert.deepEqual(await run(command, join(folder, "link")), [], command);
    }
});
