// The connection with the main process is lost while the user is asked something.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { widgetTdl } = require("./support/renderer.cjs");
const { openWindow } = require("./support/browser-window.cjs");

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
        ...window, connectPv, isWarned: () => /lost connection with TDM/.test(page.text()),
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
    const { page, tick, isWarned, loseConnection, reconnect, puts, connectPv } = openQuestion(t);
    loseConnection();
    const newSocket = reconnect(true);
    connectPv();
    page.click("Yes");
    tick(0);
    assert.equal(isWarned(), false);
    assert.deepEqual(puts(newSocket), [1]);
});
