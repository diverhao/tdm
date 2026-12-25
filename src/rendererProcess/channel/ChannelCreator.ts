import { channelPrefixes, ChannelProtocol, parseIaChannelName } from "../../common/Epics";
import { CaChannel } from "./CaChannel";
import type { ChannelsManager, RendererChannel } from "./ChannelsManager";
import { GlbChannel } from "./GlbChannel";
import { LocChannel } from "./LocChannel";
import { PvaChannel } from "./PvaChannel";

/** Own the relationships between a display's channel registry and its widgets. */
export class ChannelCreator {
    constructor(private readonly manager: ChannelsManager) {}

    getChannelsManager = () => this.manager;

    createChannel = (name: string, widgetKey: string): RendererChannel | undefined => {
        const expanded = this.manager.expandName(name);
        const key = this.manager.keyFor(expanded);
        if (!key) return undefined;
        const existing = this.manager.getChannel(key);
        if (existing) {
            existing.addWidgetKey(widgetKey);
            return existing;
        }

        const protocol = this.manager.getProtocol(key);
        const bareName = key.slice(channelPrefixes[protocol].length);
        let channel: RendererChannel;
        if (protocol === ChannelProtocol.CA) {
            channel = new CaChannel(bareName, widgetKey, this.manager);
        } else if (protocol === ChannelProtocol.PVA) {
            channel = new PvaChannel(bareName, widgetKey, this.manager);
        } else {
            const info = parseIaChannelName(expanded);
            if (!info) return undefined;
            info.channelName = bareName;
            channel = protocol === ChannelProtocol.LOC
                ? new LocChannel(info, widgetKey, this.manager)
                : new GlbChannel(info, widgetKey, this.manager);
        }
        this.manager.getChannels().set(key, channel);
        return channel;
    };

    destroyChannel = (name: string, widgetKey: string) => {
        this.manager.findChannel(name)?.destroy(widgetKey);
    };
}
