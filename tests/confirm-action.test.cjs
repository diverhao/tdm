const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, editing } = require("./support/renderer.cjs");
const { confirmAction } = require("../dist/rendererProcess/widgets/BaseWidget/confirmAction");

test("a confirmed action does not run once the display is edited", () => {
    for (const confirmOnWriteUsePassword of [false, true]) {
        const { root } = openDisplay([]);
        const questions = [], ipcManager = { handleDialogShowMessageBox: ({ info }) => questions.push(info), handleDialogShowInputBox: ({ info }) => questions.push(info) };
        let count = 0;
        const ask = () => {
            confirmAction(ipcManager, { confirmOnWrite: true, confirmOnWriteUsePassword, confirmOnWritePassword: "secret" }, "Reboot?", () => { count++; });
            return () => questions.at(-1).buttons.find(({ text }) => text === "Yes" || text === "OK").handleClick("secret");
        };
        ask()();
        assert.equal(count, 1);
        const answer = ask();
        root.getWindowState().setState(editing);
        answer();
        assert.equal(count, 1);
    }
});
