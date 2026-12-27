import { parseCSSAngle } from "../../common/GlobalMethods";

// Calculations for the widgets that have a scale or draw a plot: Scaled Slider, Tank, Thermometer, Meter,
// Data Viewer, XY Plot and Image

// --------------------------- ticks ---------------------------

type TickOptions = {
    scale: "Linear" | "Log10";
    /**
     * On a Log10 scale, use other round numbers when there are less than two powers of 10 in the range,
     * and leave some out when there are more than twice as many as desired
     */
    fillDecade?: boolean;
}

/**
 * Generate tick values for any range and number of ticks
 *
 * @param valMin limit at the start of the scale, it may be larger than `valMax`
 * @param numTicks - desired number of ticks (can vary ±20%)
 * @returns array of tick values with nice numbers (±20% range and tick count flexibility), the first one is next to `valMin`
 */
export const calcTicks = (
    valMin: number,
    valMax: number,
    numTicks: number = 11,
    options: TickOptions = { scale: "Linear" }
): number[] => {
    const { scale = "Linear", fillDecade = false } = options;

    if (valMin > valMax) {
        return calcTicks(valMax, valMin, numTicks, options).reverse();
    }
    if (valMin === valMax) {
        return [valMin];
    }

    if (scale === "Log10") {
        return calcTicksLog10(valMin, valMax, numTicks, fillDecade);
    }

    return calcTicksLinear(valMin, valMax, numTicks);
};

/**
 * Linear scale tick generation with nice numbers within ±20% flexibility
 */
const calcTicksLinear = (
    valMin: number,
    valMax: number,
    numTicks: number
): number[] => {
    const range = valMax - valMin;
    // a mistyped number of intervals must not block the page, nobody can read that many ticks
    const roughTickSize = range / Math.min(Math.max(numTicks - 1, 1), 1000);

    // Find best nice step size with ±20% flexibility
    const step = findBestNiceStepSize(roughTickSize);

    // Determine decimal places needed
    const fixedDigit = getDecimalPlaces(step);

    // A range of a few units in the last place of the limits has no ticks in between: such a step gets
    // lost when it is added to a limit. toFixed() accepts at most 100 digits.
    if (!(step > 0) || !Number.isFinite(step) || valMin + step === valMin || valMax - step === valMax || fixedDigit > 100) {
        return [valMin, valMax];
    }

    // The ticks are multiples of the step. A tick on a limit may be off by a rounding error, but not by a part of the
    // step that can be seen: far away from 0 such an error is larger than the step.
    const first = Math.ceil(valMin / step - Math.min(1e-14 * Math.abs(valMin / step), 0.01));
    const last = Math.floor(valMax / step + Math.min(1e-14 * Math.abs(valMax / step), 0.01));
    const result: number[] = [];
    for (let ii = 0; ii <= last - first; ii++) {
        const tickValue = parseFloat(((first + ii) * step).toFixed(fixedDigit));
        if (tickValue !== result[result.length - 1]) {
            result.push(tickValue);
        }
    }

    // nobody can read a value between two numbers when there is only one
    return result.length > 1 ? result : [valMin, valMax];
};

/**
 * Find the best nice step size that keeps decimals minimal
 * Tries step sizes that are 0.8x to 1.2x the rough size
 */
const findBestNiceStepSize = (roughSize: number): number => {
    const tolerance = 0.2; // ±20% tolerance
    const candidates: number[] = [];

    // Generate candidate step sizes by testing nearby nice numbers
    const baseUnit = Math.pow(10, Math.floor(Math.log10(roughSize)));

    // Test multipliers: 1, 2, 5, 10 at current and adjacent magnitude levels
    const testMultipliers = [1, 2, 5, 10];
    const testUnits = [baseUnit / 10, baseUnit, baseUnit * 10];

    for (const unit of testUnits) {
        for (const mult of testMultipliers) {
            const candidate = unit * mult;
            // Check if this step is within ±20% of rough size
            const ratio = candidate / roughSize;
            if (ratio >= 1 - tolerance && ratio <= 1 + tolerance) {
                candidates.push(candidate);
            }
        }
    }

    // If we have candidates, return the one closest to roughSize
    if (candidates.length > 0) {
        return candidates.reduce((best, current) => {
            const bestDiff = Math.abs(best - roughSize);
            const currentDiff = Math.abs(current - roughSize);
            return currentDiff < bestDiff ? current : best;
        });
    }

    // no nice number is close enough: take the next larger one
    const unitSize = Math.pow(10, Math.floor(Math.log10(roughSize)));
    const ratio = roughSize / unitSize;

    if (ratio > 5) {
        return unitSize * 10;
    } else if (ratio > 2) {
        return unitSize * 5;
    } else if (ratio > 1) {
        return unitSize * 2;
    } else {
        return unitSize;
    }
};

/**
 * Calculate decimal places needed to represent a step size compactly
 */
const getDecimalPlaces = (step: number): number => {
    if (step >= 1) {
        return 0; // No decimals needed
    }

    // For steps < 1, determine decimal places
    return Math.max(-Math.floor(Math.log10(step)), 0);
};

/**
 * Log10 scale tick generation
 */
const calcTicksLog10 = (min: number, max: number, numTicks: number, fillDecade: boolean): number[] => {
    const [valMin, valMax] = calcLog10Limits(min, max);
    if (valMax === Infinity) {
        return [valMin, valMax];
    }

    // Generate ticks at powers of 10. A plot can be zoomed out to hundreds of them, then it shows only some.
    const numDecades = Math.log10(valMax) - Math.log10(valMin);
    const step = fillDecade ? Math.max(Math.ceil(numDecades / Math.max(2 * numTicks, 2)), 1) : 1;
    let result = calcDecadeTicks(valMin, valMax, [1], step);
    if (fillDecade && step === 1 && result.length < 2) {
        result = calcDecadeTicks(valMin, valMax, [1, 2, 5]);
        if (result.length < 2) {
            return calcTicksLinear(valMin, valMax, numTicks);
        }
    }

    return result.length > 0 ? result : [valMin, valMax];
};

/**
 * The numbers in a range that are a power of 10 times one of the factors, for example 1, 2, 5, 10, 20, 50
 *
 * @param step use only each second, third ... power of 10
 */
const calcDecadeTicks = (valMin: number, valMax: number, factors: number[], step: number = 1): number[] => {
    const result: number[] = [];
    for (let ii = Math.floor(Math.log10(valMin)); ii <= Math.ceil(Math.log10(valMax)); ii++) {
        if (ii % step !== 0) {
            continue;
        }
        for (const factor of factors) {
            const tickValue = parseFloat(`${factor}e${ii}`);
            if (tickValue >= valMin * (1 - 1e-9) && tickValue <= valMax * (1 + 1e-9) && tickValue < Infinity) {
                result.push(tickValue);
            }
        }
    }
    return result;
};

/**
 * The limits that a Log10 scale shows. Both must be above 0, but the limits in the settings can be anything.
 *
 * A limit that has no logarithm counts as 1. If the other limit is below 10, it is 3 decades below that one.
 */
export const calcLog10Limits = (min: number, max: number): [number, number] => {
    const larger = Math.max(min, max) > 0 ? Math.max(min, max) : 10;
    // there is no smaller number than MIN_VALUE above 0
    const smallest = larger >= 10 ? 1 : Math.max(larger / 1000, Number.MIN_VALUE);
    return [min > 0 ? min : smallest, max > 0 ? max : min > 0 ? smallest : larger];
};

/**
 * The limits that a plot axis needs to show a constant value, or when both limits in the settings are the same: some
 * space on both sides of it. Other limits stay as they are.
 */
export const separateEqualLimits = (min: number, max: number, scale: "Linear" | "Log10"): [number, number] => {
    if (min !== max) {
        return [min, max];
    }
    if (scale === "Log10") {
        return [min / 10 ** 0.05, max * 10 ** 0.05];
    }
    const margin = Math.abs(min) * 0.1;
    return margin > 0 ? [min - margin, max + margin] : [-1, 1];
};

/**
 * Change the limits of a plot axis, for example to zoom or to pan. On a Log10 scale the function `change` gets
 * and returns the logarithms of the limits, so the plot moves in the same way as on a linear scale.
 */
export const changeAxisLimits = (
    min: number,
    max: number,
    scale: "Linear" | "Log10",
    change: (min: number, max: number) => [number, number],
): [number, number] => {
    if (scale !== "Log10") {
        return change(min, max);
    }
    const [shownMin, shownMax] = calcLog10Limits(min, max);
    const [logMin, logMax] = change(Math.log10(shownMin), Math.log10(shownMax));
    // the largest number is about 1e308, the smallest one that is exact about 1e-308
    if (!(Math.abs(logMin) <= 300) || !(Math.abs(logMax) <= 300)) {
        return [min, max];
    }
    return [10 ** logMin, 10 ** logMax];
};

/**
 * Position of a value on a scale: 0 is the end with the limit `min`, 1 is the end with the limit `max`
 *
 * `min` may be larger than `max`. A value outside the limits is at the nearest end, NaN is at `min`. On a
 * Log10 scale the limits are those of calcLog10Limits(), and a value without a logarithm is at the end of the smaller limit.
 */
export const calcScaleFraction = (value: number, min: number, max: number, scale: "Linear" | "Log10" = "Linear"): number => {
    if (scale === "Log10") {
        if (value <= 0) {
            return min <= max ? 0 : 1;
        }
        const [shownMin, shownMax] = calcLog10Limits(min, max);
        // the logarithms of nearly equal limits may be the same number, and there the scale is linear anyway
        if (Math.abs(shownMax - shownMin) > 1e-6 * shownMin) {
            value = Math.log10(value);
            min = Math.log10(shownMin);
            max = Math.log10(shownMax);
        }
    }
    const fraction = (value - min) / (max - min);
    return Number.isNaN(fraction) ? 0 : Math.min(Math.max(fraction, 0), 1);
};

/**
 * Calculate the tick positions in pixel, from the top of a vertical scale or from the left of a horizontal one
 */
export const calcTickPositions = (tickValues: number[], minPvValue: number, maxPvValue: number, fullSize: number, options: TickOptions, direction: "horizontal" | "vertical"): number[] => {
    const result = tickValues.map(tickValue => (1 - calcScaleFraction(tickValue, minPvValue, maxPvValue, options.scale)) * fullSize);
    if (direction === "horizontal") {
        result.forEach((value, index) => { result[index] = fullSize - value });
    }
    return result;
};

export type type_TickLabel = {
    // empty if the label does not fit
    text: string;
    // pixels from the end with the limit `min`
    position: number;
    // the text starts, ends or has its center at the position
    align: "flex-start" | "flex-end" | "center";
}

/** A number as text, with an exponent if this is shorter */
export const formatTickValue = (value: number): string => {
    const text = `${value}`;
    const exponentialText = value.toExponential();
    return text.length <= exponentialText.length ? text : exponentialText;
};

/** The space in pixels that a number needs, for the wider ones of the usual fonts */
export const estimateNumberWidth = (text: string, fontSize: number): number => {
    return 0.6 * fontSize * text.length;
};

/**
 * The labels of the ticks. A label has its center at its tick, but it does not leave the space of the scale. One that
 * would touch another one is not shown: the last label has priority, then the first one.
 *
 * The Meter does not use it, there the user chooses the number of ticks.
 *
 * @param length length of the scale
 * @param overhang the space beyond each end of the scale that the labels may use
 */
export const calcTickLabels = (tickValues: number[], min: number, max: number, scale: "Linear" | "Log10", length: number, fontSize: number, overhang: number = 0): type_TickLabel[] => {
    const minGap = 0.4 * fontSize;
    // the last label is often not over its tick, so the distances are not regular there
    const minGapToLast = 0.25 * fontSize;
    const positions = calcTickPositions(tickValues, min, max, length, { scale: scale }, "horizontal");
    const [spaceStart, spaceEnd] = [0 - overhang, length + overhang];
    const labels = tickValues.map((tickValue, index) => {
        const text = formatTickValue(tickValue);
        const position = positions[index];
        const size = estimateNumberWidth(text, fontSize);
        if (position - size / 2 >= spaceStart && position + size / 2 <= spaceEnd) {
            return { text, position, align: "center" as const, start: position - size / 2, end: position + size / 2 };
        }
        return position < length / 2
            ? { text, position: spaceStart, align: "flex-start" as const, start: spaceStart, end: spaceStart + size }
            : { text, position: spaceEnd, align: "flex-end" as const, start: spaceEnd - size, end: spaceEnd };
    });

    const last = labels[labels.length - 1];
    let shownEnd = -Infinity;
    return labels.map(label => {
        const { text, position, align, start, end } = label;
        if (label === last || (start - shownEnd >= minGap && last.start - end >= minGapToLast)) {
            shownEnd = end;
            return { text, position, align };
        }
        return { text: "", position, align };
    });
};

/** The logarithms of a part of the values, NaN or -Infinity where there is none. For long traces this loop is faster than map(). */
const calcLogarithms = (values: number[], start: number, end: number): number[] => {
    const result = values.slice(start, end);
    for (let ii = 0; ii < result.length; ii++) {
        result[ii] = Math.log10(result[ii]);
    }
    return result;
};

/**
 * The points of a trace in WebGL coordinates, 3 numbers each. A point that has no position, like
 * a NaN value, is left out. On a Log10 scale these are also the values that are not above 0.
 */
export const mapXYsToPointsWebGl = (
    xData: number[],
    yData: number[],
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    yScale: "Linear" | "Log10" = "Linear",
): Float32Array => {

    if (yScale === "Log10") {
        return mapXYsToPointsWebGl(xData, calcLogarithms(yData, 0, yData.length), xMin, xMax, Math.log10(yMin), Math.log10(yMax));
    }

    const len = Math.min(xData.length, yData.length);
    const result = new Float32Array(len * 3);
    let size = 0;

    for (let ii = 0; ii < len; ii++) {
        // a value far outside of the range may be too large for the GPU
        const pointX = Math.fround(-1 + (2 / (xMax - xMin)) * (xData[ii] - xMin));
        const pointY = Math.fround(-1 + (2 / (yMax - yMin)) * (yData[ii] - yMin));
        if (Number.isFinite(pointX) && Number.isFinite(pointY)) {
            // z is always 0
            result[size] = pointX;
            result[size + 1] = pointY;
            size += 3;
        }
    }
    return result.subarray(0, size);
}

/**
 * The line of a trace in WebGL coordinates: the start and end point of each segment, 6 numbers,
 * for the LineSegmentsGeometry. A point that has no position, like a NaN value, leaves a gap. On a Log10
 * scale these are also the values that are not above 0.
 *
 * Only the points from index `start` up to, but not including, `end` are used.
 */
export const mapXYsToSegmentsWebGl = (
    xData: number[],
    yData: number[],
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    start: number = 0,
    end: number = Math.min(xData.length, yData.length),
    yScale: "Linear" | "Log10" = "Linear",
): Float32Array => {

    if (yScale === "Log10") {
        return mapXYsToSegmentsWebGl(xData.slice(start, end), calcLogarithms(yData, start, end), xMin, xMax, Math.log10(yMin), Math.log10(yMax));
    }

    const result = new Float32Array(Math.max(end - start - 1, 0) * 6);
    let size = 0;
    let previousX = NaN;
    let previousY = NaN;

    for (let ii = start; ii < end; ii++) {
        let pointX = Math.fround(-1 + (2 / (xMax - xMin)) * (xData[ii] - xMin));
        let pointY = Math.fround(-1 + (2 / (yMax - yMin)) * (yData[ii] - yMin));
        if (!Number.isFinite(pointX) || !Number.isFinite(pointY)) {
            pointX = NaN;
            pointY = NaN;
        } else if (!Number.isNaN(previousX)) {
            // z is always 0
            result[size] = previousX;
            result[size + 1] = previousY;
            result[size + 3] = pointX;
            result[size + 4] = pointY;
            size += 6;
        }
        previousX = pointX;
        previousY = pointY;
    }
    return result.subarray(0, size);
}

/** The values at a point of the plot, which is in pixel from its left upper corner. The reverse of the functions above. */
export const mapPointToXy = (
    pointX: number,
    pointY: number,
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    width: number,
    height: number,
    yScale: "Linear" | "Log10" = "Linear",
): [number, number] => {
    const x = xMin + pointX / width * (xMax - xMin);
    const y = yScale === "Log10"
        ? 10 ** (Math.log10(yMax) - pointY / height * (Math.log10(yMax) - Math.log10(yMin)))
        : yMax - pointY / height * (yMax - yMin);

    if (isNaN(x) || isNaN(y)) {
        return [0, 0];
    }
    return [x, y];
}

/**
 * Where a point would be if the element at this place was not rotated. Mouse positions in a rotated widget need it.
 *
 * @param place the element without its rotation, it turns around its center
 * @param transform the CSS transform of the widget, such as "rotate(30deg)"
 */
export const undoRotation = (
    x: number,
    y: number,
    { left, top, width, height }: { left: number, top: number, width: number, height: number },
    transform: string,
): [number, number] => {
    const angle = parseCSSAngle(transform) / 180 * Math.PI;
    if (angle === 0) {
        return [x, y];
    }
    const centerX = left + width / 2;
    const centerY = top + height / 2;
    const [dx, dy] = [x - centerX, y - centerY];
    return [centerX + dx * Math.cos(angle) + dy * Math.sin(angle), centerY - dx * Math.sin(angle) + dy * Math.cos(angle)];
}

/**
 * Where the mouse is in the plot region of a widget, in pixels from its left upper corner.
 *
 * @param element the plot region, `width` and `height` are its size without the rotation of the widget
 */
export const calcMousePosition = (
    { clientX, clientY }: { clientX: number, clientY: number },
    element: Element,
    width: number,
    height: number,
    transform: string,
): [number, number] => {
    // the rectangle around a rotated element is larger, but it has the same center
    const rect = element.getBoundingClientRect();
    const left = rect.left + (rect.width - width) / 2;
    const top = rect.top + (rect.height - height) / 2;
    const [x, y] = undoRotation(clientX, clientY, { left, top, width, height }, transform);
    return [x - left, y - top];
}

/**
 * Turn a movement of the mouse into the directions of a rotated widget.
 */
export const undoRotationOfMovement = (dx: number, dy: number, transform: string): [number, number] => {
    return undoRotation(dx, dy, { left: 0, top: 0, width: 0, height: 0 }, transform);
}

/**
 * Width and height of the rectangle around a rotated widget. It has the same center as the widget.
 */
export const calcRotatedSize = (width: number, height: number, transform: string): [number, number] => {
    const angle = parseCSSAngle(transform) / 180 * Math.PI;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    return [width * cos + height * sin, width * sin + height * cos];
}

/**
 * Smallest and largest number in the first `length` elements, or `undefined` when there is none.
 *
 * Elements that are NaN, infinite or missing are skipped. Booleans, and the 64-bit integers
 * that arrive as text, count as numbers.
 */
export const minMax = (values: ArrayLike<unknown>, length: number = values.length): [number, number] | undefined => {
    let min = Infinity;
    let max = -Infinity;
    for (let ii = 0; ii < length; ii++) {
        const element = values[ii];
        const value = typeof element === "number" ? element : element === null ? NaN : Number(element);
        if (value < min && value !== -Infinity) {
            min = value;
        }
        if (value > max && value !== Infinity) {
            max = value;
        }
    }
    return min <= max ? [min, max] : undefined;
}

/** Smallest and largest number that an axis can show, or `undefined` when there is none. On a Log10 axis these are the numbers above 0. */
export const minMaxOnScale = (values: number[], scale: "Linear" | "Log10"): [number, number] | undefined => {
    return minMax(scale === "Log10" ? values.filter(value => value > 0) : values);
}
