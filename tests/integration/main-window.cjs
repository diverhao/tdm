// Run with Electron: the pages of the main window in a hidden window, used with the real mouse and keyboard: every button,
// what reacts to the pointer, long names and long lists. A small stand-in of the main process gets the requests.
// The entries of the drop-down menus are chosen by an event, because the browser would open a menu on the screen.
const assert = require("node:assert/strict");
const { BrowserWindow } = require("electron");
const { once } = require("node:events");
const { join } = require("node:path");
const { WebSocketServer } = require("ws");
const { runWithElectron, Picture, delay } = require("../support/hidden-display.cjs");
const { capture } = require("../support/capture.cjs");
const { dist, built } = require("../support/main.cjs");
const { generateDefaultProfile, generateForAllProfilesProfile } = built("common/ProfileCategoryGenerators");
const ipc = built("common/types/IpcEventArgType");

const longName = "ProfileWithALongNameWithoutSpaces-Production-2026";
const profilesFileName = "/home" + "/folder".repeat(20) + "/profiles.json";
const numCategories = 45;

/** The picture has the colors of the screen, which are not exactly those of the page. */
const isNear = (color, expected) => color.every((part, i) => Math.abs(part - expected[i]) < 60);

function createProfiles() {
    const ops = generateDefaultProfile();
    ops.Lab = {
        "DESCRIPTION_3439f8f9-0010-4d60-ba8b-5a01fbfd4830": "Settings of the lab",
        List: { value: ["one", "two", "three"], DESCRIPTION: "A list" },
        Pairs: { value: [["N", "1"], ["M", "2"]], DESCRIPTION: "Pairs", type: "[string,string][]" },
        Mode: { value: "A", DESCRIPTION: "A menu", choices: ["A", "B"] },
        Text: { value: "hello", DESCRIPTION: "A text" },
    };
    for (let i = 0; i < numCategories; i++) ops[`Category ${i}`] = { Entry: { value: "x", DESCRIPTION: `Entry of ${i}` } };
    return { "For All Profiles": generateForAllProfilesProfile(), Ops: ops, [longName]: generateDefaultProfile() };
}

/** Runs in the page: what the user sees and where it is. */
function pageHelpers() {
    const innermost = (text, from = document) => [...from.querySelectorAll("#root *, #element-prompt *")]
        .filter(element => element.innerText?.trim() === text && ![...element.children].some(child => child.innerText?.trim() === text));
    const place = element => {
        if (element === undefined || element === null) return undefined;
        element.scrollIntoViewIfNeeded();
        const { x, y, width, height } = element.getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        return { x: x + width / 2, y: y + height / 2, left: x, top: y, width, height, isOnTop: element.contains(hit) };
    };
    /** The box around a property, found by its name */
    const box = name => {
        let element = innermost(name)[0];
        while (element.style.border !== "1px solid rgb(200, 200, 200)") element = element.parentElement;
        return element;
    };
    window.mainPage = {
        text: () => document.getElementById("root").innerText,
        prompt: () => document.getElementById("element-prompt")?.innerText ?? "",
        place: (text, index = 0) => place(innermost(text)[index]),
        /** An icon or arrow beside an item of a list, they are only there while the pointer is on the item */
        control: (item, index) => {
            const line = innermost(item)[0].closest("div[style*='space-between']");
            const [controls] = [...line.children].slice(-1);
            return getComputedStyle(controls).display === "none" ? undefined : place(controls.children[index]);
        },
        items: name => [...box(name).querySelectorAll("div")].filter(({ style }) => style.height === "22px" && style.justifyContent === "space-between").map(({ innerText }) => innerText.split("\n").map(text => text.trim()).filter(text => text !== "↑" && text !== "↓" && text !== "").join("=")),
        input: (name, index = 0) => place(box(name).querySelectorAll("input")[index]),
        buttonIn: (name, text) => place([...box(name).querySelectorAll("div")].findLast(({ innerText }) => innerText?.trim() === text)),
        nameInput: () => place(document.querySelector("#root input")),
        style: (text, name) => getComputedStyle(innermost(text)[0])[name],
        choose: (option, index = 0) => {
            const select = [...document.querySelectorAll("select")].filter(({ options }) => [...options].some(({ value }) => value === option))[index];
            if (select === undefined) return false;
            Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, option);
            return select.dispatchEvent(new Event("change", { bubbles: true }));
        },
        pictures: () => [...document.querySelectorAll("#root img[src^='data:']")].map(place),
        frame: index => document.querySelectorAll("#root img[src^='data:']")[index].parentElement.style.outline,
        port: () => { const element = innermost("9527")[0]; return [getComputedStyle(element).color, place(element)]; },
    };
}

async function openMainWindow() {
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await once(server, "listening");
    const problems = [], requests = [];
    let socket;
    server.on("connection", client => {
        socket = client;
        client.on("message", text => {
            const { eventName, data: [data] } = JSON.parse(text);
            try {
                ipc.verifyIpcMainWinToMainProcEvent(eventName, data);
            } catch (error) {
                problems.push(error.message);
            }
            requests.push({ event: eventName, data });
        });
    });
    const window = new BrowserWindow({ show: false, width: 800, height: 600, useContentSize: true, webPreferences: { backgroundThrottling: false, contextIsolation: true } });
    const { webContents } = window;
    webContents.on("console-message", ({ level, message }) => { if (level === "error" || message.includes("[error]")) problems.push(message); });
    await window.loadFile(join(dist, "mainProcess/windows/MainWindow/MainWindow.html"), { query: { mainWindowId: "0", ipcServerPort: String(server.address().port) } });
    const run = code => webContents.executeJavaScript(code);
    // a hidden window gets no focus events
    webContents.debugger.attach("1.3");
    await webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
    await run(`(${pageHelpers})()`);
    const ask = (name, ...args) => run(`mainPage.${name}(${args.map(arg => JSON.stringify(arg)).join()})`).catch(error => {
        throw new Error(`${name}(${args.join()}): ${error.message}`);
    });
    const until = async (description, isReady) => {
        for (const start = performance.now(); performance.now() - start < 8000; await delay(5)) {
            const result = await isReady();
            if (result) return result;
        }
        throw new Error(`timed out waiting for ${description}\n${problems.join("\n")}\n${await ask("text")}`);
    };
    // these commands end when the page has handled the event, so the next step finds the focus where the user has put it
    const mouse = (type, { x, y }, button = "none") => webContents.debugger.sendCommand("Input.dispatchMouseEvent", { type, x: Math.round(x), y: Math.round(y), button, clickCount: type === "mouseMoved" ? 0 : 1 });
    const user = {
        window, run, ask, until, problems, requests,
        send: (eventName, data) => {
            ipc.verifyIpcMainProcToMainWinEvent(eventName, data);
            socket.send(JSON.stringify({ processId: "0", windowId: "0", eventName, data: [data] }));
        },
        sees: text => until(`"${text}"`, async () => (await ask("text")).includes(text)),
        move: async getPlace => {
            const place = await until("a place for the mouse", typeof getPlace === "string" ? () => ask("place", getPlace) : getPlace);
            await mouse("mouseMoved", place);
            return place;
        },
        async click(getPlace, button = "left") {
            const place = await until("something to click", async () => {
                const place = await (typeof getPlace === "string" ? ask("place", getPlace) : getPlace());
                return place?.isOnTop && place;
            });
            await mouse("mouseMoved", place);
            for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, place, button);
        },
        async type(getPlace, text) {
            await user.click(getPlace);
            await until("the cursor", () => run("document.activeElement.tagName === 'INPUT'"));
            await run("document.activeElement.select()");
            await webContents.insertText(text);
        },
        choose: (option, index) => until(`the menu entry "${option}"`, () => ask("choose", option, index)),
        async enter() {
            for (const type of ["keyDown", "keyUp"]) await webContents.debugger.sendCommand("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined });
        },
        /** Do something and get what the page asks the main process for */
        async request(event, action) {
            requests.length = 0;
            await action();
            await until(event, () => requests.some(request => request.event === event));
            const { data } = requests.find(request => request.event === event);
            return data;
        },
        picture: async () => new Picture(await capture(webContents), await run("innerWidth")),
        close() {
            webContents.debugger.detach();
            window.destroy();
            for (const client of server.clients) client.terminate();
            server.close();
        },
    };
    await until("the connection", () => requests.some(({ event }) => event === "websocket-ipc-connected-on-main-window"));
    return user;
}

async function checkStartPage({ send, sees, ask, until, move, click, picture, request }) {
    send("after-main-window-gui-created", { profiles: createProfiles(), profilesFileName, envDefault: { EPICS_CA_ADDR_LIST: "localhost" }, envOs: { EPICS_CA_ADDR_LIST: "10.0.0.1" }, logFileName: "", site: "" });
    await sees("Choose a TDM profile");
    const { left: start, width: length } = await ask("place", profilesFileName);
    assert.ok(start > 0 && start + length < 800, "the name of the profiles file is not cut");
    // the whole name is in its box, which is drawn in grey, or in blue under the pointer
    const { left, top, width, height } = await ask("place", longName);
    assert.deepEqual([width, height], [120, 120]);
    assert.ok(await until("the text", async () => (await ask("place", longName)).isOnTop));
    const { left: x, top: y } = await ask("place", "Ops");
    const isBox = async expected => { const color = (await picture()).color(x + 10, y + 60); return color.every((part, i) => Math.abs(part - expected[i]) < 12); };
    await move("Choose a TDM profile");
    await until("the drawn page", async () => await isBox([217, 217, 217]));
    const isDark = (red, green, blue) => red < 120 && green < 120 && blue < 120;
    const drawn = await picture();
    const text = drawn.find({ x: left, y: top + 25, width, height: height - 30 }, isDark);
    assert.ok(Math.min(...text.map(([x]) => x)) > left + 1 && Math.max(...text.map(([x]) => x)) < left + width - 1, "the name is not cut");
    assert.equal(drawn.find({ x: left + 10, y: top + height - 12, width: width - 20, height: 10 }, (red, green, blue) => red > 240 && green > 240 && blue > 240).length, 0, "there is no scroll bar");
    await move("Ops");
    await until("the blue box", async () => await isBox([173, 216, 230]));
    await move("Choose a TDM profile");
    await until("the grey box", async () => await isBox([217, 217, 217]));
    const created = await request("save-profiles", () => click("+"));
    assert.deepEqual(Object.keys(created.modifiedProfiles).slice(1), ["Ops", longName, "Untitled-1"]);
    await sees("Untitled-1");
}

async function checkEditor({ ask, until, move, click, type, choose, enter, sees, request, picture, run }) {
    await choose("Edit", 0);
    await sees("Discard changes");
    // a name that does not fit ends with "...", which works in a block only
    assert.deepEqual([await ask("style", "EPICS Custom Environment", "text-overflow"), await ask("style", "EPICS Custom Environment", "display")], ["ellipsis", "block"]);
    // the last category can be reached in a long list, and the others are not bold any more
    const last = `Category ${numCategories - 1}`;
    await click(last);
    await sees(`Entry of ${numCategories - 1}`);
    await click("EPICS CA Settings");
    await sees("EPICS_CA_ADDR_LIST");
    for (const text of ["Default:", "localhost", "Operating system:", "10.0.0.1"]) await sees(text);
    assert.deepEqual([await ask("style", last, "font-weight"), await ask("style", "EPICS CA Settings", "font-weight")], ["400", "700"]);
    await move("Preset Colors");
    await until("the hand", async () => await ask("style", "Preset Colors", "cursor") === "pointer");
    await move("Discard changes");
    await until("the normal pointer", async () => await ask("style", "Preset Colors", "cursor") === "default");

    // items of a list: the icons are edit, delete, up, down
    await click("Lab");
    await sees("Settings of the lab");
    const control = async (item, index) => {
        await move(item);
        await click(() => ask("control", item, index));
    };
    const items = (name, expected) => until(`${name}: ${expected}`, async () => (await ask("items", name)).join() === expected.join());
    assert.equal(await ask("control", "one", 0), undefined, "no icons without the pointer");
    await control("one", 2);
    await items("List", ["one", "two", "three"]);
    await control("one", 3);
    await items("List", ["two", "one", "three"]);
    await control("three", 2);
    await items("List", ["two", "three", "one"]);
    await control("one", 3);
    await control("three", 1);
    await items("List", ["two", "one"]);
    await control("two", 0);
    await type(() => ask("input", "List"), "2");
    await click(() => ask("buttonIn", "List", "OK"));
    await items("List", ["2", "one"]);
    await click(() => ask("buttonIn", "List", "Add item"));
    await type(() => ask("input", "List"), "never kept");
    await click(() => ask("buttonIn", "List", "Cancel"));
    await items("List", ["2", "one"]);
    // the icons come back under the pointer, which does not move
    await control("2", 0);
    await click(() => ask("buttonIn", "List", "Cancel"));
    await until("the icons after Cancel", async () => await ask("control", "2", 0) !== undefined);
    await control("M", 0);
    await type(() => ask("input", "Pairs", 1), "22");
    await click(() => ask("buttonIn", "Pairs", "OK"));
    await items("Pairs", ["N=1", "M=22"]);

    // choices, and a text that needs the Enter key
    await click("Edit choices");
    await click("Add choice");
    await until("the new choice", () => ask("input", "Mode", 2));
    await click(() => ask("buttonIn", "Mode", "OK"));
    await choose("new-choice");
    await type(() => ask("input", "Text"), "world");
    await enter();
    await type(() => ask("input", "Text"), "without the Enter key");

    // the name turns red while it can be edited
    const isRed = async () => { const { left, top, height } = await ask("nameInput"); return (await picture()).find({ x: left, y: top, width: 200, height }, (red, green, blue) => red > 200 && green < 60 && blue < 60).length > 20; };
    assert.equal(await isRed(), false);
    await type(() => ask("nameInput"), "Operation");
    await move("Settings of the lab");
    await until("the red name", isRed);
    await click(() => ask("input", "Text"));
    await until("the text as before", () => run("document.activeElement.value === 'world'"));
    await until("the black name", async () => !await isRed());
    const { modifiedProfiles } = await request("save-profiles", () => click("Save and return"));
    const { List, Pairs, Mode, Text } = modifiedProfiles.Operation.Lab;
    assert.deepEqual([List.value, Pairs.value, Mode.value, Mode.choices, Text.value], [["2", "one"], [["N", "1"], ["M", "22"]], "new-choice", ["A", "B", "new-choice"], "world"]);
    await sees("Choose a TDM profile");

    await choose("Edit", 2);
    await sees("Delete this profile");
    await click("Delete this profile");
    await until("the question", async () => (await ask("prompt")).includes("Are you ABSOLUTELY sure to delete it?"));
    await click("Do Not Delete");
    await until("the answer", async () => await ask("prompt") === "");
    await click("Delete this profile");
    const rest = await request("save-profiles", () => click("Delete"));
    assert.deepEqual(Object.keys(rest.modifiedProfiles).slice(1), ["Operation", longName]);
}

async function checkRunPage({ ask, until, move, click, sees, send, request, requests, picture, window, run }) {
    assert.equal((await request("profile-selected", () => click("Operation"))).selectedProfileName, "Operation");
    send("after-profile-selected", { profileName: "Operation" });
    await sees("Create new display");
    const tools = {
        "Data Viewer": "DataViewer", Probe: "Probe", "Channel Graph": "ChannelGraph", "Seq Graph": "SeqGraph", "PV Table": "PvTable", "PV Monitor": "PvMonitor",
        CaSnooper: "CaSnooper", Casw: "Casw", Calculator: "Calculator", "Text Editor": "TextEditor", "Profile and runtime info": "ProfilesViewer", "TDM Log": "LogViewer",
        "File Converter": "FileConverter", "File Browser": "FileBrowser",
    };
    for (const [button, utilityType] of Object.entries(tools)) {
        const data = await request("create-utility-display-window", () => click(button));
        assert.deepEqual([data.utilityType, data.windowId, requests.length], [utilityType, "0", 1], button);
    }
    const others = {
        "Open file": "open-tdl-file", "Create new display": "create-blank-display-window", "Open default windows": "open-default-display-windows",
        "New TDM process": "new-tdm-process", Help: "open-webpage", Exit: "quit-tdm-process",
    };
    for (const [button, event] of Object.entries(others)) {
        await request(event, () => click(button));
        assert.equal(requests.length, 1, button);
    }
    await click("Open file from remote");
    await until("the question", async () => (await ask("prompt")).includes("Input remote file path"));
    await window.webContents.insertText("http://127.0.0.1/a.tdl");
    assert.deepEqual((await request("open-tdl-file", () => click("OK"))).tdlFileNames, ["http://127.0.0.1/a.tdl"]);
    // the same with the keyboard, the focused button has a visible frame
    const key = keyCode => { for (const type of ["keyDown", "keyUp"]) window.webContents.sendInputEvent({ type, keyCode }); };
    await click("Open file from remote");
    await until("the question", async () => (await ask("prompt")).includes("Input remote file path"));
    await window.webContents.insertText("http://127.0.0.1/b.tdl");
    key("Tab");
    const focused = () => window.webContents.executeJavaScript(`[document.activeElement.innerText, getComputedStyle(document.activeElement).outlineStyle]`);
    await until("the focus on OK", async () => (await focused())[0] === "OK");
    assert.notEqual((await focused())[1], "none");
    assert.deepEqual((await request("open-tdl-file", () => key("Enter"))).tdlFileNames, ["http://127.0.0.1/b.tdl"]);

    // the number for "--attach" is shown under the pointer
    send("update-ws-opener-port", { newPort: 9527 });
    await until("the number", async () => (await ask("text")).includes("9527"));
    assert.equal((await ask("port"))[0], "rgba(0, 0, 0, 0)");
    await move(async () => (await ask("port"))[1]);
    await until("the black number", async () => (await ask("port"))[0] === "rgb(0, 0, 0)");
    await move("Exit");
    await until("the hidden number", async () => (await ask("port"))[0] === "rgba(0, 0, 0, 0)");

    // pictures of the open windows
    const image = color => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="${color}"/></svg>`);
    send("new-thumbnail", { data: { "1-1": { image: image("#ff0000"), windowName: "Pump", tdlFileName: "/displays/pump.tdl" }, "1-2": { image: image("#0000ff"), windowName: "Valve", tdlFileName: "/displays/valve.tdl" } } });
    await until("both pictures", async () => (await ask("pictures")).length === 2);
    await until("both colors", async () => {
        const [red, blue] = await ask("pictures"), drawn = await picture();
        return isNear(drawn.color(red.x, red.y), [255, 0, 0]) && isNear(drawn.color(blue.x, blue.y), [0, 0, 255]);
    });
    const thumbnail = index => async () => (await ask("pictures"))[index];
    await move(thumbnail(1));
    await sees("/displays/valve.tdl");
    assert.match(await ask("frame", 1), /2px/);
    await move("Exit");
    await until("no name", async () => !(await ask("text")).includes("Valve"));
    assert.match(await ask("frame", 1), /none/);
    assert.deepEqual(await request("focus-window", () => click(thumbnail(0))), { displayWindowId: "1-1" });
    assert.deepEqual(await request("close-window", () => click(thumbnail(1), "middle")), { displayWindowId: "1-2" });
    send("new-thumbnail", { data: { "1-2": null } });
    await until("one picture", async () => (await ask("pictures")).length === 1);
    assert.equal(await run("document.documentElement.scrollWidth <= innerWidth"), true);
}

runWithElectron("Main window", async () => {
    const user = await openMainWindow();
    await checkStartPage(user);
    await checkEditor(user);
    await checkRunPage(user);
    assert.deepEqual(user.problems, []);
    user.close();
});
