const assert = require("node:assert/strict");
const { test } = require("node:test");
const { openDisplay, widgetTdl, editing, fire, listenerCount } = require("./support/renderer.cjs");
const { mount } = require("./support/mount.cjs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { presetColors } = require("../dist/common/GlobalVariables");
const { rgbaArrayToRgbaStr, rgbaStrToRgbaArray } = require("../dist/common/GlobalMethods");
const built = name => require(`../dist/rendererProcess/helperWidgets/ColorPicker/${name}`)[name];

const label = () => openDisplay([widgetTdl("Label", "Label_1")], { mode: editing });

/** Pick a color of the label with one of the pickers, and count the undo steps. */
function pick(t, name, rgb) {
    const { history, get } = label();
    const colors = [];
    const handleColorUpdate = color => {
        colors.push(color);
        get("Label_1").getStyle().backgroundColor = rgbaArrayToRgbaStr(color);
    };
    const start = history.getCurrentTdlIndex();
    return { colors, picker: mount(t, built(name).type, { rgb, handleColorUpdate }), steps: () => history.getCurrentTdlIndex() - start };
}

/** Draw a part of a picker that is 200 px wide, on the left edge of the page. */
const drawPart = (t, { type, props }) => {
    const box = { clientWidth: 198, clientHeight: 198, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
    return mount(t, type, props, [box]);
};
const at = (clientX, clientY = 0) => ({ clientX, clientY, button: 0, preventDefault() {} });
const isArea = props => props.onMouseDown !== undefined;

test("a color in another format does not break the sidebar", () => {
    const Collapsible = built("Collapsible");
    const draw = rgbColorStr => renderToStaticMarkup(React.createElement(Collapsible, { rgbColorStr, title: "Color" }));
    assert.match(draw("rgba(1,2,3,.5)"), /opacity:0\.5.*rgb\(1, 2, 3\)/);
    for (const color of [undefined, "black", "#ff0000", "rgb(1,2,3)", "[loc://bg]"]) assert.match(draw(color), /rgb\(0, 0, 0\)/, `${color}`);
});

test("every whole opacity stays whole", () => {
    for (let opacity = 0; opacity <= 100; opacity++) {
        const color = [10, 20, 30, opacity];
        assert.deepEqual(rgbaStrToRgbaArray(rgbaArrayToRgbaStr(color)), color);
    }
});

test("a typed 0 is a color value, an empty box is not", t => {
    const { colors, picker, steps } = pick(t, "RGBInput", [200, 100, 50, 80]);
    const type = (index, value) => picker.render().filter(({ type }) => type === "input")[index].props.onChange({ target: { value } });
    const shown = () => picker.render().filter(({ type }) => type === "input").map(({ props }) => props.value);

    type(1, "0");
    type(3, "0");
    assert.deepEqual(colors.splice(0), [[200, 0, 50, 80], [200, 0, 50, 0]]);
    assert.equal(steps(), 2);

    type(0, "");
    assert.deepEqual(shown(), [0, 0, 50, 0]);
    for (const [index, value] of [[0, "256"], [0, "-1"], [3, "101"]]) type(index, value);
    assert.deepEqual(shown(), [0, 0, 50, 0]);
    assert.deepEqual(colors, []);
    assert.equal(steps(), 2);
    type(0, "7");
    assert.deepEqual(colors.splice(0), [[7, 0, 50, 0]]);

    // an empty box that is left has its color again, which another box does not change
    type(0, "");
    picker.render().find(({ type }) => type === "input").props.onBlur();
    assert.deepEqual(shown(), [7, 0, 50, 0]);
    type(0, "");
    type(1, "25");
    assert.deepEqual([colors, shown()], [[[7, 25, 50, 0]], [7, 25, 50, 0]]);
});

test("the opacity handle is in the right place when the picker opens, and one drag is one undo step", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const [opacity, left] of [[0, 0], [50, 95], [100, 190]]) {
        const { colors, picker, steps } = pick(t, "OpacityPicker", [1, 2, 3, opacity]);
        const part = drawPart(t, picker.render().find(({ props }) => props.handleColorUpdate !== undefined));
        const handle = () => part.find("div", ({ style }) => style.left !== undefined).style.left;
        part.render();
        t.mock.timers.tick(1);
        assert.equal(handle(), left, `${opacity} %`);

        const oldListeners = listenerCount("mousemove");
        part.find("div", isArea).onMouseDown(at(100));
        fire("mousemove", at(-50));
        fire("mousemove", at(500));
        assert.equal(steps(), 0);
        fire("mouseup", at(500));
        fire("mousemove", at(20));
        assert.deepEqual(colors.map(color => color[3]), [50, 0, 100]);
        assert.equal(handle(), 190);
        assert.equal(steps(), 1);
        assert.equal(listenerCount("mousemove"), oldListeners);
    }
});

test("each opacity bar shows its own color", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const color of [[0, 0, 255, 100], [255, 0, 0, 50]]) {
        const { picker } = pick(t, "OpacityPicker", color);
        const bar = drawPart(t, picker.render().find(({ props }) => props.handleColorUpdate !== undefined));
        const rgb = color.slice(0, 3).join(", ");
        assert.equal(bar.find("div", isArea).style.background, `linear-gradient(to right, rgba(${rgb}, 0), rgba(${rgb}, 1))`);
        // a style sheet would color the bars of all open pickers
        assert.ok(bar.render().every(({ type }) => type !== "style"));
    }
});

test("only the left button moves a handle, and only as long as it is pressed", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const [name, index] of [["HSVPicker", 0], ["HSVPicker", 1], ["OpacityPicker", 0]]) {
        const { colors, picker, steps } = pick(t, name, [0, 15, 250, 50]);
        const parts = picker.render().filter(({ props }) => props.handleColorUpdate !== undefined);
        const area = drawPart(t, parts[index]).find("div", isArea);
        const oldListeners = listenerCount("mousemove");
        for (const button of [1, 2]) area.onMouseDown({ ...at(100, 100), button });
        assert.deepEqual([colors.length, steps(), listenerCount("mousemove")], [0, 0, oldListeners], name);
        area.onMouseDown(at(100, 100));
        // the page has not seen the release
        for (const x of [20, 40]) fire("mousemove", { ...at(x, x), buttons: 0 });
        assert.deepEqual([colors.length, steps(), listenerCount("mousemove")], [1, 1, oldListeners], name);
    }
});

test("the square keeps the hue, and the hue bar keeps saturation and brightness", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { rgb2hsv } = require("../dist/rendererProcess/helperWidgets/ColorPicker/Helper");
    const rgb = [0, 15, 250, 100];
    const [hue, saturation, brightness] = rgb2hsv(rgb);
    for (const [index, move] of [[0, at(150, 80)], [1, at(30)]]) {
        const { colors, picker, steps } = pick(t, "HSVPicker", rgb);
        const parts = picker.render().filter(({ props }) => props.setHsv !== undefined);
        const states = [];
        const part = drawPart(t, { type: parts[index].type, props: { ...parts[index].props, setHsv: hsv => states.push(hsv) } });
        part.find("div", isArea).onMouseDown(at(200, 0));
        fire("mousemove", move);
        fire("mouseup", move);
        assert.equal(steps(), 1);
        assert.equal(colors.length, 2);
        for (const hsv of states) {
            if (index === 0) assert.equal(hsv[0], hue);
            else assert.deepEqual(hsv.slice(1, 3), [saturation, brightness]);
        }
        if (index === 0) assert.deepEqual(states[0], [hue, 100, 100, 100]);
    }
});

test("a picker that goes away in the middle of a drag leaves the color as it is", t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const [name, index] of [["HSVPicker", 0], ["HSVPicker", 1], ["OpacityPicker", 0]]) {
        const { colors, picker, steps } = pick(t, name, [0, 15, 250, 50]);
        const parts = picker.render().filter(({ props }) => props.handleColorUpdate !== undefined);
        const area = drawPart(t, parts[index]).find("div", isArea);
        area.onMouseDown(at(100, 100));
        assert.equal(colors.length, 1);
        // React clears the ref when it removes the element
        area.ref.current = null;
        fire("mousemove", at(20, 20));
        fire("mouseup");
        assert.equal(colors.length, 1, `${name} ${index}`);
        assert.equal(steps(), 1);
    }
});

test("a preset color is applied once", t => {
    // the window gets them from the main process
    const name = "Red", otherName = "Blue", color = [255, 0, 0, 57];
    Object.assign(presetColors, { [name]: color, [otherName]: [0, 0, 255, 100] });
    const { history } = label();
    const start = history.getCurrentTdlIndex();
    const colors = [], selected = [];
    const click = selectedColorName => mount(t, built("PresetColor").type, {
        colorName: name, selectedColorName, setSelectedColorName: value => selected.push(value), setOveredColorName() {},
        handleColorUpdate: value => {
            colors.push(value);
            require("../dist/rendererProcess/global/GlobalVariables").g_widgets1.getWidget("Label_1").getStyle().backgroundColor = rgbaArrayToRgbaStr(value);
        },
    }).render().find(({ props }) => props.onClick !== undefined).props.onClick();
    click(otherName);
    click(name);
    assert.deepEqual(colors, [color]);
    assert.deepEqual(selected, [name]);
    assert.equal(history.getCurrentTdlIndex() - start, 1);
});
