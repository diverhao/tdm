const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { startTdm, until, electron, built } = require("./support/tdm.cjs");
const { app, desktopCapturer, dialog, clipboard } = electron;

const { Log } = built("common/Log");
const usage = { "CPU usage [%]": 1, "Memory usage [MB]": 1, "Uptime [s]": 1 };
const failing = async () => { throw new Error("no picture"); };

/** Count the pictures that are taken of a window. */
function countPictures(window) {
    const { capturePage } = window.webContents;
    const counter = { pictures: 0 };
    window.webContents.capturePage = () => {
        counter.pictures++;
        return capturePage();
    };
    return counter;
}

/** Start TDM with one display. The interval is called by the test, the first pictures are over. */
async function startWithDisplay(t) {
    const tdm = await startTdm(t);
    const display = await tdm.open("/a.tdl");
    const utilities = display.getDisplayWindowUtilities();
    await until("the first picture", () => utilities.getThumbnail() !== "");
    let tick;
    t.mock.method(globalThis, "setInterval", callback => { tick = callback; });
    utilities.startThumbnailInterval();
    t.mock.restoreAll();
    return { tdm, display, utilities, window: display.getBrowserWindow(), tick };
}

test("a display that nobody can see is not captured", async t => {
    const { tdm, display, window, tick } = await startWithDisplay(t);
    display.setWindowName("Pump");
    const counter = countPictures(window);
    const gallery = () => tdm.mainWindow().page.events("new-thumbnail").map(({ data }) => data[display.getId()]);

    await tick();
    assert.equal(counter.pictures, 1);
    await until("the picture", () => gallery().at(-1)?.windowName === "Pump");
    assert.equal(gallery().at(-1).tdlFileName, "/a.tdl");

    window.isMinimized = () => true;
    await tick();
    window.isMinimized = () => false;
    if (process.platform === "darwin") {
        app.isHidden = () => true;
        await tick();
        app.isHidden = () => false;
    }
    assert.equal(counter.pictures, 1);

    // macOS may say that a window behind another one is not visible, but the gallery shows it
    window.visible = false;
    await tick();
    assert.equal(counter.pictures, 2);

    // without a main window there is no gallery, but the next main window gets the picture of a minimized display
    tdm.mainWindow().close();
    await until("the main window to close", () => tdm.mainWindow() === undefined);
    window.visible = true;
    await tick();
    assert.equal(counter.pictures, 2);
    await tdm.windows.bringUpMainWindow();
    window.isMinimized = () => true;
    await tick();
    assert.equal(counter.pictures, 2);
    await until("the gallery", () => gallery().length > 0);
    assert.equal(gallery()[0].windowName, "Pump");
});

test("the process list takes a new picture only if the old one is outdated", async t => {
    const { tdm, utilities, window } = await startWithDisplay(t);
    const counter = countPictures(window);
    assert.notEqual((await utilities.getProcessInfo(true, 1, usage)).Thumbnail, "");
    assert.equal(counter.pictures, 0);
    const now = Date.now();
    t.mock.method(Date, "now", () => now + 6000);
    await utilities.getProcessInfo(true, 1, usage);
    await utilities.getProcessInfo(true, 1, usage);
    assert.equal(counter.pictures, 1);
    assert.equal((await utilities.getProcessInfo(false, 1, usage)).Thumbnail, "");

    // the preloaded window is never on the screen
    await tdm.preloaded();
    const preloaded = tdm.windows.preloadedDisplayWindowAgent;
    const preloadedCounter = countPictures(preloaded.getBrowserWindow());
    const { Thumbnail, Visible } = await preloaded.getProcessInfo(true, 1, usage);
    assert.deepEqual([preloadedCounter.pictures, Thumbnail, Visible], [0, "", "No"]);
});

test("the process list does not wait for a window that cannot be captured", async t => {
    const tdm = await startTdm(t);
    tdm.mainWindow().webContents.capturePage = failing;
    const info = await tdm.windows.getMainWindowAgent().getMainWindowUtilities().getProcessInfo(true, 1, usage);
    assert.equal(info.Thumbnail, "");
});

test("the browser is asked again when it has no picture yet, but not for a window that was closed", async t => {
    const { tdm, display, utilities, window } = await startWithDisplay(t);
    const errors = t.mock.method(Log, "error", () => { });
    const { capturePage } = window.webContents;
    let attempts = 0;
    window.webContents.capturePage = async () => {
        if (++attempts < 3) throw new Error("UnknownVizError");
        return capturePage();
    };
    assert.match(await utilities.captureImage(100), /^data:image\/png;base64,./);
    assert.deepEqual([attempts, errors.mock.callCount()], [3, 0]);

    window.webContents.capturePage = async () => {
        attempts++;
        throw new Error("UnknownVizError");
    };
    assert.equal(await utilities.captureImage(100), undefined);
    assert.deepEqual([attempts, errors.mock.callCount()], [6, 1], "there is never a picture");

    window.webContents.capturePage = async () => {
        attempts++;
        window.destroy();
        throw new Error("UnknownVizError");
    };
    assert.equal(await utilities.captureImage(100), undefined);
    await until("the window to close", () => tdm.windows.getAgent(display.getId()) === undefined);
    assert.deepEqual([attempts, errors.mock.callCount()], [7, 1], "a closed window");
});

test("a graphics process that hangs gets only one request, and the process list goes on without a picture", async t => {
    const { tdm, utilities, window, tick } = await startWithDisplay(t);
    let count = 0;
    const hang = () => { count++; return new Promise(() => {}); };
    window.webContents.capturePage = hang;
    const now = Date.now();
    t.mock.method(Date, "now", () => now + 6000);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const wait = async promise => {
        for (let i = 0; i < 5; i++) await new Promise(setImmediate);
        t.mock.timers.tick(2000);
        return promise;
    };
    const old = utilities.getThumbnail();
    assert.equal((await wait(utilities.getProcessInfo(true, 1, usage))).Thumbnail, old);
    for (let i = 0; i < 10; i++) await tick();
    await utilities.getProcessInfo(true, 1, usage);
    assert.equal(count, 1);
    // the request may be lost, for example with the graphics process
    const start = performance.now();
    t.mock.method(performance, "now", () => start + 61000);
    tick();
    assert.equal(count, 2);

    tdm.mainWindow().webContents.capturePage = hang;
    const info = await wait(tdm.windows.getMainWindowAgent().getMainWindowUtilities().getProcessInfo(true, 1, usage));
    assert.equal(info.Thumbnail, "");
});

test("a picture that arrives late does not belong to the next display, or to a closed window", async t => {
    const { tdm, display, window, tick } = await startWithDisplay(t);
    const { capturePage } = window.webContents;
    const gallery = () => tdm.mainWindow().page.events("new-thumbnail").map(({ data }) => data[display.getId()]);
    const delayed = () => {
        let finish;
        window.webContents.capturePage = () => new Promise(resolve => { finish = () => resolve(capturePage()); });
        const picture = tick();
        window.webContents.capturePage = capturePage;
        return async () => { finish(); await picture; };
    };
    const finishOld = delayed();
    display.setTdlFileName("/b.tdl");
    await display.getDisplayWindowLifeCycleManager().updateTdl();
    await finishOld();
    await tick();
    await until("the picture", () => gallery().at(-1)?.tdlFileName === "/b.tdl");
    const names = gallery().map(({ tdlFileName }) => tdlFileName);
    assert.equal(names.includes("/a.tdl", names.indexOf("/b.tdl")), false);

    const finishClosed = delayed();
    window.destroy();
    await finishClosed();
    await until("the end of the picture", () => gallery().at(-1) === null);
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(gallery().at(-1), null);
});

test("a minimized window is not shown with the picture of its previous display", async t => {
    const { tdm, display, utilities, window, tick } = await startWithDisplay(t);
    const gallery = () => tdm.mainWindow().page.events("new-thumbnail").map(({ data }) => data[display.getId()]);
    const { capturePage } = window.webContents;
    // this picture takes longer than the next display needs
    let finish;
    window.webContents.capturePage = () => new Promise(resolve => { finish = () => resolve(capturePage()); });
    const old = tick();
    display.setTdlFileName("/b.tdl");
    await display.getDisplayWindowLifeCycleManager().updateTdl();
    finish();
    await old;
    window.isMinimized = () => true;
    await tick();
    await until("the name of the next display", () => gallery().at(-1)?.tdlFileName === "/b.tdl");
    assert.equal(gallery().at(-1).image, "");
    assert.equal((await utilities.getProcessInfo(true, 1, usage)).Thumbnail, "");

    window.isMinimized = () => false;
    window.webContents.capturePage = capturePage;
    await tick();
    await until("the picture", () => gallery().at(-1)?.image !== "");
    assert.equal(gallery().at(-1).tdlFileName, "/b.tdl");
});

test("a minimized window without a picture of its present display is in the gallery of a new main window", async t => {
    const { tdm, display, window, tick } = await startWithDisplay(t);
    const gallery = () => tdm.mainWindow().page.events("new-thumbnail").map(({ data }) => data[display.getId()]);
    window.isMinimized = () => true;
    window.webContents.capturePage = failing;
    display.setTdlFileName("/b.tdl");
    await display.getDisplayWindowLifeCycleManager().updateTdl();
    await tick();
    tdm.mainWindow().close();
    await until("the main window to close", () => tdm.mainWindow() === undefined);
    await tdm.windows.bringUpMainWindow();
    await tick();
    await until("the gallery", () => gallery().length > 0);
    assert.equal(gallery()[0].tdlFileName, "/b.tdl");
});

test("a picture that arrives after the time limit does not replace a newer one", async t => {
    const { utilities, window, tick } = await startWithDisplay(t);
    const { capturePage } = window.webContents;
    let finish;
    const oldImage = { getSize: () => ({ width: 10, height: 10 }), toPNG: () => Buffer.from("old") };
    window.webContents.capturePage = () => new Promise(resolve => { finish = () => resolve(oldImage); });
    const old = tick();
    window.webContents.capturePage = capturePage;
    const start = performance.now();
    t.mock.method(performance, "now", () => start + 61000);
    await tick();
    const newer = utilities.getThumbnail();
    assert.notEqual(newer, "");
    finish();
    await old;
    assert.equal(utilities.getThumbnail(), newer);
});

test("the picture of the preview window has the right size without its sidebar", async t => {
    const tdm = await startTdm(t);
    await tdm.windows.createPreviewDisplayWindow();
    const preview = tdm.windows.previewDisplayWindowAgent;
    const sizes = [];
    const imageOf = (width, height) => ({
        getSize: () => ({ width, height }), toPNG: () => Buffer.from("png"),
        crop: size => imageOf(size.width, size.height), resize: size => { sizes.push(size); return imageOf(1, 1); },
    });
    const capture = async (width, height) => {
        preview.getBrowserWindow().webContents.capturePage = async () => imageOf(width, height);
        await preview.getDisplayWindowUtilities().captureImage(800);
    };
    await capture(1000, 850);
    await capture(1200, 850);
    await capture(1000, 700);
    assert.deepEqual(sizes, [{ height: 800 }, { width: 800 }]);
});

test("failed pictures are reported, a cancelled dialog is not", async t => {
    const { display, utilities, window } = await startWithDisplay(t);
    const messages = () => window.page.events("dialog-show-message-box").map(({ info }) => info.humanReadableMessages[0]);
    window.webContents.printToPDF = async () => Buffer.from("pdf");
    await utilities.takeScreenshot();
    await utilities.printToPdf();
    window.webContents.capturePage = failing;
    window.webContents.printToPDF = failing;
    desktopCapturer.getSources = failing;
    window.getMediaSourceId = () => "window:12:0";
    await utilities.takeScreenshot();
    await utilities.takeScreenshotToFolder();
    await utilities.takeScreenshotToClipboard();
    await utilities.printToPdf();
    await utilities.startRecordVideo();
    display.showInfo(["the last message"]);
    await until("the messages", () => messages().includes("the last message"));
    assert.equal(messages().length, 6);
});

test("pictures and PDF files are written", async t => {
    const { tdm, display, utilities, window } = await startWithDisplay(t);
    const images = join(tdm.folder, "images"), videos = join(tdm.folder, "videos");
    mkdirSync(images);
    mkdirSync(videos);
    const profile = tdm.main.getProfiles().getSelectedProfile();
    const folders = { "Image Saving Folder": images, "Video Saving Folder": videos };
    const { getEntry } = profile;
    profile.getEntry = (category, entry) => folders[entry] ?? getEntry(category, entry);

    window.webContents.printToPDF = async () => Buffer.from("pdf");
    for (const [name, action] of [["a.png", utilities.takeScreenshot], ["a.pdf", utilities.printToPdf]]) {
        t.mock.method(dialog, "showSaveDialog", async () => ({ canceled: false, filePath: join(tdm.folder, name) }));
        await action();
        await until(name, () => existsSync(join(tdm.folder, name)));
    }
    await utilities.takeScreenshotToFolder();
    await until("the screenshot", () => readdirSync(images).some(name => readFileSync(join(images, name)).length > 0));
    // the clock can show the same time again, for example at the end of summer time
    const [first] = readdirSync(images);
    writeFileSync(join(images, first), "older");
    t.mock.timers.enable({ apis: ["Date"], now: new Date(first.replace(/^.*?(\d.*)_(\d\d)-(\d\d)-(\d\d)_(\d+).png$/, "$1T$2:$3:$4.$5")) });
    await utilities.takeScreenshotToFolder();
    t.mock.timers.reset();
    await until("the message", () => window.page.events("dialog-show-message-box").some(({ info }) => info.rawMessages[0].includes("EEXIST")));
    assert.equal(readFileSync(join(images, first), "utf8"), "older");
    const copied = [];
    clipboard.write = async items => { copied.push(...items); };
    await utilities.takeScreenshotToClipboard();
    assert.deepEqual(copied.map(({ items }) => Object.keys(items)), [["image/png"]]);
    const picture = copied[0].items["image/png"];
    assert.equal(picture.type, "image/png");
    assert.deepEqual(Buffer.from(await picture.arrayBuffer()), readFileSync(join(tdm.folder, "a.png")));
    clipboard.write = async () => { throw new Error("the clipboard is in use"); };
    await utilities.takeScreenshotToClipboard();
    await until("the message", () => window.page.events("dialog-show-message-box").some(({ info }) => info.humanReadableMessages[0] === "Failed copying screenshot to clipboard"));

    // the dialog begins with the paper of the printer
    let printOptions;
    window.webContents.print = options => { printOptions = options; };
    utilities.print();
    assert.equal(printOptions.usePrinterDefaultPageSize, true);

    // two windows with the same title
    desktopCapturer.getSources = async () => [{ id: "window:11:0", name: window.getTitle() }, { id: "window:12:0", name: window.getTitle() }];
    window.getMediaSourceId = () => "window:12:1";
    await display.startRecordVideo();
    await until("the start", () => window.page.events("start-record-video").length === 1);
    assert.deepEqual(window.page.events("start-record-video"), [{ sourceId: "window:12:0", folder: videos }]);

    // a file cannot contain the video
    folders["Video Saving Folder"] = join(tdm.folder, "a.pdf");
    await display.startRecordVideo();
    await until("the second start", () => window.page.events("start-record-video").length === 2);
    assert.equal(window.page.events("start-record-video")[1].folder, homedir());
});
