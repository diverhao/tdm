import { ChannelBatch, isInternalChannelData, verifyDbrData } from "../../common/Epics";
import type { IpcMainProcToDispWin } from "../../common/types/IpcEventArgType";
import { ChannelState } from "../global/GlobalVariables";
import { CaChannel } from "./CaChannel";
import type { ChannelsManager, RendererChannel } from "./ChannelsManager";
import { GlbChannel } from "./GlbChannel";
import { LocChannel } from "./LocChannel";
import { PvaChannel } from "./PvaChannel";

type Register = <K extends keyof IpcMainProcToDispWin>(event: K, handler: (data: IpcMainProcToDispWin[K]) => void) => void;
type Reply = { channelName: string; ioId?: number };

/**
 * Bind once per IPC client. A TDL reload replaces the Root, so resolve the
 * current registry when a reply arrives, and check the request's original owner.
 */
export function registerChannelUpdates(
    on: Register,
    current: () => ChannelsManager | undefined,
    mapWidgetData: (key: string, data: ChannelBatch) => void,
    scheduleFrame: (callback: () => void) => void = callback => window.requestAnimationFrame(callback),
) {
    // Each metadata response arrives separately. Copying the entire widget
    // registry on every reply makes a large display quadratic to open.
    let scheduled: ChannelsManager | undefined;
    const redraw = (manager: ChannelsManager) => {
        if (scheduled === manager) return;
        scheduled = manager;
        scheduleFrame(() => {
            if (scheduled !== manager) return;
            scheduled = undefined;
            if (current() === manager) manager.getRoot().flushWidgets(["GroupSelection2"]);
        });
    };

    const reply = (data: Reply, update: (channel: RendererChannel) => unknown) => {
        const manager = current();
        if (!manager) return;
        const channel = manager.channelForReply(data.channelName, data.ioId);
        if (!channel) return;
        const result = update(channel);
        manager.finishRequest(data.ioId, result);
        if (result === undefined) return;
        const widgets = manager.getRoot().getWidgetsManager();
        for (const key of channel.getWidgetKeys()) widgets.markForRedraw(key);
        redraw(manager);
    };

    on("ca-get-result", data => reply(data, channel => {
        if (!(channel instanceof CaChannel)) return;
        channel.handleGetResult(data.newDbrData);
        return data.newDbrData;
    }));
    on("ca-get-meta-result", data => reply(data, channel => {
        if (!(channel instanceof CaChannel)) return;
        channel.handleGetMetaResult(data.newDbrGrData, data.serverAddr, data.dataType, data.dataCount, data.accessRight);
        return true;
    }));
    on("pva-get-result", data => reply(data, channel => {
        if (!(channel instanceof PvaChannel)) return;
        channel.handlePvaGetResult(data.pvaData);
        return data.pvaData;
    }));
    on("pva-get-meta-result", data => reply(data, channel => {
        if (!(channel instanceof PvaChannel)) return;
        channel.handlePvaGetMetaResult(data.pvaType, data.accessRight, data.serverAddr);
        return true;
    }));
    const internal = (data: IpcMainProcToDispWin["ia-get-result"], meta: boolean) => reply(data, channel => {
        if (!(channel instanceof LocChannel || channel instanceof GlbChannel)) return;
        const { secondsSinceEpoch, nanoSeconds, enumChoices, value } = data;
        channel.handleGetResult(secondsSinceEpoch, nanoSeconds, enumChoices, value);
        return meta ? true : { secondsSinceEpoch, nanoSeconds, enumChoices, value };
    });
    on("ia-get-result", data => internal(data, false));
    on("ia-get-meta-result", data => internal(data, true));
    on("channel-io-result", ({ channelName, ioId, success }) => {
        const manager = current();
        if (manager?.channelForReply(channelName, ioId)) manager.finishRequest(ioId, success || undefined);
    });
    on("channel-disconnected", data => reply(data, channel => {
        channel.setState(ChannelState.NOT_CONNECTED);
        return true;
    }));

    on("new-channel-data", ({ newDbrData }) => {
        const manager = current();
        if (!manager) return;
        const widgets = manager.getRoot().getWidgetsManager();
        const affected = new Map<string, ChannelBatch>();
        for (const [name, samples] of Object.entries(newDbrData)) {
            const channel = manager.getChannel(name);
            if (!channel) continue;
            let updated = false;
            for (const data of samples) {
                if (channel instanceof CaChannel && verifyDbrData(data)) {
                    channel.handleGetResult(data);
                } else if ((channel instanceof LocChannel || channel instanceof GlbChannel) && isInternalChannelData(data)) {
                    channel.handleMonitorResult(data.secondsSinceEpoch, data.nanoSeconds, data.enumChoices, data.value);
                } else if (channel instanceof PvaChannel) {
                    channel.handlePvaGetResult(data);
                } else {
                    continue;
                }
                updated = true;
            }
            if (updated) {
                for (const key of channel.getWidgetKeys()) {
                    let batch = affected.get(key);
                    if (!batch) {
                        batch = {};
                        affected.set(key, batch);
                    }
                    batch[name] = samples;
                }
            }
        }
        // Update caches first. Multi-channel plots see a consistent batch and redraw once.
        if (affected.size === 0) return;
        for (const [key, batch] of affected) {
            widgets.markForRedraw(key);
            mapWidgetData(key, batch);
        }
        redraw(manager);
    });
}
