// Run with Electron against the production HTML and webpack bundle, like renderer.cjs. The pages of the main window
// and the Profiles Viewer are connected to a small stand-in of the main process and used with mouse and keyboard.
const assert = require("node:assert/strict");
const { app, BrowserWindow } = require("electron");
const { once } = require("node:events");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { WebSocketServer } = require("ws");
const { dist, built } = require("../support/main.cjs");
const { removeFolder } = require("../support/remove-folder.cjs");
const { defaultCanvasTdl } = built("common/types/type_widget_tdl");
const { generateDefaultProfile, generateForAllProfilesProfile } = built("common/ProfileCategoryGenerators");
const ipc = built("common/types/IpcEventArgType");

const userData = mkdtempSync(join(tmpdir(), "tdm-profiles-"));
app.setPath("userData", userData);
app.dock?.hide();
app.on("window-all-closed", () => {});

const FOR_ALL = "For All Profiles";

function createProfiles() {
    const ops = generateDefaultProfile();
    ops["EPICS Custom Environment"]["Default Search Paths"].value = ["relative", "/displays/linac"];
    ops.About.Contact = { value: "Control room", DESCRIPTION: "Phone list" };
    ops.Lab = {
        "DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830": "Settings of the lab",
        "Mode": { value: "B", DESCRIPTION: "Operating mode", choices: ["A", "B", "C"] },
        "Typed by hand": { value: "YES", DESCRIPTION: "Not a list", choices: "YES,NO" },
    };
    return { [FOR_ALL]: generateForAllProfilesProfile(), Ops: ops, Test: generateDefaultProfile() };
}

/** Runs in the page: finds and operates its parts. */
function pageHelpers() {
    const deepest = text => [...document.querySelectorAll("#root *, #element-prompt *")].findLast(element => element.innerText?.trim() === text);
    const change = (element, value) => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value);
        element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    };
    const menu = option => [...document.querySelectorAll("select")].filter(select => [...select.options].some(({ value }) => value === option));
    /** The box around a property, found by the name of the property */
    const box = name => deepest(name).parentElement.parentElement.parentElement;
    window.profilePage = {
        text: () => document.getElementById("root").innerText,
        prompt: () => document.getElementById("element-prompt")?.innerText ?? "",
        isOnTop: text => { const { x, y, width, height } = deepest(text).getBoundingClientRect(); return deepest(text).contains(document.elementFromPoint(x + width / 2, y + height / 2)); },
        center: text => { const { x, y, width, height } = deepest(text).getBoundingClientRect(); return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }; },
        click: text => deepest(text).click(),
        choose: (option, index = 0) => change(menu(option)[index], option),
        tiles: () => [...document.querySelectorAll("#root div")].filter(element => element.style.width === "120px").map(element => element.innerText.split("\n")[0].trim()),
        drop: (name, files) => {
            window.electronAPI = { getFilePath: file => file.name === "" ? "" : "/displays/" + file.name };
            const dataTransfer = new DataTransfer();
            files.forEach(file => dataTransfer.items.add(new File(["{}"], file)));
            deepest(name).dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
        },
        rename: (from, to) => change([...document.querySelectorAll("input")].find(({ value }) => value === from), to),
        filter: text => change(document.querySelector("input[placeholder='Filter properties']"), text),
        chooseIn: (name, option) => change([...box(name).querySelectorAll("select")][0], option),
        choices: name => [...box(name).querySelectorAll("input")].map(({ value }) => value),
        shownChoice: name => box(name).querySelectorAll("select")[1].value,
        editChoice: (name, index, text) => change(box(name).querySelectorAll("input")[index], text),
        deleteChoice: (name, index) => box(name).querySelectorAll("input")[index].nextElementSibling.click(),
        inputOf: name => box(name).querySelector("form input").value,
        box: name => box(name).innerText,
    };
}

async function run() {
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await once(server, "listening");
    const errors = [];
    let received = [];
    let socket, verify;
    server.on("connection", client => {
        socket = client;
        client.on("message", text => {
            const { eventName, data: [data] } = JSON.parse(text);
            try {
                verify.request(eventName, data);
                received.push({ event: eventName, data });
            } catch (error) {
                errors.push(error);
            }
        });
    });

    let win;
    const open = async (file, query) => {
        win?.destroy();
        win = new BrowserWindow({
            show: false, width: 900, height: 750,
            webPreferences: { backgroundThrottling: false, nodeIntegration: false, contextIsolation: true },
        });
        win.webContents.on("console-message", ({ message, level }) => {
            // the plot is drawn once before its size is known
            const isPlotSize = message.includes("<svg> attribute");
            if (!isPlotSize && (level === "error" || message.includes("[error]"))) errors.push(new Error(message));
        });
        received = [];
        await win.loadFile(join(dist, "mainProcess/windows", file), { query: { ...query, ipcServerPort: String(server.address().port) } });
        await win.webContents.executeJavaScript(`(${pageHelpers})()`);
    };
    const all = event => received.filter(message => message.event === event).map(message => message.data);
    const until = async (description, ready) => {
        const start = Date.now();
        while (Date.now() - start < 8000) {
            if (errors.length) throw errors[0];
            const result = await ready();
            if (result) return result;
            await delay(10);
        }
        assert.fail("Timed out waiting for " + description);
    };
    const answer = event => until(event, () => all(event).at(-1));
    const send = (eventName, data) => {
        verify.reply(eventName, data);
        socket.send(JSON.stringify({ processId: "0", windowId: "1-7", eventName, data: verify.pack(data) }));
    };
    const page = (name, ...args) => win.webContents.executeJavaScript(`profilePage.${name}(${args.map(arg => JSON.stringify(arg)).join()})`);
    const shows = (text, part = "text") => until(`"${text}" in the ${part}`, async () => (await page(part)).includes(text));
    /** A click with the mouse, which also moves the keyboard focus */
    const mouse = async text => {
        const { x, y } = await page("center", text);
        for (const type of ["mouseDown", "mouseUp"]) win.webContents.sendInputEvent({ type, x, y, button: "left", clickCount: 1 });
    };
    const request = async (event, action) => {
        received = [];
        await action();
        return answer(event);
    };
    const nothing = async (event, action) => {
        received = [];
        await action();
        await delay(30);
        assert.deepEqual(all(event), []);
    };

    const checkStartPage = async () => {
        verify = { request: ipc.verifyIpcMainWinToMainProcEvent, reply: ipc.verifyIpcMainProcToMainWinEvent, pack: data => [data] };
        await open("MainWindow/MainWindow.html", { mainWindowId: "0" });
        await answer("websocket-ipc-connected-on-main-window");
        send("after-main-window-gui-created", { profiles: createProfiles(), profilesFileName: "/home/profiles.json", envDefault: {}, envOs: {}, logFileName: "", site: "" });
        await shows("Choose a TDM profile");
        assert.deepEqual(await page("tiles"), ["Ops", "Test", "+"]);

        await mouse("here");
        await shows("Log File Name", "prompt");
        await win.webContents.insertText("/tmp/tdm.log");
        const withLog = await request("save-profiles", () => mouse("OK"));
        assert.equal(withLog.modifiedProfiles[FOR_ALL].Log["General Log File"].value, "/tmp/tdm.log");
        await shows("Log file is set as /tmp/tdm.log");
        await mouse("here");
        await shows("Log File Name", "prompt");
        await nothing("save-profiles", () => mouse("Cancel"));
        assert.ok(await page("isOnTop", "Ops"), "nothing covers the profiles");

        await nothing("save-profiles", () => page("choose", "Move Down", 1));
        assert.deepEqual(errors.splice(0).map(({ message }) => message.includes("already the last profile")), [true]);
        const moved = await request("save-profiles", () => page("choose", "Move Down", 0));
        assert.deepEqual(Object.keys(moved.modifiedProfiles), [FOR_ALL, "Test", "Ops"]);
        assert.deepEqual(await page("tiles"), ["Test", "Ops", "+"]);
        await request("save-profiles", () => page("choose", "Move Up", 1));

        await nothing("profile-selected", () => page("drop", "Ops", [""]));
        await nothing("profile-selected", () => page("drop", "+", ["pump.tdl"]));
        const dropped = await request("profile-selected", () => page("drop", "Ops", ["pump.tdl", "", "valve.tdl"]));
        assert.equal(dropped.selectedProfileName, "Ops");
        assert.deepEqual(dropped.args.fileNames, ["/displays/pump.tdl", "/displays/valve.tdl"]);
    };

    const checkEditPage = async () => {
        await page("choose", "Edit", 0);
        await shows("Discard changes");
        await page("click", "EPICS CA Settings");
        await page("filter", "no property has this name");
        await until("the filtered list", async () => !(await page("text")).includes("EPICS_CA_ADDR_LIST"));
        await page("click", "About");
        await shows("Phone list");

        await page("click", "Lab");
        await page("filter", "");
        await shows("Typed by hand");
        assert.equal(await page("inputOf", "Typed by hand"), "YES");
        await page("chooseIn", "Mode", "Move up");
        await page("chooseIn", "Mode", "Move down");
        await until("the new order", async () => { const text = await page("text"); return text.indexOf("Typed by hand") < text.indexOf("Operating mode"); });

        assert.equal(await page("shownChoice", "Mode"), "B");
        await page("click", "Edit choices");
        await page("deleteChoice", "Mode", 0);
        assert.deepEqual(await page("choices", "Mode"), ["B", "C"]);
        // on the way to the new name it is the same as the other choice
        for (const text of ["", "C", "C2"]) await page("editChoice", "Mode", 0, text);
        assert.deepEqual(await page("choices", "Mode"), ["C2", "C"]);
        await page("click", "OK");
        assert.equal(await page("shownChoice", "Mode"), "C2");

        for (const name of ["", "  ", "+", "Test"]) {
            await page("rename", name === "" ? "Ops" : { "  ": "", "+": "  ", Test: "+" }[name], name);
            await nothing("save-profiles", () => page("click", "Save and return"));
            await shows(name === "Test" ? "conflicts with" : "cannot have", "prompt");
            await page("click", "OK");
        }
        await page("rename", "Test", "Operation");

        // the window is about to close while the profile is being edited
        const askToClose = async button => {
            send("window-will-be-closed", {});
            await shows("Save changes to this profile before closing?", "prompt");
            return request("main-window-will-be-closed-user-select", () => page("click", button));
        };
        assert.equal((await askToClose("Cancel")).select, "cancel");
        const closing = await askToClose("Save");
        assert.equal(closing.select, "save");
        assert.deepEqual(Object.keys(closing.modifiedProfiles), [FOR_ALL, "Operation", "Test"]);

        // the file could not be written, so the editor is still open
        const saved = (await request("save-profiles", () => page("click", "Save and return"))).modifiedProfiles;
        assert.deepEqual(Object.keys(saved), [FOR_ALL, "Operation", "Test"]);
        assert.deepEqual(saved.Operation.Lab.Mode, { value: "C2", DESCRIPTION: "Operating mode", choices: ["C2", "C"] });
        assert.deepEqual(Object.keys(saved.Operation.Lab).map(name => name.split("_")[0]), ["DESCRIPTION", "Typed by hand", "Mode"]);

        await page("choose", "Edit", 1);
        await shows("Discard changes");
        for (let i = Object.keys(saved.Test).length; i > 0; i--) await page("choose", "Delete category");
        await shows("does not exist");
        await page("choose", "Add Empty Category");
        await shows("Description of the category.");
        await nothing("save-profiles", () => page("click", "Discard changes"));
        await shows("Choose a TDM profile");
        await page("choose", "Edit", 1);
        await shows("EPICS CA Settings");
        await page("click", "Delete this profile");
        await shows("permanently delete profile Test", "prompt");
        const rest = await request("save-profiles", () => page("click", "Delete"));
        assert.deepEqual(Object.keys(rest.modifiedProfiles), [FOR_ALL, "Operation"]);
        assert.equal(await page("prompt"), "");
    };

    const checkRunPage = async () => {
        assert.equal((await request("profile-selected", () => page("click", "Operation"))).selectedProfileName, "Operation");
        send("after-profile-selected", { profileName: "Operation" });
        await shows("Create new display");
        const browser = await request("create-utility-display-window", () => page("click", "File Browser"));
        assert.deepEqual([browser.utilityType, browser.utilityOptions], ["FileBrowser", { path: "/displays/linac", modal: false }]);
        const probe = await request("create-utility-display-window", () => page("click", "Probe"));
        assert.deepEqual([probe.utilityType, probe.utilityOptions], ["Probe", { channelNames: [] }]);
        const closing = await request("main-window-will-be-closed-user-select", () => send("window-will-be-closed", {}));
        assert.equal(closing.select, "don't save", "no profile is being edited");
    };

    const checkProfilesViewer = async () => {
        verify = { request: ipc.verifyIpcDispWinToMainProcEvent, reply: ipc.verifyIpcMainProcToDispWinEvent, pack: data => data };
        await open("DisplayWindow/DisplayWindow.html", { displayWindowId: "1-7" });
        await answer("websocket-ipc-connected-on-display-window");
        const show = async () => {
            received = [];
            send("new-tdl", {
                newTdl: { Canvas: { ...structuredClone(defaultCanvasTdl), windowName: "TDM Profiles", isUtilityWindow: true } }, tdlFileName: "",
                initialModeStr: "operating", editable: false, externalMacros: [], utilityType: "ProfilesViewer",
                utilityOptions: {
                    profiles: createProfiles(), "selected-profile-name": { "Selected profile": "Ops" }, profilesFileName: "/home/profiles.json",
                    "log-file-name": "", "log-file-name-in-profiles": "", "epics-ca-env": { "TDM uses": {}, "User defined": {}, "Operating system defined": {}, "EPICS default": {} },
                },
            });
            await answer("new-tdl-rendered");
        };
        await show();
        await show();
        assert.equal(await win.webContents.executeJavaScript("document.querySelectorAll('script[src*=prism], link[href*=prism]').length"), 2, "prism is added once");
        await until("the coloured text", () => win.webContents.executeJavaScript("document.querySelector('code .token') !== null"));

        const { widgetKey } = await request("processes-info", () => page("click", "Processes"));
        send("processes-info-reply", { widgetKey, processesInfo: [{
            Type: "Main Process", "Window ID": "Not available", Visible: "No", "TDL file name": "Not available", "Window name": "Not available", Editable: "No",
            "Uptime [second]": 1, "Process ID": 4321, "CPU usage [%]": 1, "Memory usage [MB]": 1, Thumbnail: "", Script: "", "Script PID": "N/A",
        }] });
        await shows("4321");
        await until("the next request", () => all("processes-info").length === 2);

        const epicsStats = names => ({
            widgetKey, epicsStats: {
                udp: { bytesReceivedInLastSecond: 3 },
                tcp: Object.fromEntries(names.map(name => [`${name}:5064`, { bytesReceivedInLastSecond: 5, channels: [`${name}:a`, `${name}:b`] }])),
            },
        });
        await request("epics-stats", () => page("click", "EPICS Network Statistics"));
        const [border, below] = await until("the plot", () => win.webContents.executeJavaScript(`(() => {
            const area = document.getElementById("DataViewerWrapper"), plot = document.getElementById("DataViewer");
            return area.contains(plot) && area.offsetWidth > 0 && [plot.offsetWidth - area.offsetWidth, plot.offsetHeight - area.offsetHeight];
        })()`));
        assert.ok(Math.abs(border) <= 2 && Math.abs(below) <= 2, `the plot fills its area: ${border} ${below}`);
        send("epics-stats-reply", epicsStats(["10.0.0.1", "10.0.0.2"]));
        await shows("10.0.0.2:b");
        await win.webContents.executeJavaScript("document.querySelectorAll('img[src*=arrowDown-thin]')[1].dispatchEvent(new MouseEvent('click', { bubbles: true }))");
        await until("the collapsed list", async () => !(await page("text")).includes("10.0.0.2:b"));
        send("epics-stats-reply", epicsStats(["10.0.0.2", "10.0.0.3"]));
        await shows("10.0.0.3:b");
        assert.ok(!(await page("text")).includes("10.0.0.2:b"), "the list of the second host stays collapsed");
    };

    try {
        await checkStartPage();
        await checkEditPage();
        await checkRunPage();
        await checkProfilesViewer();
        assert.deepEqual(errors, []);
        console.log("Profiles passed: start page, editor, run page, Profiles Viewer.");
    } catch (error) {
        console.error("Received", received.map(message => message.event));
        throw error;
    } finally {
        win?.destroy();
        for (const client of server.clients) client.terminate();
        server.close();
    }
}

app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
});
app.on("quit", () => removeFolder(userData));
