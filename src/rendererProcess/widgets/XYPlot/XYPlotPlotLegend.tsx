import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { type_XYPlot_yAxis as type_yAxis } from "../../../common/types/type_widget_tdl";
import type { XYPlotPlot } from "./XYPlotPlot";

const symbolWidth = 40;

/** The names of the traces in the right upper corner of an XY Plot. A click on a name selects the trace. */
export class XYPlotPlotLegend {
    private readonly _plot: XYPlotPlot;

    constructor(plot: XYPlotPlot) {
        this._plot = plot;
    }

    getPlot = () => {
        return this._plot;
    }

    _Element = () => {
        const plot = this.getPlot();
        const mainWidget = plot.getMainWidget();
        if (mainWidget.getText()["showLegend"] === false) {
            return null;
        }

        return (
            <div
                style={{
                    position: "absolute",
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center",
                    flexDirection: "column",
                    top: 5,
                    right: 5,
                    padding: 3,
                    border: "1px solid black",
                }}
            >
                {plot.yAxes.map((yAxis: type_yAxis, yIndex: number) => {
                    return (
                        <div
                            key={`yAxis-${yAxis["label"]}-${yIndex}`}
                            style={{
                                padding: 0,
                                margin: 0,
                                display: "inline-flex",
                                flexDirection: "row",
                                width: "100%",
                                position: "relative",
                                justifyContent: "flex-start",
                                alignItems: "center",
                            }}
                            onMouseDown={(event) => {
                                if (event.button !== 0 || g_widgets1.isEditing()) {
                                    return;
                                }
                                plot.selectedTraceIndex = yIndex;
                                plot.forceUpdate({});
                            }}
                        >
                            <svg
                                width={`${symbolWidth}`}
                                height={mainWidget.getStyle()["fontSize"] + 2}
                            >
                                <this._ElementLine yAxis={yAxis}></this._ElementLine>
                                <this._ElementPoint yAxis={yAxis}></this._ElementPoint>
                            </svg>
                            &nbsp;
                            <div
                                style={{
                                    opacity: plot.selectedTraceIndex === yIndex ? 1 : 0.25,
                                }}
                            >
                                {mainWidget.expandText(yAxis.label)}
                            </div>
                        </div>
                    );
                })}{" "}
            </div>
        );
    };

    /** The symbols are in line with the middle of the name of the trace. */
    private getSymbolY = () => {
        return this.getPlot().getMainWidget().getStyle()["fontSize"] / 2;
    }

    /** The line of a trace. */
    private _ElementLine = ({ yAxis }: { yAxis: type_yAxis }) => {
        const { lineColor, lineStyle, lineWidth } = yAxis;
        const dashLength = Math.round(symbolWidth * 0.2);
        let strokeDasharray = ""; // solid

        if (lineStyle === "none") {
            return null;
        } else if (lineStyle === "dashed") {
            strokeDasharray = `${dashLength},${dashLength}`;
        } else if (lineStyle === "dotted") {
            strokeDasharray = `${lineWidth},${lineWidth}`;
        } else if (lineStyle === "dash-dot") {
            strokeDasharray = `${dashLength},${lineWidth},${lineWidth},${lineWidth}`;
        } else if (lineStyle === "dash-dot-dot") {
            strokeDasharray = `${dashLength},${lineWidth},${lineWidth},${lineWidth},${lineWidth},${lineWidth}`;
        }

        return (
            <line
                x1="0"
                y1={this.getSymbolY()}
                x2={symbolWidth}
                y2={this.getSymbolY()}
                strokeWidth={lineWidth}
                stroke={lineColor}
                strokeDasharray={strokeDasharray}
            ></line>
        );
    };

    /** The point of a trace, on the middle of its line. */
    private _ElementPoint = ({ yAxis }: { yAxis: type_yAxis }) => {
        const { lineColor, pointType, pointSize } = yAxis;
        const cx = symbolWidth / 2;
        const cy = this.getSymbolY();
        const r = pointSize / 2;
        const drawLines = (...lines: string[]) => {
            return lines.map((points, index) => <polyline key={index} points={points} strokeWidth={2} stroke={lineColor} fill="none"></polyline>);
        };

        switch (pointType) {
            case "circle":
                return <circle cx={cx} cy={cy} r={r} fill={lineColor}></circle>;
            case "square":
                return <rect x={cx - r} y={cy - r} width={pointSize} height={pointSize} fill={lineColor}></rect>;
            case "diamond":
                return <polygon points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`} fill={lineColor}></polygon>;
            case "triangle": {
                const top = pointSize / 1.717;
                return <polyline points={`${cx},${cy - top} ${cx + r},${cy + top / 2} ${cx - r},${cy + top / 2}`} fill={lineColor}></polyline>;
            }
            case "x":
                return drawLines(
                    `${cx - r},${cy - r} ${cx + r},${cy + r}`,
                    `${cx + r},${cy - r} ${cx - r},${cy + r}`,
                );
            case "asterisk": {
                const dx = (r * 1.717) / 2;
                const dy = r / 2;
                return drawLines(
                    `${cx - dx},${cy - dy} ${cx + dx},${cy + dy}`,
                    `${cx + dx},${cy - dy} ${cx - dx},${cy + dy}`,
                    `${cx},${cy + r} ${cx},${cy - r}`,
                );
            }
            default:
                return null;
        }
    };
}
