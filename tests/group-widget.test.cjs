const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, operating, fire } = require("./support/renderer.cjs");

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
    return {
        ...display, manager,
        keys: () => keys().map(short),
        visible: () => keys().filter(key => !display.get(key).isHidden()).map(short),
        selected: () => manager.getSelectedWidgetKeys().map(short).sort(),
        // the mouse goes down on the frame of the Group and is released, with a move in between if wanted
        click: (key, { button = 0, shiftKey = false, move } = {}) => {
            const event = { button, shiftKey, clientX: 0, clientY: 0, pageX: 0, pageY: 0, preventDefault() {} };
            display.get(key)._ElementArea({}).props.onMouseDown(event);
            if (move) fire("mousemove", { ...event, clientX: move, clientY: move, pageX: move, pageY: move });
            fire("mouseup", event);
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
