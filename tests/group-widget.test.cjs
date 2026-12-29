const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, operating, fire } = require("./support/renderer.cjs");
const { DisplayWindowFile } = require("../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");

globalThis.resizeTo ??= () => {};
Object.assign(document.documentElement, { scrollLeft: 0, scrollTop: 0 });

const label = (key, left, top, fields = {}) => widgetTdl("Label", `Label_${key}`, { style: { left, top, width: 10, height: 10 }, ...fields });
const group = (key, [left, top, width, height], items, fields = {}) => widgetTdl("Group", `Group_${key}`, {
    style: { left, top, width, height },
    items: items.map((widgetKeys, ii) => ({ name: "ABCDE"[ii], backgroundColor: "red", widgetKeys })),
    ...fields,
});

function open(widgets, mode = editing) {
    const display = openDisplay(widgets, { mode });
    const manager = display.root.getWidgetsManager();
    const keys = () => [...manager.getBaseWidgets().keys()];
    const short = key => key.split("_")[1];
    // the history gets what would be written to the file
    const files = new DisplayWindowFile(display.root.getDisplayWindowClient());
    display.history.getDisplayWindowClient().getDisplayWindowFile = () => files;
    const membersOf = tdl => tdl.items.map(({ widgetKeys }) => widgetKeys.map(short).join(" "));
    return {
        ...display, manager, files,
        /** Change the style of a widget, which is one step of the history. */
        change: (key, style) => {
            Object.assign(display.get(key).getStyle(), style);
            display.history.registerAction();
        },
        openTab: (key, index) => {
            display.get(key).setSelectedItem(display.get(key).getItems()[index]);
            display.get(key).updateAppearance();
        },
        /** The left mouse button goes down on the name of a tab. */
        clickTab: (key, index) => {
            const find = node => [node?.props?.children].flat(Infinity).filter(child => child?.props).flatMap(child => child.props.onMouseDown ? [child] : find(child));
            find(display.get(key)._ElementGroup())[index].props.onMouseDown({ button: 0, stopPropagation() {} });
        },
        /** The widgets on each tab */
        tabs: (key, tdl = display.get(key).getTdlCopy(false)) => membersOf(tdl),
        keys: () => keys().map(short),
        visible: () => keys().filter(key => !display.get(key).isHidden()).map(short),
        selected: () => manager.getSelectedWidgetKeys().map(short).sort(),
        // the mouse goes down on the frame of the Group and is released, with a move in between if wanted
        click: (key, { button = 0, shiftKey = false, move } = {}) => {
            const event = { button, shiftKey, clientX: 0, clientY: 0, pageX: 0, pageY: 0, preventDefault() {} };
            const released = move ? { ...event, clientX: move, clientY: move, pageX: move, pageY: move } : event;
            display.get(key)._ElementArea({}).props.onMouseDown(event);
            if (move) fire("mousemove", released);
            fire("mouseup", released);
        },
    };
}

test("deleting a tab renumbers the rows of the sidebar", () => {
    const display = open([group("g", [0, 0, 100, 100], [[], [], []])]);
    const widget = display.get("Group_g");
    widget.createSidebar();
    const names = () => widget.getSidebar().getSidebarGroupItems().getMembers().map(member => {
        member.getElement();
        return widget.getItems()[member.getIndex()].getName();
    });
    widget.removeItem(0);
    assert.deepEqual(names(), ["B", "C"]);
    widget.removeItem(0);
    assert.deepEqual(names(), ["C"]);
    widget.removeItem(0);
    assert.deepEqual(names(), ["C"], "the last tab stays");
});

test("deleting a tab also deletes the hidden widgets of a Group on it", () => {
    const display = open([
        group("outer", [0, 0, 300, 300], [["Group_inner", "Label_x"], ["Label_b"]]),
        group("inner", [10, 10, 100, 100], [["Label_x"], ["Label_y"]]),
        label("x", 20, 20), label("y", 20, 40), label("b", 200, 200),
    ]);
    assert.deepEqual(display.visible(), ["outer", "inner", "x"]);
    display.get("Group_outer").removeItem(0);
    assert.deepEqual(display.keys(), ["outer", "b"]);
    assert.deepEqual(display.get("Group_outer").getItems().map(item => item.getWidgetKeys()), [["Label_b"]]);
});

test("switching a tab hides everything on the old one, whatever tab an inner Group shows", () => {
    const widgets = [
        group("outer", [0, 0, 300, 300], [["Group_inner", "Label_x"], ["Label_b"]]),
        group("inner", [10, 10, 100, 100], [["Label_x"], ["Label_y"]]),
        label("x", 20, 20), label("y", 20, 40), label("b", 200, 200),
    ];
    const display = open(widgets, operating);
    const [outer, inner] = [display.get("Group_outer"), display.get("Group_inner")];
    inner.setSelectedItem(inner.getItems()[1]);
    inner.updateAppearance();
    assert.deepEqual(display.visible(), ["outer", "inner", "y"]);
    outer.setSelectedItem(outer.getItems()[1]);
    outer.updateAppearance();
    assert.deepEqual(display.visible(), ["outer", "b"]);
    outer.setSelectedItem(outer.getItems()[0]);
    outer.updateAppearance();
    assert.deepEqual(display.visible(), ["outer", "inner", "y"]);
});

test("Groups on top of each other do not call each other without end", () => {
    for (const count of [2, 3, 5]) {
        const keys = Array.from({ length: count }, (_, ii) => `Group_${ii}`);
        const display = open([
            ...keys.map((key, ii) => group(ii, [0, 0, 200, 200], [[...keys.filter(other => other !== key), "Label_a"], [`Label_${ii}`]])),
            ...keys.map((_, ii) => label(ii, 30, 30)), label("a", 10, 10),
        ]);
        let calls = 0;
        const { Group } = require("../dist/rendererProcess/widgets/Group/Group");
        for (const key of keys) {
            const widget = display.get(key);
            assert.ok(widget instanceof Group);
            const getItems = widget.getItems;
            widget.getItems = () => { calls++; return getItems(); };
        }
        for (const key of keys) {
            display.get(key).updateAppearance();
            display.get(key).updateCoverage();
        }
        assert.ok(calls < 100 * count * count * count, `${calls} calls for ${count} Groups`);
        assert.deepEqual(display.visible(), [...keys.map(key => key.split("_")[1]), "a"].sort((a, b) =>
            display.keys().indexOf(a) - display.keys().indexOf(b)));
    }
});

test("Repeaters and Groups on top of each other can be shown and hidden", () => {
    const size = { left: 0, top: 0, width: 200, height: 200 };
    const all = ["Group_g", "Repeater_1", "Repeater_2", "Label_a"];
    const repeater = key => widgetTdl("Repeater", key, { style: size, widgetKeys: all.filter(other => other !== key), widgetsMacros: [] });
    const display = open([
        group("g", [0, 0, 200, 200], [["Label_b"], all.slice(1)]), repeater("Repeater_1"), repeater("Repeater_2"),
        label("a", 10, 10), label("b", 10, 10),
    ]);
    const widget = display.get("Group_g");
    assert.deepEqual(display.visible(), ["g", "b"]);
    widget.setSelectedItem(widget.getItems()[1]);
    widget.updateAppearance();
    assert.deepEqual(display.visible(), ["g", "1", "2", "a"]);
    display.get("Repeater_1").hide(false);
    display.get("Repeater_1").unhide(false);
    assert.deepEqual(display.visible(), ["g", "1", "2", "a"]);
});

test("a Group is selected, moved and deselected together with the widgets of all tabs", () => {
    const widgets = [
        group("outer", [0, 0, 300, 300], [["Group_inner", "Label_x"], ["Label_b"]]),
        group("inner", [10, 10, 100, 100], [["Label_x"], ["Label_y"]]),
        label("x", 20, 20), label("y", 20, 40), label("b", 200, 200), label("other", 400, 400),
    ];
    const display = open(widgets);
    display.click("Group_outer", { move: 5 });
    assert.deepEqual(display.selected(), ["b", "inner", "outer", "x", "y"]);
    assert.equal(display.get("Label_y").getStyle().left, 25, "also the hidden tab of the inner Group");

    display.manager.getWidgetEditor().selectAllWidgets(false);
    display.click("Group_outer", { shiftKey: true });
    assert.deepEqual(display.selected(), ["other"]);

    // a Group without any group name is deselected when the mouse is released, unless it was moved
    const outer = display.get("Group_outer");
    outer.getGroupNames().length = 0;
    display.manager.getWidgetEditor().selectAllWidgets(false);
    display.click("Group_outer", { shiftKey: true, move: 5 });
    assert.deepEqual(display.selected(), ["b", "inner", "other", "outer", "x", "y"]);
    display.click("Group_outer", { shiftKey: true });
    assert.deepEqual(display.selected(), ["other"]);
});

test("a press that does not select the Group leaves the selection alone", () => {
    const display = open([group("g", [0, 0, 100, 100], [["Label_a"]]), label("a", 10, 10), label("b", 200, 200)]);
    display.get("Label_a").simpleSelect(false);
    display.click("Group_g", { button: 1 });
    assert.deepEqual(display.selected(), ["a"]);

    // no mouse up follows on the context menu, the sidebar must be right at once
    display.root.getDisplayWindowClient().showContextMenu = () => {};
    display.manager.getWidgetEditor().selectAllWidgets(false);
    display.click("Group_g", { button: 2, shiftKey: true });
    assert.deepEqual(display.selected(), ["b"]);
    assert.equal(display.manager.getWidgetsSidebar().getSidebarWidgetKey(), "Label_b");
});

test("the context menu and the sidebar of a Group show it together with the widgets of all tabs", () => {
    const display = open([group("g", [0, 0, 100, 100], [["Label_a"], ["Label_b"]]), label("a", 10, 10), label("b", 20, 20)]);
    const shown = [];
    display.root.getDisplayWindowClient().showContextMenu = () => shown.push(display.selected(), display.manager.getWidgetsSidebar().getSidebarWidgetKey());
    display.click("Group_g", { button: 2 });
    assert.deepEqual(shown, [["a", "b", "g"], "GroupSelection2"]);
    // a double click selects the frame alone
    display.get("Group_g")._handleMouseDoubleClick({});
    assert.deepEqual([display.selected(), display.manager.getWidgetsSidebar().getSidebarWidgetKey()], [["g"], "Group_g"]);
});

test("a Group stays in the group that the user made with other widgets after loading", () => {
    const display = open([
        group("g", [0, 0, 100, 100], [[]], { groupNames: ["group_widget_group_old", "group-user"] }),
        label("a", 200, 200, { groupNames: ["group-user"] }),
    ]);
    assert.equal(display.get("Group_g").getTopGroupName(), "group-user");
    display.get("Label_a").simpleSelectGroup(false);
    assert.deepEqual(display.selected(), ["a", "g"]);
});

test("a Group is placed behind its members", () => {
    const display = open([label("a", 10, 10), group("inner", [5, 5, 50, 50], [["Label_a"]]), group("outer", [0, 0, 100, 100], [["Label_a", "Group_inner"]])]);
    display.get("Group_outer").updateCoverage();
    assert.deepEqual(display.keys(), ["outer", "inner", "a"]);
});

test("a widget joins the tab onto which it is moved, and leaves the one from which it is moved away", () => {
    const widgets = [
        group("g", [0, 0, 100, 100], [["Label_a"], ["Label_b"]]),
        label("a", 10, 10), label("b", 10, 30), label("c", 200, 10), label("everywhere", 50, 50),
    ];
    const display = open(widgets);
    const { history } = display;
    display.openTab("Group_g", 1);
    display.change("Label_c", { left: 20 });
    assert.deepEqual(display.tabs("Group_g"), ["a", "b c"], "a widget that was not touched stays on all tabs");
    display.change("Label_b", { left: 300 });
    assert.deepEqual(display.tabs("Group_g"), ["a", "c"]);
    // the lists belong to the same step as the move
    assert.deepEqual(display.tabs("Group_g", history.popTdl().Group_g), ["a", "b c"]);
    assert.deepEqual(display.tabs("Group_g", history.popTdl().Group_g), ["a", "b"]);
    assert.deepEqual(display.tabs("Group_g", history.unpopTdl().Group_g), ["a", "b c"]);
    const { Canvas, ...saved } = history.unpopTdl();
    const reopened = open(Object.values(saved), operating);
    assert.deepEqual(reopened.visible(), ["g", "a", "b", "everywhere"]);
    reopened.openTab("Group_g", 1);
    assert.deepEqual(reopened.visible(), ["g", "b", "c", "everywhere"]);
});

test("a Group that is moved or resized alone takes what it covers, but its closed tabs keep their widgets", () => {
    const display = open([group("g", [0, 0, 100, 100], [["Label_a"], ["Label_b"]]), label("a", 10, 70), label("b", 10, 80), label("c", 130, 10)]);
    display.change("Group_g", { height: 40 });
    assert.deepEqual(display.tabs("Group_g"), ["", "b"]);
    display.change("Group_g", { height: 100, width: 200 });
    assert.deepEqual(display.tabs("Group_g"), ["a c", "b"]);
    assert.deepEqual(display.visible(), ["g", "a", "c"]);
    // the Group and its widgets together
    const steps = display.history.getCurrentTdlIndex();
    display.manager.getWidgetEditor().selectAllWidgets(false);
    display.manager.getWidgetEditor().moveWidgetsInXY(display.manager.getSelectedWidgetKeys(), 7, 7, false);
    display.history.registerAction();
    assert.deepEqual(display.tabs("Group_g"), ["a c", "b"]);
    assert.equal(display.history.getCurrentTdlIndex(), steps + 1);
});

test("a click on a tab or on the frame takes no widget out of a Group that was made smaller", () => {
    const display = open([group("g", [200, 0, 280, 200], [["Label_a"], ["Label_b"]]), label("a", 220, 50), label("b", 375, 50)]);
    display.change("Group_g", { width: 130 });
    for (const index of [0, 1, 1, 0]) {
        display.clickTab("Group_g", index);
        display.click("Group_g");
        assert.deepEqual([display.tabs("Group_g"), display.visible()], [["a", "b"], ["g", index === 0 ? "a" : "b"]]);
    }
});

test("a Group that is put over a widget outside of a smaller frame takes it from the closed tabs of the other Group", () => {
    const display = open([group("g", [0, 0, 280, 200], [["Label_a"], ["Label_b", "Label_c"]]), group("h", [400, 0, 100, 200], [[]]), label("a", 20, 50), label("b", 20, 80), label("c", 220, 50)]);
    display.change("Group_g", { width: 130 });
    const before = display.tabs("Group_g");
    assert.deepEqual(before, ["a", "b c"]);
    display.clickTab("Group_g", 1);
    display.change("Group_h", { left: 200 });
    assert.deepEqual([display.tabs("Group_g"), display.tabs("Group_h")], [["a", "b"], ["c"]]);
    display.clickTab("Group_g", 0);
    assert.deepEqual(display.visible(), ["g", "h", "a", "c"]);
    // it is one step of the history
    assert.deepEqual(display.tabs("Group_g", display.history.popTdl().Group_g), before);
});

test("clicking a tab or the frame leaves a widget shared by all tabs as it is", () => {
    const display = open([group("g", [0, 0, 100, 100], [["Label_a"], []]), label("a", 10, 10), label("everywhere", 50, 50)]);
    for (const index of [1, 0]) {
        display.clickTab("Group_g", index);
        display.click("Group_g");
        assert.deepEqual([display.tabs("Group_g"), display.visible()], [["a", ""], index === 0 ? ["g", "a", "everywhere"] : ["g", "everywhere"]]);
    }
});

test("a Group that no longer fits inside another one keeps its own tabs and their widgets", () => {
    const display = open([
        group("outer", [0, 0, 300, 300], [["Group_inner", "Label_x", "Label_y", "Label_z"], ["Label_b"]]),
        group("inner", [100, 10, 150, 100], [["Label_x"], ["Label_y"]]),
        label("x", 110, 20), label("y", 110, 40), label("z", 40, 40), label("b", 50, 200),
    ]);
    display.change("Group_outer", { width: 180 });
    assert.deepEqual(display.tabs("Group_outer"), ["z", "b"]);
    assert.deepEqual(display.tabs("Group_inner"), ["x", "y"]);
    display.clickTab("Group_inner", 1);
    display.clickTab("Group_outer", 1);
    display.clickTab("Group_outer", 0);
    assert.deepEqual(display.visible(), ["outer", "inner", "y", "z"]);
    display.get("Group_outer").removeItem(0);
    assert.deepEqual(display.keys(), ["outer", "inner", "x", "y", "b"]);
    assert.deepEqual(display.visible(), ["outer", "inner", "y", "b"]);
});

test("a widget that was on a closed tab is visible in the steps in which it is in no Group", () => {
    const widgets = [group("g", [300, 0, 100, 100], [[], []]), label("a", 10, 10), label("b", 10, 200)];
    const visible = ({ Canvas, ...tdl }) => open(Object.values(structuredClone(tdl))).visible();
    const display = open(widgets);
    // the Group takes the widget, then something else is edited while its tab is closed
    display.change("Group_g", { left: 0 });
    display.openTab("Group_g", 1);
    display.change("Label_b", { left: 20 });
    display.history.popTdl();
    assert.deepEqual(visible(display.history.popTdl()), ["g", "a", "b"]);

    // the widget is changed while it is hidden, then the Group is deleted
    const other = open([group("g", [0, 0, 100, 100], [["Label_a"], []]), label("a", 10, 10), label("b", 10, 200)]);
    other.openTab("Group_g", 1);
    other.change("Label_a", { left: 20 });
    other.manager.removeBaseWidget("Group_g", false);
    other.history.registerAction();
    for (let ii = 0; ii < 2; ii++) other.history.popTdl();
    other.history.unpopTdl();
    assert.deepEqual(visible(other.history.unpopTdl()), ["a", "b"]);
});

test("a Group that is drawn around widgets has them on its tab", () => {
    const display = open([label("a", 50, 50), label("b", 300, 50)]);
    display.manager.getWidgetCreator().getMouseCreator().createWidgetFromMouse("Group");
    const at = (x, y) => ({ button: 0, clientX: x, clientY: y });
    fire("mousedown", at(20, 20));
    fire("mousemove", at(200, 200));
    fire("mouseup", at(200, 200));
    const [key] = display.manager.getSelectedWidgetKeys();
    assert.deepEqual(display.tabs(key), ["a"]);
    display.history.popTdl();
    assert.deepEqual(display.tabs(key, display.history.unpopTdl()[key]), ["a"]);
});

test("a widget that left the Group is not deleted with its old tab", () => {
    const display = open([group("g", [0, 0, 100, 100], [["Label_a", "Label_b"], ["Label_c"]]), label("a", 10, 10), label("b", 10, 30), label("c", 10, 50)]);
    display.openTab("Group_g", 1);
    display.get("Label_a").getStyle().left = 300;
    display.get("Group_g").removeItem(0);
    assert.deepEqual(display.visible(), ["g", "a", "c"]);
    assert.deepEqual(display.keys(), ["g", "a", "c"]);
});

test("a widget stays hidden as long as another Group has it on a closed tab", () => {
    const nested = open([
        group("outer", [0, 0, 300, 300], [["Label_b"], ["Group_inner", "Label_x"]]),
        group("inner", [10, 10, 100, 100], [["Label_x"]]), label("x", 20, 20), label("b", 200, 200),
    ]);
    nested.manager.removeBaseWidget("Group_inner", false);
    assert.deepEqual(nested.visible(), ["outer", "b"]);
    nested.openTab("Group_outer", 1);
    assert.deepEqual(nested.visible(), ["outer", "x"]);

    // the first Group still has the widget in its list
    const display = open([
        group("g", [0, 0, 100, 100], [["Label_a"]]), group("h", [200, 0, 100, 100], [[], ["Label_a"]]), label("a", 210, 10),
    ]);
    display.openTab("Group_h", 0);
    assert.deepEqual(display.visible(), ["g", "h"]);
    display.click("Group_g");
    assert.deepEqual(display.visible(), ["g", "h"]);
    display.openTab("Group_h", 1);
    assert.deepEqual(display.visible(), ["g", "h", "a"]);
});

test("a rotated Group has the widgets that are seen inside of it", () => {
    const rotated = (key, box, angle, items) => group(key, box, items, { style: { left: box[0], top: box[1], width: box[2], height: box[3], transform: `rotate(${angle}deg)` } });
    // upright, it covers x from 70 to 130 and y from -70 to 130
    const upright = open([
        rotated("g", [0, 0, 200, 60], 90, [[]]), label("beside", 20, 20), label("inside", 75, 100), label("edge", 70, 120), label("across", 125, 50),
    ]);
    upright.get("Group_g").updateCoverage();
    assert.deepEqual(upright.tabs("Group_g"), ["inside edge"]);
    const diagonal = open([rotated("g", [100, 100, 100, 100], 45, [[]]), label("corner", 101, 101), label("tip", 145, 85), label("middle", 150, 150)]);
    diagonal.get("Group_g").updateCoverage();
    assert.deepEqual(diagonal.tabs("Group_g"), ["tip middle"]);

    // a vertical text: seen from x 45 to 55 and from y 5 to 95
    const text = (key, left, top) => label(key, left, top, { style: { left, top, width: 90, height: 10, transform: "rotate(90deg)" } });
    const display = open([group("g", [40, 0, 30, 100], [[]]), text("a", 5, 45), group("flat", [200, 0, 100, 30], [["Label_b"]]), text("b", 205, 10), text("c", 205, 12)]);
    for (const key of ["Group_g", "Group_flat"]) display.get(key).updateCoverage();
    assert.deepEqual(display.tabs("Group_g"), ["a"]);
    assert.deepEqual(display.tabs("Group_flat"), ["b"], "a member can be longer than the frame is high");
});

test("a click on a large Group goes over its lists only a few times", () => {
    const keys = Array.from({ length: 3000 }, (_, ii) => `${ii}`);
    const display = open([
        group("g", [0, 0, 100, 100], [[...keys.map(key => `Label_${key}`), "Label_0", "Label_gone"], ["Label_1", "Label_x"]]),
        ...keys.map(key => label(key, 10, 10)), label("x", 10, 10),
    ]);
    const widget = display.get("Group_g");
    let calls = 0;
    for (const item of widget.getItems()) {
        const { getWidgetKeys } = item;
        item.getWidgetKeys = () => { calls++; return getWidgetKeys(); };
    }
    widget.updateCoverage();
    assert.ok(calls < 20, `${calls} times`);
    assert.deepEqual(display.tabs("Group_g"), [keys.join(" "), "x"]);
});

test("an Embedded Display with an angle from an old file stays in its Group when another widget is moved", () => {
    const frame = (left, transform) => widgetTdl("EmbeddedDisplay", "EmbeddedDisplay_e", { style: { left, top: 0, width: 100, height: 100, transform } });
    for (const transform of ["rotate(0deg)", "rotate(90deg)"]) {
        // it sticks out of its Group, or lies in one without being a member
        for (const [left, members] of [[250, ["EmbeddedDisplay_e"]], [20, []]]) {
            const display = open([group("g", [0, 0, 300, 300], [members]), frame(left, transform), label("l", 500, 500)]);
            const previousTdl = Object.fromEntries([...display.manager.getBaseWidgets().keys()].map(key => [key, display.get(key).getTdlCopy(false)]));
            display.get("Label_l").getStyle().left += 10;
            display.manager.refreshGroups(previousTdl);
            assert.deepEqual(display.get("Group_g").getTdlCopy(false).items.map(({ widgetKeys }) => widgetKeys), [members], `${transform} ${left}`);
        }
    }
});

test("a click on a Group with one tab gives it the widgets inside, and a drag moves them", () => {
    // the converter of .bob files does not tell them
    const display = open([label("a", 10, 10), group("g", [0, 0, 100, 100], [[]]), label("outside", 200, 10)]);
    display.click("Group_g", { move: 30 });
    assert.deepEqual([display.tabs("Group_g"), display.get("Label_a").getStyle().left, display.get("Label_outside").getStyle().left], [["a"], 40, 200]);
});

test("a widget that is shown with every tab moves with the Group, and stays on every tab", () => {
    const display = open([group("g", [0, 0, 100, 100], [["Label_a"], []]), label("a", 10, 10), label("everywhere", 50, 50), label("beside", 150, 50)]);
    display.click("Group_g", { move: 30 });
    assert.deepEqual(["a", "everywhere", "beside"].map(key => display.get("Label_" + key).getStyle().left), [40, 80, 150]);
    assert.deepEqual(display.tabs("Group_g"), ["a", ""]);
    assert.deepEqual(display.selected(), ["a", "everywhere", "g"]);
});

test("a Group keeps its tabs when another one at the same place is separated from it", () => {
    const display = open([
        group("a", [0, 0, 200, 200], [["Group_b", "Label_x"], ["Label_y"]]), group("b", [0, 0, 200, 200], [["Group_a", "Label_x", "Label_y"]]),
        label("x", 10, 10), label("y", 30, 30),
    ]);
    display.change("Group_a", { width: 180 });
    assert.deepEqual(display.tabs("Group_a"), ["x", "y"]);
});

test("a widget that is shown with every tab is aligned and deselected together with its Group", () => {
    const widgets = () => [
        group("g", [300, 100, 200, 100], [["Label_a"], []]), label("a", 310, 110), label("everywhere", 350, 150),
        label("bystander", 150, 120), label("ref", 100, 300),
    ];
    const lefts = display => Object.fromEntries(["a", "everywhere", "bystander", "ref"].map(key => [key, display.get("Label_" + key).getStyle().left]));
    const display = open(widgets());
    display.click("Group_g");
    display.get("Label_ref").simpleSelect(false);
    display.manager.getWidgetEditor().alignSelectedWidgets("left", false);
    assert.equal(display.get("Group_g").getStyle().left, 100);
    assert.deepEqual(lefts(display), { a: 110, everywhere: 150, bystander: 150, ref: 100 });

    const other = open(widgets());
    other.click("Group_g");
    assert.deepEqual(other.selected(), ["a", "everywhere", "g"]);
    other.click("Group_g", { shiftKey: true });
    assert.deepEqual(other.selected(), []);
});

test("a copy of a Group with tabs does not exchange widgets with the original below it", () => {
    const tabs = (key, offset) => [
        group(key, [100 + offset, 100 + offset, 200, 100], [[`Label_${key}one`], []]), label(`${key}one`, 110 + offset, 110 + offset), label(`${key}status`, 200 + offset, 120 + offset),
    ];
    const display = open(tabs("a", 0));
    const previousTdl = Object.fromEntries(display.keys().map(key => key === "a" ? "Group_a" : `Label_${key}`).map(key => [key, display.get(key).getTdlCopy(false)]));
    for (const tdl of tabs("b", 10)) display.manager.createBaseWidget(tdl, false);
    display.manager.refreshGroups(previousTdl);
    assert.deepEqual([display.tabs("Group_a"), display.tabs("Group_b")], [["aone", ""], ["bone", ""]]);
});
