// A TDM web server on a random loopback port, and the pages that a browser would open. The requests and the
// WebSocket connections are real, only Electron and the EPICS network are stand-ins, see tdm.cjs.
const { once } = require("node:events");
const { mkdirSync, rmSync, writeFileSync } = require("node:fs");
const { get } = require("node:http");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const WebSocket = require("ws");
const { startTdm, until, profilesJson, electron, built } = require("./tdm.cjs");
const { FileReader } = built("mainProcess/file/FileReader");

/**
 * Start a web server whose default display is a real file.
 *
 * @param options defaultFile: null if the profile has no default display; prepare: is called with the folder of the
 * default display before the start, it may write files there, and returns more entries of the profile
 */
async function startWeb(t, { defaultFile = "main.tdl", args = {}, prepare = () => ({}) } = {}) {
    const folder = join(tmpdir(), "tdm-web-" + process.pid + "-" + Math.round(performance.now() * 1000));
    mkdirSync(folder);
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    writeFileSync(join(folder, "main.tdl"), JSON.stringify(FileReader.getBlankWhiteTdl()));
    const profiles = profilesJson("Web");
    const { "EPICS Custom Environment": entries = {}, ...categories } = prepare(folder) ?? {};
    Object.assign(profiles.Web, categories, { "EPICS Custom Environment": entries });
    if (defaultFile !== null) {
        entries["Default TDL Files"] ??= { value: [join(folder, defaultFile)] };
    }
    const tdm = await startTdm(t, { profiles, args: { mainProcessMode: "web", ...args } });
    const server = tdm.main.getWebServer().getHttpServer();
    if (!server.listening) await once(server, "listening");
    t.after(() => {
        // the displays send their channel data periodically
        Object.values(tdm.windows.getAgents()).forEach(agent => agent.getDisplayWindowLifeCycleManager().handleWindowClosed());
        server.closeAllConnections();
        server.close();
    });
    await until("the profile", () => tdm.main.getProfiles().getSelectedProfile() !== undefined);
    const host = `127.0.0.1:${server.address().port}`;
    const request = (path, headers = {}, method = "GET") => new Promise((resolve, reject) => {
        const req = get({ host: "127.0.0.1", port: server.address().port, path, headers, method }, response => {
            const chunks = [];
            response.on("data", chunk => chunks.push(chunk));
            response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
        });
        req.on("error", reject);
    });
    /** Connect like the page of a display. */
    const connect = async (id, reconnect = false, base = "") => {
        const socket = new WebSocket(`ws://${host}${base}/ipc`, { origin: `http://${host}` });
        const page = { id, socket, received: [] };
        page.send = (eventName, data, windowId = id) => socket.send(JSON.stringify({ processId: "0", windowId, eventName, data: [data] }));
        page.events = name => page.received.filter(message => message.eventName === name).map(message => message.data);
        socket.on("message", text => page.received.push(JSON.parse(text)));
        t.after(() => socket.terminate());
        await once(socket, "open");
        page.send("websocket-ipc-connected-on-display-window", { processId: "0", windowId: id, reconnect });
        return page;
    };
    const displayIds = () => Object.keys(tdm.windows.getAgents());
    /** Visit the start page and wait for the default display. */
    const openStartPage = async () => {
        const before = displayIds();
        await request("/");
        const page = await connect(displayIds().find(id => !before.includes(id)));
        await until("the display", () => page.events("new-tdl").length === 1);
        return page;
    };
    return { ...tdm, displayFolder: folder, request, connect, displayIds, openStartPage, host };
}

module.exports = { startWeb, until, profilesJson, electron, built, startTdm };
