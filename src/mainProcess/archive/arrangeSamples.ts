/** The time of an archived sample in ms and its value, or the minimum, maximum and average of a time bin. */
export type type_archivedSample = [number, ...number[]];

/** This difference is not lost in a time of our days, which is a number of about 1.8e12 with 53 bits. */
const smallestTimeStep = 0.0005;

/**
 * Write the samples of an archive as [times, values], in the order of their times. A sample whose time is not valid is
 * left out.
 *
 * The values of a time bin have the same time. Other samples with the same time get times that are a little different, so
 * that they are not taken for a time bin.
 *
 * @param samples they are sorted in place
 */
export const arrangeSamples = (samples: type_archivedSample[]): [number[], number[]] => {
    const times: number[] = [];
    const values: number[] = [];
    let lastTime = -Infinity;
    for (const [sampleTime, ...sampleValues] of samples.filter(([time]) => Number.isFinite(time)).sort(([time1], [time2]) => time1 - time2)) {
        const time = Math.max(sampleTime, lastTime + smallestTimeStep);
        for (const value of sampleValues) {
            times.push(time);
            values.push(value);
        }
        lastTime = time;
    }
    return [times, values];
};
