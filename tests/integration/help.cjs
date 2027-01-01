// Run with Electron: the help pages in a hidden window, used with the mouse. They are opened from the disk, as in desktop
// mode, and from a web server with the file handlers of web mode.
const assert = require("node:assert/strict");
const { BrowserWindow } = require("electron");
const express = require("express");
const { once } = require("node:events");
const { join } = require("node:path");
const { runWithElectron, Picture, delay } = require("../support/hidden-display.cjs");
const { capture } = require("../support/capture.cjs");
const { nextFrame } = require("../support/next-frame.cjs");
const { dist, built } = require("../support/main.cjs");
const { createWebFilesHandlers } = built("mainProcess/mainProcess/webFiles");

const page = join(dist, "webpack/HelpWindow.html");

/** Runs in the page: what the reader sees and where it is. */
function pageHelpers() {
    const visible = element => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    };
    const innermost = (text, selector = "*") => [...document.querySelectorAll("#root " + selector)]
        .filter(element => element.innerText?.trim() === text && ![...element.children].some(child => child.innerText?.trim() === text));
    const show = element => {
        if (element === undefined) return undefined;
        element.scrollIntoViewIfNeeded();
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x + width / 2, y + height / 2, visible(element)];
    };
    const sidebar = () => document.querySelector("#root div[style*='sticky']");
    window.helpPage = {
        place: (text, selector) => show(innermost(text, selector)[0]),
        /** An entry of the sidebar, its chapter must be open */
        entry: index => show([...sidebar().querySelectorAll("div")].filter(({ style }) => ["25px", "30px"].includes(style.height))[index]),
        /** All entries of the sidebar: chapters are in capital letters */
        entries: () => [...sidebar().querySelectorAll("div")].filter(({ style }) => ["25px", "30px"].includes(style.height))
            .map(({ innerText, style }) => ({ text: innerText.trim(), isInChapter: style.height === "25px", isMarked: style.color === "rgb(0, 120, 51)" })),
        marked: () => helpPage.entries().filter(({ isMarked }) => isMarked).map(({ text }) => text).join(),
        path: () => decodeURIComponent(location.hash.slice(1)),
        title: () => [...document.querySelectorAll("#root p")].find(({ style }) => style.fontSize === "35px")?.innerText,
        contents: () => [...document.querySelectorAll("#root ul a[href*='#/']")].filter(({ hash }) => hash.slice(1).includes("#")).map(({ innerText }) => innerText.trim()),
        headingTop: text => Math.round(document.getElementById(text)?.getBoundingClientRect().top ?? NaN),
        isAtEnd: () => Math.abs(document.documentElement.scrollHeight - innerHeight - scrollY) < 3,
        brokenPictures: () => [...document.images].filter(image => image.complete && image.naturalWidth === 0).map(({ src }) => src),
        arePicturesLoaded: () => [...document.images].every(({ complete }) => complete),
        links: () => [...document.querySelectorAll("#root a[target='_blank']")].map(({ href }) => href),
        tooWide: () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        text: () => document.getElementById("root").innerText,
        style: (text, name) => getComputedStyle(innermost(text)[0])[name],
        squares: () => innermost("◻").concat(innermost("◼")).sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map(show),
        slide: () => [...document.querySelectorAll("#root img")].find(({ style }) => style.objectFit === "contain").src,
        copied: [],
    };
    navigator.clipboard && (navigator.clipboard.writeText = async text => { helpPage.copied.push(text); });
}

async function openHelp(load) {
    const window = new BrowserWindow({ show: false, width: 1200, height: 900, useContentSize: true, webPreferences: { backgroundThrottling: false, contextIsolation: true } });
    const { webContents } = window;
    const problems = [], opened = [];
    webContents.on("console-message", ({ level, message }) => { if (level === "error" || message.includes("[error]")) problems.push(message); });
    webContents.session.webRequest.onErrorOccurred(({ url, error }) => {
        // the browser looks for a font in its cache first, and pictures of the previous article are not needed any more
        if (!["net::ERR_CACHE_MISS", "net::ERR_ABORTED"].includes(error)) problems.push(`${error} ${url}`);
    });
    webContents.setWindowOpenHandler(({ url }) => {
        opened.push(url);
        return { action: "deny" };
    });
    const run = code => webContents.executeJavaScript(code);
    const ask = (name, ...args) => run(`helpPage.${name}(${args.map(arg => JSON.stringify(arg)).join()})`);
    const until = async (description, isReady) => {
        for (const start = performance.now(); performance.now() - start < 8000; await delay(5)) {
            const result = await isReady();
            if (result) return result;
        }
        throw new Error(`timed out waiting for ${description}\n${problems.join("\n")}`);
    };
    const reader = {
        window, webContents, problems, opened, ask, run, until,
        move: ([x, y]) => webContents.sendInputEvent({ type: "mouseMove", x: Math.round(x), y: Math.round(y) }),
        /** Click when the place does not move any more, for example after a chapter was opened */
        async click(getPlace) {
            let last;
            const place = await until("something to click", async () => {
                const place = await getPlace();
                // While a chapter opens and another one closes, the entries slide away. This cannot be seen in the place,
                // because each look at it scrolls there again.
                const isSliding = await run("document.getAnimations().length > 0");
                const isStill = !isSliding && place?.[2] !== false && last !== undefined && place !== undefined && Math.abs(place[1] - last[1]) < 0.5;
                last = place;
                if (!isStill) await nextFrame(webContents);
                return isStill && place;
            });
            reader.move(place);
            for (const type of ["mouseDown", "mouseUp"]) webContents.sendInputEvent({ type, x: Math.round(place[0]), y: Math.round(place[1]), button: "left", clickCount: 1 });
        },
        clickText: (text, selector) => reader.click(() => ask("place", text, selector)),
        goTo: async (path, title) => {
            await run(`location.hash = ${JSON.stringify("#" + path)}`);
            await until(title, async () => await ask("title") === title);
        },
        resize: async (width, height) => {
            window.setContentSize(width, height);
            await until("the new size", () => run(`innerWidth === ${width}`));
        },
    };
    await load(window);
    await run(`(${pageHelpers})()`);
    await until("the first article", async () => await ask("title") === "Overview");
    return reader;
}

async function checkArticles({ ask, click, until, run, problems }) {
    const entries = await ask("entries");
    const chapters = entries.filter(({ text }) => text === text.toUpperCase() && /[A-Z]{3} ?/.test(text) && text !== "EDM" && text !== "LED").map(({ text }) => text);
    assert.deepEqual(chapters, ["BASIC TOPICS", "ADVANCED TOPICS", "TOOLS", "STATIC WIDGETS", "MONITOR WIDGETS", "CONTROL WIDGETS", "COMPLEX WIDGETS", "WEB SERVER"]);
    const paths = new Set(), links = new Set(), written = [];
    for (const [index, { text }] of entries.entries()) {
        // the reader is somewhere in the previous article
        await run("scrollTo(0, 500)");
        await click(() => ask("entry", index));
        if (chapters.includes(text)) continue;
        await until(`the top of ${text}`, async () => await ask("marked") === text && await run("scrollY") === 0);
        paths.add(await ask("path"));
        await until("the pictures", () => ask("arePicturesLoaded"));
        assert.deepEqual(await ask("brokenPictures"), [], text);
        for (const link of await ask("links")) links.add(link);
        if (await ask("title") !== "Work In Progress") written.push(text);
    }
    assert.equal(paths.size, entries.length - chapters.length, "each entry has its own article");
    assert.ok(written.length >= 8, written.join());
    assert.ok(links.size > 10);
    for (const link of links) assert.match(link, /^https:\/\//);
    assert.deepEqual(problems, []);
}

async function checkNavigation({ ask, click, clickText, until, run, webContents, opened, goTo, move }) {
    await goTo("/GetStarted", "Get Started");
    // each entry of the contents leads to its heading, below the banner
    const contents = await ask("contents");
    assert.ok(contents.includes("Advanced features") && contents.includes("Create and edit a profile"));
    for (const text of contents) {
        await run("scrollTo(0, 0)");
        await clickText(text, "ul a");
        await until(`the heading ${text}`, async () => { const top = await ask("headingTop", text); return (top >= 50 && top <= 60) || ask("isAtEnd"); });
    }
    const position = await run("scrollY");
    await clickText("Python functions", "a");
    await until("the top of the article", async () => await ask("marked") === "Python Script" && await run("scrollY") === 0);
    assert.equal(await ask("path"), "/AdvancedTopics/PythonScript");
    webContents.navigationHistory.goBack();
    await until("the place where the reader was", async () => await ask("title") === "Get Started" && await run("scrollY") > position / 2);
    webContents.navigationHistory.goForward();
    await until("the article again", async () => await ask("marked") === "Python Script");

    // a chapter opens and closes, and only one is open
    const isOpen = async name => (await ask("place", name))?.[2] === true;
    await clickText("TOOLS");
    await until("the open chapter", () => isOpen("CA Snooper"));
    await until("the other chapter closes", async () => !await isOpen("JavaScript Script"));
    await clickText("TOOLS");
    await until("the closed chapter", async () => !await isOpen("CA Snooper"));
    // the mark stays, and the entries react to the mouse
    assert.equal(await ask("marked"), "Python Script");
    move(await ask("place", "Profile"));
    await until("the hand", async () => await run("getComputedStyle([...document.querySelectorAll('#root div')].find(({ style }) => style.height === '30px' && style.cursor === 'pointer') ?? document.body).cursor") === "pointer");
    move([600, 400]);

    await goTo("/Overview", "Overview");
    await clickText("EPICS", "a");
    await until("the web page", () => opened.length === 1);
    assert.deepEqual([opened[0], await ask("title")], ["https://epics-controls.org/", "Overview"], "the help stays open");
    for (const name of ["Rules", "Probe"]) {
        await goTo("/Overview", "Overview");
        await clickText(name, "a");
        await until("the article of " + name, async () => await ask("title") === "Work In Progress");
    }
}

async function checkElements({ ask, click, clickText, until, goTo, move, run }) {
    await goTo("/GetStarted", "Get Started");
    const squares = await ask("squares");
    assert.equal(squares.length, 9);
    const slides = new Set([await ask("slide")]);
    for (let i = squares.length - 1; i > 0; i--) {
        const slide = await ask("slide");
        // the squares are below the picture, they move when it is loaded
        await until("the picture of this slide", () => ask("arePicturesLoaded"));
        await click(async () => (await ask("squares"))[i]);
        slides.add(await until("the next slide", async () => { const next = await ask("slide"); return next !== slide && next; }));
    }
    assert.equal(slides.size, 9);
    await until("the pictures", () => ask("arePicturesLoaded"));
    assert.deepEqual(await ask("brokenPictures"), []);
    assert.match(await ask("text"), /It listens to Channel Access name search requests/);

    await goTo("/TechnicalOverview", "Technical Overview");
    await clickText("Copy");
    await until("the confirmation", async () => (await ask("text")).includes("Copied"));
    assert.deepEqual(await run("helpPage.copied"), ["git clone https://github.com/diverhao/tdm.git"]);
    await until("the button as before", async () => !(await ask("text")).includes("Copied"));

    // the tree of the source code, with a note for the entry under the mouse
    await clickText("mainProcess", "span");
    await until("the folder", async () => (await ask("text")).includes("standaloneTools\n"));
    await until("the note", async () => (await ask("text")).includes("main process for the backend logic"));
    move(await ask("place", "windows", "span"));
    await until("the next note", async () => !(await ask("text")).includes("main process for the backend logic"));
    await clickText("mainProcess", "span");
    await until("the closed folder", async () => !(await ask("text")).includes("standaloneTools\n"));
}

async function checkSizes({ ask, run, resize, goTo, until, webContents, window }) {
    for (const width of [1200, 800, 500]) {
        await resize(width, 700);
        await until("the sidebar", async () => await run("document.querySelector(\"#root div[style*='sticky']\").offsetWidth") === (width >= 800 ? 200 : 0));
        for (const [path, title] of [["/Overview", "Overview"], ["/TechnicalOverview", "Technical Overview"], ["/WebServer/ConfigureWebServer", "Configure Web Server"], ["/Operation", "Operate"]]) {
            await goTo(path, title);
            assert.ok(await ask("tooWide") <= 0, `${title} fits into ${width} pixels`);
        }
    }
    // the button beside a command is on one line
    await goTo("/TechnicalOverview", "Technical Overview");
    assert.ok(parseFloat(await ask("style", "Copy", "height")) < 25);

    await resize(1200, 900);
    const wheel = deltaY => webContents.sendInputEvent({ type: "mouseWheel", x: 600, y: 400, deltaX: 0, deltaY, modifiers: ["control"], canScroll: true });
    wheel(120);
    await until("a larger page", async () => Number(await run("document.body.style.zoom")) > 1);
    wheel(-120);
    await until("the normal size", async () => Number(await run("document.body.style.zoom")) === 1);

    await run("scrollTo(0, 0)");
    await until("a dark banner above a white page", async () => {
        const picture = new Picture(await capture(window.webContents), 1200);
        return picture.color(600, 25).every(part => part < 80) && picture.color(600, 70).every(part => part > 250);
    });
}

runWithElectron("Help", async () => {
    const reader = await openHelp(window => window.loadFile(page));
    await checkArticles(reader);
    await checkNavigation(reader);
    await checkElements(reader);
    await checkSizes(reader);
    assert.deepEqual(reader.problems, []);
    reader.window.destroy();

    const server = express().use("/tdm", createWebFilesHandlers(join(dist, "webpack"))).listen(0, "127.0.0.1");
    await once(server, "listening");
    const visitor = await openHelp(window => window.loadURL(`http://127.0.0.1:${server.address().port}/tdm/HelpWindow.html`));
    await visitor.goTo("/GetStarted", "Get Started");
    await visitor.until("the pictures", () => visitor.ask("arePicturesLoaded"));
    assert.deepEqual([await visitor.ask("brokenPictures"), visitor.problems], [[], []]);
    assert.ok(await visitor.run("[...document.fonts].every(({ status }) => status === 'loaded')"));
    await visitor.clickText("Label", "a");
    await visitor.until("the article of the link", async () => await visitor.ask("path") === "/StaticWidgets/Label");
    visitor.window.destroy();
    server.closeAllConnections();
    server.close();
});
