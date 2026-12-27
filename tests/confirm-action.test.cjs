const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, editing } = require("./support/renderer.cjs");
const { openLiveDisplay, widgetTdl } = require("./support/live-display.cjs");
const globals = require("../dist/rendererProcess/global/GlobalVariables");
const { confirmAction } = require("../dist/rendererProcess/widgets/BaseWidget/confirmAction");

test("a confirmed action does not run once the display is edited", () => {
    for (const confirmOnWriteUsePassword of [false, true]) {
        const { root } = openDisplay([]);
        const questions = [], ipcManager = {
            handleDialogShowMessageBox: ({ info }) => questions.push(info), handleDialogShowInputBox: ({ info }) => questions.push(info), isConnected: () => true,
        };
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

const isSecondItem = node => node.style.borderRadius !== undefined && node.parentNode.childNodes[1] === node;
/** Choose the second of three states */
const chooseSecond = {
    ChoiceButton: ({ operator, find }) => operator.click(find("ChoiceButton", "div", isSecondItem)),
    ComboBox: ({ operator, find }) => operator.choose(find("ComboBox", "select"), "Run"),
    RadioButton: ({ operator, page, element }) => operator.click(page.all("input", element("RadioButton"))[1]),
};
const style = { left: 20, top: 30 };

/** A control that asks before it writes. The questions and messages come one after the other. */
async function openAsking(t, type, channelName, pv, text) {
    const display = await openLiveDisplay(t, { [channelName]: pv }, [widgetTdl(type, type, { channelNames: [channelName], style, text: { confirmOnWrite: true, ...text } })]);
    const newDialogs = () => display.dialogs.splice(0);
    return {
        ...display, newDialogs,
        answer: async ({ buttons }, choice = "Yes") => {
            buttons.find(({ text }) => text === choice).handleClick();
            return (await display.writes()).map(write => write.at(-1));
        },
    };
}

test("the question tells the name of the chosen state, and only this state is written", async t => {
    const pv = { type: "ENUM", value: 0, labels: ["Idle", "Run", "Stop"] };
    for (const type of Object.keys(chooseSecond)) {
        for (const channelName of ["ca://M", "pva://M"]) {
            const display = await openAsking(t, type, channelName, pv), what = `${type}, ${channelName}`;
            const { ioc, settle, newDialogs, answer } = display;
            chooseSecond[type](display);
            const [question] = newDialogs();
            assert.equal(question.humanReadableMessages[0], `You are about to change ${channelName} to Run`, what);
            assert.deepEqual(await answer(question), [1], what);

            ioc.set(channelName, { value: 0 });
            await settle();
            chooseSecond[type](display);
            const [late] = newDialogs();
            // the server is started again with other states while the question is open
            ioc.disconnect(channelName);
            await settle();
            ioc.reconnect(channelName, { value: 0, labels: ["Idle", "Stop", "Run"] });
            await settle();
            assert.deepEqual(newDialogs(), [], what);
            assert.deepEqual(await answer(late), [], what);
            const [{ messageType, humanReadableMessages }] = newDialogs();
            assert.deepEqual([messageType, humanReadableMessages], ["error", [`Failed to change ${channelName}: this would now set it to Stop instead of Run.`]], what);
        }
    }
});

test("the question about a bit names the bit, because the other bits can change before the answer", async t => {
    const clickBox = ({ operator, find }) => operator.click(find("CheckBox", "input"));
    for (const channelName of ["ca://W", "pva://W"]) {
        const display = await openAsking(t, "CheckBox", channelName, { type: "LONG", value: 2 }, { bit: 3 });
        const { ioc, settle, newDialogs, answer } = display;
        clickBox(display);
        const [question] = newDialogs();
        assert.equal(question.humanReadableMessages[0], `You are about to set bit 3 of ${channelName} to 1`);
        ioc.set(channelName, { value: 5 });
        await settle();
        assert.deepEqual(await answer(question), [13]);
        clickBox(display);
        const [second] = newDialogs();
        assert.equal(second.humanReadableMessages[0], `You are about to set bit 3 of ${channelName} to 0`);
        assert.deepEqual(await answer(second, "No"), []);
    }
    // the whole value, and a state with a name
    const whole = await openAsking(t, "CheckBox", "ca://W", { value: 0 }, { bit: -1 });
    clickBox(whole);
    assert.equal(whole.newDialogs()[0].humanReadableMessages[0], "You are about to change ca://W to 1");
    const state = await openAsking(t, "CheckBox", "ca://W", { type: "ENUM", value: 0, labels: ["Closed", "Open"] });
    clickBox(state);
    assert.equal(state.newDialogs()[0].humanReadableMessages[0], "You are about to change ca://W to Open");
});

test("an answer that comes after the display or the control was replaced writes nothing", async t => {
    const box = labels => widgetTdl("CheckBox", "CheckBox", { channelNames: ["ca://M"], style, text: { confirmOnWrite: true, bit: -1 }, itemNames: labels });
    for (const confirmOnWriteUsePassword of [false, true]) {
        const display = await openAsking(t, "CheckBox", "ca://M", { type: "ENUM", value: 0, labels: ["Idle", "Run"] }, { confirmOnWriteUsePassword, confirmOnWritePassword: "secret" });
        const { operator, find, newDialogs, writes, load, ioc, settle } = display;
        const answer = ({ buttons }) => {
            buttons[0].handleClick("secret");
            return writes();
        };
        const ask = () => {
            operator.click(find("CheckBox", "input"));
            return newDialogs()[0];
        };
        const old = ask();
        // the next display has the same PV, which has another state for this number now
        ioc.disconnect("ca://M");
        await load([box(["Idle", "Stop"])]);
        ioc.reconnect("ca://M", { value: 0, labels: ["Idle", "Stop"] });
        await settle();
        assert.deepEqual([await answer(old), newDialogs()], [[], []]);

        // the control is removed, but another one in the display still has the PV
        await load([box(["Idle", "Stop"]), widgetTdl("TextUpdate", "TextUpdate", { channelNames: ["ca://M"], style: { left: 200, top: 30 } })]);
        operator.click(find("CheckBox", "input"));
        const [late] = newDialogs();
        globals.g_widgets1.removeBaseWidget("CheckBox", false);
        assert.deepEqual(await answer(late), []);
        assert.match(newDialogs()[0].humanReadableMessages[0], /^Failed to change ca:\/\/M: the control is not on the display any more/);
    }
});
