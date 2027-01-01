// Run with Electron: the complete TDM from its start to its end, used with mouse and keyboard. Only the outside is
// closed off: the windows are hidden, the home folder is a temporary one, and EPICS talks to this computer only.
//
// This program starts itself a second time as TDM. So it sees everything that TDM prints and how its process ends.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const { once } = require("node:events");
const { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } = require("node:fs");
const { homedir, tmpdir } = require("node:os");
const { join } = require("node:path");
const { createInterface } = require("node:readline");
const { setTimeout: delay } = require("node:timers/promises");
const { keepOnThisComputer } = require("../support/loopback.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");

// milestones in the output of TDM
const LAST_ANSWER = "The last question is answered";
const ENDING = "TDM is ending";
/** The log of TDM and of its pages, and what Node prints by itself, e.g. about too many listeners */
const isError = line => /\[(error|fatal)\]|^\(node:\d+\)/.test(line);
/** One of the files that are opened does not exist. */
const isExpected = line => line.includes("missing.tdl");
const timeLimit = 40 * 1000;

async function watchTdm() {
    const { app } = require("electron");
    app.dock?.hide();
    const home = realpathSync(mkdtempSync(join(tmpdir(), "tdm-application-")));
    app.setPath("userData", join(home, "observer"));
    // without PATH, TDM does not find the caRepeater of an EPICS installation, which would go on after the test
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(EPICS|PVXS)_|^PATH$/.test(name)));
    const tdm = spawn(process.execPath, [__filename], { env: { ...env, TDM_TEST_HOME: home }, stdio: ["ignore", "pipe", "pipe"] });
    const lines = [], times = new Map();
    for (const stream of [tdm.stdout, tdm.stderr]) {
        createInterface({ input: stream }).on("line", line => {
            lines.push(line);
            times.set(line, performance.now());
        });
    }
    const timer = setTimeout(() => tdm.kill("SIGKILL"), timeLimit);
    try {
        const [code, signal] = await once(tdm, "close");
        const ended = performance.now();
        assert.equal(signal, null, `TDM did not end within ${timeLimit / 1000} s`);
        assert.equal(code, 0, "the exit code of TDM");
        assert.deepEqual(lines.filter(line => isError(line) && !isExpected(line)), []);
        assert.ok(lines.some(line => isError(line) && isExpected(line)), "the missing file is in the log");
        assert.ok(times.has(ENDING), "the end of TDM");
        const duration = ended - times.get(LAST_ANSWER);
        assert.ok(duration < 4000, `TDM ends ${Math.round(duration)} ms after the last answer`);
        console.log("Application passed: profile, default display, linked displays, shared values, saving, a table that is changed in operation, missing and Phoebus files, quit.");
    } catch (error) {
        console.error(lines.slice(-60).join("\n"));
        throw error;
    } finally {
        clearTimeout(timer);
        tdm.kill("SIGKILL");
        removeFolder(home);
    }
}

// ------------------------- the files of the user -------------------------

function createFiles(home, epicsPorts) {
    const { built } = require("../support/main.cjs");
    const definitions = built("common/types/type_widget_tdl");
    const { generateDefaultProfile, generateForAllProfilesProfile } = built("common/ProfileCategoryGenerators");
    const widget = (type, top, { text, ...fields }) => {
        const tdl = structuredClone(definitions[`default${type}Tdl`]);
        tdl.widgetKey = tdl.key = `${type}_${top}`;
        Object.assign(tdl.style, { left: 20, top, width: 220, height: 30 });
        Object.assign(tdl.text, text);
        return Object.assign(tdl, fields);
    };
    const display = (windowName, ...widgets) => JSON.stringify({
        Canvas: { ...structuredClone(definitions.defaultCanvasTdl), windowName },
        ...Object.fromEntries(widgets.map(tdl => [tdl.widgetKey, tdl])),
    }, null, 4);
    const link = (top, label, fileName) => widget("ActionButton", top, {
        text: { text: label },
        actions: [{ type: "OpenDisplay", label, fileName, externalMacros: [["N", "2"]], useParentMacros: false, openInSameWindow: false }],
    });
    const values = name => [
        widget("TextUpdate", 20, { channelNames: ["glb://level = 57"], text: { showUnit: false } }),
        widget("TextEntry", 70, { channelNames: ["glb://level"] }),
        widget("TextUpdate", 120, { channelNames: [`loc://own = ${name}`] }),
    ];
    const table = widget("PvTable", 20, { channelNames: ["glb://level"], channelValues: [], channelSelects: [true] });
    Object.assign(table.style, { width: 750, height: 200 });
    const wideDisplay = JSON.parse(display("Table", table));
    wideDisplay.Canvas.style.width = 800;
    const files = {
        "table.tdl": JSON.stringify(wideDisplay),
        "first.tdl": display("First", ...values(111), link(170, "Open second", "second.tdl")),
        "second.tdl": display("Second", ...values("22$(N)")),
        "third.tdl": display("Third", ...values(333)),
        "pump.bob": `<?xml version="1.0" encoding="UTF-8"?>
            <display version="2.0.0"><name>Phoebus</name><width>400</width><height>300</height>
                <widget type="label" version="2.0.0"><text>Pump house</text><x>20</x><y>70</y><width>200</width><height>30</height></widget>
                <widget type="textupdate" version="2.0.0"><pv_name>glb://level</pv_name><x>20</x><y>20</y><width>200</width><height>30</height></widget>
            </display>`,
    };
    const folder = join(home, "displays");
    mkdirSync(folder);
    for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);

    const profile = generateDefaultProfile();
    const [caServer, caRepeater, pvaServer, pvaSearch] = epicsPorts.map(String);
    const settings = {
        "EPICS CA Settings": {
            EPICS_CA_AUTO_ADDR_LIST: "NO", EPICS_CA_ADDR_LIST: ["127.0.0.1"], EPICS_CA_SERVER_PORT: caServer, EPICS_CA_REPEATER_PORT: caRepeater,
        },
        "EPICS PVA Settings": {
            EPICS_PVA_AUTO_ADDR_LIST: "NO", EPICS_PVA_ADDR_LIST: ["127.0.0.1"], EPICS_PVA_SERVER_PORT: pvaServer, EPICS_PVA_BROADCAST_PORT: pvaSearch,
        },
        "EPICS Custom Environment": { "Default TDL Files": ["first.tdl"], "Default Search Paths": [folder], Editable: "Yes" },
    };
    for (const [category, entries] of Object.entries(settings)) {
        for (const [name, value] of Object.entries(entries)) profile[category][name].value = value;
    }
    mkdirSync(join(home, ".tdm"));
    writeFileSync(join(home, ".tdm/profiles.json"), JSON.stringify({ "For All Profiles": generateForAllProfilesProfile(), Ops: profile }));
    return folder;
}

// ------------------------------ the user ------------------------------

/** Runs in the page: what the user sees and where it is. */
function pageHelpers() {
    const elements = () => [...document.querySelectorAll("#root *, #element-prompt *")];
    window.testPage = {
        text: () => [document.body.innerText, ...[...document.querySelectorAll("#root input")].map(input => `<${input.value}>`)].join("\n"),
        center: text => {
            const element = text === "<input>" ? document.querySelector("#root input") : elements().findLast(element => element.innerText?.trim() === text);
            if (element === undefined || element === null) return undefined;
            const { x, y, width, height } = element.getBoundingClientRect();
            return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
        },
        isTyping: () => document.activeElement?.tagName === "INPUT",
    };
}

async function until(description, ready, limit = 8000) {
    const watch = new AbortController();
    const late = delay(limit, undefined, { signal: watch.signal }).then(() => { throw new Error("Timed out waiting for " + description); });
    late.catch(() => {});
    try {
        for (;;) {
            // a page whose window is closed meanwhile never answers
            // the first one that is settled wins, so a condition that answers at once must come last
            const result = await Promise.race([late, ready()]);
            if (result) return result;
            await delay(5);
        }
    } finally {
        watch.abort();
    }
}

function createUser({ BrowserWindow, takeMenu }) {
    const page = async (window, name, ...args) => {
        const call = `testPage.${name}(${args.map(arg => JSON.stringify(arg)).join()})`;
        return window.webContents.executeJavaScript(`(window.testPage ?? (${pageHelpers})(), ${call})`);
    };
    const mouse = async (window, target, button = "left") => {
        const point = typeof target === "string" ? await until(`"${target}" in a window`, () => page(window, "center", target)) : target;
        for (const type of ["mouseDown", "mouseUp"]) window.webContents.sendInputEvent({ type, ...point, button, clickCount: 1 });
    };
    const user = {
        /** All windows on the screen, by the start of their title */
        windows: () => BrowserWindow.getAllWindows().filter(window => window.isVisible()),
        find: title => user.windows().find(window => window.getTitle().startsWith(title)),
        window: title => until(`the window "${title}"`, () => user.find(title)),
        sees: (window, ...texts) => until(`${texts.join(", ")} in "${window.getTitle()}"`, async () => {
            const text = await page(window, "text");
            return texts.every(part => text.includes(part));
        }),
        click: mouse,
        async type(window, text) {
            await mouse(window, "<input>");
            await until("the cursor in the box", () => page(window, "isTyping"));
            await window.webContents.insertText(text);
            for (const type of ["keyDown", "char", "keyUp"]) window.webContents.sendInputEvent({ type, keyCode: "Return" });
        },
        /** Choose from the menu of the right mouse button. */
        async choose(window, label, target = { x: 300, y: 300 }) {
            takeMenu();
            await mouse(window, target, "right");
            const menu = await until("the context menu", takeMenu);
            const item = menu.items.find(item => item.label === label);
            assert.ok(item, `${label} in ${menu.items.map(({ label }) => label)}`);
            item.click();
        },
        /** Remove the widget with this PV from the display. */
        async edit(window, channelName) {
            await user.choose(window, "Edit Display");
            const point = await until(channelName, () => page(window, "center", channelName));
            await mouse(window, point);
            await user.choose(window, "Delete Widgets", point);
            await until("the modified mark", () => window.getTitle().endsWith("[Modified]"));
        },
        /** Answer the question of a window. */
        async answer(window, question, button) {
            await user.sees(window, question);
            await mouse(window, button);
        },
        /** Use the close button of a window and answer its question. TDM may still be busy with the answer before. */
        async close(window, button) {
            await until("the question of " + window.getTitle(), async () => {
                window.close();
                return (await page(window, "text")).includes(question);
            });
            await mouse(window, button);
            if (button === "Cancel") await until("the question to go away", async () => !(await page(window, "text")).includes(question));
        },
        isClosed: (...windows) => until("windows to close", () => windows.every(window => window.isDestroyed())),
    };
    return user;
}

// ------------------------------- TDM -------------------------------

const question = "Save changes to this display before closing?";

async function useTdm(user, { folder, openInRunningTdm }) {
    const { app, BrowserWindow } = require("../support/hidden-electron.cjs");
    const widgetsOf = file => Object.keys(JSON.parse(readFileSync(join(folder, file), "utf8")));

    const main = await user.window("TDM");
    await user.click(main, "Ops");
    const first = await user.window("First");
    await user.sees(first, "57", "111");
    await user.sees(main, "Create new display");

    // the display comes into the window that was prepared in the background
    const prepared = await until("the prepared window", () => BrowserWindow.getAllWindows().find(window => !window.isVisible()));
    await user.click(first, "Open second");
    const second = await user.window("Second");
    assert.equal(second, prepared);
    await user.sees(second, "57", "222");

    // two files at once: one gets the next prepared window, the other a new one
    assert.ok(await openInRunningTdm(["third.tdl", "pump.bob"]));
    const third = await user.window("Third");
    const phoebus = await user.window("Phoebus");
    await user.sees(third, "333");
    await user.sees(phoebus, "Pump house");

    await user.type(second, "6.25");
    for (const window of [first, second, third, phoebus]) await user.sees(window, "6.25");
    for (const [window, own] of [[first, "111"], [second, "222"], [third, "333"]]) await user.sees(window, own);

    await user.edit(second, "loc://own = 22$(N)");
    await user.close(second, "Cancel");
    await user.close(second, "Save");
    await user.isClosed(second);
    assert.deepEqual(widgetsOf("second.tdl"), ["Canvas", "TextUpdate_20", "TextEntry_70"]);

    await user.click(first, "Open second");
    const again = await user.window("Second");
    await user.sees(again, "6.25");
    await user.edit(again, "glb://level = 57");
    await user.close(again, "Don't Save");
    await user.isClosed(again);
    assert.deepEqual(widgetsOf("second.tdl"), ["Canvas", "TextUpdate_20", "TextEntry_70"]);

    assert.ok(await openInRunningTdm(["missing.tdl"]));
    await user.answer(main, "Failed to open file missing.tdl", "OK");

    // a snapshot is saved with the running display, but only if the user wants it
    const snapshots = () => JSON.parse(readFileSync(join(folder, "table.tdl"), "utf8")).PvTable_20.channelValues;
    assert.ok(await openInRunningTdm(["table.tdl"]));
    const table = await user.window("Table");
    const level = await until("the value in the table", async () => Number(await table.webContents.executeJavaScript("[...document.querySelectorAll('#root input')].at(-1)?.value")));
    // the snapshot stands beside the present value
    const showsLevel = times => until(`${times} times the value in the table`, async () => (await table.webContents.executeJavaScript("document.body.innerText")).split(`${level}`).length === times + 1);
    await user.click(table, "Take value snapshot");
    await showsLevel(2);
    await user.choose(table, "Reload Display");
    await user.answer(table, "Save changes to this display before reloading it?", "Don't Save");
    await showsLevel(1);
    await user.click(table, "Take value snapshot");
    await showsLevel(2);
    await user.close(table, "Cancel");
    assert.deepEqual(snapshots(), []);
    assert.equal(table.getTitle(), "Table");

    // each way to quit asks before changes get lost
    await user.edit(first, "loc://own = 111");
    await user.edit(third, "loc://own = 333");
    await user.click(main, "Exit");
    await user.sees(main, "first.tdl", "third.tdl");
    await user.answer(main, "These display windows are modified", "Cancel");
    app.quit();
    await user.isClosed(main, phoebus);
    await user.answer(table, "A PV Table was changed while the display was running.", "Save");
    await user.isClosed(table);
    assert.deepEqual(snapshots(), [level]);
    await user.answer(third, question, "Don't Save");
    await user.answer(first, question, "Cancel");
    await user.isClosed(third);
    await user.choose(first, "Execute Display");
    await user.sees(first, "57");
    app.quit();
    await user.answer(first, question, "Save");
    console.log(LAST_ANSWER);
    await once(app, "quit");
    assert.deepEqual(widgetsOf("first.tdl"), ["Canvas", "TextUpdate_20", "TextEntry_70", "ActionButton_170"]);
    assert.ok(widgetsOf("third.tdl").includes("TextUpdate_120"));
}

async function runTdm() {
    const home = process.env.TDM_TEST_HOME;
    process.env.HOME = process.env.USERPROFILE = home;
    assert.equal(homedir(), home, "TDM must not use the files of the user");
    process.chdir(home);
    const electron = require("../support/hidden-electron.cjs");
    const { app } = electron;
    app.setPath("userData", join(home, "tdm"));
    const { built, dist } = require("../support/main.cjs");
    app.getAppPath = () => join(dist, "..");

    // nobody but this computer is asked for a PV
    keepOnThisComputer(address => console.log(`[error] UDP message to ${address}`));

    // free TCP ports are also free UDP ports in practice, nobody else uses these numbers now
    const servers = Array.from({ length: 6 }, () => createServer().listen(0, "127.0.0.1"));
    await Promise.all(servers.map(server => once(server, "listening")));
    const [attachPort, scriptPort, ...epicsPorts] = servers.map(server => server.address().port);
    await Promise.all(servers.map(server => once(server.close(), "close")));
    const folder = createFiles(home, epicsPorts);

    app.on("web-contents-created", (_, page) => {
        page.on("console-message", ({ level, message }) => {
            if (level === "error" || message.includes("[error]")) console.log("[error] in a page:", message);
        });
        page.on("render-process-gone", (_, { reason }) => {
            if (reason !== "clean-exit") console.log("[error] a page is gone:", reason);
        });
    });
    app.on("quit", (_, code) => console.log(code === 0 ? ENDING : `[error] exit code ${code}`));

    // the numbers of the ports in the program may be in use by the TDM of the user
    Object.assign(built("mainProcess/global/GlobalVariables"), { defaultWebsocketOpenerServerPort: attachPort, websocketPvServerPort: scriptPort });
    process.argv = [process.argv[0], ".", "--attach", "-1"];
    // without it all plots stay blank after the graphics process was lost twice
    const allowWebGl = app.disableDomainBlockingFor3DAPIs;
    let isWebGlAllowed = false;
    app.disableDomainBlockingFor3DAPIs = () => {
        allowWebGl.call(app);
        isWebGlAllowed = true;
    };
    built("mainProcess/startMainProcess");
    assert.ok(isWebGlAllowed);
    // with the 16 of the browser, a display with more plots would have blank ones
    assert.equal(app.commandLine.getSwitchValue("max-active-webgl-contexts"), "100");
    // the plots also work without a graphics card
    assert.ok(app.commandLine.hasSwitch("enable-unsafe-swiftshader"));
    assert.match(app.commandLine.getSwitchValue("enable-features"), /\bAllowSoftwareGLFallbackDueToCrashes\b/);

    // as a second TDM does with "--attach"
    const { openTdlInSpecificExistingInstance } = built("mainProcess/global/tdmInstances");
    const openInRunningTdm = fileNames => openTdlInSpecificExistingInstance({
        attach: attachPort, fileNames, macros: [], cwd: folder, profile: "", alsoOpenDefaults: false,
    });
    await useTdm(createUser(electron), { folder, openInRunningTdm });
}

const isTdm = process.env.TDM_TEST_HOME !== undefined;
const fail = error => {
    console.error("Failed", error);
    require("electron").app.exit(1);
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
if (isTdm) {
    runTdm().catch(fail);
} else {
    const { app } = require("electron");
    app.on("window-all-closed", () => {});
    app.whenReady().then(watchTdm).then(() => app.exit(0), fail);
}
