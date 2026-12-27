const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createServer } = require("node:http");
const { mkdirSync, rmSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { gunzipSync } = require("node:zlib");
const WebSocket = require("ws");
const { dist } = require("./support/main.cjs");
const { startWeb, startTdm, until, profilesJson, electron, built } = require("./support/web.cjs");
const { DisconnectedDisplays, disconnectedDisplayLifetimeMs, unvisitedDisplayLifetimeMs } = built("mainProcess/mainProcess/DisconnectedDisplays");
const { Macros } = built("common/Macros");

test("the start page opens the default display", async t => {
    const web = await startWeb(t);
    const response = await web.request("/");
    assert.equal(response.status, 200);
    const [id] = web.displayIds();
    assert.match(response.body.toString(), new RegExp(`const displayWindowId = "${id}";`));
    assert.equal(response.headers["set-cookie"], undefined);

    const page = await web.connect(id);
    await until("the display", () => page.events("new-tdl").length === 1);
});

test("the macros of the command line come before those of the profile", async t => {
    const web = await startWeb(t, {
        args: { macros: [["SYS", "RING"]] },
        prepare: () => ({ "EPICS Custom Environment": { Macros: { value: [["SYS", "LINAC"], ["N", "1"]] } } }),
    });
    const page = await web.openStartPage();
    const { externalMacros } = page.events("new-tdl")[0];
    assert.equal(new Macros(externalMacros).apply("$(SYS):$(N)"), "RING:1");
});

test("a display is also sent when the first connection of its page failed", async t => {
    const web = await startWeb(t);
    await web.request("/");
    const page = await web.connect(web.displayIds()[0], true);
    await until("the display", () => page.events("new-tdl").length === 1);
});

test("a page of this server can connect through a proxy that does not tell its public name", async t => {
    const web = await startWeb(t);
    const token = /window\.pageToken = "([^"]+)";/.exec((await web.request("/")).body)[1];
    const connect = async query => {
        const socket = new WebSocket(`ws://${web.host}/ipc${query}`, { origin: "https://tdm.lab" });
        t.after(() => socket.terminate());
        return once(socket, "open").then(() => "open", error => error.message);
    };
    assert.equal(await connect(`?token=${token}`), "open");
    for (const query of ["", "?token=", "?token=undefined", "?other=" + token]) assert.match(await connect(query), /401/, query);
});

test("a start page without a usable default display tells the reason", async t => {
    for (const defaultFile of ["missing.tdl", null]) {
        const web = await startWeb(t, { defaultFile });
        const response = await web.request("/");
        assert.equal(response.status, 500);
        assert.match(response.body.toString(), /default display/);
        assert.doesNotMatch(response.body.toString(), /missing/);
    }
});

test("a display page answers for wrong and unknown displays, and does not run text from its address", async t => {
    const web = await startWeb(t);
    const attack = encodeURIComponent("</script><script>alert(1)</script>");
    for (const query of ["", "?nav=new", "?nav=new&displayWindowId=" + attack, "?displayWindowId=0"]) {
        const response = await web.request("/DisplayWindow.html" + query);
        assert.equal(response.status, 400, query);
        assert.doesNotMatch(response.body.toString(), /<script>/);
    }
    // an attribute of the page itself is written safely, too
    assert.doesNotMatch(web.main.getWebServer().generateDisplayWindowHtml({ basePath: "", displayWindowId: "</script><script>x" }), /<\/script><script>x/);

    // a display that is gone: start again with the default display
    const gone = await web.request("/DisplayWindow.html?displayWindowId=0-999999&file=/a.tdl");
    assert.equal(gone.status, 302);
    assert.equal(gone.headers.location, "./");

    await web.request("/");
    const [id] = web.displayIds();
    const opened = await web.request(`/DisplayWindow.html?displayWindowId=${id}&nav=new`);
    assert.match(opened.body.toString(), new RegExp(`const displayWindowId = "${id}";`));
    const refreshed = await web.request(`/DisplayWindow.html?displayWindowId=${id}&file=/a.tdl`);
    assert.match(refreshed.body.toString(), /Do not refresh/);

    assert.equal((await web.request("/command", {}, "POST")).status, 404);
});

test("the base path works with and without slashes around it", async t => {
    for (const httpServerBasePath of ["tdm", "/tdm/"]) {
        const web = await startWeb(t, { args: { httpServerBasePath } });
        assert.equal((await web.request("/tdm")).status, 200);
        assert.equal((await web.request("/tdm/")).status, 200);
        assert.equal((await web.request("/")).status, 404);
        const page = await web.connect(web.displayIds()[0], false, "/tdm");
        await until("the display", () => page.events("new-tdl").length === 1);
    }
});

test("the base path may contain characters that are special for a route or an address", async t => {
    for (const [httpServerBasePath, path] of [["/tdm(lab)", "/tdm(lab)"], ["/a[1]:{b}*", "/a[1]:%7Bb%7D*"], ["Kontroll raum \u00fc", "/Kontroll%20raum%20%C3%BC"]]) {
        const web = await startWeb(t, { args: { httpServerBasePath } });
        const response = await web.request(path);
        assert.equal(response.status, 200, path);
        assert.ok(response.body.toString().includes(`src="${path}/webpack/DisplayWindowClient.js"`));
        assert.equal((await web.request(`${path}/DisplayWindow.html?displayWindowId=${web.displayIds()[0]}&nav=new`)).status, 200);
        const page = await web.connect(web.displayIds()[0], false, path);
        await until("the display", () => page.events("new-tdl").length === 1);
    }
});

test("a server that is started again soon does not use the numbers of the tabs that are still open", async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const first = await startWeb(t);
    for (let i = 0; i < 6; i++) await first.request("/");
    now += 5000;
    const second = await startWeb(t);
    await second.request("/");
    assert.equal(first.displayIds().length, 6);
    assert.equal(first.displayIds().includes(second.displayIds()[0]), false);
});

test("scripts are sent compressed and are checked for a new version at each visit", async t => {
    const root = join(dist, "webpack");
    const name = "compression-test-" + process.pid;
    mkdirSync(join(root, "resources/profiles"), { recursive: true });
    const mainWindowScript = `MainWindowClient-${name}.js`;
    const files = { [name + ".js"]: "// " + "x".repeat(5000), [name + ".svg"]: "<svg/>", [`resources/profiles/${name}.json`]: "{}", [mainWindowScript]: "//" };
    for (const [file, contents] of Object.entries(files)) writeFileSync(join(root, file), contents);
    t.after(() => Object.keys(files).forEach(file => rmSync(join(root, file), { force: true })));
    const web = await startWeb(t);
    const script = `/webpack/${name}.js`;

    const compressed = await web.request(script, { "accept-encoding": "gzip, deflate" });
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers["content-encoding"], "gzip");
    assert.match(compressed.headers["content-type"], /javascript/);
    assert.match(compressed.headers.vary, /accept-encoding/i);
    assert.match(compressed.headers["cache-control"], /max-age=0/);
    assert.ok(compressed.body.length < 1000);
    assert.equal(gunzipSync(compressed.body).toString(), files[name + ".js"]);

    const revisit = { "accept-encoding": "gzip", "if-none-match": compressed.headers.etag };
    assert.equal((await web.request(script, revisit)).status, 304);
    writeFileSync(join(root, name + ".js"), "// new version");
    const updated = await web.request(script, revisit);
    assert.equal(updated.status, 200);
    assert.equal(gunzipSync(updated.body).toString(), "// new version");

    const plain = await web.request(`/${name}.js`);
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.equal(plain.body.toString(), "// new version");

    assert.match((await web.request(`/webpack/${name}.svg`)).headers["cache-control"], /max-age=86400/);
    assert.equal((await web.request("/webpack/no-such-file.js", { "accept-encoding": "gzip" })).status, 404);
    assert.equal((await web.request("/webpack/..%2f..%2fpackage.js", { "accept-encoding": "gzip" })).status, 404);

    // the profiles that are shipped with TDM stay on the server
    // macOS also finds them when "s" is written as the old letter "\u017f", or "fi" as one letter
    for (const path of ["resources/profiles", "resources//profiles", "Resources/x/../Profiles", "re\u017fources/profiles", "resources/pro\ufb01les"]) {
        assert.equal((await web.request(encodeURI(`/webpack/${path}/${name}.json`))).status, 404, path);
    }
    // and so does the script of the main window, which has a copy of their contents
    for (const path of [mainWindowScript, mainWindowScript.toLowerCase(), `x/..%2f${mainWindowScript}`, mainWindowScript.replace("M", "%4d"), "MainWindow.html"]) {
        for (const folder of ["/webpack/", "/"]) {
            assert.equal((await web.request(folder + path, { "accept-encoding": "gzip" })).status, 404, folder + path);
        }
    }
});

test("TDM quits when the port of the web server is in use", async t => {
    const other = createServer().listen(0, "127.0.0.1");
    await once(other, "listening");
    t.after(() => other.close());
    const tdm = await startTdm(t, { profiles: profilesJson("Web"), args: { mainProcessMode: "web", httpServerPort: other.address().port } });
    await until("the exit", () => electron.app.exitCodes.length > 0);
    assert.deepEqual(electron.app.exitCodes, [1]);
    assert.equal(tdm.main.getWebServer().getHttpServer().listening, false);
});

test("an error of the running web server does not end it", async t => {
    const web = await startWeb(t);
    web.main.getWebServer().getHttpServer().emit("error", new Error("accept EMFILE"));
    assert.deepEqual(electron.app.exitCodes, []);
    assert.equal((await web.request("/")).status, 200);
});

test("a page whose display is gone is told to reload and does not take over another display", async t => {
    const web = await startWeb(t);
    const page = await web.connect("0-999999", true);
    await until("the message", () => page.events("dialog-show-message-box").length === 1);
    assert.match(page.events("dialog-show-message-box")[0].info.humanReadableMessages[0], /reload the page/i);
    assert.deepEqual(web.main.getIpcManager().getClients(), {});
    // it gets an answer to its pings, otherwise it would connect again and again
    page.send("ping", { displayWindowId: "0-999999", id: "0", time: 1 });
    await until("the pong", () => page.events("pong").length === 1);
});

test("a page whose display is gone does not go on showing the last values of its PVs", async t => {
    const web = await startWeb(t);
    const page = await web.openStartPage();
    const requests = [["ca-get-meta", "CURRENT", "ca://CURRENT"], ["pva-get-meta", "IMAGE/value", "pva://IMAGE/value"],
        ["local-channel-get-meta", "row:[0]", "loc://row:[0]"], ["global-channel-get-meta", "X", "glb://X"]];
    const ask = (page, answered) => {
        for (const [event, channelName] of requests) page.send(event, { channelName, ioId: 5 });
        page.send("ca-monitor", { channelName: "CURRENT" });
        page.send("ping", { displayWindowId: page.id, id: "0", time: 1 });
        return until("the pong", () => page.events("pong").length === 1)
            .then(() => assert.deepEqual(page.events("channel-disconnected"), answered));
    };
    await ask(page, []);
    // the page loses its connection for a long time
    page.socket.terminate();
    web.main.getIpcManager()._disconnectedDisplays._release(page.id);
    assert.deepEqual(web.displayIds(), []);
    // the request itself gets no result, otherwise the page would ask for the monitor
    await ask(await web.connect(page.id, true), requests.map(([, , channelName]) => ({ channelName })));
});

test("a check of the server creates no display, and a page that never connects has a shorter time limit", async t => {
    const web = await startWeb(t);
    const limits = t.mock.method(web.main.getIpcManager()._disconnectedDisplays, "add").mock;
    const { status, body, headers } = await web.request("/", {}, "HEAD");
    assert.deepEqual([status, body.length], [200, 0]);
    assert.match(headers["content-type"], /html/);
    assert.deepEqual(web.displayIds(), []);
    assert.equal(limits.callCount(), 0);

    await web.request("/");
    const [id] = web.displayIds();
    assert.deepEqual(limits.calls.map(call => call.arguments), [[id, unvisitedDisplayLifetimeMs]]);
    const page = await web.connect(id);
    await until("the display", () => page.events("new-tdl").length === 1);
    page.socket.terminate();
    await until("the loss", () => limits.callCount() === 2);
    assert.deepEqual(limits.calls[1].arguments, [id, disconnectedDisplayLifetimeMs]);

    const broken = await startWeb(t, { defaultFile: "missing.tdl" });
    assert.equal((await broken.request("/", {}, "HEAD")).status, 500);
});

test("a page has one connection, and only its loss starts the time limit", async t => {
    const web = await startWeb(t);
    await web.request("/");
    const [id] = web.displayIds();
    const ipc = web.main.getIpcManager();
    const lost = t.mock.method(ipc._disconnectedDisplays, "add");
    const found = t.mock.method(ipc._disconnectedDisplays, "remove");

    const first = await web.connect(id);
    await until("the display", () => first.events("new-tdl").length === 1);
    assert.equal(found.mock.callCount(), 1);
    const second = await web.connect(id, true);
    await once(first.socket, "close");
    await delay(10);
    assert.equal(lost.mock.callCount(), 0);
    second.socket.terminate();
    await until("the loss", () => lost.mock.callCount() === 1);
    assert.equal(ipc.getClients()[id], undefined);

    // the end of the time limit releases the display with its channels
    ipc._disconnectedDisplays._release(id);
    assert.deepEqual(web.displayIds(), []);
});

test("a display is released when its time without a page has passed, unless the page comes back", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const released = [];
    const displays = new DisconnectedDisplays(id => released.push(id));
    displays.add("0-1", disconnectedDisplayLifetimeMs);
    displays.add("0-2", disconnectedDisplayLifetimeMs);
    t.mock.timers.tick(disconnectedDisplayLifetimeMs - 1);
    displays.remove("0-1");
    displays.add("0-1", disconnectedDisplayLifetimeMs);
    assert.deepEqual(released, []);
    t.mock.timers.tick(1);
    assert.deepEqual(released, ["0-2"]);
    displays.remove("0-1");
    t.mock.timers.tick(disconnectedDisplayLifetimeMs);
    assert.deepEqual(released, ["0-2"]);
    displays.add("0-3", unvisitedDisplayLifetimeMs);
    t.mock.timers.tick(unvisitedDisplayLifetimeMs);
    assert.deepEqual(released, ["0-2", "0-3"]);
    assert.deepEqual([disconnectedDisplayLifetimeMs, unvisitedDisplayLifetimeMs], [3600000, 600000]);
});
