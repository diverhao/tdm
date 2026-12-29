import * as React from "react";
import { g_widgets1, getBasePath } from "../../global/GlobalVariables";
import { DataViewerPlot, settingsIndexChoices, toolbarHeight } from "./DataViewerPlot";

/** The toolbar of a Data Viewer. */
export class DataViewerPlotControls {
    private _plot: DataViewerPlot;

    constructor(plot: DataViewerPlot) {
        this._plot = plot;
    }

    getPlot = () => {
        return this._plot;
    };

    // --------------------------- elements ----------------------------

    _ElementControls = () => {
        const plot = this.getPlot();

        return (
            <div
                style={{
                    width: `100%`,
                    height: `${toolbarHeight}`,
                    display: "inline-flex",
                    flexFlow: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    backgroundColor: "rgba(255, 0, 0, 0)",
                    paddingLeft: 10,
                    paddingRight: 10,
                    boxSizing: "border-box",
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "row",
                        alignItems: "center",
                        // Leave room for the archive button even when a long hint appears.
                        minWidth: 0,
                        overflow: "hidden",
                        height: "100%",
                        padding: "0px",
                        margin: "0px",
                        marginTop: "0px",
                    }}
                >
                    <this._ElementIconButton
                        icon="scale-2y.svg"
                        hintText={"Auto scale all Y axes"}
                        onMouseDown={() => {
                            for (let ii = 0; ii < plot.yAxes.length; ii++) {
                                plot.autoScaleYAxis(ii);
                            }
                            plot.updatePlot();
                        }}
                    />
                    <this._ElementIconButton
                        icon="scale-y.svg"
                        hintText={"Auto scale current Y axis (right double click)"}
                        onMouseDown={() => {
                            plot.autoScaleYAxis(plot.getSelectedTraceIndex());
                            plot.updatePlot();
                        }}
                    />
                    <this._ElementIconButton
                        icon="settings.svg"
                        hintText={"Settings"}
                        onMouseDown={() => {
                            plot.getMainWidget().setSettingsIndex(settingsIndexChoices.MAIN);
                            plot.updatePlot();
                        }}
                    />
                    <this._ElementIconButton
                        icon={plot.traceIsMoving ? "pause.svg" : "play.svg"}
                        hintText={"Toggle data live update (Space key)"}
                        onMouseDown={plot.toggleTraceIsMoving}
                    />{" "}
                    <this._ElementIconButton
                        icon="horizontal-zoom-in.svg"
                        hintText={"Zoom in horizontally (wheel scroll up)"}
                        onMouseDown={() => this.zoomX(range => range / this.getZoomFactor())}
                    />{" "}
                    <this._ElementIconButton
                        icon="horizontal-zoom-out.svg"
                        hintText={"Zoom out horizontally (wheel scroll down)"}
                        onMouseDown={() => this.zoomX(range => range * this.getZoomFactor())}
                    />
                    <this._ElementIconButton
                        icon="horizontal-pan-left.svg"
                        hintText={"Pan trace to left (drag to left)"}
                        onMouseDown={() => this.panX(1)}
                    />
                    <this._ElementIconButton
                        icon="horizontal-pan-right.svg"
                        hintText={"Pan trace to right (drag to right)"}
                        onMouseDown={() => this.panX(-1)}
                    />
                    <this._ElementIconButton
                        icon="vertical-zoom-in.svg"
                        hintText={"Zoom in vertically (Ctrl + wheel scroll up)"}
                        onMouseDown={() => this.zoomY(range => range / this.getZoomFactor())}
                    />
                    <this._ElementIconButton
                        icon="vertical-zoom-out.svg"
                        hintText={"Zoom out vertically (Ctrl + wheel scroll down)"}
                        onMouseDown={() => this.zoomY(range => range * this.getZoomFactor())}
                    />
                    <this._ElementIconButton
                        icon="vertical-pan-down.svg"
                        draggable={false}
                        hintText={"Pan trace down (right button drag down)"}
                        onMouseDown={() => this.panY(1)}
                    />{" "}
                    <this._ElementIconButton
                        icon="vertical-pan-up.svg"
                        hintText={"Pan trace up (right button drag up)"}
                        onMouseDown={() => this.panY(-1)}
                    />{" "}
                    <this._ElementIconButton
                        icon="save-to-file.svg"
                        iconSize="70%"
                        hintText={"Export data"}
                        onMouseDown={() => plot.exportData()}
                    />{" "}
                    <this._ElementCursorPosition></this._ElementCursorPosition>
                </div>

                <this._ElementIconButton
                    icon="download-from-cloud-symbol.svg"
                    hintText={"Fetch archive data (double click)"}
                    onMouseDown={() => plot.fetchArchiveData()}
                />{" "}
            </div>
        );
    };

    /** Shows the time and value under the mouse, or what the button under the mouse does. */
    _ElementCursorPosition = () => {
        const plot = this.getPlot();
        const [cursorValue, setCursorValue] = React.useState(" ");
        plot.setCursorValue = setCursorValue;
        return (
            <div
                style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    color: cursorValue.startsWith("(") ? "rgba(0,0,0,1)" : "rgba(150, 150, 150, 1)",
                }}
            >
                {g_widgets1.isEditing() ? "" : " " + cursorValue}
            </div>
        );
    };

    /** It does nothing in editing mode. */
    _ElementIconButton = ({ icon, iconSize = "100%", draggable, hintText, onMouseDown }: {
        icon: string;
        iconSize?: string;
        draggable?: boolean;
        hintText: string;
        onMouseDown: () => void;
    }) => {
        const plot = this.getPlot();
        const elementRef = React.useRef<HTMLDivElement>(null);
        const highlight = (opacity: string, text: string) => {
            if (elementRef.current !== null && !g_widgets1.isEditing()) {
                elementRef.current.style["opacity"] = opacity;
                plot.setCursorValue(text);
            }
        };

        return (
            <div
                ref={elementRef}
                title={g_widgets1.isEditing() ? undefined : hintText}
                style={{
                    display: "inline-flex",
                    flexShrink: 0,
                    justifyContent: "center",
                    alignItems: "center",
                    height: toolbarHeight,
                    aspectRatio: "1/1",
                    backgroundColor: "rgba(255, 0, 0, 0)",
                    opacity: 0.4,
                    borderRadius: 3,
                    padding: 1,
                    margin: 0,
                }}
                onMouseEnter={() => highlight("1", hintText)}
                onMouseLeave={() => highlight("0.4", "")}
                onMouseDown={(event) => {
                    if (event.button === 0 && !g_widgets1.isEditing()) {
                        onMouseDown();
                    }
                }}
            >
                <img
                    draggable={draggable}
                    style={{
                        width: iconSize,
                        height: iconSize,
                    }}
                    src={`${getBasePath()}/webpack/resources/webpages/${icon}`}
                ></img>
            </div>
        );
    };

    // ------------------------- zoom and pan --------------------------

    private getZoomFactor = (): number => {
        return this.getPlot().getText()["axisZoomFactor"];
    };

    /** The later end of the time axis stays. */
    private zoomX = (changeRange: (range: number) => number) => {
        const plot = this.getPlot();
        const { valMin, valMax } = plot.xAxis;
        plot.zoomXAxis(valMax - changeRange(valMax - valMin), valMax);
        if (plot.traceIsMoving) {
            plot.moveXAxisToNow();
        }
        plot.updatePlot();
    };

    /** Move the time axis by a quarter of its range, 1 is to later times. */
    private panX = (direction: 1 | -1) => {
        const plot = this.getPlot();
        const xAxis = plot.xAxis;
        plot.traceIsMoving = false;
        const dt = direction * (xAxis.valMax - xAxis.valMin) / 4;
        xAxis.valMin = xAxis.valMin + dt;
        xAxis.valMax = xAxis.valMax + dt;
        plot.updatePlot();
    };

    /** The middle of each Y axis stays. */
    private zoomY = (changeRange: (range: number) => number) => {
        this.changeAllYRanges((yMin, yMax) => {
            const yMid = (yMin + yMax) / 2;
            const dy = changeRange((yMax - yMin) / 2);
            return [yMid - dy, yMid + dy];
        });
    };

    /** Move each Y axis by a fifth of its range, 1 is to larger values. */
    private panY = (direction: 1 | -1) => {
        this.changeAllYRanges((yMin, yMax) => {
            const dy = direction * (yMax - yMin) / 5;
            return [yMin + dy, yMax + dy];
        });
    };

    private changeAllYRanges = (change: (min: number, max: number) => [number, number]) => {
        const plot = this.getPlot();
        plot.yAxes.forEach(yAxis => plot.changeYRange(yAxis, change));
        if (plot.traceIsMoving) {
            plot.moveXAxisToNow();
        }
        plot.updatePlot();
    };
}
