import { isIaValue } from "../../common/Epics";
import type { type_IaValue, type_local_channel_data } from "../../common/Epics";
import type { ChannelAgentsManager, ChannelListener } from "./ChannelAgentsManager";
import { internalChannelSample } from "./internalChannelSample";

/** A local value belongs to one window. Its scoped key stays in the main process. */
export class LocalChannelAgent {
    private readonly windows = new Set<ChannelListener>();
    private readonly subscribers = new Set<ChannelListener>();
    private data?: type_local_channel_data;
    private readonly name: string;

    constructor(private readonly manager: ChannelAgentsManager, name: string, readonly windowId: string) {
        this.name = LocalChannelAgent.scopedName(name, windowId);
    }

    static scopedName(name: string, windowId: string) {
        return `${name}@window_${windowId}`;
    }

    getChannelName = () => this.name;

    attach(listener: ChannelListener) {
        this.windows.add(listener);
    }

    detach(listener: ChannelListener) {
        this.subscribers.delete(listener);
        if (!this.windows.delete(listener) || this.windows.size) return;
        this.manager.removeChannelAgent(this);
        this.data = undefined;
    }

    get(initialValue: type_IaValue = 0, enumChoices: string[] = []) {
        this.data ??= internalChannelSample(initialValue, enumChoices);
        return this.data;
    }

    getPresentSample = () => this.data;

    put(value: type_IaValue, process = false) {
        if (!isIaValue(value)) return false;
        const old = this.get();
        if (!old) return false;

        // A .PROC write publishes the stored value again.
        if (process) value = old.value;
        else if (old.enumChoices.length && typeof value === "string") value = old.enumChoices.indexOf(value);
        if (!process && value === old.value) return true;

        const sample = internalChannelSample(value, old.enumChoices, old);
        if (!sample) return false;
        this.data = sample;
        for (const subscriber of this.subscribers) subscriber.onData(sample);
        return true;
    }

    async createMonitor(listener: ChannelListener) {
        const data = this.get();
        if (!data) return false;
        if (!this.subscribers.has(listener)) {
            this.subscribers.add(listener);
            listener.onData(data);
        }
        return true;
    }
}
