import { ChannelBatch, isInternalChannelData, verifyDbrData } from "../../common/Epics";
import { Log } from "../../common/Log";
import type { IpcMainProcToDispWin } from "../../common/types/IpcEventArgType";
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
 *
 * @param mapReplacedSample called while a channel holds a sample that the next one of the same batch replaces, for
 * widgets that show every sample
 * @param mapMissingSamples called before the channel gets a sample if some are missing before it, for the same widgets
 * @param mapWidgetData called when the channels hold the last samples of a batch. For the channels with missing samples:
 * some are missing right before the samples with these indices
 */
export function registerChannelUpdates(
    on: Register,
    current: () => ChannelsManager | undefined,
    mapReplacedSample: (key: string, channelName: string) => void,
    mapMissingSamples: (key: string, channelName: string) => void,
    mapWidgetData: (key: string, data: ChannelBatch, incomplete: Record<string, number[]>) => void,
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
        for (const key of channel.getWidgetKeys()) {
            // a single read or write also has a key, but no widget that takes its mark away
            if (widgets.getBaseWidget(key)) widgets.markForRedraw(key);
        }
        redraw(manager);
    };

    on("ca-get-result", data => reply(data, channel => {
        if (!(channel instanceof CaChannel)) return;
        // with old metadata the channel must not look connected, so only the caller gets the answer
        if (!channel.hasOldMetadata()) channel.handleGetResult(data.newDbrData);
        return data.newDbrData;
    }));
    on("ca-get-meta-result", data => reply(data, channel => {
        if (!(channel instanceof CaChannel)) return;
        channel.handleGetMetaResult(data.newDbrGrData, data.serverAddr, data.dataType, data.dataCount, data.accessRight);
        handleWaitingSamples(data.channelName, channel);
        return true;
    }));
    on("pva-get-result", data => reply(data, channel => {
        if (!(channel instanceof PvaChannel)) return;
        if (!channel.hasOldMetadata()) channel.handlePvaGetResult(data.pvaData);
        return data.pvaData;
    }));
    on("pva-get-meta-result", data => reply(data, channel => {
        if (!(channel instanceof PvaChannel)) return;
        channel.handlePvaGetMetaResult(data.pvaType, data.serverAddr);
        handleWaitingSamples(data.channelName, channel);
        return true;
    }));
    const internal = (data: IpcMainProcToDispWin["ia-get-result"], meta: boolean) => reply(data, channel => {
        if (!(channel instanceof LocChannel || channel instanceof GlbChannel)) return;
        const { secondsSinceEpoch, nanoSeconds, enumChoices, value, isEmptyTextArray } = data;
        channel.handleGetResult(secondsSinceEpoch, nanoSeconds, enumChoices, value, isEmptyTextArray);
        return meta ? true : { secondsSinceEpoch, nanoSeconds, enumChoices, value };
    });
    on("ia-get-result", data => internal(data, false));
    on("ia-get-meta-result", data => internal(data, true));
    on("channel-io-result", ({ channelName, ioId, success }) => {
        const manager = current();
        if (manager?.channelForReply(channelName, ioId)) manager.finishRequest(ioId, success || undefined);
    });
    on("channel-disconnected", data => reply(data, channel => {
        channel.handleDisconnected();
        const widgets = current()?.getRoot().getWidgetsManager();
        for (const key of channel.getWidgetKeys()) widgets?.getBaseWidget(key)?.handleChannelDisconnected();
        return true;
    }));
    on("channel-access-right", data => reply(data, channel => {
        if (!(channel instanceof CaChannel)) return;
        channel.setAccessRight(data.accessRight);
        return true;
    }));

    /** The metadata of the channel has just been read. */
    const handleWaitingSamples = (name: string, channel: CaChannel | PvaChannel) => {
        const { samples, gaps } = channel.waitingSamples.take();
        if (samples.length > 0) handleSamples({ [name]: samples }, { [name]: gaps });
    };

    const handleSamples = (newDbrData: ChannelBatch, incomplete: Record<string, number[]> = {}) => {
        const manager = current();
        if (!manager) return;
        const affected = new Map<string, ChannelBatch>();
        for (const [name, samples] of Object.entries(newDbrData)) {
            const channel = manager.getChannel(name);
            if (!channel) continue;
            if (channel instanceof CaChannel || channel instanceof PvaChannel) {
                if (channel.hasOldMetadata()) {
                    // A sample has no limits, unit or labels, and those of before may be wrong now. So it waits for the new ones.
                    manager.refreshMetadata(channel, channel.waitingSamples.isEmpty());
                    channel.waitingSamples.add(samples, incomplete[name]);
                    continue;
                }
                // the new metadata can come before the first sample
                if (channel.waitingSamples.takeGap()) incomplete[name] = [0, ...(incomplete[name] ?? [])];
            }
            let updated = false;
            const beforeSample = (index: number) => {
                const isAfterGap = incomplete[name]?.includes(index);
                if (!updated && !isAfterGap) return;
                for (const key of channel.getWidgetKeys()) {
                    try {
                        if (updated) mapReplacedSample(key, name);
                        if (isAfterGap) mapMissingSamples(key, name);
                    } catch (error) {
                        // the other widgets and PVs must still be updated
                        Log.error("Widget", key, "cannot handle the new data", error);
                    }
                }
            };
            for (const [index, data] of samples.entries()) {
                // the IPC schema does not look into the samples
                if (channel instanceof CaChannel && verifyDbrData(data)) {
                    beforeSample(index);
                    channel.handleMonitorResult(data);
                } else if ((channel instanceof LocChannel || channel instanceof GlbChannel) && isInternalChannelData(data)) {
                    beforeSample(index);
                    channel.handleMonitorResult(data.secondsSinceEpoch, data.nanoSeconds, data.enumChoices, data.value, data.isEmptyTextArray);
                } else if (channel instanceof PvaChannel) {
                    beforeSample(index);
                    channel.handlePvaGetResult(data);
                } else {
                    Log.error("Ignored a wrong sample for", name);
                    continue;
                }
                updated = true;
                // a PVA server sends only the changed fields, for example a new alarm
                if (!(channel instanceof PvaChannel) || channel.getPvaFieldData(channel.getValuePvRequest(), data) !== undefined) {
                    manager.handleNewValue(channel);
                }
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
        const widgets = manager.getRoot().getWidgetsManager();
        let isRedrawNeeded = false;
        for (const [key, batch] of affected) {
            const widget = widgets.getBaseWidget(key);
            // a widget on an unselected Group tab is marked when the tab is selected
            if (widget && !widget.isHidden() && widget.isChangedByNewData() !== false) {
                widgets.markForRedraw(key);
                isRedrawNeeded = true;
            }
            try {
                mapWidgetData(key, batch, incomplete);
            } catch (error) {
                // the other widgets of this batch must still be updated
                Log.error("Widget", key, "cannot handle the new data", error);
            }
        }
        if (isRedrawNeeded) redraw(manager);
    };
    on("new-channel-data", ({ newDbrData, incomplete }) => handleSamples(newDbrData, incomplete));
}
