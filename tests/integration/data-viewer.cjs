// The picture of a Data Viewer is read with the numbers of its axes, and the plot is zoomed and moved with the mouse.
const assert = require("node:assert/strict");
const { HiddenDisplay, definitions, delay, runWithElectron, widget } = require("../support/hidden-display.cjs");
const { assertNear, clickText, isColor, readAxes, readTexts } = require("../support/plot-reading.cjs");

const minute = 60 * 1000;
const red = [200, 30, 60];
const canvas = { width: 1100, height: 800 };
const trace = fields => ({ ...structuredClone(definitions.defaultDataViewerYAxis), lineColor: `rgba(${red},1)`, lineWidth: 4, ...fields });
const viewer = (pvs, traces, { place = [20, 20, 830, 470], ...fields } = {}) =>
    widget("DataViewer", "DataViewer_1", { place, pvs, yAxes: traces.map(trace), text: { updatePeriod: 0.1 }, ...fields });

const plotBox = async display => (await display.find("[id^=DataViewerPlot]"))[0];
/** Time and value under the mouse, as the toolbar shows them */
async function readCursor(display) {
    const text = (await readTexts(display)).find(({ text }) => /^\(\d{4}-.*, .*\)$/.test(text))?.text;
    return text === undefined ? undefined : [new Date(text.slice(1, 24).replace(" ", "T")).getTime(), Number(text.slice(25, -1))];
}
const isPaused = async display => (await display.run(() => [...document.querySelectorAll("img")].some(image => image.src.endsWith("/play.svg"))));

/** The height of the red line at a time, undefined if there is no line. */
const readHeight = (picture, axes, box, minutes) => {
    const line = picture.find({ x: axes.x.positionOf(minutes), y: box.y, width: 1, height: box.height }, isColor(red));
    return line.length === 0 ? undefined : line.reduce((sum, [, y]) => sum + y, 0) / line.length;
};

/** The staircase of the samples is where the axes say. */
async function testSteps(display) {
    const steps = [[-7, 8], [-5, NaN], [-3, 5], [-1, 3]];
    for (const [name, fields, log] of [
        ["linear", { valMin: 0, valMax: 10 }], ["reversed", { valMin: 10, valMax: 0 }], ["Log10", { valMin: 0.1, valMax: 1000, displayScale: "Log10" }, true],
    ]) {
        const start = Date.now();
        display.ioc.set("ca://A", { value: 2, time: start - 9 * minute });
        await display.load([viewer(["A"], [fields])], { canvas });
        for (const [minutes, value] of steps) display.ioc.set("ca://A", { value, time: start + minutes * minute });
        await display.settle();
        // the newest sample is beside the plot when all of them are drawn
        await display.until("the next redraw", async () => {
            const texts = (await readTexts(display)).map(({ text }) => text);
            return texts[texts.findIndex(text => /^\d{4}-.*\.\d{3}$/.test(text)) + 1] === "3";
        });
        await display.settle(1);
        const box = await plotBox(display), axes = await readAxes(display, box, { log });
        const picture = await display.picture();
        assert.equal((await readTexts(display)).some(({ text }) => text.replace("\u00a0", " ") === "Time from now (minute)"), true);
        for (const [minutes, value] of [[-9.5, undefined], [-8, 2], [-6, 8], [-4, undefined], [-2, 5], [-0.5, 3]]) {
            const at = readHeight(picture, axes, box, minutes);
            if (value === undefined) assert.equal(at, undefined, `${name}, no line at ${minutes}`);
            else assertNear(at, axes.y.positionOf(value), 2, `${name}, value at ${minutes}`);
        }
        // a step is at the time of its sample
        const middle = (axes.y.positionOf(2) + axes.y.positionOf(8)) / 2;
        const [first, ...others] = picture.find({ x: box.x, y: middle, width: box.width / 2, height: 1 }, isColor(red)).map(([x]) => x);
        assertNear((first + others.at(-1)) / 2, axes.x.positionOf(-7), 2.5, `${name}, time of a step`);
    }
}

/** The archive had no value from 6 to 3 minutes ago. */
async function testArchive(display) {
    await display.load([viewer(["NOWHERE"], [{ valMin: 0, valMax: 10 }])], { canvas });
    const endTime = Date.now(), times = [-8, -6, -3].map(minutes => endTime + minutes * minute);
    display.agent.sendFromMainProcess("new-archive-data", {
        displayWindowId: display.agent.getId(), widgetKey: "DataViewer_1", channelName: "NOWHERE", startTime: endTime - 10 * minute, endTime, archiveData: [times, [8, NaN, 5]],
    });
    const box = await plotBox(display), axes = await readAxes(display, box);
    const picture = await display.until("the archived data", async () => {
        const picture = await display.picture();
        return readHeight(picture, axes, box, -7) !== undefined && picture;
    });
    assertNear(readHeight(picture, axes, box, -7), axes.y.positionOf(8), 2, "the value before the gap");
    assert.equal(readHeight(picture, axes, box, -4.5), undefined, "no line in the gap");
    assertNear(readHeight(picture, axes, box, -2), axes.y.positionOf(5), 2, "the value after the gap");

    // The hint for this button is longer than the space left in a default-sized plot.
    const { width, height } = definitions.defaultDataViewerTdl.style;
    await display.load([viewer(["NOWHERE"], [{}], { place: [20, 20, width, height] })], { canvas });
    const cloud = async () => (await display.find('[id=DataViewer] img[src$="/download-from-cloud-symbol.svg"]'))[0];
    const button = await cloud(), center = [button.x + button.width / 2, button.y + button.height / 2];
    await display.move(...center);
    for (let frame = 0; frame < 5; frame++) {
        await display.settle(1);
        assert.equal((await cloud()).x, button.x, "the button stays under the pointer");
    }
    await display.press(...center);
    await display.release(...center);
    await display.settle();
    assert.deepEqual(display.requests.filter(({ event }) => event === "request-archive-data").map(({ data }) => data.channelName), ["NOWHERE"]);
    assert.deepEqual(display.problems, []);
}

async function testDrawing(display) {
    display.ioc.set("ca://A", { value: 5, time: Date.now() - 20 * minute });
    for (const [alpha, color] of [[1, red], [0.5, red.map(value => (value + 255) / 2)]]) {
        await display.load([viewer(["A", "NOWHERE"], [{ lineWidth: 10, valMin: 4, valMax: 6, lineColor: `rgba(${red},${alpha})` }, { label: "no PV" }])], { canvas });
        await display.until("the line", async () => {
            const { x, y, width, height } = await plotBox(display);
            // the grid is behind the line, there is one at this value
            const line = { x: x + 2, y: y + height / 2 - 3, width: width - 4, height: 6 };
            const picture = await display.picture();
            const share = picture.find(line, isColor(color)).length / picture.find(line, () => true).length;
            return alpha === 1 ? share === 1 : share > 0.85;
        });
    }
    // no sample, no value
    const texts = (await readTexts(display)).map(({ text }) => text);
    assert.deepEqual(texts.slice(texts.indexOf("no PV")), ["no PV", "0000-00-00 00:00:00.000", "+"]);

    await display.load([viewer(["A"], [{}], { place: [10, 10, 100, 80] })], { canvas });
    assert.deepEqual(display.problems, []);
}

async function testMouse(display) {
    await display.load([viewer(["A"], [{ valMin: 0, valMax: 10 }])], { canvas });
    const box = await plotBox(display), at = (x, y) => [box.x + x * box.width, box.y + y * box.height];
    const cursor = async (x, y) => {
        await display.move(...at(x, y));
        await display.settle(1);
        return readCursor(display);
    };
    // the time axis moves on while the test looks at it
    const slack = 2000;
    const [time, value] = await cursor(0.25, 0.3);
    assertNear(time, Date.now() - 7.5 * minute, slack, "the time under the mouse");
    assertNear(value, 7, 0.05, "the value under the mouse");

    await display.wheel(...at(0.25, 0.3), -100, { modifiers: ["ctrl"] });
    await display.settle(1);
    assertNear((await readCursor(display))[1], 7, 0.05, "the value stays when it is zoomed");
    await display.wheel(...at(0.25, 0.3), 100, { modifiers: ["ctrl"] });
    await display.wheel(...at(0.25, 0.3), -100);
    assertNear((await cursor(0.25, 0.3))[0], Date.now() - 6 * minute, slack, "one step is 1.25 times");
    assert.equal(await isPaused(display), false);

    // a drag stops the plot and takes the time along, also outside of the plot
    const [draggedTime] = await cursor(0.75, 0.5);
    await display.drag([at(0.75, 0.5), at(0.5, 0.5)]);
    assert.equal(await isPaused(display), true);
    assertNear((await cursor(0.5, 0.5))[0], draggedTime, slack, "the time follows the mouse");
    const [stoppedTime] = await cursor(0.75, 0.5);
    await display.drag([at(0.75, 0.5), at(-0.05, 0.5)], { beforeRelease: () => display.settle(1) });
    assertNear((await cursor(0.75, 0.5))[0] - stoppedTime, 0.8 * 8 * minute, slack, "the drag goes on outside");
    // new samples and redraws do not disturb a drag
    const [before] = await cursor(0.5, 0.5);
    await display.press(...at(0.5, 0.5));
    for (let i = 1; i <= 10; i++) {
        display.ioc.set("ca://A", { value: 5 + i % 2, time: Date.now() });
        await display.move(...at(0.5 + i / 100, 0.5), { button: "left", buttons: 1 });
        await display.settle(1);
    }
    await display.release(...at(0.6, 0.5));
    assertNear((await cursor(0.6, 0.5))[0], before, 10, "the time follows the mouse while samples arrive");
    // the right button moves the values
    await display.drag([at(0.5, 0.5), at(0.5, 0.7)], { button: "right" });
    assertNear((await cursor(0.5, 0.7))[1], 5, 0.05, "the value follows the mouse");

    // the window did not notice that the button was released
    await display.press(...at(0.5, 0.5));
    await display.move(...at(0.6, 0.5), { button: "left", buttons: 1 });
    const [left] = await cursor(0.2, 0.5);
    assertNear((await cursor(0.8, 0.5))[0] - left, 0.6 * 8 * minute, 100, "the plot does not follow a mouse without a button");
    await display.release(...at(0.8, 0.5));

    // the wheel between the time axis and the toolbar does not zoom
    const [end] = await cursor(0.99, 0.5), [begin] = await cursor(0.01, 0.5);
    await display.wheel(box.x + 100, box.y + box.height + 66, -100);
    await display.settle(1);
    assertNear((await cursor(0.99, 0.5))[0] - (await cursor(0.01, 0.5))[0], end - begin, 10, "the time range");
    await display.move(box.x + 100, box.y + box.height + 40);
    await display.settle(1);
    assert.equal(await readCursor(display), undefined);

    // the space key goes on with the present time
    await display.page.focus();
    await display.key(" ");
    assert.equal(await isPaused(display), false);
    assert.deepEqual(display.ioc.writes, []);
    assert.deepEqual(display.problems, []);
}

/** The value under the mouse stays there when the plot is moved or zoomed, also on a reversed or a logarithmic axis. */
async function testAxisKinds(display) {
    for (const [name, fields] of [["reversed", { valMin: 10, valMax: 0 }], ["Log10", { valMin: 0.1, valMax: 1000, displayScale: "Log10" }]]) {
        await display.load([viewer(["A"], [fields])], { canvas });
        const box = await plotBox(display), x = box.x + box.width / 2;
        const valueAt = async y => {
            await display.move(x, box.y + y * box.height);
            await display.settle(1);
            return (await readCursor(display))[1];
        };
        const value = await valueAt(0.3), isNear = (other, what) => assertNear(other / value, 1, 0.01, `${name}, ${what}`);
        await display.drag([[x, box.y + 0.3 * box.height], [x, box.y + 0.6 * box.height]], { button: "right" });
        isNear(await valueAt(0.6), "moved");
        await display.wheel(x, box.y + 0.6 * box.height, -100, { modifiers: ["ctrl"] });
        await display.settle(1);
        isNear((await readCursor(display))[1], "zoomed");
    }
    assert.deepEqual(display.problems, []);
}

/** The wheel on the plot zooms it, and beside the plot it scrolls a display that is larger than its window. */
async function testScrolling(display) {
    await display.load([viewer(["A"], [{}]), widget("Rectangle", "Rectangle_1", { place: [20, 2000, 100, 100] })], { canvas: { width: 1100, height: 3000 } });
    display.window.setContentSize(1000, 700);
    await display.until("the smaller window", () => display.run("innerHeight === 700"));
    await display.settle();
    // the scrolling takes a few frames
    await display.wheel(950, 200, 60);
    await display.until("the scrolled page", async () => { await display.picture(); return await display.run("scrollY") === 60; });
    // the browser sends the next steps of the wheel to the same element, until there is none for half a second
    await delay(600);
    const box = await plotBox(display), range = async () => { const { numbers } = (await readAxes(display, box)).x; return numbers.at(-1) - numbers[0]; };
    assert.equal(await range(), 10);
    await display.wheel(box.x + 100, box.y + 100, 60);
    await display.until("the zoomed plot", async () => { await display.settle(1); return await range() === 12; });
    for (let i = 0; i < 10; i++) {
        await display.picture();
        await display.settle(1);
    }
    assert.equal(await display.run("scrollY"), 60);
    assert.deepEqual(display.problems, []);
}

async function testSettings(display) {
    display.ioc.set("ca://A", { value: 5, time: Date.now() - minute });
    display.ioc.set("ca://B", { value: 80, time: Date.now() - minute });
    await display.load([viewer(["A", "B"], [{ label: "A" }, { label: "B", valMax: 100 }])], { canvas });
    const box = await plotBox(display), highest = async () => Math.max(...(await readAxes(display, box)).y.numbers);
    assert.equal(await highest(), 10);
    await clickText(display, "B");
    assert.equal(await highest(), 100);
    // the first one is the label of the axis
    const { x, y } = (await readTexts(display)).findLast(({ text }) => text === "B");
    await display.doubleClick(x, y);
    const names = (await display.find("input")).map(({ value }) => value);
    assert.ok(names.includes("B") && names.includes("100"), `${names}`);
    await clickText(display, "OK");
    assert.equal(await highest(), 100);

    // while the display is edited the buttons do nothing
    await display.edit();
    const buttons = await display.find("[id=DataViewer] img");
    for (const { x, y } of buttons) await display.click(x + 5, y + 5);
    assert.equal((await readTexts(display)).some(({ text }) => text === "OK"), false);
    assert.deepEqual((await display.tdl()).DataViewer_1.yAxes.map(({ valMin, valMax }) => [valMin, valMax]), [[0, 10], [0, 100]]);
    assert.deepEqual(display.problems, []);
}

/** A title with a macro is edited as it is in the file. */
async function testTitle(display) {
    await display.load([viewer(["A"], [{}], { text: { updatePeriod: 0.1, title: "$(SYS) current" } })], { canvas, macros: [["SYS", "Ring"]] });
    const field = async () => (await display.find("[id=DataViewer] input"))[0];
    const { x, y, width, height, value } = await field();
    assert.equal(value, "Ring current");
    await display.click(x + width / 2, y + height / 2);
    await display.until("the macro", async () => (await field()).value === "$(SYS) current");
    await display.key("End");
    await display.type(" 1");
    await display.type("2");
    // a redraw of the plot does not disturb it
    await delay(300);
    assert.equal((await field()).value, "$(SYS) current 12");
    await display.run("document.activeElement.blur()");
    await display.until("the value of the macro", async () => (await field()).value === "Ring current 12");
    assert.equal((await display.tdl()).DataViewer_1.text.title, "$(SYS) current 12");
    assert.deepEqual(display.problems, []);
}

/** The Profiles Viewer moves its plot into another part of the page. */
async function testToolWindow(display) {
    const utilityOptions = {
        profiles: {}, "selected-profile-name": "", profilesFileName: "", "log-file-name": "", "log-file-name-in-profiles": "",
        "epics-ca-env": { "TDM uses": {}, "User defined": {}, "Operating system defined": {}, "EPICS default": {} },
    };
    display.requests.length = 0;
    display.agent.sendFromMainProcess("new-tdl", {
        newTdl: { Canvas: { ...structuredClone(definitions.defaultCanvasTdl), isUtilityWindow: true } }, tdlFileName: "", initialModeStr: "operating",
        editable: false, externalMacros: [], utilityType: "ProfilesViewer", utilityOptions,
    });
    await display.until("the tool", () => display.requests.some(({ event }) => event === "new-tdl-rendered"));
    await display.settle();
    await clickText(display, "EPICS Network Statistics");
    const box = await display.until("the plot in its place", async () => {
        const box = await plotBox(display);
        return box?.y > 200 && box.height > 100 && box;
    });
    const x = box.x + box.width / 2, y = box.y + 50;
    await display.move(x, y);
    await display.settle(1);
    const [time, value] = await readCursor(display);
    // one pixel of this small plot is 3.4 s wide, and it is drawn again each second
    assertNear(time, Date.now() - 5 * minute, 4000, "the time under the mouse");
    assertNear(value, (await readAxes(display, box)).y.valueAt(y), 0.1, "the value under the mouse");
    assert.deepEqual(display.problems, []);
}

runWithElectron("Data Viewer", async () => {
    const time = Date.now() - 20 * minute;
    const display = await HiddenDisplay.open({ "ca://A": { value: 5, time }, "ca://B": { value: 80, time } });
    await testSteps(display);
    await testArchive(display);
    await testDrawing(display);
    await testMouse(display);
    await testAxisKinds(display);
    await testSettings(display);
    await testTitle(display);
    await testToolWindow(display);
    await testScrolling(display);
    display.close();
});
