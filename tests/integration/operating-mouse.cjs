// Run with Electron: the real mouse on the controls of a running display. What a click writes, which one of several
// widgets on top of each other gets it, and what the pointer promises.
const assert = require("node:assert/strict");
const { HiddenDisplay, widget, runWithElectron, definitions } = require("../support/hidden-display.cjs");

const place = [100, 100, 120, 50];
const readOnly = 1;
const states = value => ({ type: "ENUM", labels: ["Off", "On"], value });
const rule = (propertyName, propertyValue, boolExpression = "[RULE] == 1") => ({ id: propertyName + propertyValue, boolExpression, propertyName, propertyValue });
const button = (widgetKey, pv, fields) => widget("BooleanButton", widgetKey, { place, pvs: [pv], ...fields });
const setPv = { type: "WritePV", label: "Set", channelName: "TOP", channelValue: "1" };

/** Every control with the point that reacts to a click, relative to its corner */
const controls = {
    ActionButton: [{ pvs: [], actions: [setPv] }, 60, 25],
    BooleanButton: [{}, 60, 25],
    ChoiceButton: [{}, 90, 25],
    CheckBox: [{}, 10, 10],
    RadioButton: [{}, 12, 27],
    SlideButton: [{}, 20, 25],
};

runWithElectron("operating-mouse", async () => {
    const d = await HiddenDisplay.open({
        "ca://TOP": states(0), "ca://BELOW": states(0), "ca://RULE": { type: "LONG", value: 1 }, "ca://READONLY": { ...states(0), access: readOnly },
        "ca://X": { value: 1 }, "ca://Y": { value: 2 },
    });
    /** What was written since the last call, without the protocol */
    const writes = () => d.ioc.writes.splice(0).map(([pv, value]) => `${pv.slice("ca://".length)}=${value}`).join(" ");
    const reset = async () => {
        d.ioc.set("ca://TOP", { value: 0 });
        d.ioc.set("ca://BELOW", { value: 0 });
        await d.settle();
        writes();
    };
    /** The place of the innermost element with this text */
    const findText = async text => {
        const { x, y, width, height } = await d.run(text => {
            const element = [...document.querySelectorAll("div")].findLast(({ innerText }) => innerText?.trim() === text);
            return element.getBoundingClientRect().toJSON();
        }, text);
        return [x + width / 2, y + height / 2];
    };

    // ---- one click writes once, and only with the left button ----
    for (const [type, [fields, dx, dy]] of Object.entries(controls)) {
        const [x, y] = [place[0] + dx, place[1] + dy];
        const load = (pv, more) => d.load([widget(type, type + "_1", { place, pvs: [pv], ...fields, ...more })]);
        await load("TOP");
        await reset();
        await d.click(x, y);
        await d.until("the write of " + type, () => d.ioc.writes.length > 0);
        assert.equal(writes(), "TOP=1", type);
        await reset();
        for (const other of ["middle", "right"]) await d.click(x, y, { button: other });
        await d.settle();
        assert.equal(writes(), "", `${type}, other mouse buttons`);
        if (type === "ActionButton") continue;
        await load("READONLY");
        await d.click(x, y);
        await d.settle();
        assert.equal(writes(), "", `${type} without write permission`);
        // the pointer tells it
        assert.equal(await d.cursor(x, y), "not-allowed", type);
    }

    // A display that is loaded again under a stationary pointer: the new widget knows that the mouse is over it, and when it
    // leaves. In the normal movement the browser itself sends all events.
    await d.run(() => {
        window.added = 0;
        window.addEventListener("mouseout", ({ isTrusted }) => { added += isTrusted ? 0 : 1; });
    });
    const numAdded = () => d.run(() => window.added);
    const isHighlighted = () => d.run(() => [...document.querySelectorAll("div")].some(({ style }) => style.outlineStyle === "solid" && style.outlineColor === "rgb(105, 105, 105)"));
    for (const [type, [fields, dx, dy]] of Object.entries({ ...controls, ComboBox: [{}, 55, 25] })) {
        const [x, y] = [place[0] + dx, place[1] + dy];
        const load = pv => d.load([widget(type, type + "_1", { place, pvs: [pv], ...fields })]);
        await d.move(20, 20);
        await load("TOP");
        assert.equal(await isHighlighted(), false, type);
        const before = await numAdded();
        await d.move(x, y);
        assert.equal(await isHighlighted(), true, type);
        await d.move(20, 20);
        assert.deepEqual([await isHighlighted(), await numAdded()], [false, before], type);
        await d.move(x, y);
        await load("TOP");
        await d.move(x, y);
        assert.equal(await isHighlighted(), true, `${type} after a reload`);
        await d.move(20, 20);
        assert.equal(await isHighlighted(), false, `${type}, the mouse leaves after a reload`);
        if (type === "ActionButton") continue;
        await d.move(x, y);
        await load("READONLY");
        await d.move(x, y);
        assert.equal(await d.cursor(x, y), "not-allowed", `${type} without write permission after a reload`);
    }

    // The same for an element that is moved or removed under a stationary pointer, as in a table that is sorted again.
    await d.run(() => {
        const list = document.body.appendChild(document.createElement("div"));
        list.id = "list";
        list.style = "position: fixed; left: 350px; top: 100px; z-index: 2147483647";
        list.innerHTML = ["a", "b", "c"].map(id => `<div id="${id}" style="width: 100px; height: 40px"></div>`).join("");
        window.listEvents = [];
        for (const type of ["mouseout", "mouseover"]) {
            list.addEventListener(type, ({ target, relatedTarget }) => listEvents.push(`${type} ${target.id} ${relatedTarget?.closest("#list") ? relatedTarget.id : "-"}`));
        }
    });
    await d.move(400, 120);
    await d.run(() => { listEvents.length = 0; list.append(a); });
    await d.move(400, 120);
    assert.deepEqual(await d.run(() => listEvents.splice(0)), ["mouseout a b", "mouseover b list"], "a is moved to the end");
    await d.run(() => b.remove());
    await d.move(400, 120);
    assert.deepEqual(await d.run(() => listEvents.splice(0)), ["mouseout list c", "mouseover c list"], "b is removed");
    await d.run(() => list.remove());

    // A disconnected single-write target stays outlined and cannot be clicked, even under a stationary pointer.
    await d.load([widget("ActionButton", "ActionButton_1", {
        place, pvs: ["BELOW"], actions: [setPv], text: { alarmBorder: false },
    })]);
    await reset();
    await d.move(160, 125);
    assert.equal(await d.cursor(160, 125), "pointer");
    d.ioc.disconnect("ca://TOP");
    await d.settle();
    assert.equal(await d.cursor(160, 125), "not-allowed");
    const appearance = () => d.run(() => {
        const face = document.querySelector("[aria-disabled]");
        const border = getComputedStyle(face.parentElement);
        return [face.getAttribute("aria-disabled"), getComputedStyle(face).opacity, border.outlineStyle, border.outlineColor];
    });
    assert.deepEqual(await appearance(), ["true", "0.4", "dotted", "rgb(200, 0, 200)"]);
    await d.click(160, 125);
    await d.settle();
    d.ioc.reconnect("ca://TOP");
    await d.settle();
    assert.equal(writes(), "", "no queued write");
    assert.equal(await d.cursor(160, 125), "pointer");
    assert.deepEqual((await appearance()).slice(0, 3), ["false", "1", "none"]);
    await d.click(160, 125);
    await d.until("write after reconnect", () => d.ioc.writes.length > 0);
    assert.equal(writes(), "TOP=1");

    // ---- an alarm stays visible below the mouse ----
    const isAlarmColor = (red, green, blue) => red > 200 && green < 100 && (blue < 100 || blue > 200);
    for (const type of ["ChoiceButton", "BooleanButton", "ComboBox"]) {
        for (const appearance of ["traditional", "contemporary"]) {
            await d.move(500, 500);
            await d.load([widget(type, type + "_1", { place, pvs: ["TOP"], text: { appearance } })]);
            // it also begins, changes and ends while the mouse is there
            const count = async severity => {
                d.ioc.set("ca://TOP", { severity });
                await d.settle();
                return (await d.picture()).find({ x: place[0] - 5, y: place[1] - 5, width: place[2] + 10, height: place[3] + 10 }, isAlarmColor).length;
            };
            const severities = [0, 1, 2, 3, 0];
            const away = [], below = [];
            for (const severity of severities) away.push(await count(severity));
            await d.move(place[0] + 30, place[1] + 25);
            for (const severity of severities) below.push(await count(severity));
            assert.ok(away.slice(1, 4).every(number => number > 200), `${type}, ${appearance}: ${away}`);
            below.forEach((number, index) => assert.ok(Math.abs(number - away[index]) <= 0.1 * away[index], `${type}, ${appearance}: ${away}, below the mouse ${below}`));
        }
    }

    // ---- a rule disables and enables the control under the mouse ----
    for (const [type, [fields, dx, dy]] of Object.entries(controls)) {
        const [x, y] = [place[0] + dx, place[1] + dy];
        await d.move(500, 500);
        await d.load([widget(type, type + "_1", { place, pvs: ["TOP"], ...fields, rules: [rule("Disabled", "true")] })]);
        await d.move(x, y);
        for (const isDisabled of [true, false, true]) {
            d.ioc.set("ca://RULE", { value: Number(isDisabled) });
            await reset();
            assert.equal(await d.cursor(x, y), isDisabled ? "not-allowed" : "pointer", type);
            await d.click(x, y);
            await d.settle();
            assert.equal(writes(), isDisabled ? "" : "TOP=1", `${type}, disabled: ${isDisabled}`);
        }
    }

    // ---- an invisible control does not exist, the one behind it gets the click ----
    const isHidden = { rules: [rule("Invisible in Operation", "true")] }, isShown = { text: { invisibleInOperation: true }, rules: [rule("Invisible in Operation", "false")] };
    for (const [type, [fields, dx, dy]] of Object.entries(controls)) {
        for (const [more, expected] of [[isHidden, "BELOW=1"], [isShown, "TOP=1"]]) {
            await d.load([button("BooleanButton_9", "BELOW"), widget(type, type + "_1", { place, pvs: ["TOP"], ...fields, ...more })]);
            await reset();
            await d.click(place[0] + dx, place[1] + dy);
            await d.until("the write of " + type, () => d.ioc.writes.length > 0);
            assert.equal(writes(), expected, type);
        }
    }
    // also not for the keyboard
    await d.load([widget("CheckBox", "CheckBox_1", { place, pvs: ["TOP"], ...isHidden }), widget("ComboBox", "ComboBox_1", { place, pvs: ["TOP"], ...isHidden })]);
    const focused = await d.run(() => [...document.querySelectorAll("input, select")].filter(element => { element.focus(); return document.activeElement === element; }).length);
    assert.equal(focused, 0, "an invisible control gets the focus");
    // a button that is always invisible is a hidden place to click on, EDM displays have them on pictures
    await d.load([button("BooleanButton_9", "BELOW"), widget("ActionButton", "ActionButton_1", { place, actions: [setPv], text: { invisibleInOperation: true } })]);
    await reset();
    await d.click(160, 125);
    await d.until("the write of the hidden place", () => d.ioc.writes.length > 0);
    assert.equal(writes(), "TOP=1");

    // ---- the middle and right buttons find the widget that is seen ----
    const text = (widgetKey, pv, fields) => widget("TextUpdate", widgetKey, { place, pvs: [pv], ...fields });
    const find = async (x, y) => {
        await d.move(x, y);
        await d.press(x, y, { button: "middle" });
        await d.settle(1);
        const name = (await d.find("#channel-name-peek-div"))[0]?.text;
        await d.release(x, y, { button: "middle" });
        d.requests.length = 0;
        await d.click(x, y, { button: "right" });
        const { data } = await d.until("the menu", () => d.requests.find(({ event }) => event === "show-context-menu"));
        return [name, ...data.widgetKeys];
    };
    await d.load([text("TextUpdate_1", "X"), text("TextUpdate_2", "Y", isHidden)]);
    assert.deepEqual(await find(150, 120), ["X", "TextUpdate_1"], "below an invisible widget");
    await d.load([text("TextUpdate_1", "X", { rules: [rule("X", "400")] })]);
    assert.deepEqual(await find(450, 120), ["X", "TextUpdate_1"], "moved by a rule");
    assert.deepEqual(await find(150, 120), [undefined, "Canvas"], "the place that a rule moved it away from");
    await d.load([text("TextUpdate_1", "X", { place: [100, 200, 200, 20], style: { transform: "rotate(90deg)" } })]);
    assert.deepEqual(await find(200, 130), ["X", "TextUpdate_1"], "turned by 90 degrees");
    assert.deepEqual(await find(120, 210), [undefined, "Canvas"], "beside a turned widget");

    // the whole name can be read at the border of the window, and it is copied as it is shown
    const peek = async (x, y) => {
        await d.move(x, y);
        await d.press(x, y, { button: "middle" });
        await d.settle();
        const [name] = await d.find("#channel-name-peek-div");
        const [pageWidth, windowWidth] = await d.run(() => [document.documentElement.scrollWidth, innerWidth]);
        const copied = await d.run(() => navigator.clipboard.readText());
        await d.release(x, y, { button: "middle" });
        return { ...name, pageWidth, windowWidth, copied };
    };
    const longName = "LINAC-RF:Cavity-01:Amplitude-Readback";
    await d.load([text("TextUpdate_1", longName, { place: [440, 200, 60, 20] })]);
    const shown = await peek(495, 210);
    assert.ok(shown.x + shown.width <= shown.windowWidth && shown.height < 30, "the name is cut off");
    assert.equal(shown.pageWidth, shown.windowWidth, "the page gets a scroll bar");
    assert.equal(shown.copied, longName);

    // the buttons of the plots have no other meaning for these mouse buttons
    const findIcon = async name => {
        const { x, y, width, height } = await d.run(name => document.querySelector(`img[src$="${name}"]`).getBoundingClientRect().toJSON(), name);
        return [x + width / 2, y + height / 2];
    };
    await d.load([widget("XYPlot", "XYPlot_1", { place: [20, 20, 400, 300], pvs: ["X", "Y", "", ""] })]);
    assert.equal((await peek(200, 150)).copied, "X\nY");
    await d.click(...await findIcon("copy-symbol.svg"), { button: "right" });
    assert.equal(await d.run(() => navigator.clipboard.readText()), "X\nY", "the menu also copies the data");
    await d.load([widget("Image", "Image_1", { place: [20, 20, 400, 300] })]);
    for (const other of ["middle", "right"]) await d.click(...await findIcon("pause.svg"), { button: other });
    await d.click(...await findIcon("pause.svg"));
    await findIcon("play.svg");

    // ---- tabs ----
    const items = [["One", "TextUpdate_1"], ["Two", "TextUpdate_2"]].map(([name, widgetKey]) => ({ name, backgroundColor: "rgba(255,255,255,1)", widgetKeys: [widgetKey] }));
    await d.load([widget("Group", "Group_1", { place: [50, 50, 300, 200], items }), text("TextUpdate_1", "X"), text("TextUpdate_2", "Y")]);
    assert.deepEqual(await find(150, 120), ["X", "TextUpdate_1"], "the first tab");
    const secondTab = await findText("Two");
    for (const other of ["middle", "right"]) await d.click(...secondTab, { button: other });
    assert.deepEqual(await find(150, 120), ["X", "TextUpdate_1"], "only the left button selects a tab");
    await d.click(...secondTab);
    assert.deepEqual(await find(150, 120), ["Y", "TextUpdate_2"], "the second tab");

    const displays = ["a", "b"].map(name => ({ tdlFileName: name + ".tdl", name: "Tab " + name, macros: [], isWebpage: false }));
    await d.load([widget("EmbeddedDisplay", "EmbeddedDisplay_1", { place: [100, 100, 300, 100], displays })]);
    const files = () => d.requests.splice(0).filter(({ event }) => event === "read-embedded-display-tdl").map(({ data }) => data.tdlFileName);
    assert.deepEqual(files(), ["a.tdl"]);
    const tab = await findText("Tab b");
    for (const other of ["middle", "right"]) await d.click(...tab, { button: other });
    assert.deepEqual(files(), [], "only the left button opens a file");
    await d.click(...tab);
    assert.deepEqual(files(), ["b.tdl"]);

    // ---- a question blocks the whole window, also when the page is scrolled ----
    await d.load([button("BooleanButton_1", "TOP", { text: { confirmOnWrite: true } }), button("BooleanButton_2", "BELOW", { place: [100, 1000, 120, 50] })]);
    await reset();
    d.window.setContentSize(500, 400);
    await d.until("a page that can be scrolled", () => d.run(() => innerHeight === 400 && document.documentElement.scrollHeight > 1000));
    await d.click(160, 125);
    await d.run(() => scrollTo(0, 800));
    const y = 1025 - await d.until("the scrolled page", () => d.run(() => scrollY));
    await d.click(160, y);
    await d.settle();
    assert.equal(writes(), "", "a control behind the question");
    await d.key("Escape");
    await d.click(160, y);
    await d.until("the write after the question", () => d.ioc.writes.length > 0);
    assert.equal(writes(), "BELOW=1");

    // it can be answered in a window that is smaller than the question
    await d.load([button("BooleanButton_1", "TOP", { place: [10, 10, 100, 40], text: { confirmOnWrite: true } })], { canvas: { width: 240, height: 160 } });
    await reset();
    d.window.setContentSize(240, 160);
    await d.until("the small window", () => d.run(() => innerHeight === 160));
    await d.click(60, 30);
    const yes = await d.until("the answers", async () => {
        await d.wheel(120, 80, 60);
        await d.settle(1);
        const place = await findText("Yes");
        return place[1] < 140 && place;
    });
    await d.click(...yes);
    await d.until("the write after the answer", () => d.ioc.writes.length > 0);
    assert.equal(writes(), "TOP=1");

    // ---- the controls stay in their size and show their state ----
    await d.load([
        ...["contemporary", "traditional"].map((appearance, i) => widget("ComboBox", `ComboBox_${i}`, { place: [20, 20 + i * 100, 120, 50], pvs: ["TOP"], text: { appearance } })),
        widget("SlideButton", "SlideButton_1", { place: [200, 20, 100, 50], text: { useChannelItems: false, wrapWord: true }, pvs: ["TOP"], itemNames: ["a long text that needs several lines", "On"] }),
        widget("ChoiceButton", "ChoiceButton_1", { place: [200, 120, 100, 8], pvs: ["TOP"], text: { direction: "vertical", appearance: "traditional" } }),
    ]);
    // the frame around the drop-down menu
    const comboHeights = await d.run(() => [...document.querySelectorAll("select")].map(select => select.parentElement.parentElement.getBoundingClientRect().height));
    assert.deepEqual(comboHeights, [50, 50], "Combo Box");
    const { boxWidth } = definitions.defaultSlideButtonTdl.text;
    const [sliderWidth, itemHeights] = await d.run(boxWidth => {
        const divs = [...document.querySelectorAll("div")];
        return [divs.find(({ style }) => style.width === `${boxWidth}px` && style.borderRadius !== "").clientWidth,
            divs.filter(({ innerText, style }) => /^(Off|On)$/.test(innerText) && style.margin === "1px").map(({ clientHeight }) => clientHeight)];
    }, boxWidth);
    assert.equal(sliderWidth, boxWidth, "a long text squeezes the Slide Button");
    assert.deepEqual(itemHeights, [0, 0], "a flat Choice Button grows");

    // ---- tools: nothing is created and no border is dragged with the other mouse buttons ----
    await d.load([widget("FileBrowser", "FileBrowser_1", { place: [0, 0, 480, 380], text: { path: "/data", permission: "WRITE" } })]);
    const commands = () => d.requests.splice(0).filter(({ event }) => event === "file-browser-command").map(({ data }) => data.command);
    commands();
    const create = await findText("Create TDL File");
    for (const other of ["middle", "right"]) await d.click(...create, { button: other });
    assert.deepEqual(commands(), []);
    await d.click(...create);
    assert.deepEqual(commands(), ["create-tdl-file"]);

    // the name of a file is changed in an input box, which has the menu to copy and paste
    d.agent.sendFromMainProcess("fetch-folder-content-reply", {
        widgetKey: "FileBrowser_1", folderPath: "/data", folderContent: ["pump.tdl", "valve.tdl"].map(name => ({ name, type: "file", size: 1, timeModified: 0 })),
    });
    await d.until("the files", async () => (await d.find("tbody tr")).length === 2);
    await d.click(...await findText("valve.tdl"));
    await d.click(...await findText("Rename"));
    const findBox = async () => (await d.find("td input"))[0];
    const box = await findBox();
    assert.equal(box?.value, "valve.tdl");
    d.requests.length = 0;
    await d.click(box.x + 5, box.y + 5, { button: "right" });
    assert.deepEqual(d.requests.find(({ event }) => event === "show-context-menu")?.data.options, { inputElementFocused: true });
    assert.ok(await findBox(), "the menu ends the renaming");
    await d.click(...await findText("pump.tdl"));
    assert.equal(await findBox(), undefined, "a click on another file ends it");

    await d.load([widget("PvTable", "PvTable_1", { place: [0, 0, 480, 300], pvs: ["X"] })]);
    const nameColumn = () => d.run(() => {
        const cell = [...document.querySelectorAll("div")].find(({ innerText, style }) => innerText?.trim() === "Name" && style.minWidth !== "");
        const { x, y, width, height } = cell.lastElementChild.getBoundingClientRect();
        return { width: cell.offsetWidth, border: [x + width / 2, y + height / 2] };
    });
    const { width, border } = await nameColumn();
    await d.move(...border);
    // the menu takes the release of the right button
    await d.press(...border, { button: "right" });
    await d.move(border[0] + 60, border[1]);
    await d.settle();
    assert.equal((await nameColumn()).width, width);
    await d.release(border[0] + 60, border[1], { button: "right" });
    await d.drag([border, [border[0] + 30, border[1]]]);
    await d.settle();
    assert.equal((await nameColumn()).width, width + 30);

    // the menu in a web browser is a part of the page, it stays in the window
    await d.load([widget("TextUpdate", "TextUpdate_1", { place, pvs: ["X"] }), widget("Label", "Label_1", { place: [2000, 1500, 100, 50] })]);
    await d.run("window.pageToken = 'test'");
    const findMenu = () => d.run(() => {
        const menu = document.querySelector("#context-menu > div");
        if (menu === null) return undefined;
        const { left, top, right, bottom } = menu.getBoundingClientRect(), { clientWidth, clientHeight, scrollWidth, scrollHeight } = document.documentElement;
        const last = menu.lastElementChild.getBoundingClientRect();
        return { place: [left, top, right, bottom], isInside: left >= 0 && top >= 0 && right <= clientWidth && bottom <= clientHeight, lastEntry: [last.x + 20, last.y + 10], page: [scrollWidth, scrollHeight], isScrolled: scrollX === 90 && scrollY === 120 };
    });
    for (const [width, height] of [[900, 750], [400, 250]]) {
        d.window.setContentSize(width, height);
        await d.until("the size of the window", () => d.run((width, height) => innerWidth === width && innerHeight === height, width, height));
        await d.run("scrollTo(90, 120)");
        await d.settle();
        const page = await d.run("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]");
        for (const [x, y] of [[10, 10], [width - 30, 10], [10, height - 30], [width - 30, height - 30]]) {
            await d.click(x, y, { button: "right" });
            const menu = await d.until("the menu", findMenu), what = `${width} x ${height}, ${x}, ${y}: ${menu.place}`;
            assert.deepEqual([menu.isInside, menu.page, menu.isScrolled], [true, page, true], what);
            assert.equal(menu.place[x < width / 2 ? 0 : 2], x, what);
            await d.key("Escape");
            assert.equal(await findMenu(), undefined, what);
        }
    }
    // all entries can be reached in a window that is lower than the menu
    await d.click(10, 100, { button: "right" });
    await d.until("the menu", findMenu);
    await d.move(60, 100);
    const help = await d.until("the last entry", async () => {
        await d.wheel(60, 100, 300);
        await d.settle(1);
        const { lastEntry, isScrolled } = await findMenu();
        assert.ok(isScrolled, "the page stays where it is");
        return lastEntry[1] < 250 && lastEntry;
    });
    await d.click(...help);
    assert.equal(await findMenu(), undefined);
    await d.until("the help", () => d.opened.some(url => url.includes("HelpWindow")));

    assert.deepEqual(d.problems, []);
    d.close();
});
