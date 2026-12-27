import type { WebSocket } from "ws";
import { stringifyChannelData, type ChannelSample } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import { CaChannelAgent } from "../../channel/CaChannelAgent";
import type { ChannelListener, DisplayChannelAgent } from "../../channel/ChannelAgentsManager";
import { PvaChannelAgent } from "../../channel/PvaChannelAgent";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";
import { isReadyForData } from "./DisplayWindowIpc";
import { SampleQueue, splitBySize } from "./SampleQueue";

interface Monitor {
    agent: DisplayChannelAgent;
    listener: ChannelListener;
    /** The names that the script uses for this PV, it expects them in the messages. */
    names: Set<string>;
}

interface Connection {
    monitors: Map<string, Monitor>;
    /** The reads that wait for their answers. */
    reads: Set<Pick<Monitor, "agent" | "listener">>;
    queue: SampleQueue;
}

/** The PVs that the scripts of one display monitor and read. Each script connection gets the PVs that it asked for. */
export class ScriptMonitors {
    private readonly connections = new Map<WebSocket, Connection>();

    constructor(private readonly window: DisplayWindowAgent) {}

    /**
     * @param key normalized name of the PV
     * @param name the name that the script uses
     */
    async monitor(client: WebSocket, key: string, name: string) {
        const { monitors, queue } = this.connect(client);
        const existing = monitors.get(key);
        if (existing) {
            existing.names.add(name);
            return;
        }
        const agent = this.createAgent(key);
        if (!agent) return;
        const listener: ChannelListener = {
            // a PVA server sends only the changed fields, a script cannot know the others
            onData: (sample, isAfterGap) => {
                queue.add(key, agent instanceof PvaChannelAgent ? agent.getPresentSample() ?? sample : sample, isAfterGap);
            },
            onDisconnect: () => queue.finish(key),
            onAccessRight: () => {},
        };
        const monitor = { agent, listener, names: new Set([name]) };
        monitors.set(key, monitor);
        agent.attach(listener);
        const isMonitored = await agent.createMonitor(listener);
        // It may have been released meanwhile.
        if (!isMonitored && monitors.get(key) === monitor) {
            monitors.delete(key);
            agent.detach(listener);
        }
    }

    /** Read a PV once. The widgets of the display may release the same PV meanwhile. */
    async get(client: WebSocket, key: string, timeout: number): Promise<ChannelSample | undefined> {
        const agent = this.createAgent(key);
        if (!agent) return undefined;
        const { reads } = this.connect(client);
        const listener: ChannelListener = { onData: () => {}, onDisconnect: () => {}, onAccessRight: () => {} };
        const read = { agent, listener };
        reads.add(read);
        agent.attach(listener);
        try {
            if (!(agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent)) return agent.get();
            return await agent.get(timeout, listener);
        } catch (error) {
            Log.error("Channel operation failed", key, error);
            return undefined;
        } finally {
            reads.delete(read);
            agent.detach(listener);
        }
    }

    private createAgent(key: string) {
        const agents = this.window.getWindowAgentsManager().getMainProcess().getChannelAgentsManager();
        return agents.createChannelAgent(key, this.window.getId());
    }

    private connect(client: WebSocket) {
        let connection = this.connections.get(client);
        if (!connection) {
            const monitors = new Map<string, Monitor>();
            const reported = new Set<string>();
            const queue: SampleQueue = new SampleQueue({
                isReady: () => isReadyForData(client),
                getPresentSample: key => monitors.get(key)?.agent.getPresentSample(),
                send: (batch, incomplete) => {
                    // a large image can fill the connection, the numbers go before it
                    for (const [key, samples] of splitBySize(batch).flatMap(part => Object.entries(part))) {
                        const gaps = incomplete[key] ?? [];
                        if (!isReadyForData(client)) {
                            // the samples before this one have filled the connection
                            queue.repeat(key, samples.length + gaps.length);
                            continue;
                        }
                        if (gaps.length > 0 && !reported.has(key)) {
                            reported.add(key);
                            Log.warn("Some values of", key, "are missing in a script of display", this.window.getId(),
                                "because it, TDM or the network is too slow. The next value has the mark \"incomplete\".");
                        }
                        for (const channelName of monitors.get(key)?.names ?? []) {
                            for (const [index, sample] of samples.entries()) {
                                const fields = typeof sample === "object" && !Array.isArray(sample) ? sample : { value: sample };
                                const mark = gaps.includes(index) ? { incomplete: true } : {};
                                const dbrDataObj = { [channelName]: { ...fields, channelName, ...mark } };
                                client.send(stringifyChannelData({ command: "MONITOR", dbrDataObj }, { nonFinite: "null" }));
                            }
                        }
                    }
                },
            });
            connection = { monitors, reads: new Set(), queue };
            this.connections.set(client, connection);
        }
        return connection;
    }

    /** The connection of a script is closed. */
    remove(client: WebSocket) {
        const connection = this.connections.get(client);
        if (!connection) return;
        this.connections.delete(client);
        connection.queue.stop();
        for (const { agent, listener } of [...connection.monitors.values(), ...connection.reads]) agent.detach(listener);
        connection.monitors.clear();
    }

    removeAll() {
        for (const client of this.connections.keys()) this.remove(client);
    }
}
