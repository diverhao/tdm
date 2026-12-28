const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, fire, listenerCount } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const { rendererWindowState } = require("../dist/rendererProcess/windows/DisplayWindow/WindowState");
const { calcResizerStyles, turnResizer } = require("../dist/rendererProcess/widgets/BaseWidget/resizerStyles");

const label = (name, [left, top, width, height], angle = 0) =>
    widgetTdl("Label", "Label_" + name, { style: { left, top, width, height, transform: `rotate(${angle}deg)` } });
const boxOf = widget => ["left", "top", "width", "height"].map(name => widget.getStyle()[name]);
const mouse = (x, y, button = 0) => ({ clientX: x, clientY: y, button, preventDefault() {} });

function edit(widgets, grid = 1) {
    const display = openDisplay(widgets, { mode: editing, canvas: { xGridSize: grid, yGridSize: grid } });
    const manager = display.root.getWidgetsManager();
    const start = display.history.getCurrentTdlIndex();
    return {
        ...display, manager, steps: () => display.history.getCurrentTdlIndex() - start,
        select: (...keys) => keys.forEach(key => display.get(key).simpleSelect(false)),
        /** Press on a resizer of a widget, and release somewhere else */
        pull(key, resizer, [x0, y0], [x, y]) {
            display.get(key)._handleMouseDownOnResizer(mouse(x0, y0), resizer);
            fire("mousemove", mouse(x, y));
            fire("mouseup", mouse(x, y));
        },
    };
}

/** Where a point of a widget is on the page; (-1, -1) is its top left corner and (1, 1) its bottom right one, before it is rotated */
function placeOf([left, top, width, height], angle, fx, fy) {
    const cos = Math.cos(angle * Math.PI / 180), sin = Math.sin(angle * Math.PI / 180);
    const x = fx * width / 2, y = fy * height / 2;
    return [left + width / 2 + x * cos - y * sin, top + height / 2 + x * sin + y * cos];
}

test("a resizer of a rotated widget follows the mouse, and the opposite side stays", () => {
    const box = [400, 300, 200, 40];
    const resizers = { A: [-1, -1], B: [0, -1], C: [1, -1], D: [1, 0], E: [1, 1], F: [0, 1], G: [-1, 1], H: [-1, 0] };
    for (const angle of [0, 30, 90, 180, 250, -45]) {
        for (const [resizer, [fx, fy]] of Object.entries(resizers)) {
            const { get, select, pull, steps } = edit([label("a", box, angle)]);
            select("Label_a");
            const from = placeOf(box, angle, fx, fy);
            // 30 pixels outwards, along the sides
            const to = placeOf([box[0] - 30, box[1] - 30, box[2] + 60, box[3] + 60], angle, fx, fy);
            pull("Label_a", resizer, from, to);
            const message = `${resizer} at ${angle} degrees`;
            const near = (place, expected) => place.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) <= 1.5, `${message}: ${place}, not ${expected}`));
            near(placeOf(boxOf(get("Label_a")), angle, fx, fy), to);
            near(placeOf(boxOf(get("Label_a")), angle, -fx, -fy), placeOf(box, angle, -fx, -fy));
            assert.equal(steps(), 1, message);
        }
    }
});

test("a rotated widget cannot be resized to nothing", () => {
    const { get, select, pull } = edit([label("a", [400, 300, 200, 40], 90)]);
    select("Label_a");
    pull("Label_a", "D", [500, 420], [500, -900]);
    assert.deepEqual(boxOf(get("Label_a")).slice(2), [1, 40]);
});

test("several widgets are resized in the direction in which the resizer of a rotated one is pulled", () => {
    const widgets = () => [label("a", [100, 100, 100, 100]), label("b", [300, 100, 100, 100], 180)];
    const { get, select, pull } = edit(widgets());
    select("Label_a", "Label_b");
    // the right edge of the widget that stands on its head is on the left
    pull("Label_b", "D", [300, 150], [250, 150]);
    assert.deepEqual([boxOf(get("Label_a")), boxOf(get("Label_b"))], [[50, 100, 117, 100], [283, 100, 117, 100]]);
});

test("widgets that are selected or pasted while the mouse resizes another one keep their place and size", () => {
    for (const angle of [0, 90]) {
        const { get, select, manager } = edit([label("a", [100, 100, 100, 100], angle), label("b", [300, 100, 80, 40])]);
        select("Label_a");
        get("Label_a")._handleMouseDownOnResizer(mouse(200, 150), "D");
        fire("mousemove", mouse(200, 170));
        const alone = boxOf(get("Label_a"));
        manager.getWidgetEditor().selectAllWidgets(false);
        fire("mousemove", mouse(200, 170));
        assert.deepEqual([boxOf(get("Label_a")), boxOf(get("Label_b"))], [alone, [300, 100, 80, 40]]);
        // as after a paste: another widget is selected now
        manager.deselectAllWidgets(false);
        select("Label_b");
        fire("mousemove", mouse(400, 400));
        fire("mouseup", mouse(400, 400));
        assert.deepEqual([boxOf(get("Label_a")), boxOf(get("Label_b"))], [alone, [300, 100, 80, 40]]);
    }
});

test("a resizer that snaps to the grid and comes back to where it was pressed is one step if the size is another one", () => {
    const { get, select, steps } = edit([label("a", [10, 10, 53, 20])], 10);
    select("Label_a");
    const pull = (...path) => {
        get("Label_a")._handleMouseDownOnResizer(mouse(path[0], 20), "D");
        path.slice(1).forEach(x => fire("mousemove", mouse(x, 20)));
        fire("mouseup", mouse(path.at(-1), 20));
    };
    pull(63, 77, 63);
    assert.deepEqual([boxOf(get("Label_a")), steps()], [[10, 10, 50, 20], 1]);
    pull(60, 77, 60);
    assert.deepEqual([boxOf(get("Label_a")), steps()], [[10, 10, 50, 20], 1], "nothing has changed");
});

test("the position of the release counts, also without a movement before it", () => {
    const { manager, get, select, steps } = edit([label("a", [100, 100, 50, 20]), label("b", [300, 300, 20, 20])]);
    get("Label_a")._handleMouseDown(mouse(110, 110));
    fire("mousemove", mouse(120, 110));
    fire("mouseup", mouse(140, 115));
    assert.deepEqual([boxOf(get("Label_a")), steps()], [[130, 105, 50, 20], 1]);
    get("Label_a")._handleMouseDownOnResizer(mouse(180, 125), "E");
    fire("mouseup", mouse(200, 130));
    assert.deepEqual([boxOf(get("Label_a")), steps()], [[130, 105, 70, 25], 2]);

    manager.getWidgetCreator().getMouseCreator().createWidgetFromMouse("Rectangle");
    fire("mousedown", mouse(25, 30));
    fire("mousemove", mouse(75, 80));
    fire("mouseup", mouse(85, 90));
    assert.deepEqual([boxOf(get(manager.getSelectedWidgetKeys()[0])), steps()], [[25, 30, 60, 60], 3]);

    manager.deselectAllWidgets(false);
    manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(290, 290), false);
    manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
    fire("mousemove", mouse(310, 310));
    fire("mouseup", mouse(330, 330));
    assert.deepEqual(manager.getSelectedWidgetKeys(), ["Label_b"]);
    select("Label_a");
});

test("the mouse lets go of a widget when the page has missed the release, or when the widget is removed", () => {
    const moveListeners = ["mousemove", "mouseup"].map(listenerCount);
    const display = edit([label("a", [100, 100, 50, 20]), label("b", [300, 300, 20, 20])]);
    const { manager, get, steps } = display;
    const start = {
        move: () => get("Label_a")._handleMouseDown(mouse(110, 110)),
        resize: () => get("Label_a")._handleMouseDownOnResizer(mouse(110, 110), "D"),
        draw: () => {
            manager.getWidgetCreator().getMouseCreator().createWidgetFromMouse("Rectangle");
            fire("mousedown", mouse(110, 110));
        },
        select: () => {
            manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(110, 110), false);
            manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
        },
    };
    Object.values(start).forEach((press, index) => {
        press();
        fire("mousemove", { ...mouse(140, 110), buttons: 1 });
        // the cursor comes back to the window without a pressed button
        fire("mousemove", { ...mouse(400, 400), buttons: 0 });
        fire("mousemove", { ...mouse(500, 500), buttons: 0 });
        assert.equal(manager.getRendererWindowStatus(), editing);
        assert.equal(steps(), Math.min(index + 1, 3));
        assert.deepEqual(["mousemove", "mouseup"].map(listenerCount), moveListeners);
    });
    assert.deepEqual(boxOf(get("Label_a")), [130, 100, 80, 20]);

    // another display during a movement, and a widget that is deleted
    const removals = [() => edit([label("a", [300, 300, 20, 20])]), old => { old.manager.getWidgetCreator().removeBaseWidget("Label_a", false); return old; }];
    for (const remove of removals) {
        const old = edit([label("a", [100, 100, 50, 20])]);
        old.get("Label_a")._handleMouseDown(mouse(110, 110));
        fire("mousemove", mouse(140, 110));
        const present = remove(old);
        assert.deepEqual(["mousemove", "mouseup"].map(listenerCount), moveListeners);
        assert.equal(present.manager.getRendererWindowStatus(), editing);
        fire("mouseup", mouse(140, 110));
        assert.equal(present.steps(), 0);
    }
});

test("a drag goes on until the left button is up, whatever the other buttons do", () => {
    const { manager, get, steps } = edit([label("a", [70, 100, 50, 20]), label("b", [300, 300, 20, 20])]);
    const left = { buttons: 1 }, middle = { button: 1, buttons: 1 };
    get("Label_a")._handleMouseDown(mouse(80, 110));
    fire("mousemove", { ...mouse(95, 110), ...left });
    fire("mouseup", { ...mouse(95, 110), ...middle });
    fire("mousemove", { ...mouse(140, 110), ...left });
    fire("mouseup", { ...mouse(140, 110), buttons: 0 });
    assert.deepEqual([boxOf(get("Label_a")), steps()], [[130, 100, 50, 20], 1]);

    manager.deselectAllWidgets(false);
    manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(290, 290), false);
    manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
    fire("mousemove", { ...mouse(310, 310), ...left });
    fire("mouseup", { ...mouse(310, 310), ...middle });
    fire("mousemove", { ...mouse(330, 330), ...left });
    fire("mouseup", { ...mouse(330, 330), buttons: 0 });
    assert.deepEqual([manager.getSelectedWidgetKeys(), manager.getRendererWindowStatus()], [["Label_b"], editing]);
});

test("a key that selects more widgets while the mouse moves one does not move them, and Esc cancels the movement", () => {
    const { manager, get, steps } = edit([label("a", [100, 100, 50, 20]), label("b", [300, 300, 20, 20])]);
    get("Label_a")._handleMouseDown(mouse(110, 110));
    fire("mousemove", mouse(140, 110));
    manager.getWidgetEditor().selectAllWidgets(false);
    fire("mouseup", mouse(140, 110));
    assert.deepEqual([boxOf(get("Label_a")), boxOf(get("Label_b")), steps()], [[130, 100, 50, 20], [300, 300, 20, 20], 1]);

    manager.deselectAllWidgets(false);
    get("Label_a")._handleMouseDown(mouse(140, 110));
    fire("mousemove", mouse(110, 110));
    // as the Esc key does
    manager.deselectAllWidgets(false);
    fire("mouseup", mouse(110, 110));
    assert.deepEqual([boxOf(get("Label_a")), steps()], [[130, 100, 50, 20], 1]);
});

test("Shift + right click does not take the widget out of the selection at the next click", () => {
    const { root, manager, get, select } = edit([label("a", [100, 100, 50, 20]), label("b", [300, 300, 20, 20])]);
    root.getDisplayWindowClient().showContextMenu = () => {};
    select("Label_a", "Label_b");
    get("Label_a")._handleMouseDown({ ...mouse(110, 110, 2), shiftKey: true });
    get("Label_a")._handleMouseDown(mouse(110, 110));
    fire("mouseup", mouse(110, 110));
    assert.deepEqual(manager.getSelectedWidgetKeys().sort(), ["Label_a", "Label_b"]);
});

test("a click on the sidebar does not draw", () => {
    const { manager, get, steps } = edit([]);
    const keys = () => [...manager.getBaseWidgets().keys()];
    for (const [type, press, end] of [["Label", ["mousedown", "mouseup"], []], ["Polyline", ["click"], ["dblclick"]]]) {
        const before = steps();
        manager.getWidgetCreator().getMouseCreator().createWidgetFromMouse(type);
        const send = (names, x, y) => names.forEach(name => fire(name, mouse(x, y)));
        send(press, innerWidth - 60, 100);
        assert.equal(keys().length, before);
        send(press, 100, 100);
        if (type === "Polyline") {
            send(press, 150, 100);
            send([...press, ...press, ...end], innerWidth - 60, 100);
            send([...press, ...press, ...end], 200, 120);
            assert.deepEqual(get(keys().at(-1)).getTdlCopy(false).pointsX, [0, 50, 100]);
        }
        assert.deepEqual([keys().length, steps()], [before + 1, before + 1]);
    }
});

test("the cursor of a resizer shows the direction on the page", () => {
    const cursors = angle => Object.fromEntries(Object.entries(calcResizerStyles(100, 50, 0, angle)).map(([name, { cursor }]) => [name, cursor.split("-")[0]]));
    assert.deepEqual(cursors(0), { A: "nwse", B: "ns", C: "nesw", D: "ew", E: "nwse", F: "ns", G: "nesw", H: "ew" });
    assert.deepEqual(cursors(180), cursors(0));
    assert.deepEqual(cursors(90), { A: "nesw", B: "ew", C: "nwse", D: "ns", E: "nesw", F: "ew", G: "nwse", H: "ns" });
    assert.deepEqual([turnResizer("D", 90), turnResizer("D", -90), turnResizer("H", 360), turnResizer("A", 44), turnResizer("G", 200)], ["F", "B", "H", "B", "C"]);
});

test("the selection rectangle takes a rotated widget where it is seen", () => {
    // upright, it covers x from 180 to 220 and y from 50 to 250
    const { manager } = edit([label("a", [100, 130, 200, 40], 90)]);
    const select = (x0, y0, x, y) => {
        manager.createMouseSelectionRegionWidget(manager.createMouseSelectionRegionWidgetDefaultTdl(x0, y0), false);
        manager.setRendererWindowStatus(rendererWindowState.selectingWidget);
        fire("mousemove", mouse(x, y));
        fire("mouseup", mouse(x, y));
        const keys = manager.getSelectedWidgetKeys();
        manager.deselectAllWidgets(false);
        return keys;
    };
    assert.deepEqual(select(170, 40, 230, 260), ["Label_a"]);
    assert.deepEqual(select(230, 260, 170, 40), ["Label_a"]);
    assert.deepEqual(select(90, 120, 310, 180), []);
    assert.deepEqual(select(170, 60, 230, 260), []);
});

test("a widget can be drawn along a line, and ends where the mouse was released", () => {
    for (const [path, expected] of [
        [[[100, 100], [200, 100], [300, 100]], [100, 100, 200, 10]],
        [[[100, 300], [100, 120]], [100, 120, 10, 180]],
        [[[300, 200], [250, 150], [100, 200]], [100, 200, 200, 10]],
    ]) {
        const { manager, steps, get } = edit([]);
        manager.getWidgetCreator().getMouseCreator().createWidgetFromMouse("Rectangle");
        fire("mousedown", mouse(...path[0]));
        path.slice(1).forEach(point => fire("mousemove", mouse(...point)));
        fire("mouseup", mouse(...path.at(-1)));
        const [key] = manager.getSelectedWidgetKeys();
        assert.deepEqual(boxOf(get(key)), expected);
        assert.equal(steps(), 1);
    }
});

test("a line that is drawn to the left or up has the size of its points, as after it is loaded again", () => {
    for (const points of [[[300, 250], [100, 100]], [[300, 100], [100, 250]], [[100, 250], [300, 100]], [[200, 200], [300, 100], [120, 260]]]) {
        const { manager } = edit([]);
        manager.getWidgetCreator().getMouseCreator().createWidgetFromMouse("Polyline");
        for (const [x, y] of [...points, points.at(-1)]) {
            fire("mousemove", mouse(x, y));
            fire("click", mouse(x, y));
        }
        fire("dblclick", mouse(...points.at(-1)));
        const [key] = manager.getSelectedWidgetKeys();
        const widget = manager.getBaseWidget(key);
        const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
        const [left, top] = [Math.min(...xs), Math.min(...ys)];
        const box = [left, top, Math.max(...xs) - left, Math.max(...ys) - top];
        assert.deepEqual(boxOf(widget), box);
        const tdl = widget.getTdlCopy(false);
        assert.deepEqual([tdl.pointsX, tdl.pointsY], [xs.map(x => x - left), ys.map(y => y - top)]);
        assert.deepEqual(boxOf(edit([tdl]).get(key)), box);
    }
});

test("aligned and distributed widgets stay on whole pixels", () => {
    const { get, select, manager } = edit([label("a", [100, 100, 100, 60]), label("b", [150, 121, 81, 70]), label("c", [181, 160, 100, 61]), label("d", [400, 300, 120, 30])]);
    select("Label_a", "Label_b", "Label_c", "Label_d");
    for (const direction of ["left", "center", "right", "top", "middle", "bottom"]) {
        manager.getWidgetEditor().distributeSelectedWidgets(direction, false);
        manager.getWidgetEditor().alignSelectedWidgets(direction === "left" ? "middle" : "center", false);
        for (const key of ["a", "b", "c", "d"]) assert.ok(boxOf(get("Label_" + key)).every(Number.isInteger), `${direction}: ${boxOf(get("Label_" + key))}`);
    }
});

test("a widget keeps its size when a size below one pixel is typed", t => {
    const { get, select } = edit([label("a", [100, 100, 80, 40])]);
    select("Label_a");
    const sidebar = get("Label_a").getSidebar();
    for (const [field, name, other] of [[sidebar.getSidebarWidth(), "width", "left"], [sidebar.getSidebarHeight(), "height", "top"]]) {
        const page = mount(t, field._Element);
        for (const text of ["0", "-20", "0.4", ""]) {
            page.type(text);
            page.enter();
            assert.ok(get("Label_a").getStyle()[name] >= 40, `${name} ${text}`);
        }
        page.type("7");
        page.enter();
        assert.equal(get("Label_a").getStyle()[name], 7);
        assert.equal(get("Label_a").getStyle()[other], 100);
    }
    const position = mount(t, sidebar.getSidebarX()._Element);
    position.type("-20");
    position.enter();
    assert.equal(get("Label_a").getStyle().left, -20);
});

test("several widgets keep their size and a visible font when the sidebar gets a number below one", () => {
    const { select, get, manager, steps } = edit([label("a", [100, 100, 80, 40]), label("b", [100, 200, 80, 40])]);
    select("Label_a", "Label_b");
    const selection = manager.getGroupSelection2Widget();
    selection.calcSizes();
    for (const size of [0, -20]) {
        selection.updateFromSidebar(undefined, "width", size);
        selection.updateFromSidebar(undefined, "height", size);
    }
    assert.deepEqual([boxOf(get("Label_a")), boxOf(get("Label_b")), steps()], [[100, 100, 80, 40], [100, 200, 80, 40], 0]);
    selection.updateFromSidebar(undefined, "left", -20);
    assert.equal(get("Label_a").getStyle().left, -20);

    get("Label_a").getStyle().fontSize = 3;
    get("Label_b").getStyle().fontSize = 1;
    const before = steps();
    for (let i = 0; i < 5; i++) selection.getSidebar().changeFontSize(-1);
    assert.deepEqual(["Label_a", "Label_b"].map(key => get(key).getStyle().fontSize), [1, 1]);
    assert.equal(steps() - before, 2);
});

test("a click on the display takes the focus from the sidebar, so that the keys reach the widgets", t => {
    const { get, manager } = edit([label("a", [100, 100, 80, 40])]);
    let blurs = 0;
    t.after(() => document.activeElement = null);
    document.activeElement = { tagName: "INPUT", blur: () => blurs++ };
    get("Label_a")._handleMouseDown(mouse(140, 120));
    fire("mouseup", mouse(140, 120));
    assert.equal(blurs, 1);
    get("Label_a")._handleMouseDownOnResizer(mouse(180, 120), "D");
    fire("mouseup", mouse(180, 120));
    assert.equal(blurs, 2);
    manager.getCanvasWidget()._handleMouseDown(mouse(500, 500));
    fire("mouseup", mouse(500, 500));
    assert.equal(blurs, 3);
});

test("a Repeater inside a group of the user is selected and ungrouped with that group", t => {
    const { get, manager, select } = edit([
        widgetTdl("Repeater", "Repeater_r", { style: { left: 100, top: 100, width: 300, height: 60 }, widgetKeys: ["Label_a"] }),
        label("a", [120, 110, 80, 30]), label("other", [500, 100, 80, 30]),
    ]);
    const click = key => {
        manager.deselectAllWidgets(false);
        mount(t, get(key)._ElementArea).render()[0].props.onMouseDown(mouse(110, 105));
        fire("mouseup", mouse(110, 105));
        return manager.getSelectedWidgetKeys().sort();
    };
    assert.deepEqual(click("Repeater_r"), ["Label_a", "Repeater_r"]);
    select("Label_other");
    manager.getWidgetCreator().groupSelectedWidgets();
    for (let i = 0; i < 2; i++) assert.deepEqual(click("Repeater_r"), ["Label_a", "Label_other", "Repeater_r"]);
    manager.getWidgetCreator().ungroupSelectedWidgets();
    assert.deepEqual(click("Repeater_r"), ["Label_a", "Repeater_r"]);
    assert.deepEqual(get("Label_other").getGroupNames(), []);
});

test("a copy of a Group or Repeater does not take the widgets of the original beside it", t => {
    const box = (left, top, width, height) => ({ style: { left, top, width, height } });
    const area = [300, 100];
    for (const [type, members] of [
        ["Group", keys => ({ items: [{ name: "One", backgroundColor: "rgba(255,255,255,1)", widgetKeys: keys }] })],
        ["Repeater", keys => ({ widgetKeys: keys })],
    ]) {
        const container = (name, left, top, keys) => widgetTdl(type, `${type}_${name}`, { ...box(left, top, ...area), ...members(keys) });
        const display = edit([
            container("original", 100, 100, ["Label_a"]), label("a", [130, 130, 60, 30]),
            container("copy", 110, 110, ["Label_copy"]), label("copy", [140, 140, 60, 30]), label("new", [600, 140, 60, 30]),
        ]);
        const { get, manager } = display;
        const drag = (key, dx, dy) => {
            const { left, top } = get(key).getStyle();
            mount(t, get(key)._ElementArea).render()[0].props.onMouseDown(mouse(left + 250, top + 90));
            fire("mousemove", mouse(left + 250 + dx, top + 90 + dy));
            fire("mouseup", mouse(left + 250 + dx, top + 90 + dy));
            manager.deselectAllWidgets(false);
        };
        drag(type + "_copy", 0, 300);
        assert.deepEqual([boxOf(get("Label_a")), boxOf(get("Label_copy"))], [[130, 130, 60, 30], [140, 440, 60, 30]], type);
        // back over the original, then the original is moved
        drag(type + "_copy", 0, -300);
        drag(type + "_original", 0, 300);
        assert.deepEqual([boxOf(get("Label_a")), boxOf(get("Label_copy"))], [[130, 430, 60, 30], [140, 140, 60, 30]], type);
        // a widget that belongs to none of them joins
        get("Label_new").move(-300, 0, false);
        drag(type + "_copy", 0, 0);
        const { widgetKeys, items } = get(type + "_copy").getTdlCopy(false);
        assert.deepEqual((widgetKeys ?? items[0].widgetKeys).sort(), ["Label_copy", "Label_new"], type);
    }
});
