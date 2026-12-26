import * as React from "react";
import { calcScaleFraction, calcTicks, formatTickValue } from "../../global/PlotHelpers";

// The parts of the Meter that depend only on its settings and limits. They get plain values and are memorized,
// so a new PV value renders only the pointer and the text.

// characters
const maxNumberLength = 6;

type type_DialTicks_props = {
    // center and half axes of the arc
    cX: number;
    cY: number;
    a: number;
    b: number;
    minPvValue: number;
    maxPvValue: number;
    numTickIntervals: number;
    // degree
    angleRange: number;
};

/**
 * Calculate the values at the ticks and their angles in degree, counterclockwise from the right side
 */
export const calcDialTicks = (minPvValue: number, maxPvValue: number, numTickIntervals: number, angleRange: number): { value: number; angle: number }[] => {
    return calcTicks(minPvValue, maxPvValue, numTickIntervals + 1, { scale: "Linear" }).map(value => {
        return { value: value, angle: 90 + angleRange / 2 - calcScaleFraction(value, minPvValue, maxPvValue) * angleRange };
    });
};

export const MeterDialArc = React.memo(({ a, b, x1, y1, x2, y2, angleRange, thickness, color }: {
    a: number;
    b: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    angleRange: number;
    thickness: number;
    color: string;
}) => {
    return (
        <path
            d={`M ${x1} ${y1} A ${a} ${b} 0 ${angleRange > 180 ? 1 : 0} 0 ${x2} ${y2}`}
            strokeWidth={thickness}
            stroke={color}
            strokeLinecap={"butt"}
            fill="none"
        ></path>
    );
});

export const MeterDialTicks = React.memo(({ cX, cY, a, b, minPvValue, maxPvValue, numTickIntervals, angleRange, color }: type_DialTicks_props & { color: string }) => {
    const pointerRelativeLength = 0.85;
    const tickLength = (1 - pointerRelativeLength) / 2;

    return (
        <>
            {calcDialTicks(minPvValue, maxPvValue, numTickIntervals, angleRange).map(({ angle }, index) => {
                const cos = Math.cos((angle * Math.PI) / 180);
                const sin = Math.sin((angle * Math.PI) / 180);
                return (
                    <path
                        key={index}
                        d={`M ${cX + a * cos} ${cY - b * sin} L ${cX + (1 - tickLength) * a * cos} ${cY - (1 - tickLength) * b * sin}`}
                        strokeWidth="2"
                        stroke={color}
                        strokeLinecap={"butt"}
                        fill="none"
                    ></path>
                );
            })}
        </>
    );
});

/**
 * @param positionPercentage distance of the numbers from the center, 100 is on the arc
 */
export const MeterDialNumbers = React.memo(({ cX, cY, a, b, minPvValue, maxPvValue, numTickIntervals, angleRange, positionPercentage }: type_DialTicks_props & { positionPercentage: number }) => {
    const ticks = calcDialTicks(minPvValue, maxPvValue, numTickIntervals, angleRange);
    // long numbers do not fit in the dial, then all are written with an exponent where this is shorter
    const hasLongNumber = ticks.some(({ value }) => `${value}`.length > maxNumberLength);

    return (
        <>
            {ticks.map(({ value, angle }, index) => {
                return (
                    <div
                        key={index}
                        style={{
                            position: "absolute",
                            left: cX + (positionPercentage / 100) * a * Math.cos((angle * Math.PI) / 180),
                            top: cY - (positionPercentage / 100) * b * Math.sin((angle * Math.PI) / 180),
                            width: 0,
                            height: 0,
                            display: "inline-flex",
                            justifyContent: "center",
                            alignItems: "center",
                        }}
                    >
                        {hasLongNumber ? formatTickValue(value) : value}
                    </div>
                );
            })}
        </>
    );
});
