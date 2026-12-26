import * as React from "react";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { calcTickLabels, calcTickPositions, calcTicks, type type_TickLabel } from "../../global/PlotHelpers";

type type_Scale_props = {
    position: "left" | "top" | "right" | "bottom",
    show: boolean,
    min: number,
    max: number,
    numIntervals: number,
    length: number,
    scale: "Linear" | "Log10",
    color: string,
    // the font size of the widget, the labels inherit it
    fontSize: number,
    // the space for the labels in pixel, for a widget that does not give them more space for a larger font
    labelSpace?: number,
    // the space in pixel beyond each end of the scale that the labels may use
    labelOverhang?: number,
    compact: boolean,
    // on a Log10 scale: also show other round numbers if there are less than two powers of 10
    fillDecade?: boolean,
    showTicks: boolean,
    showLabels: boolean,
    showAxis: boolean,
};

const axisWidth = 2;
const tickSize = 10;

const calcLabelSpace = (fontSize: number) => fontSize + 10;

/** The space for the labels in a widget that reserves a fixed space for its scales. */
export const fixedLabelSpace = calcLabelSpace(defaultFontSize);

/** The space for a scale with axis, ticks and labels in such a widget. */
export const getScaleWidthHeight = () => {
    return axisWidth + tickSize + fixedLabelSpace;
}

/**
 * Ticks and labels along one side of a widget.
 *
 * It depends only on the settings and limits, which are all plain values, so it is memorized: a new PV
 * value does not calculate and render it again.
 */
export const Scale = React.memo(function Scale(props: type_Scale_props) {
    if (props.show === false || !["left", "right", "top", "bottom"].includes(props.position)) {
        return null;
    }
    return <ScaleSide {...props}></ScaleSide>;
});

const ScaleSide = ({ position, min, max, numIntervals, length, scale, color, fontSize, labelSpace, labelOverhang, compact, fillDecade, showTicks, showLabels, showAxis }: type_Scale_props) => {
    const isVertical = position === "left" || position === "right";

    const tickValues = calcTicks(min, max, numIntervals + 1, { scale: scale, fillDecade: fillDecade });
    const tickPositions = calcTickPositions(tickValues, min, max, length, { scale: scale }, isVertical ? "vertical" : "horizontal");
    const tickLabels = calcTickLabels(tickValues, min, max, scale, length, fontSize, labelOverhang);

    const labels = (
        <Labels
            key="labels"
            isVertical={isVertical}
            length={length}
            tickLabels={tickLabels}
            space={labelSpace ?? calcLabelSpace(fontSize)}
            compact={compact}
            color={color}
            showLabels={showLabels}
        >
        </Labels>
    );
    const ticks = (
        <Ticks
            key="ticks"
            isVertical={isVertical}
            tickPositions={tickPositions}
            color={color}
            showTicks={showTicks}
        >
        </Ticks>
    );
    const axis = <Axis key="axis" isVertical={isVertical} color={color} length={length} showAxis={showAxis}></Axis>;

    return (
        <div
            style={{
                [isVertical ? "height" : "width"]: "100%",
                position: "relative",
                display: "inline-flex",
                flexDirection: isVertical ? "row" : "column",
                justifyContent: "flex-end",
                alignItems: "center",
            }}
        >
            {/* the axis is next to the widget, the labels are outside */}
            {position === "left" || position === "top" ? [labels, ticks, axis] : [axis, ticks, labels]}
        </div>
    );
};

const Axis = ({ isVertical, color, length, showAxis }: { isVertical: boolean; color: string; length: number; showAxis: boolean }) => {
    if (showAxis === false) {
        return null;
    }

    return (
        <svg
            width={isVertical ? `${axisWidth}px` : "100%"}
            height={isVertical ? "100%" : `${axisWidth}px`}
            style={{
                overflow: "visible",
            }}
        >
            <path
                d={isVertical ? `M 1 0 L 1 ${length}` : `M 0 1 L ${length} 1`}
                strokeWidth={axisWidth}
                stroke={color}
                fill="none"
            >
            </path>
        </svg>
    );
};

const Ticks = ({ isVertical, tickPositions, color, showTicks }: { isVertical: boolean; tickPositions: number[]; color: string; showTicks: boolean }) => {
    if (showTicks === false) {
        return null;
    }

    return (
        <svg
            width={isVertical ? `${tickSize}px` : "100%"}
            height={isVertical ? "100%" : `${tickSize}px`}
            style={{
                overflow: "visible",
            }}
        >
            {tickPositions.map((position: number, index: number) => {
                return (
                    <path
                        key={index}
                        d={isVertical ? `M 0 ${position} L ${tickSize} ${position}` : `M ${position} 0 L ${position} ${tickSize}`}
                        strokeWidth="2"
                        stroke={color}
                        fill="none"
                    ></path>
                );
            })}
        </svg>
    );
};

const Labels = ({ isVertical, length, tickLabels, space, compact, color, showLabels }: { isVertical: boolean; length: number; tickLabels: type_TickLabel[]; space: number; compact: boolean; color: string; showLabels: boolean }) => {
    if (showLabels === false) {
        return null;
    }

    return (
        <div
            style={{
                width: isVertical ? space : "100%",
                height: isVertical ? "100%" : space,
                position: "relative",
            }}
        >
            {tickLabels.map(({ text, position, align }, index) => {
                if (compact && index !== 0 && index !== tickLabels.length - 1) {
                    return null;
                }
                return (
                    <Label
                        key={index}
                        isVertical={isVertical}
                        // a vertical scale starts at the bottom
                        position={isVertical ? length - position : position}
                        justifyContent={align}
                        color={color}
                    >
                        {text}
                    </Label>
                );
            })}
        </div>
    );
};

const Label = ({ isVertical, position, justifyContent, color, children }: { isVertical: boolean; position: number; justifyContent: "flex-start" | "flex-end" | "center"; color: string; children: string }) => {
    return (
        <div
            style={{
                position: "absolute",
                transform: isVertical ? "rotate(270deg)" : undefined,
                top: isVertical ? position : 2,
                left: isVertical ? 2 : position,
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
