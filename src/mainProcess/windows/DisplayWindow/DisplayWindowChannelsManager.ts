import * as os from "os";
import { ChannelBatch, ChannelSample, isIaValue, type_IaValue, type_pva_value, type_pva_value_pv_request } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import type { ChannelListener, DisplayChannelAgent } from "../../channel/ChannelAgentsManager";
import { CaChannelAgent } from "../../channel/CaChannelAgent";
import { PvaChannelAgent } from "../../channel/PvaChannelAgent";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

type User = "renderer" | "script";
interface Binding {
    agent: DisplayChannelAgent;
    listener: ChannelListener;
    users: Set<User>;
    pending: number;
}

/** A window can have both widgets and an attached script using the same PV. */
export class DisplayWindowChannelsManager {
    private readonly bindings = new Map<string, Binding>();
    private interval?: NodeJS.Timeout;
    private updates: ChannelBatch = {};
    private closed = false;

    constructor(private readonly window: DisplayWindowAgent) {}

    private get agents() {
        return this.window.getWindowAgentsManager().getMainProcess().getChannelAgentsManager();
    }

    startChannelsDataInterval = () => {
        if (!this.interval && !this.closed) {
            this.interval = setInterval(this.flushNewChannelData, 100);
        }
    };

    flushNewChannelData = () => {
        if (Object.keys(this.updates).length) {
            const newDbrData = this.updates;
            this.updates = {};
            this.window.sendFromMainProcess("new-channel-data", { newDbrData });
        }
    };

    private bind(key: string): Binding | undefined {
        if (this.closed) return undefined;
        const existing = this.bindings.get(key);
        if (existing) return existing;
        const agent = this.agents.createChannelAgent(key, this.window.getId());
        if (!agent) return undefined;
        const listener: ChannelListener = {
            onData: sample => {
                // epics-tca mutates its DBR cache in place between callbacks.
                (this.updates[key] ??= []).push(structuredClone(sample));
            },
            onDisconnect: () => {
                delete this.updates[key];
                this.window.sendFromMainProcess("channel-disconnected", { channelName: key });
            },
        };
        const binding: Binding = { agent, listener, users: new Set(), pending: 0 };
        this.bindings.set(key, binding);
        agent.attach(listener);
        return binding;
    }

    /**
     * Keep transient requests alive until they settle. Metadata and monitors
     * retain the binding until explicit release, including during a pending search.
     */
    private async use<T>(key: string, operation: (binding: Binding) => Promise<T | undefined>, user?: User) {
        const binding = this.bind(key);
        if (!binding) return undefined;
        const added = user && !binding.users.has(user);
        if (user) binding.users.add(user);
        binding.pending++;
        let success = false;
        try {
            const result = await operation(binding);
            if (this.bindings.get(key) !== binding) return undefined;
            success = result !== undefined;
            return result;
        } catch (error) {
            Log.error("Channel operation failed", key, error);
            return undefined;
        } finally {
            if (user && added && !success) binding.users.delete(user);
            binding.pending--;
            if (!binding.pending && !binding.users.size && this.bindings.get(key) === binding) {
                this.release(key, binding);
            }
        }
    }

    getMeta(key: string, timeout: number, value?: type_IaValue, choices?: string[]) {
        return this.use(key, async ({ agent }) => {
            if (agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent) return agent.getMeta(timeout);
            return agent.get(value, choices);
        }, "renderer");
    }

    get(key: string, timeout: number): Promise<ChannelSample | undefined> {
        return this.use<ChannelSample>(key, async ({ agent }) => {
            if (agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent) return agent.get(timeout);
            return agent.get();
        });
    }

    async put(key: string, value: type_pva_value, valueField?: type_pva_value_pv_request, process = false) {
        const profile = this.window.getWindowAgentsManager().getMainProcess().getProfiles().getSelectedProfile();
        if (!profile || String(profile.getDisablePut()).toLowerCase() === "yes") {
            Log.warn("PUT disabled by profile for", key);
            return false;
        }
        return await this.use(key, async ({ agent }) => {
            if (agent instanceof PvaChannelAgent) {
                return agent.put(value, 1, valueField);
            }
            if (!isIaValue(value)) return false;
            if (agent instanceof CaChannelAgent) {
                Log.info("CA PUT", key, os.hostname());
                return agent.put({ value }, 1);
            }
            return agent.put(value, process);
        }) ?? false;
    }

    monitor(key: string, user: User = "renderer") {
        return this.use(key, async ({ agent, listener }) => {
            return await agent.createMonitor(listener) || undefined;
        }, user);
    }

    removeChannel(key: string, user: User = "renderer") {
        const binding = this.bindings.get(key);
        if (!binding) return;
        binding.users.delete(user);
        if (!binding.users.size) this.release(key, binding);
    }

    private release(key: string, binding: Binding) {
        this.bindings.delete(key);
        delete this.updates[key];
        binding.agent.detach(binding.listener);
    }

    removeAllChannels() {
        for (const [key, binding] of this.bindings) this.release(key, binding);
    }

    handleWindowClosed() {
        this.closed = true;
        clearInterval(this.interval);
        this.removeAllChannels();
    }

    getChannelAgent = (key: string) => this.bindings.get(key)?.agent;
}
