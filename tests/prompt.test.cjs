const assert = require("node:assert/strict");
const { test } = require("node:test");
const { fire } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const ReactDOM = require("react-dom/client");
const { openWindow } = require("./support/browser-window.cjs");
const { verifyIpcDispWinToMainProcEvent, verifyIpcMainWinToMainProcEvent } = require("../dist/common/types/IpcEventArgType");
const { PromptOnMainWindow } = require("../dist/rendererProcess/helperWidgets/Prompt/PromptOnMainWindow");
const { IpcManagerOnDisplayWindow } = require("../dist/rendererProcess/windows/DisplayWindow/IpcManagerOnDisplayWindow");
const { IpcManagerOnMainWindow } = require("../dist/rendererProcess/windows/MainWindow/IpcManagerOnMainWindow");

/** The real prompt on a page that only remembers what is on it. `type` and `press` work like the user. */
function openPrompt(t) {
    const page = new Map(), roots = [];
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    t.mock.method(document, "createElement", () => {
        const element = { style: {}, remove: () => page.delete(element.id) };
        return element;
    });
    t.mock.method(document, "getElementById", id => page.get(id) ?? null);
    t.mock.method(document.body, "appendChild", element => page.set(element.id, element));
    t.mock.method(ReactDOM, "createRoot", () => {
        const root = { mounted: true, render: ({ type, props }) => root.contents = mount(t, type, props), unmount: () => root.mounted = false };
        roots.push(root);
        return root;
    });
    const prompt = new PromptOnMainWindow();
    const contents = () => {
        assert.ok(page.has(prompt.getId()), "there is a prompt");
        return roots.at(-1).contents;
    };
    return {
        prompt, roots,
        isOpen: () => page.has(prompt.getId()),
        shown: () => contents().find(prompt._ElementInput).value,
        inputType: () => prompt._ElementInput(contents().find(prompt._ElementInput)).props.type,
        type: text => contents().find(prompt._ElementInput).handleChange({ target: { value: text } }),
        press: text => {
            const row = prompt._ElementButtons(contents().find(prompt._ElementButtons));
            row.props.children.find(button => button.props.children === text).props.handleClick({ preventDefault() {} });
        },
        pressEsc: () => fire("keydown", { key: "Escape" }),
    };
}

// first, because the prompts that other tests leave open get the keys, too
test("the Tab key moves the focus between the input box and the buttons, and only the focused button gets Enter and space", async t => {
    const { page, client } = openWindow(t);
    const prompt = client.getPrompt();
    const ask = () => {
        let answer;
        page.act(() => { answer = prompt.showInputBox({ text: "File name", defaultContent: "a.tdl" }); });
        page.type(page.all("input").at(-1), "b.tdl");
        return answer;
    };
    const focused = () => document.activeElement?.textContent;
    const first = ask();
    page.press("Enter");
    assert.ok(prompt.isOpen(), "Enter in the input box does not confirm");
    const order = [];
    for (const shiftKey of [false, false, false, true, true]) {
        assert.equal(page.press("Tab", { shiftKey }), false, "the browser would go to the page behind");
        order.push(focused());
    }
    assert.deepEqual(order, ["OK", "Cancel", "", "Cancel", "OK"]);
    page.press("Enter");
    assert.equal(await first, "b.tdl");
    const second = ask();
    page.press("Tab", { shiftKey: true });
    page.press(" ");
    assert.equal(await second, undefined);
});

test("keys that are pressed while a question about a write opens do not answer it", t => {
    const { page, client } = openWindow(t);
    const answers = [], prompt = client.getPrompt();
    page.act(() => prompt.createElement("dialog-message-box", {
        command: "write-pv-confirmation-without-password", messageType: "info", humanReadableMessages: ["Are you sure to continue?"], rawMessages: [],
        buttons: ["Yes", "No"].map(text => ({ text, handleClick: () => answers.push(text) })),
    }));
    // a browser does this when the box that was typed in loses the focus
    page.leave();
    for (const key of ["Tab", "7", "Enter", "Tab", "Tab", " ", "Enter"]) page.press(key);
    assert.deepEqual([answers, prompt.isOpen()], [[], true]);
    page.click("No");
    assert.deepEqual(answers, ["No"]);
});

test("a password that was typed and then dismissed does not confirm the next prompt", t => {
    const { prompt, type, press, pressEsc, shown } = openPrompt(t);
    const answers = [];
    const ask = (defaultInputText = "") => prompt.createElement("dialog-input-box", {
        command: "write-pv-confirmation-with-password", humanReadableMessages: ["Write?"], defaultInputText,
        buttons: [{ text: "OK", handleClick: text => answers.push(text) }],
    });
    ask();
    type("secret");
    pressEsc();
    ask();
    assert.equal(shown(), "");
    press("OK");
    assert.deepEqual(answers, [""]);

    ask();
    type("secret");
    // another prompt replaces the box
    ask();
    press("OK");
    ask("proposal");
    press("OK");
    ask();
    type("secret");
    press("OK");
    assert.deepEqual(answers, ["", "", "proposal", "secret"]);
});

test("a password is hidden while it is typed, other texts are not", t => {
    const { prompt, inputType } = openPrompt(t);
    const { showInputBox } = prompt.getPromptInputBoxHandlers();
    const ask = command => showInputBox({ command, humanReadableMessages: [], defaultInputText: "" }, () => {});
    ask("write-pv-confirmation-with-password");
    assert.equal(inputType(), "password");
    ask("input-file-path");
    assert.equal(inputType(), "text");
    prompt.showInputBox({ text: "File name", defaultContent: "a.tdl" });
    assert.equal(inputType(), "text");
});

test("onDismiss is called once when a prompt goes away without a button, and never after a button", t => {
    const { prompt, press, pressEsc, isOpen } = openPrompt(t);
    const answers = [];
    const ask = name => prompt.createElement("dialog-message-box", {
        messageType: "warning", humanReadableMessages: [name], rawMessages: [],
        buttons: [{ text: "Save", handleClick: () => answers.push(`${name}: save`) }],
        onDismiss: () => answers.push(`${name}: dismissed`),
    });
    ask("first");
    pressEsc();
    pressEsc();
    assert.ok(!isOpen());
    ask("second");
    ask("third");
    press("Save");
    pressEsc();
    assert.deepEqual(answers, ["first: dismissed", "second: dismissed", "third: save"]);
});

test("a message without buttons has an OK button, and closed prompts are released", t => {
    const { prompt, press, isOpen, roots } = openPrompt(t);
    for (const buttons of [undefined, []]) {
        prompt.createElement("dialog-message-box", { messageType: "error", humanReadableMessages: ["Failed"], rawMessages: [], buttons });
        press("OK");
        assert.ok(!isOpen());
        assert.ok(roots.at(-1).mounted, "the event of the button is not finished yet");
    }
    t.mock.timers.tick(1);
    assert.deepEqual(roots.map(root => root.mounted), [false, false]);
});

test("showInputBox always answers", async t => {
    const { prompt, type, press, pressEsc } = openPrompt(t);
    const ask = () => prompt.showInputBox({ text: "File name", defaultContent: "a.tdl" });
    const ends = {
        "a.tdl": () => press("OK"),
        "b.tdl": () => {
            type("b.tdl");
            press("OK");
        },
        Cancel: () => press("Cancel"),
        Esc: pressEsc,
        "another prompt": () => prompt.createElement("about-tdm", { info: { Version: ["1"] } }),
    };
    for (const [name, end] of Object.entries(ends)) {
        const answer = ask();
        end();
        assert.equal(await answer, name.endsWith(".tdl") ? name : undefined, name);
    }
});

test("the main process gets one answer for each question about a file path", t => {
    const { prompt, type, press, pressEsc } = openPrompt(t);
    const answers = [];
    const ask = name => prompt.getPromptInputBoxHandlers().showInputBox({
        command: "input-file-path", humanReadableMessages: [], buttons: [{ text: "OK" }, { text: "Cancel" }], defaultInputText: "",
    }, filePath => answers.push([name, filePath]));

    ask("typed");
    type("/ops/a.tdl");
    press("OK");
    ask("empty");
    press("OK");
    ask("cancelled");
    type("/ops/b.tdl");
    press("Cancel");
    ask("dismissed");
    pressEsc();
    assert.deepEqual(answers.splice(0), [["typed", "/ops/a.tdl"], ["empty", ""], ["cancelled", ""], ["dismissed", ""]]);

    // the main process has ended the older question already, an answer to it would end the newer one
    ask("older");
    ask("newer");
    assert.deepEqual(answers, []);
    press("Cancel");
    assert.deepEqual(answers, [["newer", ""]]);
});

test("both kinds of windows send the file path that the main process asks for", t => {
    const { prompt, type, press } = openPrompt(t);
    const question = () => ({
        info: { command: "input-file-path", humanReadableMessages: [], buttons: [{ text: "OK" }, { text: "Cancel" }], defaultInputText: "", questionId: 3 },
    });
    // the windows connect to the main process at once
    const { WebSocket } = globalThis;
    globalThis.WebSocket = class {};
    t.after(() => globalThis.WebSocket = WebSocket);
    const sent = [];
    const client = { getPrompt: () => prompt, getWindowId: () => "1-1" };
    const displayWindow = new IpcManagerOnDisplayWindow(client, 0), mainWindow = new IpcManagerOnMainWindow(client, 0);
    for (const [ipcManager, ask, verify] of [
        [displayWindow, () => displayWindow.handleDialogShowInputBox(question()), verifyIpcDispWinToMainProcEvent],
        [mainWindow, () => mainWindow.handleDialogShowInputBox(undefined, question()), verifyIpcMainWinToMainProcEvent],
    ]) {
        ipcManager.sendFromRendererProcess = (event, data) => {
            verify(event, data);
            sent.push([event, data]);
        };
        ask();
        type("/ops/a.tdl");
        press("OK");
        ask();
        press("Cancel");
        assert.deepEqual(sent.splice(0), ["/ops/a.tdl", ""].map(fileName => ["input-file-path", { windowId: "1-1", fileName, questionId: 3 }]));
    }
});
