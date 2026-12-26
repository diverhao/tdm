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
 * Put archived samples into a trace. They replace the points in the time range that they cover. All other
 * points keep their time and value.
 *
 * @param archiveX Times of the archived samples, ascending
 * @returns the new x and y data
 */
export function mergeArchiveData(x: number[], y: number[], archiveX: number[], archiveY: number[]): [number[], number[]] {
    const size = Math.min(archiveX.length, archiveY.length);
    if (size === 0) {
        return [x, y];
    }
    const indexOfFirst = (matches: (time: number) => boolean) => {
        const index = x.findIndex(matches);
        return index === -1 ? x.length : index;
    };
    const begin = indexOfFirst(time => time >= archiveX[0]);
    const end = Math.max(begin, indexOfFirst(time => time > archiveX[size - 1]));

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
    // the last archived value lasts until the next point
    add(x[end] ?? archiveX[size - 1], archiveY[size - 1]);
    // that replaces the first point of a pair, but the very first point of the trace is a sample of its own
    for (let ii = end === 0 ? 0 : end + 1; ii < x.length; ii++) {
        add(x[ii], y[ii]);
    }
    return [mergedX, mergedY];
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
