import type { WebSocket } from "ws";
import { stringifyChannelData } from "../../../common/Epics";
import type { ChannelListener, DisplayChannelAgent } from "../../channel/ChannelAgentsManager";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";
import { isReadyForData } from "./DisplayWindowIpc";
import { SampleQueue } from "./SampleQueue";

interface Monitor {
    agent: DisplayChannelAgent;
    listener: ChannelListener;
    /** The names that the script uses for this PV, it expects them in the messages. */
    names: Set<string>;
}

interface Connection {
    monitors: Map<string, Monitor>;
    queue: SampleQueue;
}

/** The PVs that the scripts of one display monitor. Each script connection gets the PVs that it asked for. */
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
        const agents = this.window.getWindowAgentsManager().getMainProcess().getChannelAgentsManager();
        const agent = agents.createChannelAgent(key, this.window.getId());
        if (!agent) return;
        const listener: ChannelListener = {
            onData: sample => queue.add(key, sample),
            onDisconnect: () => queue.remove(key),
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

    private connect(client: WebSocket) {
        let connection = this.connections.get(client);
        if (!connection) {
            const monitors = new Map<string, Monitor>();
            const queue = new SampleQueue({
                isReady: () => isReadyForData(client),
                getPresentSample: key => monitors.get(key)?.agent.getPresentSample(),
                send: batch => {
                    for (const [key, samples] of Object.entries(batch)) {
                        for (const channelName of monitors.get(key)?.names ?? []) {
                            for (const sample of samples) {
                                const fields = typeof sample === "object" && !Array.isArray(sample) ? sample : { value: sample };
                                const dbrDataObj = { [channelName]: { ...fields, channelName } };
                                client.send(stringifyChannelData({ command: "MONITOR", dbrDataObj }, { nonFinite: "null" }));
                            }
                        }
                    }
                },
            });
            connection = { monitors, queue };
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
        for (const { agent, listener } of connection.monitors.values()) agent.detach(listener);
        connection.monitors.clear();
    }

    removeAll() {
        for (const client of this.connections.keys()) this.remove(client);
    }
}
