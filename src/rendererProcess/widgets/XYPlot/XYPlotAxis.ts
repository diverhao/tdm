import type { type_scale_tdl } from "../../../common/types/type_widget_tdl";
import { calcLog10Limits, calcTickPositions, calcTicks, separateEqualLimits } from "../../global/PlotHelpers";

/** The displayed limits, without changing the limits saved in the widget. */
export const axisRange = (min: number, max: number, scale: type_scale_tdl, roundLogY = false): [number, number] => {
    if (scale !== "Log10") {
        if (min !== max) {
            return [min, max];
        }
        const margin = Math.abs(min) * 0.05 || 1;
        return [Math.max(-Number.MAX_VALUE, min - margin), Math.min(Number.MAX_VALUE, max + margin)];
    }

    [min, max] = calcLog10Limits(Number.isFinite(min) ? min : 0, Number.isFinite(max) ? max : 0);
    if (min === max) {
        // Center a constant on the log scale. At the smallest subnormals even multiplying by 1.12 can round back to min.
        const [low, high] = separateEqualLimits(min, max, scale);
        return [Math.max(Number.MIN_VALUE, low), Math.min(Number.MAX_VALUE, high === min ? min * 2 : high)];
    }
    if (roundLogY) {
        // Phoebus fits X to the samples, but rounds an automatic logarithmic Y range out to whole decades.
        // Include both extrema even when log10 rounds a value next to a power of ten to an integer.
        min = Math.max(Number.MIN_VALUE, Math.min(min, 10 ** Math.floor(Math.log10(min))));
        max = Math.min(Number.MAX_VALUE, Math.max(max, 10 ** Math.ceil(Math.log10(max))));
    }
    return [min, max];
};

// Match calcScaleFraction for the grid. Very close bounds can have identical logarithms.
const narrowRange = (min: number, max: number) => Math.abs(max - min) <= 1e-6 * min;

export const axisTicks = (min: number, max: number, scale: type_scale_tdl, intervals: number, length: number, direction: "horizontal" | "vertical") => {
    // A linear range wider than Number.MAX_VALUE has only endpoint ticks. Their positions
    // are known even though computing a fraction of the full span would overflow.
    if (scale === "Linear" && !Number.isFinite(max - min)) {
        return { values: [min, max], positions: direction === "horizontal" ? [0, length] : [length, 0] };
    }
    const values = calcTicks(min, max, intervals + 1, { scale, fillDecade: true });
    return { values, positions: calcTickPositions(values, min, max, length, { scale }, direction) };
};

/** Feed the linear WebGL helpers without modifying the PV waveform or joining a line across a bad sample. */
export const projectAxis = (data: number[], min: number, max: number, scale: type_scale_tdl, length: number) => {
    if (scale !== "Log10") {
        const span = max - min;
        if (Number.isFinite(span) && Number.isFinite(2 / span)) {
            return { data, min, max };
        }
        // Halve both limits before subtracting if the span overflows. For a very small span
        // divide directly, as its reciprocal can overflow even for in-range samples.
        const factor = Number.isFinite(span) ? 1 : 0.5;
        const low = min * factor, width = max * factor - low;
        const projected = data.slice(0, length);
        for (let ii = 0; ii < projected.length; ii++) {
            projected[ii] = (projected[ii] * factor - low) / width;
        }
        return { data: projected, min: 0, max: 1 };
    }
    const projected = data.slice(0, length);
    const narrow = narrowRange(min, max);
    for (let ii = 0; ii < projected.length; ii++) {
        const value = projected[ii];
        projected[ii] = value <= 0 ? NaN : narrow ? (value - min) / (max - min) : Math.log10(value);
    }
    return narrow
        ? { data: projected, min: 0, max: 1 }
        : { data: projected, min: Math.log10(min), max: Math.log10(max) };
};

/** The inverse projection at the cursor. Preserve exact endpoints even when 10 ** log10(max) overflows. */
export const axisValue = (fraction: number, min: number, max: number, scale: type_scale_tdl): number => {
    if (fraction === 0) return min;
    if (fraction === 1) return max;
    if (scale !== "Log10" || narrowRange(min, max)) {
        const span = max - min;
        return Number.isFinite(span) ? min + fraction * span : (1 - fraction) * min + fraction * max;
    }
    const logMin = Math.log10(min);
    return 10 ** (logMin + fraction * (Math.log10(max) - logMin));
};
