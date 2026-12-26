import * as React from "react";
import { calcTickLabels, calcTickPositions, calcTicks, estimateNumberWidth, type type_TickLabel } from "../../global/PlotHelpers";

const tickSize = 10;

type type_ThermometerScale_props = {
    // position and width of the area beside the tube
    left: number;
    width: number;
    // length of the axis
    length: number;
    minPvValue: number;
    maxPvValue: number;
    numTickIntervals: number;
    displayScale: "Linear" | "Log10";
    fontSize: number;
    color: string;
    // text in the middle of the compact scale, which has only the first and the last tick; undefined for the full scale
    compactText: string | undefined;
};

const Label = ({ position, justifyContent, color, children }: { position: number; justifyContent: "flex-start" | "flex-end" | "center"; color: string; children: React.ReactNode }) => {
    return (
        <div
            style={{
                position: "absolute",
                transform: "rotate(270deg)",
                top: position,
                left: tickSize,
                width: 0,
                height: 0,
                display: "inline-flex",
                alignItems: "flex-start",
                justifyContent: justifyContent,
                color: color,
            }}
        >
            {children}
        </div>
    );
};

/**
 * Line, ticks, and values beside the tube
 *
 * All properties are plain values and the element is memorized, so it is rendered again only when one of them changes.
 */
export const ThermometerScale = React.memo(({ left, width, length, minPvValue, maxPvValue, numTickIntervals, displayScale, fontSize, color, compactText }: type_ThermometerScale_props) => {
    const isCompact = compactText !== undefined;
    const tickValues = calcTicks(minPvValue, maxPvValue, numTickIntervals + 1, { scale: displayScale, fillDecade: true });
    const tickPositions = calcTickPositions(tickValues, minPvValue, maxPvValue, length, { scale: displayScale }, "vertical");
    const tickLabels = calcTickLabels(tickValues, minPvValue, maxPvValue, displayScale, length, fontSize);
    const isShown = (index: number) => !isCompact || index === 0 || index === tickValues.length - 1;
    // the value in the middle of the compact scale is more important than a limit that has no space beside it
    const isBehindValue = ({ text, position, align }: type_TickLabel) => {
        const width = estimateNumberWidth(text, fontSize) * (align === "center" ? 0.5 : 1) + estimateNumberWidth(compactText ?? "", fontSize) / 2;
        return isCompact && Math.abs(position - length / 2) - width < 0.25 * fontSize;
    };

    return (
        <div
            style={{
                height: "100%",
                width: width,
                position: "absolute",
                overflow: "visible",
                left: left,
                top: 0,
            }}
        >
            <div
                style={{
                    height: "100%",
                    width: fontSize + tickSize,
                    position: "relative",
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    alignItems: "center",
                }}
            >
                {/* ticks and line */}
                <svg
                    width="100%"
                    height="100%"
                    x="0"
                    y="0"
                    style={{
                        position: "absolute",
                        overflow: "visible",
                    }}
                >
                    <path
                        d={`M 2 0 L 2 ${length}`}
                        strokeWidth="2"
                        stroke={color}
                        fill="none"
                    />
                    {tickPositions.map((position, index) => {
                        return isShown(index) ? (
                            <path
                                key={index}
                                d={`M 2 ${position} L ${tickSize} ${position}`}
                                strokeWidth="2"
                                stroke={color}
                                fill="none"
                            />
                        ) : null;
                    })}
                </svg>
                {tickLabels.map((label, index) => {
                    const { text, position, align } = label;
                    return isShown(index) && !isBehindValue(label) ? (
                        <Label
                            key={index}
                            // the scale starts at the bottom
                            position={length - position}
                            justifyContent={align}
                            color={color}
                        >
                            {text}
                        </Label>
                    ) : null;
                })}
                {isCompact ? <Label position={length / 2} justifyContent={"center"} color={color}>{compactText}</Label> : null}
            </div>
        </div>
    );
});
