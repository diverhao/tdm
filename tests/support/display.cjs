const assert = require("node:assert/strict");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { Macros } = require("../../dist/common/Macros");
const { parseChannelData, stringifyChannelData } = require("../../dist/common/Epics");
const {
    isIpcDispWinToMainProcEventName, verifyIpcDispWinToMainProcEvent,
    isIpcMainProcToDispWinEventName, verifyIpcMainProcToDispWinEvent,
} = require("../../dist/common/types/IpcEventArgType");
const { createMain } = require("./main.cjs");
const { DisplayWindowChannel } = require("../../dist/mainProcess/windows/DisplayWindow/DisplayWindowChannel");
const { DisplayWindowChannelsManager } = require("../../dist/mainProcess/windows/DisplayWindow/DisplayWindowChannelsManager");
const { ChannelsManager } = require("../../dist/rendererProcess/channel/ChannelsManager");
const { registerChannelUpdates } = require("../../dist/rendererProcess/channel/ChannelUpdates");
const { WindowState, rendererWindowState } = require("../../dist/rendererProcess/windows/DisplayWindow/WindowState");

// Only transport and the widget tree are substitutes. Both registries, the
// window bindings, event handlers, wire validation and timeouts are real.
function createServer({ main }, id, send) {
    const commands = new Map();
    const agent = {
        getWindowAgentsManager: () => ({ getMainProcess: () => main }),
        getId: () => id,
        getDisplayWindowChannelsManager: () => server,
        getDisplayWindowIpc: () => ({ isReadyForChannelData: () => agent.isConnected, isReadyForSamples: () => agent.isConnected && !agent.isBusy, isInBrowser: () => agent.isInBrowser, getClient: () => agent.client }),
        isInBrowser: false,
        isConnected: true,
        // too much is on the way to it
        isBusy: false,
        // the WebSocket of the page, for the tests that need it
        client: undefined,
        sendFromMainProcess(event, data) {
            assert.ok(isIpcMainProcToDispWinEventName(event), event);
            const payload = parseChannelData(stringifyChannelData(data));
            verifyIpcMainProcToDispWinEvent(event, payload);
            send(event, payload);
        },
    };
    const server = new DisplayWindowChannelsManager(agent);
    const target = new DisplayWindowChannel(agent);
    DisplayWindowChannel.register((name, callback) => {
        assert.ok(isIpcDispWinToMainProcEventName(name), name);
        assert.ok(!commands.has(name), "duplicate command " + name);
        commands.set(name, callback);
    });
    const dispatch = (event, data) => {
        assert.ok(commands.has(event), "unhandled renderer request " + event);
        verifyIpcDispWinToMainProcEvent(event, data);
        return commands.get(event)(target, data);
    };
    return { commands, dispatch, server, agent };
}

function createDisplay(t, shared, id = "1-1", definitions = {}, macroPairs = []) {
    const requests = [], replies = [], redraws = [], replaced = [], missing = [], mapped = [], failures = [];
    const handlers = new Map();
    const macros = new Macros(macroPairs);
    const widgets = new Map(Object.entries(definitions).map(([key, names]) => [
        key, { getChannelNamesLevel3: () => names, getChannelNames: () => names, isHidden: () => false, isChangedByNewData: () => true, handleChannelDisconnected() {} },
    ]));
    const display = {
        allowPut: () => shared.profile.disablePut.toLowerCase() !== "yes",
        getWindowId: () => id, getProfileEntry: shared.profile.getEntry,
        getIpcManager: () => ({
            sendFromRendererProcess(event, data) {
                const payload = JSON.parse(stringifyChannelData(data));
                requests.push({ event, ...payload });
                const result = dispatch(event, payload);
                result?.catch(error => failures.push(error));
            },
        }),
    };
    const root = {
        getInitialMode: () => rendererWindowState.operating,
        getDisplayWindowClient: () => display,
        getWindowState: () => state,
        getWidgetsManager: () => ({
            getCanvasWidget: () => ({ getAllMacros: () => macros }),
            getBaseWidgets: () => widgets,
            getBaseWidget: key => widgets.get(key),
            markForRedraw: key => redraws.push(key),
        }),
        flushWidgets: keys => redraws.push(...keys),
    };
    const state = new WindowState(root);
    const renderer = new ChannelsManager(root);
    const frames = [];
    registerChannelUpdates((name, callback) => {
        assert.ok(isIpcMainProcToDispWinEventName(name), name);
        assert.ok(!handlers.has(name), "duplicate reply " + name);
        handlers.set(name, callback);
    }, () => renderer, (key, name) => replaced.push({ key, name, value: renderer.getWidgetValue(name) }),
        (key, name) => missing.push({ key, name, value: renderer.getWidgetValue(name) }), (key, batch) => mapped.push({ key, batch }), callback => frames.push(callback));
    const { server, dispatch, commands, agent } = createServer(shared, id, (event, data) => {
        replies.push({ event, ...data });
        assert.ok(handlers.has(event), "unhandled reply " + event);
        handlers.get(event)(data);
    });
    const flush = async () => {
        await nextTurn();
        server.flushNewChannelData();
        for (const frame of frames.splice(0)) frame();
        if (failures.length) throw failures[0];
    };
    t.after(async () => {
        renderer.destroyAllChannels();
        server.handleWindowClosed();
        await nextTurn();
        if (failures.length) throw failures[0];
    });
    return { renderer, state, commands, dispatch, server, agent, handlers, requests, replies, redraws, replaced, missing, mapped, flush };
}

module.exports = { createMain, createServer, createDisplay };
