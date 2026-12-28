import { calcSize } from "../../common/calcSize";
import type { ChannelSample } from "../../common/Epics";
import { mergePvaData } from "../../common/mergePvaData";

/** About 100 CA numbers, which is far more than arrive before the answer of a server that works. See calcSize(). */
const MAX_SIZE = 1000;

type type_waitingSample = { sample: ChannelSample, size: number, isAfterGap: boolean };

/**
 * The first samples of a CA or PVA channel whose server was away. They wait until its state names, units, limits and type
 * are read again, because with the old ones they could mean something else.
 */
export class WaitingSamples {
    private samples: type_waitingSample[] = [];
    private size = 0;
    /** The channel was lost again while samples were waiting, so these are missing before its next one. */
    private isIncomplete = false;

    isEmpty() {
        return this.samples.length === 0;
    }

    /** @param gaps some samples are missing right before the ones with these indices */
    add(samples: ChannelSample[], gaps: number[] = []) {
        for (const [index, sample] of samples.entries()) {
            const size = calcSize(sample);
            this.samples.push({ sample, size, isAfterGap: this.isIncomplete || gaps.includes(index) });
            this.isIncomplete = false;
            this.size += size;
            while (this.size > MAX_SIZE && this.samples.length > 1) this.combineOldest();
        }
    }

    /** A PVA update has only the fields that have changed, so the oldest sample cannot just be dropped. */
    private combineOldest() {
        const [first, second] = this.samples.splice(0, 2);
        const sample = mergePvaData(undefined, first.sample, second.sample) as ChannelSample;
        const size = calcSize(sample);
        this.samples.unshift({ sample, size, isAfterGap: true });
        this.size += size - first.size - second.size;
    }

    /** They can be read now. The gaps are the indices of the samples right before which some are missing. */
    take() {
        const { samples } = this;
        this.samples = [];
        this.size = 0;
        return {
            samples: samples.map(({ sample }) => sample),
            gaps: samples.flatMap(({ isAfterGap }, index) => isAfterGap ? [index] : []),
        };
    }

    /** Whether samples are missing before the next one, which does not have to wait. It is told only once. */
    takeGap() {
        const { isIncomplete } = this;
        this.isIncomplete = false;
        return isIncomplete;
    }

    /** The channel is lost again, and nobody will know what these samples mean. */
    clear() {
        this.isIncomplete ||= !this.isEmpty();
        this.samples = [];
        this.size = 0;
    }
}
