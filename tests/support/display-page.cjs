// A display window whose widgets, sidebar, undo history and file are real, drawn on the page of browser-page.cjs.
const assert = require("node:assert/strict");
const React = require("react");
const { openDisplay, definitions, editing } = require("./renderer.cjs");
const { openPage } = require("./browser-page.cjs");
const { presetColors } = require("../../dist/common/GlobalVariables");
const globals = require("../../dist/rendererProcess/global/GlobalVariables");
const { ActionHistory } = require("../../dist/rendererProcess/history/ActionHistory");
const { DisplayWindowFile } = require("../../dist/rendererProcess/windows/DisplayWindow/DisplayWindowFile");
const { normalizeWidgetTdl } = require("../../dist/rendererProcess/widgets/WidgetTdl");
const { ChannelNameHint } = require("../../dist/rendererProcess/helperWidgets/ChannelNameHint/ChannelNameHint");

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.resizeTo ??= () => {};
globalThis.getSelection ??= () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0, toString: () => "", removeAllRanges() {} });
// one color for the color picker, the window gets them from the main process
const preset = "rgba(12,34,56,0.78)";
presetColors["Test color"] = [12, 34, 56, 78];

const inputs = ["input", "select", "textarea"];
/** A type that does not exist is a text field in a browser. */
const asTextField = node => node.type === "string" ? Object.defineProperty(node, "type", { get: () => "text", set() {} }) : node;
const isShown = node => node === null || (node.style?.display !== "none" && isShown(node.parentNode));

/**
 * Open a display and draw it.
 *
 * @param t the test context
 * @param widgets widget definitions
 * @param options for openDisplay(), and `client`: more functions of the DisplayWindowClient
 */
function openDisplayPage(t, widgets, { client: functions, ...options } = {}) {
    const display = openDisplay(widgets, { mode: editing, ...options });
    const client = display.root.getDisplayWindowClient();
    const file = new DisplayWindowFile(client);
    const history = new ActionHistory(client);
    // undo and redo make a new Root and draw that one
    let show;
    const Window = () => {
        const [content, setContent] = React.useState(display.root.getElement());
        show = setContent;
        return content;
    };
    Object.assign(client, {
        getDisplayWindowFile: () => file, getActionHistory: () => history, getRoot: () => ({ render: element => show(element) }),
        getChannelNameHint: () => new ChannelNameHint(), getTdlFolder: () => "/displays", getTdlFileName: () => "/displays/a.tdl",
        getWindowTitleType: () => "file-name", updateWindowTitle() {}, getOsType: () => "Darwin", ...functions,
    });
    history.registerAction(true);
    const page = openPage(t, React.createElement(Window));

    const manager = () => globals.g_widgets1;
    /** What is written to the file. */
    const tdl = () => plain(file.generateTdl());
    const select = (...widgetKeys) => page.act(() => {
        for (const key of widgetKeys) manager().getBaseWidget(key).simpleSelect(false);
        manager().getWidgetsSidebar().updateSidebar(true);
    });
    const sidebar = () => page.all("h3")[0].parentNode;
    /** A box that shows a color and opens the color picker. */
    const isColorBox = node => node.style.cursor === "pointer" && node.childNodes.length === 2 && node.childNodes[1].style?.background?.startsWith("rgb(");
    /** All fields that the user can change now: where they are in the sidebar and what they show. */
    const fields = () => {
        const found = [];
        let section = "";
        for (const node of page.all("*", sidebar())) {
            if (node.localName === "b") section = page.text(node);
            const kind = isColorBox(node) ? "color" : node.type === "checkbox" ? "checkbox" : inputs.includes(node.localName) ? node.localName : undefined;
            if (kind === undefined || !isShown(node) || node.readOnly || node.attributes.readonly !== undefined) continue;
            asTextField(node);
            let label = "";
            for (let parent = node.parentNode; label === ""; parent = parent.parentNode) label = page.text(parent);
            found.push({ name: `${section}/${label.replace(/:$/, "")}`, kind, node });
        }
        return found;
    };
    const field = name => {
        const found = fields().find(item => item.name === name);
        assert.ok(found, `the sidebar has no field "${name}"`);
        return found;
    };
    /** Change a field as a user does. A color becomes the preset color. */
    const edit = (name, value) => {
        const { kind, node } = field(name);
        if (kind === "color") {
            page.click(node);
            page.click(page.all("div").find(({ style }) => style.background === "rgb(12, 34, 56)" && style.padding !== undefined));
            page.click(field(name).node);
        } else if (kind === "checkbox") {
            page.click(node);
        } else if (kind === "select") {
            const option = node.options.find(option => option.value === value) ?? assert.fail(`"${name}" has no choice ${value}`);
            page.choose(node, option.textContent);
        } else {
            page.enter(node, value);
            page.leave();
        }
    };
    /** A picture of the sidebar on which the user can click, for example "delete-symbol". */
    const icon = (picture, index = 0) => {
        const found = page.all("img", sidebar()).filter(node => node.src?.includes(picture) || node.attributes.src?.includes(picture));
        assert.ok(found.length > index, `the sidebar has no picture ${picture} ${index}`);
        return found[index];
    };
    const states = [];
    /**
     * Do something that must be exactly one undo step.
     *
     * @returns the places in the file that it has changed, for example "Label_1.style.left"
     */
    const step = action => {
        const before = tdl(), oldSteps = history.getCurrentTdlIndex();
        if (states.length === 0) states.push(before);
        action();
        states.push(tdl());
        assert.equal(history.getCurrentTdlIndex() - oldSteps, 1, "number of undo steps");
        return differences(before, states.at(-1));
    };
    /** Undo all steps one by one, and do them again. */
    const checkUndo = () => {
        for (const state of states.toReversed().slice(1)) {
            page.act(() => file.undo());
            assert.deepEqual(tdl(), state);
        }
        for (const state of states.slice(1)) {
            page.act(() => file.redo());
            assert.deepEqual(tdl(), state);
        }
    };
    /** The file that is written now is valid, and it is the same after it was opened again. */
    const checkSaved = () => {
        const saved = tdl();
        const { Canvas, ...widgets } = structuredClone(saved);
        Object.values(widgets).forEach(widget => definitions.verifyWidgetTdl(normalizeWidgetTdl(widget)));
        const reopened = openDisplay(Object.values(widgets), { mode: editing, canvas: Canvas });
        assert.deepEqual(plain(Object.fromEntries([...reopened.root.getWidgetsManager().getWidgetsForSave()].map(([key, widget]) => [key, widget.getTdlCopy(false)]))), saved);
    };
    return {
        ...display, page, file, history, client, select, sidebar, fields, field, edit, icon, tdl, step, checkUndo, checkSaved,
        get: key => manager().getBaseWidget(key),
        numSteps: () => history.getCurrentTdlIndex(), manager,
    };
}

/**
 * The contents of a file without what is no edit: the names that Groups and Repeaters give to their members are new in
 * each session, and the widgets of closed tabs are hidden.
 */
function plain(tdl) {
    const copy = JSON.parse(JSON.stringify(tdl));
    for (const widget of Object.values(copy)) {
        if (widget.style.display === "none") widget.style.display = "inline-flex";
        if (widget.groupNames) widget.groupNames = widget.groupNames.filter(name => !/^(group_widget|repeater)_group_/.test(name));
    }
    return copy;
}

/** The paths of all values that differ, for example "Label_1.style.left". */
function differences(before, after, path = "") {
    if (Object.is(before, after)) return [];
    const isObject = value => typeof value === "object" && value !== null;
    if (!isObject(before) || !isObject(after) || Array.isArray(before) !== Array.isArray(after)) return [path];
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .flatMap(key => differences(before[key], after[key], path === "" ? key : `${path}.${key}`));
}

const valueAt = (object, path) => path.split(".").reduce((value, key) => value?.[key], object);

module.exports = { openDisplayPage, asTextField, valueAt, preset };
