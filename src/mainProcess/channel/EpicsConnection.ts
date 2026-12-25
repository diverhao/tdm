import type { Channel } from "epics-tca";
import { Log } from "../../common/Log";
import type { ChannelAgentsManager } from "./ChannelAgentsManager";
import type { CaChannelAgent } from "./CaChannelAgent";
import type { PvaChannelAgent } from "./PvaChannelAgent";

type NetworkAgent = CaChannelAgent | PvaChannelAgent;

/** A network PV may have several independent PVA field subscriptions. */
export class EpicsConnection {
    private readonly agents = new Set<NetworkAgent>();
    private pending?: Promise<Channel | undefined>;
    private channel?: Channel;

    constructor(
        private readonly manager: ChannelAgentsManager,
        readonly protocol: "ca" | "pva",
        readonly name: string,
    ) {}

    retain(agent: NetworkAgent) {
        this.agents.add(agent);
    }

    release(agent: NetworkAgent) {
        if (!this.agents.delete(agent) || this.agents.size > 0) return;
        this.manager.removeConnection(this);
        // Also cancel a pending search when the last agent goes away.
        const channel = this.channel ?? this.manager.getContext()?.getChannel(this.name, this.protocol);
        if (channel) void channel.destroyHard().catch(error => Log.error(error));
    }

    async connect(agent: NetworkAgent, timeout: number): Promise<Channel | undefined> {
        if (!this.agents.has(agent)) return undefined;
        if (this.channel) return this.channel;
        if (!this.pending) {
            const context = this.manager.getContext();
            if (!context) return undefined;
            this.pending = context.createChannel(this.name, this.protocol, timeout || undefined)
                .then(channel => {
                    if (!channel || !this.agents.size) return undefined;
                    this.channel = channel;
                    channel.destroySoftCallback = () => {
                        for (const owner of this.agents) owner.disconnected();
                    };
                    return channel;
                })
                .finally(() => { this.pending = undefined; });
        }
        const channel = await this.pending;
        return this.agents.has(agent) ? channel : undefined;
    }

    getProperties(channel: Channel) {
        const transport = channel.getTcpTransport();
        return {
            serverAddr: transport ? `${transport.getServerAddress()}:${transport.getServerPort()}` : "",
            accessRight: channel.getAccessRight(),
        };
    }
}
