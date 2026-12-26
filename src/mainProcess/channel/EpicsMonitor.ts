import type { ChannelMonitor } from "../epics-tca";
import type { ChannelSample } from "../../common/Epics";
import { Log } from "../../common/Log";
import type { ChannelListener } from "./ChannelAgentsManager";

/** Fan out one CA or PVA subscription to the windows and scripts that requested it. */
export class EpicsMonitor {
    private readonly listeners = new Set<ChannelListener>();
    private pending?: Promise<ChannelMonitor | undefined>;
    private active?: ChannelMonitor;
    /** All that is known about the PV now, undefined while it is disconnected. */
    private present?: ChannelSample;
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

    /**
     * The listener gets the present value and all updates that follow.
     *
     * A subscription that is lost with its IOC stays: the library subscribes again when the IOC is back.
     *
     * @param read read the present value for a listener that joins an existing subscription. Without it the listener
     * gets the present sample.
     */
    async subscribe(
        listener: ChannelListener,
        start: () => Promise<ChannelMonitor | undefined>,
        read?: () => Promise<ChannelSample | undefined>,
    ) {
        if (this.closed) return false;
        if (!this.listeners.has(listener)) {
            this.listeners.add(listener);
            // Do not wait in between: the next update may have only the changed fields.
            if (!read && this.present !== undefined) listener.onData(this.present);
        } else if (this.active) {
            return true;
        }
        const revision = this.revision;
        if (!this.active) {
            const pending = this.pending ??= this.open(start);
            const monitor = await pending;
            if (this.pending === pending) this.pending = undefined;
            if (!monitor) {
                this.listeners.delete(listener);
                return false;
            }
        }
        // A new listener needs this only if it missed the initial event.
        // Never deliver a stale read after a live update or a window closure.
        const needsRead = () => revision === this.revision && this.listeners.has(listener);
        if (read && needsRead()) {
            let sample: ChannelSample | undefined;
            try {
                sample = await read();
            } catch (error) {
                // A failed one-shot read does not invalidate the live subscription.
                Log.warn("Could not read initial channel value", error);
            }
            sample ??= this.present;
            if (sample !== undefined && needsRead()) listener.onData(sample);
        }
        return this.listeners.has(listener);
    }

    /** @param present the sample together with what is still valid from the previous ones */
    publish(sample: ChannelSample, present = sample) {
        this.revision++;
        this.present = present;
        for (const listener of this.listeners) listener.onData(sample);
    }

    /** The PV may come back with other fields, and its first update has all of them. */
    disconnected() {
        this.present = undefined;
    }

    getPresentSample = () => this.present;

    unsubscribe(listener: ChannelListener) {
        this.listeners.delete(listener);
    }

    close() {
        this.closed = true;
        this.listeners.clear();
        this.active?.destroyHard();
        this.active = undefined;
        this.present = undefined;
    }
}
