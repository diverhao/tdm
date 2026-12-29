// The samples of a Data Viewer trace are stored as the points of a staircase line:
//
//     x: t0, t1, t1, t2, t2, now
//     y: v0, v0, v1, v1, v2, v2
//
// The first point is a real sample. After it the points come in pairs: the previous value at the time of
// the next sample, then the sample itself. The last point extends the last value to the present time.
//
// While the PV is not connected, or its archive has no usable value, the value is NaN, which is drawn as a gap.

/**
 * Where the archive gives way to the first live sample. A reply has a requested end time. On an
 * existing staircase the point extending the line to that time can be followed by a synthetic gap.
 */
export function archiveLimit(
    times: number[], values: number[], liveTime: number, liveValue: number | string | undefined,
    end: { endTime: number } | { endPoint: number },
): number {
    const overlap = times.findIndex(time => time >= liveTime);
    const limit = overlap < 0 ? times.length : overlap;
    if (limit === 0) {
        return 0;
    }
    // Only an archive with whole milliseconds that covers the live time can have a rounded copy of the same sample.
    const endTime = "endPoint" in end ? times[end.endPoint] : end.endTime;
    const previous = times[limit - 1];
    if (!(endTime >= liveTime && liveTime - previous < 1 && values[limit - 1] === liveValue && Number.isInteger(previous))) {
        return limit;
    }
    // A bin of a reduced archive can have the sample several times, but another value in this millisecond is a change to keep.
    // On a staircase each sample has two points, its first one still has the value before.
    const step = "endPoint" in end ? 2 : 1;
    let first = limit - step;
    while (first > 0 && times[first - 1] === previous && values[first - 1] === liveValue) {
        first -= step;
    }
    return times[first - 1] === previous ? limit : Math.max(0, first);
}

/**
 * Put archived samples into a trace. They replace the points in the time range that they cover. All other
 * points keep their time and value.
 *
 * @param archiveX Times of the archived samples, ascending
 * @param endTime The archive was asked for the time until then. The last value is not known any longer, so that a gap
 *                begins there if the trace has no value for this time either.
 * @param isReportedGap Whether an archive has told that a gap begins at this time. Any other gap is only the end of the
 *                      time that an archive was asked for, so that the last archived value can go on there.
 * @returns the new x and y data
 */
export function mergeArchiveData(
    x: number[], y: number[], archiveX: number[], archiveY: number[], endTime: number = Infinity, isReportedGap: (time: number) => boolean = () => false,
): [number[], number[]] {
    const size = Math.min(archiveX.length, archiveY.length);
    if (size === 0) {
        return [x, y];
    }
    // the last point of the trace only extends the line, it is not kept in front of the archived samples
    const lastIndex = Math.max(x.length - 1, 0);
    const indexOfFirst = (matches: (time: number) => boolean) => {
        const index = x.findIndex(matches);
        return index === -1 ? x.length : index;
    };
    const begin = Math.min(indexOfFirst(time => time >= archiveX[0]), lastIndex);
    let end = Math.max(begin, indexOfFirst(time => time > archiveX[size - 1]));
    if (end > 0 && endTime > x[end] && x[end + 1] === x[end] && Number.isNaN(y[end + 1]) && !isReportedGap(x[end])) {
        // a gap begins while the last archived value is still known
        end += 2;
    }

    // point by point, because an archive can return more samples than fit into the arguments of one splice() call
    const mergedX = x.slice(0, begin);
    const mergedY = y.slice(0, begin);
    const add = (time: number, value: number) => {
        mergedX.push(time);
        mergedY.push(value);
    };

    if (begin > 0) {
        add(archiveX[0], y[begin - 1]);
    }
    for (let ii = 0; ii < size; ii++) {
        if (ii > 0) {
            add(archiveX[ii], archiveY[ii - 1]);
        }
        add(archiveX[ii], archiveY[ii]);
    }
    const lastValue = archiveY[size - 1];
    if (endTime < x[end] && !Number.isNaN(lastValue) && (end === 0 || Number.isNaN(y[end]))) {
        // nothing is known about the time between
        const gapStart = Math.max(endTime, archiveX[size - 1]);
        add(gapStart, lastValue);
        add(gapStart, NaN);
        add(x[end], NaN);
    } else {
        // the last archived value lasts until the next point
        add(x[end] ?? archiveX[size - 1], lastValue);
    }
    // that replaces the first point of a pair, but the very first point of the trace is a sample of its own
    for (let ii = end === 0 ? 0 : end + 1; ii < x.length; ii++) {
        add(x[ii], y[ii]);
    }
    return [mergedX, mergedY];
}

/**
 * The archived samples of a trace from one time to another one, with those at both times.
 *
 * @param size The number of points before the live ones, see above for their order
 * @returns their times and values
 */
export function findArchivedSamples(x: number[], y: number[], startTime: number, endTime: number, size: number = x.length - 1): [number[], number[]] {
    const times: number[] = [];
    const values: number[] = [];
    for (let ii = 0; ii < size; ii += 2) {
        // a gap at the time of a sample is no sample, the archive was asked for the time until then
        const isEnd = Number.isNaN(y[ii]) && x[ii] === x[ii - 2];
        if (x[ii] >= startTime && x[ii] <= endTime && !isEnd) {
            times.push(x[ii]);
            values.push(y[ii]);
        }
    }
    return [times, values];
}

/**
 * The points that are needed to draw a trace between two times: those in this range and one more on each
 * side, so that the line reaches the edges of the plot.
 *
 * It searches from both ends. A binary search needs sorted times, and the time stamps of a PV can go back.
 *
 * @returns index of the first point, and the index behind the last one
 */
export function findVisiblePoints(x: number[], xMin: number, xMax: number): [number, number] {
    let begin = 0;
    while (begin < x.length && x[begin] < xMin) {
        begin++;
    }
    let end = x.length;
    while (end > begin && x[end - 1] > xMax) {
        end--;
    }
    return [Math.max(begin - 1, 0), Math.min(end + 1, x.length)];
}
