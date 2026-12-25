import type { ChannelMonitor } from "epics-tca";
import type { ChannelSample } from "../../common/Epics";
import { Log } from "../../common/Log";
import type { ChannelListener } from "./ChannelAgentsManager";

/** Fan out one CA or PVA subscription to the windows that requested it. */
export class EpicsMonitor {
    private readonly listeners = new Set<ChannelListener>();
    private pending?: Promise<ChannelMonitor | undefined>;
    private active?: ChannelMonitor;
    private revision = 0;
    private closed = false;

    private async open(start: () => Promise<ChannelMonitor | undefined>) {
        try {
            const monitor = await start();
            if (this.closed) {
                monitor?.destroyHard();
                return undefined;
            }
            this.active = monitor;
            return monitor;
        } catch (error) {
            Log.error("Cannot subscribe to channel", error);
            return undefined;
        }
    }

    async subscribe(
        listener: ChannelListener,
        start: () => Promise<ChannelMonitor | undefined>,
        snapshot: () => Promise<ChannelSample | undefined>,
    ) {
        if (this.closed) return false;
        const joining = (this.active || this.pending) && !this.listeners.has(listener);
        const revision = this.revision;
        this.listeners.add(listener);
        if (!this.active) {
            const pending = this.pending ??= this.open(start);
            const monitor = await pending;
            if (this.pending === pending) this.pending = undefined;
            if (!monitor) {
                this.listeners.delete(listener);
                return false;
            }
        }
        // A new listener needs a snapshot only if it missed the initial event.
        // Never deliver a stale read after a live update or a window closure.
        const needsSnapshot = () => revision === this.revision && this.listeners.has(listener);
        if (joining && needsSnapshot()) {
            try {
                const sample = await snapshot();
                if (sample !== undefined && needsSnapshot()) listener.onData(sample);
            } catch (error) {
                // A failed one-shot read does not invalidate the live subscription.
                Log.warn("Could not read initial channel value", error);
            }
        }
        return this.listeners.has(listener);
    }

    publish(sample: ChannelSample) {
        this.revision++;
        for (const listener of this.listeners) listener.onData(sample);
    }

    unsubscribe(listener: ChannelListener) {
        this.listeners.delete(listener);
    }

    close() {
        this.closed = true;
        this.listeners.clear();
        this.active?.destroyHard();
        this.active = undefined;
    }
}
