const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const { startTdm, until, built } = require("./support/tdm.cjs");
const { createOriginVerifier, isDesktopWindowOrigin, isLocalProgramOrigin, isWebPageOrigin } = built("mainProcess/mainProcess/webSocketOrigin");

test("only TDM windows and programs without a browser use the desktop IPC server", () => {
    for (const origin of [undefined, "file://"]) assert.equal(isDesktopWindowOrigin(origin), true, origin);
    for (const origin of ["null", "", "https://evil.example", "http://127.0.0.1:4000", "file://evil.example"]) {
        assert.equal(isDesktopWindowOrigin(origin), false, origin);
    }
});

test("only scripts and other TDM instances use the local servers", () => {
    // the WebSocket library for Python sends the address of the server
    for (const origin of [undefined, "http://127.0.0.1:8527", "http://localhost:8527"]) {
        assert.equal(isLocalProgramOrigin(origin, 8527), true, origin);
    }
    for (const origin of ["null", "file://", "http://127.0.0.1:3000", "http://localhost", "https://evil.example", "http://evil.example:8527"]) {
        assert.equal(isLocalProgramOrigin(origin, 8527), false, origin);
    }
});

test("in web mode the page and the WebSocket must come from the same host, also behind a proxy", () => {
    const allowed = [
        { host: "localhost:3000" },
        { origin: "http://localhost:3000", host: "localhost:3000" },
        { origin: "https://tdm.lab", host: "tdm.lab" },
        { origin: "https://tdm.lab", host: "127.0.0.1:3000", "x-forwarded-host": "tdm.lab" },
        { origin: "https://tdm.lab", host: "127.0.0.1:3000", "x-forwarded-host": "tdm.lab, inner.lab" },
        { origin: "https://tdm.lab:8443", host: "tdm.lab:8443" },
        // a proxy that forwards the name without the port, and one that does not forward the name at all
        { origin: "https://tdm.lab:8443", host: "tdm.lab" },
        { origin: "https://tdm.lab", host: "127.0.0.1:3000", "x-forwarded-for": "10.0.0.7" },
    ];
    for (const headers of allowed) assert.equal(isWebPageOrigin(headers), true, JSON.stringify(headers));

    const rejected = [
        { origin: "https://evil.example", host: "tdm.lab" },
        { origin: "https://evil.example", host: "127.0.0.1:3000" },
        { origin: "https://evil.example", host: "127.0.0.1:3000", "x-forwarded-host": "tdm.lab", "x-forwarded-for": "10.0.0.7" },
        { origin: "http://localhost:8080", host: "localhost:3000" },
        { origin: "null", host: "tdm.lab" },
        { origin: "file://", host: "localhost" },
        { origin: "https://tdm.lab" },
    ];
    for (const headers of rejected) assert.equal(isWebPageOrigin(headers), false, JSON.stringify(headers));
});

test("a rejected origin is logged once", t => {
    const log = t.mock.method(console, "log", () => {});
    const verify = createOriginVerifier("test server", () => false);
    for (let i = 0; i < 3; i++) assert.equal(verify({ req: { headers: { origin: "https://evil.example" } } }), false);
    assert.equal(log.mock.callCount(), 1);
    assert.match(String(log.mock.calls[0].arguments), /https:\/\/evil\.example/);
});

/** Try to connect. @returns "open", or the message of the error */
const connect = (port, options) => new Promise(resolve => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { handshakeTimeout: 5000, ...options });
    const finish = result => {
        resolve(result);
        socket.terminate();
    };
    socket.once("open", () => finish("open")).on("error", error => finish(error.message));
});

test("a web page cannot connect to the IPC server and the opener server", async t => {
    const tdm = await startTdm(t);
    const ports = [tdm.main.getIpcManager().getPort(), tdm.main.getWsOpenerServer().server.address().port];
    for (const port of ports) {
        assert.match(await connect(port, { origin: "https://evil.example" }), /401/);
        assert.equal(await connect(port), "open");
    }
});
