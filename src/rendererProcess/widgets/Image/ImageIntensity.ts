import { minMax } from "../../global/PlotHelpers";

/** PVA sends 64-bit integer samples as decimal text. Keep that text in the toolbar as well. */
export type ImageSample = number | boolean | string;
export type ImageLimit = number | string;

const integer = /^[+-]?\d+$/;

export const parseImageLimit = (text: string): ImageLimit | undefined => {
    const value = parseFloat(text);
    if (!Number.isFinite(value)) {
        return undefined;
    }
    return !Number.isSafeInteger(value) && integer.test(text.trim()) ? text.trim() : value;
};

/** The usual numeric limits suffice unless a 64-bit counter exceeds the exact range of a double. */
export const imageLimits = (data: ImageSample[], size: number): [ImageLimit, ImageLimit] | undefined => {
    const limits = minMax(data, size);
    if (!limits || (limits[0] >= Number.MIN_SAFE_INTEGER && limits[1] <= Number.MAX_SAFE_INTEGER)) {
        return limits;
    }
    let low: bigint | undefined;
    let high: bigint | undefined;
    for (let i = 0; i < size; i++) {
        const sample = data[i];
        if (typeof sample === "string" ? !integer.test(sample) : !Number.isSafeInteger(sample)) {
            return limits;
        }
        const count = BigInt(sample);
        if (low === undefined || count < low) low = count;
        if (high === undefined || count > high) high = count;
    }
    return low === undefined || high === undefined ? limits : [String(low), String(high)];
};

/** Position in the color map, with NaN at the low end and out-of-range values clipped. */
const level = (fraction: number): number => fraction > 0 ? Math.min(255, Math.round(fraction * 255)) : 0;

export const imageLevel = (min: ImageLimit, max: ImageLimit): ((value: ImageSample) => number) => {
    const low = Number(min), high = Number(max);
    // Halve before subtracting if the full span would overflow. Preserve subnormal ranges otherwise.
    const factor = Number.isFinite(high - low) ? 1 : 0.5;
    const start = low * factor;
    const span = high === low ? 1 : high * factor - start;
    const numericLevel = (value: ImageSample) => level((Number(value) * factor - start) / span);
    if (typeof min === "number" && typeof max === "number") {
        return numericLevel;
    }
    // Subtract in integers before conversion, so consecutive high counts can still have different colors.
    if (!Number.isInteger(low) || !Number.isInteger(high)) {
        return numericLevel;
    }
    const first = BigInt(min);
    const range = Number(BigInt(max) - first) || 1;
    return value => {
        if (typeof value === "string" ? !integer.test(value) : !Number.isInteger(value)) {
            return numericLevel(value);
        }
        return level(Number(BigInt(value) - first) / range);
    };
};
