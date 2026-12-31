// The widgets of a display window without a browser: the display, its widgets, their rules and the undo history
// are real, the page is a stand-in that draws nothing. PV values are set by the test.
const listeners = new Map();
/** Whether a listener with these options gets an event before the elements do. */
const isCapture = options => options === true || options?.capture === true;
const element = () => ({ style: {}, scrollLeft: 0, scrollTop: 0, remove() {}, appendChild() {}, removeChild() {}, setAttribute() {}, addEventListener() {}, removeEventListener() {} });
globalThis.window = globalThis;
Object.assign(globalThis, {
    location: new URL("http://localhost/DisplayWindow.html"),
    innerWidth: 800, innerHeight: 600,
    addEventListener: (name, listener, options) => {
        listeners.set(name, [...listeners.get(name) ?? [], { listener, isCapture: isCapture(options) }]);
        options?.signal?.addEventListener("abort", () => globalThis.removeEventListener(name, listener, options));
    },
    removeEventListener: (name, listener, options) => listeners.set(name, (listeners.get(name) ?? [])
        .filter(other => other.listener !== listener || other.isCapture !== isCapture(options))),
    getComputedStyle: () => ({}),
    getSelection: () => ({ rangeCount: 0, anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0, toString: () => "", removeAllRanges() {} }),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    FontFace: class { load() { return Promise.resolve(this); } },
});
globalThis.document = {
    fonts: { add() {}, ready: Promise.resolve() }, body: element(), documentElement: element(), activeElement: null,
    createElement: element, getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {},
    // React looks for it to know that this is not a very old browser
    oninput: null,
};
// webpack puts the style sheets into the bundle
require.extensions[".css"] = () => {};
for (const name of ["Element", "HTMLElement", "HTMLInputElement", "HTMLCanvasElement"]) globalThis[name] ??= class {};

const { Log, type_log_levels } = require("../../dist/common/Log");
Log.setLogLevel(type_log_levels.fatal);
// the entry of the page, the widget classes must be loaded in its order
const { DisplayWindowClient } = require("../../dist/rendererProcess/windows/DisplayWindow/DisplayWindowClient");
const { Root } = require("../../dist/rendererProcess/helperWidgets/Root/Root");
const { ChannelNameHint } = require("../../dist/rendererProcess/helperWidgets/ChannelNameHint/ChannelNameHint");
const { Macros } = require("../../dist/common/Macros");
const { ActionHistory } = require("../../dist/rendererProcess/history/ActionHistory");
const { rendererWindowState } = require("../../dist/rendererProcess/windows/DisplayWindow/WindowState");
const definitions = require("../../dist/common/types/type_widget_tdl");

const { editing, operating } = rendererWindowState;

/**
 * Call the listeners that are registered on the window
 *
 * @param phase only those that get the event before the elements ("capture") or after them ("bubble"). They all get the
 * same event object then.
 */
const fire = (name, event = {}, phase = undefined) => listeners.get(name)
    ?.filter(entry => phase === undefined || entry.isCapture === (phase === "capture"))
    .forEach(({ listener }) => { if (!event.isStoppedAtOnce) listener(phase === undefined ? { preventDefault() {}, ...event } : event); });
const listenerCount = name => listeners.get(name)?.length ?? 0;

/** A complete definition of a widget from the fields that matter. */
const widgetTdl = (type, widgetKey, { style, text, ...fields } = {}) => {
    const defaults = structuredClone(definitions[`default${type}Tdl`]);
    return {
        ...defaults, widgetKey, key: widgetKey, ...fields,
        style: { ...defaults.style, ...style }, text: { ...defaults.text, ...text },
    };
};

/**
 * Open a display.
 *
 * @param widgets widget definitions
 * @param values PV values by name, may be changed later. A PV that is not in it is not connected.
 * @param canvas fields of the Canvas
 * @param externalMacros the macros that the user or a button gives to the display
 */
function openDisplay(widgets, { values = {}, mode = operating, canvas = {}, externalMacros = [] } = {}) {
    const tdl = { Canvas: { ...structuredClone(definitions.defaultCanvasTdl), ...canvas } };
    widgets.forEach((widget, index) => tdl[widget?.widgetKey ?? `entry ${index}`] = widget);
    const requests = [];
    const history = new ActionHistory({
        getDisplayWindowFile: () => ({
            generateTdl: () => Object.fromEntries([...root.getWidgetsManager().getWidgetsForSave()]
                .map(([key, widget]) => [key, widget.getTdlCopy(false)])),
        }),
        updateWindowTitle() {},
    });
    const ipcManager = {
        getNewTdlUpdateId: () => 0, isConnected: () => true, getWebSocketClient: () => undefined,
        sendFromRendererProcess: (event, data) => requests.push({ event, data }),
        sendScriptAction: data => requests.push({ event: "window-attached-script", data }),
    };
    const channelNameHint = new ChannelNameHint();
    const client = Object.assign(Object.create(DisplayWindowClient.prototype), {
        getActionHistory: () => history, getIpcManager: () => ipcManager, getWindowId: () => "1-1", getIsUtilityWindow: () => false,
        getTdlFileName: () => "", getContextMenu: () => ({ hideElement() {} }), getPrompt: () => ({ removeConfirmation() {} }),
        getSymbolGallery: () => ({ removeElement() {} }), getProfileEntry: () => undefined, allowPut: () => true,
        generateChannelLookupQuery: () => "", getMainProcessMode: () => "desktop", getChannelNameHint: () => channelNameHint,
    });
    const root = new Root(tdl, client, mode, true, new Macros(externalMacros));
    const channels = root.getChannelsManager();
    channels.getWidgetValue = name => values[name];
    const setMode = newMode => {
        root.getWindowState().setState(newMode);
        for (const key of root.getWidgetsManager().getBaseWidgets().keys()) {
            const widget = root.getWidgetsManager().getBaseWidget(key);
            // the slot of a widget that a Repeater uses as its template
            if (widget === undefined) continue;
            if (newMode === editing) widget.jobsAsEditingModeBegins(); else widget.jobsAsOperatingModeBegins();
            widget.updateAllStyleAndText();
        }
    };
    setMode(mode);
    history.registerAction(true);
    return { root, history, requests, values, setMode, get: key => root.getWidgetsManager().getBaseWidget(key) };
}

module.exports = { editing, operating, definitions, widgetTdl, openDisplay, fire, listenerCount, Log };
