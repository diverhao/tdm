import type { ChannelBatch, ChannelSample } from "../../../common/Epics";
import { Log } from "../../../common/Log";

/** Milliseconds between two batches. */
const PERIOD = 100;

/** The window or the script that gets the samples. */
interface Receiver {
    /** Samples that are sent while this is false would be lost, or would pile up in the memory. */
    isReady(): boolean;
    /** Its connection is lost. It calls repeat() when it is back, so it is not asked again and again until then. */
    isAway?(): boolean;
    /** @param incomplete the PVs that had more samples than these since the last batch */
    send(batch: ChannelBatch, incomplete: string[]): void;
    getPresentSample(key: string): ChannelSample | undefined;
}

/** Collects the samples of all PVs for one receiver and sends them together, in their order. */
export class SampleQueue {
    private samples: ChannelBatch = {};
    /** Only the present sample of these is sent, because the receiver was not ready for all of them. */
    private readonly outdated = new Set<string>();
    /** How many samples of a PV were not sent, because the receiver was not ready. */
    private readonly numUnsent = new Map<string, number>();
    private timer?: NodeJS.Timeout;
    private immediate?: NodeJS.Immediate;

    constructor(private readonly receiver: Receiver) {}

    add(key: string, sample: ChannelSample) {
        (this.samples[key] ??= []).push(sample);
        this.schedule();
    }

    /** Send the present sample again, for example because messages were lost. */
    repeat(key: string) {
        this.outdated.add(key);
        this.schedule();
    }

    remove(key: string) {
        delete this.samples[key];
        this.outdated.delete(key);
        this.numUnsent.delete(key);
    }

    /** This PV is lost. The samples that arrived before still count, for example on a plot. */
    finish(key: string) {
        if (this.samples[key] !== undefined) this.flush();
        this.remove(key);
    }

    /** There is no timer while nothing changes. All queues send at the same time, so the computer wakes up once. */
    private schedule() {
        this.timer ??= setTimeout(this.flush, Math.ceil(PERIOD - performance.now() % PERIOD));
    }

    /** Do not wait for the end of the period, but let the other PVs that arrive now come along. */
    flushSoon() {
        this.immediate ??= setImmediate(this.flush);
    }

    flush = () => {
        this.stop();
        const batch = this.samples;
        this.samples = {};
        if (!this.receiver.isReady()) {
            for (const [key, samples] of Object.entries(batch)) {
                this.outdated.add(key);
                this.numUnsent.set(key, (this.numUnsent.get(key) ?? 0) + samples.length);
            }
            if (this.outdated.size && !this.receiver.isAway?.()) this.schedule();
            return;
        }
        const incomplete: string[] = [];
        for (const key of this.outdated) {
            const sample = this.receiver.getPresentSample(key);
            if (sample === undefined) continue;
            // the last one of them is the present sample
            if ((this.numUnsent.get(key) ?? 0) + (batch[key]?.length ?? 0) > 1) incomplete.push(key);
            batch[key] = [sample];
        }
        this.outdated.clear();
        this.numUnsent.clear();
        if (Object.keys(batch).length === 0) return;
        try {
            this.receiver.send(batch, incomplete);
        } catch (error) {
            Log.error("Cannot send channel data", error);
        }
    };

    stop() {
        clearTimeout(this.timer);
        clearImmediate(this.immediate);
        this.timer = undefined;
        this.immediate = undefined;
    }
}
