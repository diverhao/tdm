// Run with Electron. A display stays open for months, so nothing may be left behind by what happens again and again:
// new values, other displays, switches between editing and operating mode, undo, lost connections. The page is asked for
// the numbers of its nodes and event listeners and for the size of its heap after a garbage collection.
const assert = require("node:assert/strict");
const { app, nativeImage } = require("electron");
const { once } = require("node:events");
const { createServer } = require("node:http");
const { HiddenDisplay, widget, runWithElectron, definitions } = require("../support/hidden-display.cjs");

// compiled code comes and goes, its size would hide a small leak
app.commandLine.appendSwitch("js-flags", "--no-opt --no-sparkplug --no-maglev --no-flush-bytecode");

const kB = 1024;
const pvs = {
    "ca://NUM": { value: 1, units: "mm" }, "ca://TEXT": { type: "STRING", value: "a" }, "ca://WAVE": { value: [1, 2, 3], count: 500 },
    "ca://STATE": { type: "ENUM", labels: ["Off", "On", "Trip"], value: 0 }, "pva://NUM": { value: 1 },
};

/** The text of ca://TEXT after a step */
const textOf = step => "x".repeat(step % 30) + step;

/** All PVs get another value, the arrays and the texts another length. */
async function change(display, step) {
    const severity = step % 4;
    display.ioc.set("ca://NUM", { value: step % 97, severity });
    display.ioc.set("ca://TEXT", { value: textOf(step), severity });
    display.ioc.set("ca://WAVE", { value: Array.from({ length: 10 + (step * 37) % 490 }, (_, i) => (i + step) % 90), severity });
    display.ioc.set("ca://STATE", { value: step % 3, severity });
    display.ioc.set("pva://NUM", { value: step / 7 });
    await display.settle(1);
}

/** One widget of every type that can be put on a display */
function everyWidget() {
    const others = /^(Canvas|FileConverter|GroupSelection2|MouseSelectionRegion|ErrorBox|ProfilesViewer|TdlViewer)$/;
    const types = Object.entries(definitions).filter(([name, { type }]) => /^default\w+Tdl$/.test(name) && !others.test(type)).map(([, { type }]) => type);
    const names = ["ca://NUM", "ca://TEXT", "ca://STATE", "pva://NUM"];
    const fields = {
        XYPlot: { pvs: ["", "ca://WAVE"], yAxes: [structuredClone(definitions.defaultXYPlotYAxis)] },
        DataViewer: { pvs: ["ca://NUM"], yAxes: [{ ...structuredClone(definitions.defaultDataViewerYAxis), bufferSize: 5 }] },
        PvMonitor: { pvs: ["ca://NUM"], text: { maxLineNum: 10 } },
        Label: { pvs: [] }, Terminal: { pvs: [] },
    };
    return types.map((type, i) => widget(type, type + "_1", {
        place: [10 + (i % 8) * 130, 10 + Math.floor(i / 8) * 110, 120, 100], pvs: [names[i % names.length]], ...fields[type],
        rules: [{ id: "1", boolExpression: "[ca://NUM] > 50", propertyName: "Background Color", propertyValue: "rgba(255,0,0,1)" }],
    }));
}

/**
 * Repeat something, and compare what the page holds then with what it held before.
 *
 * @param warmUp number of repetitions until everything that exists once is there
 * @param limit bytes of the heap for each repetition
 * @returns {Promise<number>} the number of the last step
 */
async function check(name, display, step, { warmUp, times, limit }) {
    let count = 0;
    const repeat = async times => {
        for (let i = 0; i < times; i++) await step(count++);
    };
    await repeat(warmUp);
    // the smallest of some values, an animation or a timer can still hold something
    const measure = async () => {
        const all = [await display.memory(), await display.memory()];
        return Object.fromEntries(Object.keys(all[0]).map(key => [key, Math.min(...all.map(memory => memory[key]))]));
    };
    let before, after, growth;
    // The heap also changes by itself while many tests run at the same time. What is really kept grows each time.
    for (let round = 0; round < 3 && !(growth < limit); round++) {
        before = await measure();
        await repeat(times);
        after = await measure();
        for (let i = 0; i < 20 && (after.nodes > before.nodes || after.listeners > before.listeners); i++) after = await measure();
        growth = (after.heap - before.heap) / times;
    }
    console.log(`${name}: ${(growth / kB).toFixed(2)} kB for each time, nodes ${before.nodes} to ${after.nodes}, listeners ${before.listeners} to ${after.listeners}`);
    assert.ok(after.nodes <= before.nodes, `${name}: ${after.nodes - before.nodes} nodes are left after ${times} times`);
    assert.ok(after.listeners <= before.listeners, `${name}: ${after.listeners - before.listeners} event listeners are left after ${times} times`);
    assert.ok(growth < limit, `${name}: the heap grows by ${Math.round(growth)} bytes each time`);
    return count - 1;
}

const checkValues = async display => {
    await display.load([...everyWidget(), widget("TextUpdate", "TextUpdate_last", { place: [900, 700, 150, 20], pvs: ["ca://TEXT"] })], { canvas: { width: 1100, height: 800 } });
    const lastStep = await check("new values", display, step => change(display, step), { warmUp: 60, times: 100, limit: 0.4 * kB });
    // the display has not stopped somewhere on the way
    await display.until("the last value", async () => (await display.text()).includes(textOf(lastStep)));
};

const checkDisplays = async display => {
    // all of it, with an undo step, which also creates the whole display again
    await check("displays and modes", display, async step => {
        await display.load(everyWidget(), { canvas: { width: 1100, height: 800 } });
        await change(display, step);
        await display.edit();
        await display.command("select-all-widgets");
        await display.key("ArrowRight");
        await display.command("undo");
        await display.operate();
    }, { warmUp: 8, times: 10, limit: 12 * kB });
};

const checkTextEditor = async display => {
    await check("text editors", display, () => display.load([widget("TextEditor", "TextEditor_1", { place: [0, 0, 400, 300] })]), { warmUp: 25, times: 60, limit: 0.7 * kB });
};

const checkSequence = async display => {
    const seqContent = `ss one { state a { when (value_of("ca://NUM") > 50) { } state b } state b { when (value_of("ca://NUM") < 50) { } state a when (delay(1)) { } state b } }`;
    await display.load([widget("SeqGraph", "SeqGraph_1", { place: [0, 0, 600, 400], pvs: [], text: { seqContent } })]);
    const button = await display.until("the button", async () => (await display.find("div")).findLast(({ text }) => text === "Re-build Program"));
    await check("sequence programs", display, async step => {
        await display.click(button.x + 5, button.y + 5);
        await change(display, step);
    }, { warmUp: 15, times: 30, limit: 5 * kB });
};

/** A camera sends pictures without an end. The browser allows 6 connections to one server. */
const checkCameras = async display => {
    const jpeg = nativeImage.createFromBitmap(Buffer.alloc(40 * 30 * 4, Buffer.from([0, 0, 255, 255])), { width: 40, height: 30 }).toJPEG(90);
    let connections = 0;
    const server = createServer((_, response) => {
        connections++;
        response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=frame" });
        const send = () => response.write(Buffer.concat([Buffer.from(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`), jpeg, Buffer.from("\r\n")]));
        send();
        const timer = setInterval(send, 20);
        response.on("close", () => {
            connections--;
            clearInterval(timer);
        });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
        for (let i = 1; i <= 8; i++) {
            const fileName = `http://127.0.0.1:${server.address().port}/camera${i}.mjpeg`;
            await display.load([widget("Media", "Media_1", { place: [0, 0, 200, 150], text: { fileName } })]);
            await display.until(`the picture of camera ${i}`, async () => {
                const [red, green] = (await display.picture()).color(100, 75);
                return red > 200 && green < 80;
            });
        }
        await display.load([]);
        await display.until("the end of all connections", () => connections === 0);
    } finally {
        server.closeAllConnections();
        server.close();
    }
};

/** The page loses its connection to the main process. It looks for that every 10 s, here every 20 ms. */
const checkConnections = async display => {
    // Windows also reports an error
    display.expected.push(/IPC websocket connection closed/, /IPC websocket client error/);
    const connected = () => display.requests.some(({ event }) => event === "websocket-ipc-connected-on-display-window");
    await display.devtools("Page.enable");
    await display.devtools("Page.addScriptToEvaluateOnNewDocument", {
        source: "{ const start = window.setInterval; window.setInterval = (callback, time) => start(callback, time === 10000 ? 20 : time); }",
    });
    display.requests.length = 0;
    display.page.reload();
    await display.until("the page", connected);
    await display.load([widget("TextUpdate", "TextUpdate_1", { place: [0, 0, 100, 20], pvs: ["ca://NUM"] }), widget("TextUpdate", "TextUpdate_2", { place: [0, 30, 100, 20], pvs: ["ca://NOT-THERE"] })]);
    await check("lost connections", display, async step => {
        display.requests.length = 0;
        for (const client of display.ipc.getWsServer().clients) client.terminate();
        await display.until("the new connection", connected);
        await change(display, step);
    }, { warmUp: 15, times: 30, limit: 3 * kB });
};

runWithElectron("Memory", async () => {
    const display = await HiddenDisplay.open(pvs);
    // it gets a single number, as every widget
    display.expected.push(/Image data should have at least two dimensions/);
    // the browser keeps the last 1000 lines of the console, they do not count
    await display.run(() => {
        for (let i = 0; i < 1000; i++) console.log("a line of the log ".repeat(6) + i);
    });
    try {
        await checkValues(display);
        await checkDisplays(display);
        await checkTextEditor(display);
        await checkSequence(display);
        await checkCameras(display);
        await checkConnections(display);
    } finally {
        display.close();
    }
});
