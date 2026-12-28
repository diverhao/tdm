// The connection with the main process is lost while the user is asked something.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl, editing, operating } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");

/** The PV has accepted the last write */
const answerPut = (receive, channelName, socket) => {
    const { ioId } = socket.sent.findLast(({ event }) => event.endsWith("-put")).data;
    receive("channel-io-result", { channelName, ioId, success: true });
};

/** A window with a button that asks before it writes, connected with its PV. */
function openQuestion(t) {
    const window = openWindow(t);
    const { page, socket, receive, load, tick, get } = window;
    load([widgetTdl("BooleanButton", "BooleanButton_1", { channelNames: ["glb://A"], text: { mode: "Toggle", bit: -1, confirmOnWrite: true } })]);
    const connectPv = () => receive("ia-get-meta-result", { channelName: "glb://A", value: 0, enumChoices: [], secondsSinceEpoch: 1, nanoSeconds: 0 });
    connectPv();
    page.act(() => get("BooleanButton_1").handleMouseDownOnButton({ button: 0, preventDefault() {} }));
    assert.match(page.text(), /You are about to change/);
    const lose = socket => {
        socket.readyState = WebSocket.CLOSED;
        page.act(() => socket.onclose({ code: 1006, reason: "" }));
    };
    return {
        ...window, connectPv, isWarned: () => /lost connection with TDM/.test(page.text()), answerPut: socket => answerPut(receive, "glb://A", socket),
        loseConnection: () => lose(socket),
        /** The next attempt to connect, it fails or succeeds */
        reconnect(succeeds) {
            tick(10000);
            const newSocket = Object.assign(socket.constructor.last, { verify() {} });
            assert.notEqual(newSocket, socket);
            if (succeeds) page.act(() => newSocket.onopen()); else lose(newSocket);
            return newSocket;
        },
        puts: from => from.sent.filter(({ event }) => event.endsWith("-put")).map(({ data }) => data.value),
    };
}

test("the lost connection is reported as soon as the question is closed, whatever the answer is", async t => {
    const { page, socket, tick, isWarned, loseConnection, reconnect, puts } = openQuestion(t);
    loseConnection();
    assert.equal(isWarned(), false, "the question stays");
    reconnect(false);
    assert.equal(isWarned(), false);
    page.click("Yes");
    assert.match(page.text(), /nothing was done/);
    tick(0);
    assert.equal(isWarned(), false, "one message after the other");
    page.click("OK");
    tick(0);
    assert.equal(isWarned(), true);
    const newSocket = reconnect(true);
    assert.equal(isWarned(), false);
    tick(1000);
    assert.deepEqual([puts(socket), puts(newSocket)], [[], []]);
});

for (const answer of ["No", "Escape"]) {
    test(`the lost connection is reported after ${answer}, too`, t => {
        const { page, tick, isWarned, loseConnection } = openQuestion(t);
        loseConnection();
        if (answer === "No") page.click("No"); else page.press("Escape");
        tick(0);
        assert.equal(isWarned(), true);
    });
}

test("a question that is answered when the connection is back writes, and there is no late report", t => {
    const { page, tick, isWarned, loseConnection, reconnect, puts, connectPv, answerPut } = openQuestion(t);
    loseConnection();
    const newSocket = reconnect(true);
    connectPv();
    page.click("Yes");
    tick(0);
    assert.equal(isWarned(), false);
    assert.deepEqual(puts(newSocket), [1]);
    answerPut(newSocket);
});

/** A window with a control and its PV, which has the value 5 */
function openConnected(t, options, canvas) {
    const window = openWindow(t, options);
    const { page, receive, tick } = window;
    window.load([widgetTdl("TextEntry", "TextEntry_1", { channelNames: ["ca://A"], text: { format: "decimal", scale: 0 } })], { canvas });
    const connectPv = () => receive("ca-get-meta-result", {
        channelName: "ca://A", newDbrGrData: { value: 5, severity: 0, units: "", precision: 0 }, dataType: 6, dataCount: 1, serverAddr: "", accessRight: 3,
    });
    connectPv();
    const channels = () => window.widgets().getChannelsManager();
    return {
        ...window, connectPv, isWarned: () => /lost connection with TDM/.test(page.text()), value: () => channels().getWidgetValue("ca://A"),
        input: () => page.all("input").at(0),
        /** The next check of the connection creates another socket */
        nextSocket() {
            const { last } = WebSocket;
            for (let i = 0; i < 4 && WebSocket.last === last; i++) tick(10000);
            assert.notEqual(WebSocket.last, last);
            return Object.assign(WebSocket.last, { verify() {}, readyState: WebSocket.CONNECTING });
        },
        accept: socket => page.act(() => { socket.readyState = WebSocket.OPEN; socket.onopen(); }),
    };
}

for (const how of ["closed", "silent"]) {
    test(`the last values are not shown as the present ones while the connection is ${how}`, t => {
        const { page, socket, isWarned, value, connectPv, nextSocket, accept } = openConnected(t);
        assert.equal(value(), 5);
        const close = () => page.act(() => socket.onclose({ code: 1006, reason: "" }));
        if (how === "closed") {
            socket.readyState = WebSocket.CLOSED;
            close();
        } else {
            nextSocket();
            close();
        }
        assert.deepEqual([isWarned(), value()], [true, undefined]);
        page.click("OK");
        for (let i = 0; i < 2; i++) nextSocket();
        // these attempts got no answer either, so the user is told again
        assert.deepEqual([isWarned(), value()], [true, undefined]);
        accept(WebSocket.last);
        assert.deepEqual([isWarned(), value()], [false, undefined], "no value has arrived yet");
        connectPv();
        assert.equal(value(), 5);
    });
}

test("a display that the main process sends again is not loaded again", t => {
    const { page, client, receive, take, widgets, get } = openConnected(t);
    page.act(() => void widgets().getRoot().getWindowModeController().setMode(editing, false, true));
    get("TextEntry_1").getStyle().left += 10;
    client.getActionHistory().registerAction();
    const { left } = get("TextEntry_1").getStyle(), root = widgets().getRoot();
    take();
    const again = updateId => receive("new-tdl", {
        newTdl: { Canvas: client.getDisplayWindowFile().generateTdl().Canvas }, tdlFileName: "/displays/a.tdl", initialModeStr: "operating", editable: true, externalMacros: [], updateId,
    });
    again(1);
    assert.equal(widgets().getRoot(), root);
    assert.deepEqual([get("TextEntry_1").getStyle().left, client.getActionHistory().getModified()], [left, true]);
    assert.deepEqual(take("new-tdl-rendered").map(({ updateId }) => updateId), [1]);
    again(2);
    assert.notEqual(widgets().getRoot(), root);
    assert.equal(client.getActionHistory().getModified(), false);
});

test("the main process learns after a reconnection that the script of the display has ended", t => {
    const { page, socket, widgets, take, nextSocket, accept } = openConnected(t, {}, { script: "/a.py" });
    const setMode = mode => page.act(() => void widgets().getRoot().getWindowModeController().setMode(mode, false, true));
    const actions = socket => socket.sent.filter(({ event }) => event === "window-attached-script").map(({ data }) => data.action);
    const reconnect = (oldSocket, change = () => {}) => {
        oldSocket.readyState = WebSocket.CLOSED;
        page.act(() => oldSocket.onclose({ code: 1006, reason: "" }));
        change();
        const socket = nextSocket();
        accept(socket);
        return socket;
    };
    take();
    // the script goes on while the page is away
    const second = reconnect(socket);
    assert.deepEqual(actions(second), []);
    const third = reconnect(second, () => setMode(editing));
    assert.deepEqual(actions(third), ["terminate"]);
    const fourth = reconnect(third, () => { setMode(operating); setMode(editing); setMode(operating); });
    assert.deepEqual(actions(fourth), ["run"]);
    // nobody knows whether this arrived
    setMode(editing);
    assert.deepEqual(actions(reconnect(fourth)), ["terminate"]);
});

test("the Enter key does not reach an input box behind a message", t => {
    const { page, socket, input, receive, widgets } = openConnected(t);
    // the box takes keys as soon as it shows the value
    page.act(() => widgets().getRoot().flushWidgets(["GroupSelection2"]));
    page.type(input(), "42");
    const showMessage = () => receive("dialog-show-message-box", { info: { messageType: "error", humanReadableMessages: ["Something else failed"], rawMessages: [] } });
    showMessage();
    const puts = () => socket.sent.filter(({ event }) => event === "ca-put").length;
    for (const key of ["Enter", "Tab", "5"]) assert.equal(page.press(key), false, key);
    assert.equal(page.press("c", { ctrlKey: true }), true, "the text of the message can be copied");
    assert.deepEqual([puts(), page.has("Something else failed"), input().value], [0, true, "42"]);
    page.press("Escape");
    assert.deepEqual([page.has("Something else failed"), input().value], [false, "42"], "only the message is closed");
    page.press("Enter");
    assert.equal(puts(), 1);
    answerPut(receive, "ca://A", socket);
});

test("Copy in the About box does not close the question that comes after it", async t => {
    const { page, client } = openConnected(t);
    page.act(() => client.getPrompt().createElement("about-tdm", { info: { Version: ["1"] } }));
    let finish;
    navigator.clipboard.writeText = () => new Promise(resolve => { finish = resolve; });
    page.click("Copy");
    assert.equal(page.has("TDM"), false);
    let answer = "none";
    page.act(() => void client.getPrompt().showInputBox({ text: "Name?", defaultContent: "a" }).then(text => { answer = text; }));
    finish();
    await page.settle();
    assert.deepEqual([page.has("Name?"), answer], [true, "none"]);
    page.click("OK");
    await page.settle();
    assert.equal(answer, "a");
});

test("a question about a write is closed when another display comes, other questions stay", t => {
    const { page, client, load } = openQuestion(t);
    load([]);
    assert.equal(client.getPrompt().isOpen(), false);
    page.act(() => client.getPrompt().createElement("dialog-message-box", { messageType: "info", humanReadableMessages: ["Hello"], rawMessages: [] }));
    load([]);
    assert.ok(page.has("Hello"));
});
