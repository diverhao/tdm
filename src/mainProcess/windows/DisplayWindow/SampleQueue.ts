import type { ChannelBatch, ChannelSample } from "../../../common/Epics";
import { Log } from "../../../common/Log";

/** Milliseconds between two batches. */
const PERIOD = 100;

/** The same while the receiver is not ready, so that it does not wait longer than necessary. */
const RETRY_PERIOD = 20;

/** The size of all samples that wait while the receiver is not ready, for example about 4500 CA numbers. Later they are one message. */
const MAX_WAITING_SIZE = 50_000;

/** A sample above this size is an image or a long waveform. */
const LARGE_SAMPLE_SIZE = 1000;

/** A number has the size 1, the name of a field too. That is about 10 bytes in a message. */
const calcSize = (data: unknown): number => {
    if (typeof data === "string") return 1 + Math.floor(data.length / 10);
    if (typeof data !== "object" || data === null) return 1;
    // the elements of an array have the same type
    if (Array.isArray(data) && typeof data[0] !== "object" && typeof data[0] !== "string") return data.length;
    const items = Object.values(data);
    return items.reduce<number>((size, item) => size + calcSize(item), Array.isArray(data) ? 0 : items.length);
};

/** The PVs with numbers and short texts, and then the ones with images and long waveforms, if there are any. */
export const splitBySize = (batch: ChannelBatch): ChannelBatch[] => {
    const entries = Object.entries(batch);
    const isLarge = new Set(entries.filter(([, samples]) => calcSize(samples.at(-1)) > LARGE_SAMPLE_SIZE).map(([key]) => key));
    if (isLarge.size === 0 || isLarge.size === entries.length) return [batch];
    return [false, true].map(large => Object.fromEntries(entries.filter(([key]) => isLarge.has(key) === large)));
};

/** For the PVs with missing samples: some are missing right before the samples with these indices in the batch. */
export type type_SampleGaps = Record<string, number[]>;

/** The window or the script that gets the samples. */
interface Receiver {
    /** Samples that are sent while this is false would be lost, or would pile up in the memory. */
    isReady(): boolean;
    /** Its connection is lost. It calls repeat() when it is back, so it is not asked again and again until then. */
    isAway?(): boolean;
    send(batch: ChannelBatch, incomplete: type_SampleGaps): void;
    getPresentSample(key: string): ChannelSample | undefined;
}

/** Collects the samples of all PVs for one receiver and sends them together, in their order. */
export class SampleQueue {
    private samples: ChannelBatch = {};
    /** Where the servers have left out samples. */
    private gaps: type_SampleGaps = {};
    /** The size of the first `count` waiting samples of a PV. It is only known while the receiver is not ready. */
    private readonly sizes = new Map<string, { count: number; size: number }>();
    /** There are new samples since the last call of postpone(). */
    private hasNewSamples = false;
    /** Only the present sample of these is sent, because the receiver was not ready for all of them. */
    private readonly outdated = new Set<string>();
    /** How many samples of a PV were not sent, because the receiver was not ready. A gap counts as one. */
    private readonly numUnsent = new Map<string, number>();
    /** These PVs were lost before all their samples were sent, so some are missing before their next one. */
    private readonly unfinished = new Set<string>();
    private timer?: NodeJS.Timeout;
    private immediate?: NodeJS.Immediate;

    constructor(private readonly receiver: Receiver) {}

    /** @param isAfterGap the server has left out samples between the last one and this one */
    add(key: string, sample: ChannelSample, isAfterGap = false) {
        const samples = this.samples[key] ??= [];
        if (this.unfinished.delete(key)) isAfterGap = true;
        // the update of a PVA structure has only the fields that have changed, and the ones before it were dropped
        if (this.outdated.has(key)) sample = this.receiver.getPresentSample(key) ?? sample;
        if (isAfterGap) (this.gaps[key] ??= []).push(samples.length);
        samples.push(sample);
        this.hasNewSamples = true;
        this.schedule();
    }

    /**
     * Send the present sample again, for example because messages were lost.
     *
     * @param numUnsent how many samples the receiver has not taken
     */
    repeat(key: string, numUnsent = 0) {
        this.outdated.add(key);
        this.countUnsent(key, numUnsent);
        this.schedule();
    }

    private countUnsent(key: string, count: number) {
        if (count > 0) this.numUnsent.set(key, (this.numUnsent.get(key) ?? 0) + count);
    }

    remove(key: string) {
        this.drop(key);
        this.outdated.delete(key);
        this.numUnsent.delete(key);
        this.unfinished.delete(key);
    }

    private drop(key: string) {
        delete this.samples[key];
        delete this.gaps[key];
        this.sizes.delete(key);
    }

    /** This PV is lost. The samples that arrived before still count, for example on a plot. */
    finish(key: string) {
        this.flushBefore(key);
        const isIncomplete = this.samples[key] !== undefined || this.numUnsent.has(key);
        this.remove(key);
        if (isIncomplete) this.unfinished.add(key);
    }

    /** Send the waiting samples of this PV, because another message about it follows, which does not wait. */
    flushBefore(key: string) {
        if (this.samples[key] === undefined) return;
        if (this.receiver.isReady()) {
            this.flush();
        } else if (!this.receiver.isAway?.() && !this.outdated.has(key) && this.measure(key) <= MAX_WAITING_SIZE) {
            const { samples: { [key]: samples }, gaps: { [key]: gaps } } = this;
            this.drop(key);
            this.send({ [key]: samples }, gaps === undefined ? {} : { [key]: gaps });
        }
    }

    /** There is no timer while nothing changes. All queues send at the same time, so the computer wakes up once. */
    private schedule(period = PERIOD) {
        this.timer ??= setTimeout(this.flush, Math.ceil(period - performance.now() % period));
    }

    /** Do not wait for the end of the period, but let the other PVs that arrive now come along. */
    flushSoon() {
        this.immediate ??= setImmediate(this.flush);
    }

    flush = () => {
        this.stop();
        if (!this.receiver.isReady()) {
            this.postpone();
            return;
        }
        const { samples: batch, gaps } = this;
        this.samples = {};
        this.gaps = {};
        this.sizes.clear();
        for (const key of this.outdated) {
            const sample = this.receiver.getPresentSample(key);
            const samples = batch[key] ?? [];
            const numUnsent = this.numUnsent.get(key) ?? 0;
            if (sample === undefined) {
                // the PV is lost, these are its last samples
                if (samples.length > 0 && numUnsent > 0) gaps[key] = [0, ...(gaps[key] ?? []).filter(index => index > 0)];
                continue;
            }
            // the last one of them is the present sample
            if (numUnsent + samples.length + (gaps[key]?.length ?? 0) > 1) gaps[key] = [0];
            batch[key] = [sample];
        }
        this.outdated.clear();
        this.numUnsent.clear();
        if (Object.keys(batch).length > 0) this.send(batch, gaps);
    };

    private send(batch: ChannelBatch, gaps: type_SampleGaps) {
        try {
            this.receiver.send(batch, gaps);
        } catch (error) {
            Log.error("Cannot send channel data", error);
        }
    }

    /** The size of the waiting samples of a PV. Each sample is looked at once. */
    private measure(key: string): number {
        const samples = this.samples[key];
        let { count, size } = this.sizes.get(key) ?? { count: 0, size: 0 };
        if (count === samples.length) return size;
        for (; count < samples.length; count++) size += 1 + calcSize(samples[count]);
        this.sizes.set(key, { count, size });
        return size;
    }

    /** The receiver is not ready. The samples wait for it. If they are too many, the PVs with the most data get only their present sample later. */
    private postpone() {
        const isAway = this.receiver.isAway?.() ?? false;
        if (isAway || this.hasNewSamples) this.limitSamples(isAway ? 0 : MAX_WAITING_SIZE);
        this.hasNewSamples = false;
        // all waiting samples have been measured
        if (!isAway && (this.outdated.size > 0 || this.sizes.size > 0)) this.schedule(RETRY_PERIOD);
    }

    private limitSamples(maxSize: number) {
        const sizes = Object.keys(this.samples).map(key => ({ key, size: this.measure(key) }));
        let totalSize = sizes.reduce((sum, { size }) => sum + size, 0);
        if (totalSize > maxSize) sizes.sort((a, b) => b.size - a.size);
        for (const { key, size } of sizes) {
            if (totalSize <= maxSize && !this.outdated.has(key)) continue;
            totalSize -= size;
            this.outdated.add(key);
            this.countUnsent(key, this.samples[key].length + (this.gaps[key]?.length ?? 0));
            this.drop(key);
        }
    }

    stop() {
        clearTimeout(this.timer);
        clearImmediate(this.immediate);
        this.timer = undefined;
        this.immediate = undefined;
    }
}
