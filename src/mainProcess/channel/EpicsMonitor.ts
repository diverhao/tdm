import { type ChannelMonitor, ChannelMonitor_STATES, Channel_STATES } from "epics-tca";
import type { ChannelSample } from "../../common/Epics";
import { Log } from "../../common/Log";
import type { ChannelListener } from "./ChannelAgentsManager";
import { ANSWER_TIMEOUT } from "./EpicsConnection";

/** Seconds until a refused subscription is requested again: after the first, second ... refusal. The last one is used from then on. */
const RETRY_DELAYS = [5, 10, 30, 60, 300];

/** Without a server a subscription has failed, too, but then the library requests it again when the server is back. */
const isRefused = (monitor: ChannelMonitor | undefined) =>
    monitor?.getState() === ChannelMonitor_STATES.FAILED && monitor.getChannel().getState() === Channel_STATES.CREATED;

/** @param onCreated gets the subscription before its first value, if this may take long */
type Start = (onCreated: (monitor: ChannelMonitor) => void) => Promise<ChannelMonitor | undefined>;

/** Fan out one CA or PVA subscription to the windows and scripts that requested it. */
export class EpicsMonitor {
    private readonly listeners = new Set<ChannelListener>();
    /**
     * The listeners that wait for the first value: true when there is one, false if the subscription is refused, and undefined
     * for a listener that has left. The value may never come, and must not keep the closed windows until then.
     */
    private readonly waiting = new Map<ChannelListener, PromiseWithResolvers<boolean | undefined>>();
    private isStarting = false;
    /** It waits for its first value. */
    private starting?: ChannelMonitor;
    private active?: ChannelMonitor;
    private refusals = 0;
    /** The next request after a refusal. */
    private retry?: { now: () => void, timer: NodeJS.Timeout };
    /** All that is known about the PV now, undefined while it is disconnected. */
    private present?: ChannelSample;
    private revision = 0;
    private closed = false;

    private waitForStart(listener: ChannelListener, start: Start) {
        const request = this.waiting.get(listener) ?? Promise.withResolvers<boolean | undefined>();
        this.waiting.set(listener, request);
        if (!this.isStarting) {
            this.isStarting = true;
            void this.open(start).then(monitor => {
                this.isStarting = false;
                for (const { resolve } of this.waiting.values()) resolve(monitor !== undefined);
                this.waiting.clear();
            });
        }
        return request.promise;
    }

    private async open(start: Start) {
        try {
            const monitor = await start(created => { this.starting = created; });
            if (this.closed || isRefused(monitor)) {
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
     * A subscription that is lost with its IOC stays: the library subscribes again when the IOC is back. One that the
     * server refuses is requested again after a while, or when the IOC was restarted.
     *
     * @param start waits until the PV is connected
     *
     * @param read read the present value for a listener that joins an existing subscription. Without it the listener
     * gets the present sample.
     */
    async subscribe(listener: ChannelListener, start: Start, read?: () => Promise<ChannelSample | undefined>) {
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
            const started = this.waitForStart(listener, start);
            // The metadata of a CA PV has a value, too. It must not look like a live one if the server sends nothing.
            const timer = read && setTimeout(() => {
                if (this.listeners.has(listener)) listener.onDisconnect();
            }, ANSWER_TIMEOUT * 1000);
            const isStarted = await started;
            clearTimeout(timer);
            if (isStarted === undefined || !this.listeners.has(listener)) return false;
            if (!isStarted) {
                if (read) listener.onDisconnect();
                this.retryLater(start, read);
                return true;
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
            if (needsRead()) {
                // It may be newer than the last update, which is not sent for a small change.
                this.present = sample ?? this.present;
                if (this.present !== undefined) listener.onData(this.present);
            }
        }
        return this.listeners.has(listener);
    }

    private retryLater(start: Start, read?: () => Promise<ChannelSample | undefined>) {
        if (this.retry !== undefined) return;
        const delay = RETRY_DELAYS[Math.min(this.refusals++, RETRY_DELAYS.length - 1)];
        const now = () => {
            clearTimeout(this.retry?.timer);
            this.retry = undefined;
            for (const listener of this.listeners) void this.subscribe(listener, start, read);
        };
        this.retry = { now, timer: setTimeout(now, delay * 1000) };
    }

    /**
     * @param present the sample together with what is still valid from the previous ones
     * @param isAfterGap the server has left out samples between the last one and this one
     */
    publish(sample: ChannelSample, present = sample, isAfterGap = false) {
        this.revision++;
        this.present = present;
        for (const listener of this.listeners) listener.onData(sample, isAfterGap);
    }

    /** The PV may come back with other fields, and its first update has all of them. */
    disconnected() {
        this.present = undefined;
        if (this.retry !== undefined) {
            // the server may accept the subscription when it is back
            this.refusals = 0;
            this.retry.now();
        }
    }

    getPresentSample = () => this.present;

    unsubscribe(listener: ChannelListener) {
        this.listeners.delete(listener);
        this.waiting.get(listener)?.resolve(undefined);
        this.waiting.delete(listener);
    }

    close() {
        this.closed = true;
        this.listeners.clear();
        clearTimeout(this.retry?.timer);
        this.starting?.destroyHard();
        this.active?.destroyHard();
        this.active = undefined;
        this.present = undefined;
    }
}
