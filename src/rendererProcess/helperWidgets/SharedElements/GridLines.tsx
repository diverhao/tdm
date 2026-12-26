import * as React from "react";

const GridLine = ({ points }: { points: string }) => {
    return (
        <polyline
            points={points}
            strokeWidth="1"
            stroke="rgb(190,190,190)"
            strokeDasharray={"5, 5"}
            fill="none"
        ></polyline>
    );
};

/** The dashed lines behind the traces of a plot. The positions are in pixel. */
export const GridLines = ({ width, height, xPositions, yPositions }: { width: number; height: number; xPositions: number[]; yPositions: number[] }) => {
    return (
        <svg
            width={`${width}`}
            height={`${height}`}
            x="0"
            y="0"
            style={{
                position: "absolute",
            }}
        >
            {xPositions.map((position, index) => <GridLine key={`x-${position}-${index}`} points={`${position} 0 ${position} ${height}`} />)}
            {yPositions.map((position, index) => <GridLine key={`y-${position}-${index}`} points={`0 ${position} ${width} ${position}`} />)}
        </svg>
    );
};
