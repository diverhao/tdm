import { XYPlot } from "./XYPlot";
import * as React from "react";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import type { type_IaValue } from "../../../common/Epics";
import { hasLongIntegers } from "../../channel/hasLongIntegers";
import { generateRgbaColor, rgbaStrToRgbaArray } from "../../../common/GlobalMethods";
import { g_widgets1, getBasePath, getMouseEventClientX, getMouseEventClientY } from "../../global/GlobalVariables";
import { XYPlotPlotLegend } from "./XYPlotPlotLegend";
import { XYPlotPlotSettings } from "./XYPlotPlotSettings";
import { XYPlotPlotWebGl } from "./XYPlotPlotWebGl";
import { GridLines } from "../../helperWidgets/SharedElements/GridLines";
import { fixedLabelSpace, Scale } from "../../helperWidgets/SharedElements/Scale";
import { type_XYPlot_yAxis as type_yAxis, type_XYPlot_xAxis as type_xAxis, defaultXYPlotYAxis } from "../../../common/types/type_widget_tdl";
import { axisRange, axisTicks, axisValue, projectAxis } from "./XYPlotAxis";
import { estimateNumberWidth, formatTickValue, mapXYsToPointsWebGl, mapXYsToSegmentsWebGl, minMaxOnScale, undoRotation } from "../../global/PlotHelpers";

// the colors of new traces repeat after this number
const numTraceColors = 8;
const yAxisLabelWidth = 30;
const yAxisTickWidth = 30;
const xAxisLabelHeight = 30;
const xAxisTickHeight = 30;

const PlotScale = (props: Pick<React.ComponentProps<typeof Scale>, "min" | "max" | "scale" | "numIntervals" | "position" | "length" | "color" | "fontSize">) => {
    const { min, max, scale, position, length, color, fontSize } = props;
    if (scale === "Linear" && !Number.isFinite(max - min)) {
        // The two endpoint labels of axisTicks cannot be placed by their fraction of an infinite span.
        const vertical = position === "left";
        const first = formatTickValue(min), last = formatTickValue(max);
        const fits = estimateNumberWidth(first + last, fontSize) + fontSize / 4 <= length;
        return (
            <div style={{
                display: "flex", justifyContent: "space-between", alignItems: "center", color,
                width: vertical ? fixedLabelSpace : "100%", height: vertical ? "100%" : fixedLabelSpace,
                writingMode: vertical ? "vertical-rl" : undefined, transform: vertical ? "rotate(180deg)" : undefined,
            }}>
                <span>{fits ? first : ""}</span><span>{last}</span>
            </div>
        );
    }
    return <Scale {...props} show labelSpace={fixedLabelSpace} compact={false} fillDecade showTicks={false} showLabels showAxis={false} />;
};

/**
 * -------------------------------------------------------------------------
 * |    |   |                                                              |
 * | E  | E |                                                              |
 * | l  | l |                                                              |
 * | e  | e |                                                              |
 * | m  | m |                                                              |
 * | e  | e |                                                              |
 * | n  | n |                                                              |
 * | t  | t |                      ElementPlot                             |
 * | Y  | Y |                                                              |
 * | L  | T |                                                              |
 * | a  | i |                                                              |
 * | b  | c |                                                              |
 * | e  | k |                                                              |
 * | l  | s |                                                              |
 * |    |   |                                                              |
 * -------------------------------------------------------------------------
 * | E B e  |                                                              |
 * | l l a  |                      ElementXTicks                           |
 * | e a    |                                                              |
 * | m n    |--------------------------------------------------------------
 * | e k    |                                                              |
 * | n A    |   ElementControls   ElementXLabel   ElementCursorPosition    |
 * | t r    |                                                              |
 * -------------------------------------------------------------------------
 */

export class XYPlotPlot {
    _mainWidget: XYPlot;

    // helper classes for extracted rendering / UI
    _settings: XYPlotPlotSettings;
    _legend: XYPlotPlotLegend;
    _webgl: XYPlotPlotWebGl;

    // where the mouse is in the window, undefined outside of the plot
    private _cursorPoint: { clientX: number, clientY: number } | undefined = undefined;

    // state setters of the mounted elements
    forceUpdateCursorValue: (value: {}) => void = () => { };
    forceUpdate: (value: {}) => void = () => { };

    // size of the plot region: what the ticks and labels leave of the widget
    _plotWidth: number = 0;
    _plotHeight: number = 0;

    // only one x axis
    xAxis: type_xAxis = {
        label: "x label",
        displayScale: "Linear",
        autoScale: false,
        valMin: 0,
        valMax: 100,
        showGrid: true,
        numGrids: 5,
    };

    // multiple y axes
    yAxes: type_yAxis[] = [];

    selectedTraceIndex: number = 0;

    // Absent until the trace has received x data. A scalar can apply to a whole y waveform.
    private readonly _xKind = new Map<number, "scalar" | "waveform">();

    // 0, 1, 2, ..., as long as the longest waveform that is drawn against its index
    private readonly _indices: number[] = [];

    constructor(mainWidget: XYPlot) {
        this._mainWidget = mainWidget;

        // initialize helper classes
        this._settings = new XYPlotPlotSettings(this);
        this._legend = new XYPlotPlotLegend(this);
        this._webgl = new XYPlotPlotWebGl(this);
    }

    // -------------- element ----------------------------

    _Element = () => {

        this.updatePlotWidthHeight();
        if (!g_widgets1.isEditing()) {
            this.updateTicksInfoOfOldSize();
        }

        const [, forceUpdate] = React.useState({});
        this.forceUpdate = forceUpdate;

        if (!this.hasFrame()) {
            return <this._ElementPlot></this._ElementPlot>;
        }

        return (
            <div
                style={{
                    position: "absolute",
                    top: "0px",
                    left: "0px",
                    width: "100%",
                    height: "100%",
                    display: "inline-flex",
                    flexFlow: "column",
                    justifyContent: "flex-start",
                    alignItems: "flex-end",
                    overflow: "visible",
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        width: `100%`,
                        flexGrow: 0,
                        flexShrink: 0,
                        flexFlow: "row",
                        justifyContent: "flex-start",
                        alignItems: "center",
                    }}
                >
                    {/* y axis label area */}
                    <this._ElementYLabel></this._ElementYLabel>
                    {/* y axis ticks */}
                    <this._ElementYTicks></this._ElementYTicks>
                    {/* plot */}
                    <this._ElementPlot></this._ElementPlot>
                </div>
                <div
                    style={{
                        position: "relative",
                        width: this.getPlotWidth(),
                        display: "inline-flex",
                        flexGrow: 0,
                        flexShrink: 0,
                        flexFlow: "column",
                        justifyContent: "flex-end",
                        alignItems: "flex-start",
                    }}
                >
                    <this._ElementXTicks></this._ElementXTicks>
                    <div
                        style={{
                            position: "relative",
                            width: `100%`,
                            height: xAxisLabelHeight,
                            display: "grid",
                            gridTemplateColumns: "1fr minmax(0, auto) 1fr",
                            alignItems: "center",
                        }}
                    >
                        <this._ElementControls></this._ElementControls>
                        <this._ElementXLabel></this._ElementXLabel>
                        <this._ElementCursorPosition></this._ElementCursorPosition>
                    </div>
                </div>
            </div>
        );
    };

    // ----------- X, Y ticks and labels elements --------

    _ElementYLabel = () => {

        if (g_widgets1.isEditing()) {
            return (
                <div
                    style={{
                        position: "relative",
                        display: "inline-flex",
                        justifyContent: "center",
                        alignItems: "center",
                        width: yAxisLabelWidth,
                        height: this.getPlotHeight(),
                        margin: "0px",
                        padding: "0px",
                    }}
                >
                    Y
                </div>
            );
        }

        const color = this.calcSelectedTraceColor();

        const yAxis = this.getSelectedYAxis();
        const clipLabel = !this.getMainWidget().getText().overflowVisible;

        return (
            <div
                style={{
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center",
                    width: yAxisLabelWidth,
                    height: this.getPlotHeight(),
                    margin: "0px",
                    padding: "0px",
                    color: color,
                }}
            >
                <div
                    style={{
                        transform: "rotate(-90deg)",
                        // Limit the unrotated width so clipping keeps the beginning of the label.
                        maxWidth: clipLabel ? this.getPlotHeight() : undefined,
                        flexShrink: 0,
                        overflow: clipLabel ? "hidden" : "visible",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        pointerEvents: "none",
                    }}
                >
                    {yAxis === undefined ? "" : this.getMainWidget().expandText(yAxis.label)}
                </div>
            </div>
        );
    };

    _ElementYTicks = () => {

        const yAxis = this.getSelectedYAxis();
        if (g_widgets1.isEditing() || yAxis === undefined) {
            return (
                <div
                    style={{
                        position: "relative",
                        width: yAxisTickWidth,
                        height: this.getPlotHeight(),
                        display: "inline-flex",
                        flexGrow: 0,
                        flexShrink: 0,
                    }}
                >
                </div>
            );
        }

        const color = this.calcSelectedTraceColor();

        const { scale, yValMin, yValMax, numYgrid } = yAxis["ticksInfo"];

        return (
            <div
                style={{
                    position: "relative",
                    width: yAxisTickWidth,
                    height: this.getPlotHeight(),
                    display: "inline-flex",
                    flexGrow: 0,
                    flexShrink: 0,
                }}
            >
                <PlotScale
                    min={yValMin}
                    max={yValMax}
                    numIntervals={numYgrid}
                    position={"left"}
                    length={this.getPlotHeight()}
                    scale={scale}
                    color={color}
                    fontSize={this.getMainWidget().getAllStyle().fontSize}
                />
            </div>
        )
    };

    _ElementXTicks = () => {

        const yAxis = this.getSelectedYAxis();
        if (g_widgets1.isEditing() || yAxis === undefined) {
            return (
                <div
                    style={{
                        position: "relative",
                        height: xAxisTickHeight,
                        width: this.getPlotWidth(),
                        display: "inline-flex",
                        flexGrow: 0,
                        flexShrink: 0,
                    }}
                >
                </div>
            );
        }

        const { xValMin, xValMax, numXgrid } = yAxis["ticksInfo"];

        const color = this.calcSelectedTraceColor();

        return (
            <div
                style={{
                    position: "relative",
                    height: xAxisTickHeight,
                    width: this.getPlotWidth(),
                    display: "inline-flex",
                    flexGrow: 0,
                    flexShrink: 0,
                }}
            >

                <PlotScale
                    min={xValMin}
                    max={xValMax}
                    numIntervals={numXgrid}
                    position={"bottom"}
                    length={this.getPlotWidth()}
                    scale={this.xAxis.displayScale}
                    color={color}
                    fontSize={this.getMainWidget().getAllStyle().fontSize}
                />
            </div>
        )
    };

    _ElementXLabel = () => {

        if (g_widgets1.isEditing()) {
            return (
                <div
                    style={{
                        display: "inline-flex",
                    }}
                >
                    X
                </div>
            )
        }

        return (
            <div
                style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    pointerEvents: "none",
                }}
            >
                {this.getMainWidget().expandText(this.xAxis.label)}
            </div>
        );
    };

    // ----------- plot region ---------------------

    _ElementPlot = () => {

        if (g_widgets1.isEditing()) {
            // placeholder
            return (
                <div
                    style={{
                        width: this.getPlotWidth(),
                        height: this.getPlotHeight(),
                        outline: "1px solid black",
                        position: "relative",
                    }}
                >
                    <img
                        src={`${getBasePath()}/webpack/resources/webpages/gridlines.svg`}
                        style={{
                            width: "100%",
                            height: "100%",
                        }}
                    >
                    </img>

                </div>
            );
        }

        return (
            <div
                style={{
                    width: this.getPlotWidth(),
                    height: this.getPlotHeight(),
                    outline: "1px solid black",
                    position: "relative",
                }}
                onMouseMove={this.updateCursorValue}
                onMouseLeave={() => {
                    this._cursorPoint = undefined;
                    this.forceUpdateCursorValue({});
                }}
            >
                {/* tick lines first */}
                <this._ElementXYGridLines></this._ElementXYGridLines>
                {/* data */}
                <this._webgl._ElementLinesWebGl></this._webgl._ElementLinesWebGl>
                {/* legend */}
                <this._legend._Element></this._legend._Element>
            </div>
        );
    };

    _ElementXYGridLines = () => {
        const yAxis = this.getSelectedYAxis();
        if (yAxis === undefined) {
            return null;
        }

        const { xTickPositions, yTickPositions } = yAxis["ticksInfo"];
        return (
            <GridLines
                width={this.getPlotWidth()}
                height={this.getPlotHeight()}
                xPositions={this.xAxis["showGrid"] === false ? [] : xTickPositions}
                yPositions={yAxis["showGrid"] === false ? [] : yTickPositions}
            />
        );
    };

    // -------------- control elements --------------

    _ElementControls = () => {

        if (g_widgets1.isEditing()) {
            return (
                <div
                    style={{
                        display: "inline-flex",
                        flexFlow: "row",
                        justifyContent: "flex-start",
                        alignItems: "center",
                        width: 0,
                        overflow: "visible",
                    }}
                >
                    {" "}
                </div>
            );
        }

        const mainWidget = this.getMainWidget();
        const fontSize = mainWidget.getAllStyle()["fontSize"];
        const buttonStyle: React.CSSProperties = {
            borderRadius: 2,
            padding: 3,
            display: "inline-flex",
            justifyContent: "center",
            height: "100%",
            alignItems: "center",
            opacity: 0.25,
        };

        return (
            <div
                style={{
                    display: "inline-flex",
                    flexFlow: "row",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    justifySelf: "start",
                }}
            >
                {/* copy the data */}
                <this._ElementControlButton
                    icon="copy-symbol.svg"
                    iconSize={{ height: (fontSize * 3) / 4 }}
                    style={{ ...buttonStyle, marginLeft: 5, opacity: 0.5 }}
                    onMouseDown={() => {
                        void g_widgets1.getChannelsManager().copyWidgetChannelValues(mainWidget.getWidgetKey());
                    }}
                />
                {/* settings page */}
                <this._ElementControlButton
                    icon="settings.svg"
                    iconSize={{ height: fontSize }}
                    style={buttonStyle}
                    onClick={() => {
                        this.getSettings().createComponents();
                        mainWidget.showSettings = true;
                        g_widgets1.addToForceUpdateWidgets(mainWidget.getWidgetKey());
                        g_widgets1.addToForceUpdateWidgets("GroupSelection2");

                        g_flushWidgets();
                    }}
                />
                {/* show or hide the legend */}
                <this._ElementControlButton
                    icon="legend-symbol.svg"
                    iconSize={{ width: fontSize }}
                    style={{ opacity: 0.25 }}
                    onMouseDown={() => {
                        mainWidget.getText()["showLegend"] = !mainWidget.getText()["showLegend"];
                        this.forceUpdate({});
                    }}
                />
            </div>
        );
    };

    _ElementControlButton = ({ icon, iconSize, style, onMouseDown, onClick }: {
        icon: string;
        iconSize: { width?: number; height?: number };
        style: React.CSSProperties;
        onMouseDown?: () => void;
        onClick?: () => void;
    }) => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        const setAppearance = (cursor: string, opacity: string) => {
            if (elementRef.current !== null) {
                elementRef.current.style["cursor"] = cursor;
                elementRef.current.style["opacity"] = opacity;
            }
        };
        const unlessEditing = (action: (() => void) | undefined) => () => {
            if (!g_widgets1.isEditing()) {
                action?.();
            }
        };

        return (
            <div
                ref={elementRef}
                style={style}
                onMouseEnter={unlessEditing(() => setAppearance("pointer", "1"))}
                onMouseLeave={unlessEditing(() => setAppearance("default", "0.25"))}
                onMouseDown={(event) => {
                    if (event.button === 0) {
                        unlessEditing(onMouseDown)();
                    }
                }}
                onClick={unlessEditing(onClick)}
            >
                <img
                    src={`${getBasePath()}/webpack/resources/webpages/${icon}`}
                    {...iconSize}
                ></img>
            </div>
        );
    };

    /** The values under the mouse. They change also without the mouse, when another trace is selected or new data arrives. */
    _ElementCursorPosition = () => {
        const [, forceUpdate] = React.useState({});
        this.forceUpdateCursorValue = forceUpdate;

        React.useEffect(() => {
            // the wheel scrolls the page below a mouse that does not move
            const handleScroll = () => {
                if (this._cursorPoint !== undefined) {
                    forceUpdate({});
                }
            };
            window.addEventListener("scroll", handleScroll);
            return () => window.removeEventListener("scroll", handleScroll);
        }, []);

        const yAxis = this.getSelectedYAxis();
        if (g_widgets1.isEditing() || yAxis === undefined) {
            return (
                <div
                    style={{
                        display: "inline-flex",
                        width: 0,
                        overflow: "visible",
                        flexDirection: "row-reverse",
                    }}
                >
                    {" "}
                </div>
            )
        }

        const color = yAxis["lineColor"];
        return (
            <div
                style={{
                    display: "inline-flex",
                    width: 0,
                    overflow: "visible",
                    flexDirection: "row-reverse",
                    justifySelf: "end",
                    pointerEvents: "none",
                    color: color,
                }}
            >
                {this.calcCursorValue()}
            </div>
        );
    };

    // ------------------- coordinates and ranges --------------

    private projectTrace = (index: number) => {
        const { yData, ticksInfo } = this.yAxes[index];
        const { scale, xValMin, xValMax, yValMin, yValMax } = ticksInfo;
        const xData = this.getXData(index);
        const length = Math.min(xData.length, yData.length);
        const x = projectAxis(xData, xValMin, xValMax, this.xAxis.displayScale, length);
        const y = projectAxis(yData, yValMin, yValMax, scale, length);
        return { x, y, length };
    };

    /** The points of a trace, for its markers. */
    mapXYsToPointsWebGl = (index: number): Float32Array => {
        const { x, y } = this.projectTrace(index);
        return mapXYsToPointsWebGl(x.data, y.data, x.min, x.max, y.min, y.max);
    };

    /** The line segments between the points of a trace. */
    mapXYsToSegmentsWebGl = (index: number): Float32Array => {
        const { ticksInfo, lineStyle, lineWidth } = this.yAxes[index];
        const { xValMin, xValMax, xLength } = ticksInfo;
        const { x, y, length } = this.projectTrace(index);
        let start = 0;
        let end = length;
        // Only untransformed sample indices have a constant pixel spacing. Dashes begin at the first point.
        if (x.data === this._indices && lineStyle === "solid" && xLength > 0) {
            // the ends of a thick line are round
            const margin = Math.abs(xValMax - xValMin) / xLength * lineWidth;
            start = Math.max(start, Math.floor(Math.min(xValMin, xValMax) - margin));
            end = Math.min(end, Math.ceil(Math.max(xValMin, xValMax) + margin) + 1);
        }
        return mapXYsToSegmentsWebGl(x.data, y.data, x.min, x.max, y.min, y.max, start, end);
    };

    /**
     * The x values of a trace. The y values are drawn against their index as long as there is no x data,
     * and also when the x channel has one value for a whole y waveform.
     */
    private getXData = (index: number): number[] => {
        const { xData, yData } = this.yAxes[index];
        const kind = this._xKind.get(index);
        if (kind === "waveform" || (kind === "scalar" && yData.length <= 1)) {
            return xData;
        }
        for (let ii = this._indices.length; ii < yData.length; ii++) {
            this._indices.push(ii);
        }
        return this._indices;
    };

    /** The y values that have an x value. The others are not drawn. */
    private getDrawnYData = (index: number): number[] => {
        const { yData } = this.yAxes[index];
        const xData = this.getXData(index);
        const logX = this.xAxis.displayScale === "Log10";
        if (xData === this._indices) {
            return logX ? yData.slice(1) : yData;
        }
        return yData.filter((_, ii) => Number.isFinite(xData[ii]) && (!logX || xData[ii] > 0));
    };

    /** One shared x axis covers the points of all traces, including traces drawn against their index. */
    private calcXRange = (): [number, number] => {
        const { autoScale, valMin, valMax, displayScale: xScale } = this.xAxis;
        if (!autoScale) {
            return axisRange(valMin, valMax, xScale);
        }

        let min = Infinity, max = -Infinity;
        this.yAxes.forEach(({ yData, displayScale, lineStyle, pointType }, index) => {
            if (lineStyle === "none" && pointType === "none") {
                return;
            }
            const xData = this.getXData(index);
            const length = Math.min(xData.length, yData.length);
            for (let ii = 0; ii < length; ii++) {
                const x = xData[ii], y = yData[ii];
                if (!Number.isFinite(x) || !Number.isFinite(y) || (xScale === "Log10" && x <= 0) || (displayScale === "Log10" && y <= 0)) {
                    continue;
                }
                min = Math.min(min, x);
                max = Math.max(max, x);
            }
        });
        // Keep the configured limits for an empty plot and for switching back to manual scaling.
        return min <= max ? axisRange(min, max, xScale) : axisRange(valMin, valMax, xScale);
    };

    private calcXTicks = () => {
        this.updatePlotWidthHeight();
        const [xValMin, xValMax] = this.calcXRange();
        const xLength = this.getPlotWidth();
        const numXgrid = this.xAxis.numGrids;
        const scale = this.xAxis.displayScale;
        const { values: xTickValues, positions: xTickPositions } = axisTicks(xValMin, xValMax, scale, numXgrid, xLength, "horizontal");
        return { xValMin, xValMax, xLength, numXgrid, xTickValues, xTickPositions };
    };

    /** A change to one trace can move every trace along x. Only changed traces need new y limits. */
    updateAllTicksInfo = (updatedTraces?: ReadonlySet<number>) => {
        const xTicks = this.calcXTicks();
        this.yAxes.forEach(({ ticksInfo }, index) => {
            if (updatedTraces === undefined || updatedTraces.has(index)) {
                this.updateTicksInfo(index, xTicks);
            } else {
                Object.assign(ticksInfo, xTicks);
            }
        });
    };

    /** The grid, labels, WebGL canvas and cursor all use the same coordinates. */
    updateTicksInfo = (index: number, xTicks = this.calcXTicks()) => {
        const yAxis = this.yAxes[index];
        if (yAxis === undefined) {
            return;
        }
        const scale = yAxis.displayScale;
        const autoRange = yAxis.autoScale ? minMaxOnScale(this.getDrawnYData(index), scale) : undefined;
        const [yValMin, yValMax] = autoRange
            ? axisRange(...autoRange, scale, true)
            : axisRange(yAxis.valMin, yAxis.valMax, scale);
        const yLength = this.getPlotHeight();
        const numYgrid = yAxis.numGrids;
        const { values: yTickValues, positions: yTickPositions } = axisTicks(yValMin, yValMax, scale, numYgrid, yLength, "vertical");
        yAxis.ticksInfo = { ...xTicks, scale, yValMin, yValMax, yLength, numYgrid, yTickValues, yTickPositions };
    };

    /** The ticks have positions in pixels. While operating, the rules of an Embedded Display can change the size of its content. */
    private updateTicksInfoOfOldSize = () => {
        if (this.yAxes.some(({ ticksInfo }) => ticksInfo.xLength !== this.getPlotWidth() || ticksInfo.yLength !== this.getPlotHeight())) {
            this.updateAllTicksInfo();
        }
    };

    /** Whether the axes and the controls are shown. Without them the plot fills the widget. */
    private hasFrame = (): boolean => {
        const mainWidget = this.getMainWidget();
        return { ...mainWidget.getText(), ...mainWidget.getRulesText() }["showFrame"] === true;
    }

    updatePlotWidthHeight = () => {
        // getAllStyle() is empty until the widget is drawn, but its first data can arrive before that
        const mainWidget = this.getMainWidget();
        const { width, height } = { ...mainWidget.getStyle(), ...mainWidget.getRulesStyle() };
        if (this.hasFrame()) {
            // a small widget has no space for the plot
            this.setPlotWidth(Math.max(width - yAxisLabelWidth - yAxisTickWidth, 0));
            this.setPlotHeight(Math.max(height - xAxisLabelHeight - xAxisTickHeight, 0));
        } else {
            this.setPlotWidth(width);
            this.setPlotHeight(height);
        }
    }

    updateCursorValue = (event: React.MouseEvent) => {
        this._cursorPoint = { clientX: event.clientX, clientY: event.clientY };
        this.forceUpdateCursorValue({});
    };

    calcCursorValue = (): string => {
        const yAxis = this.getSelectedYAxis();
        if (yAxis === undefined || this._cursorPoint === undefined) {
            return "";
        }

        // cursor location inside trace plot region
        const { left, top, width, height, transform } = this.getMainWidget().getAllStyle();
        const [x, y] = undoRotation(getMouseEventClientX(this._cursorPoint), getMouseEventClientY(this._cursorPoint), { left, top, width, height }, transform);
        const pointX = x - yAxisLabelWidth - yAxisTickWidth - left;
        const pointY = y - top;

        const { scale, xValMin, xValMax, yValMin, yValMax } = yAxis["ticksInfo"];

        if (this.getPlotWidth() <= 0 || this.getPlotHeight() <= 0) {
            return "";
        }
        const valX = axisValue(pointX / this.getPlotWidth(), xValMin, xValMax, this.xAxis.displayScale);
        const valY = axisValue(1 - pointY / this.getPlotHeight(), yValMin, yValMax, scale);
        if (!Number.isFinite(valX) || !Number.isFinite(valY)) {
            return "";
        }
        return `(${valX.toPrecision(4)}, ${valY.toPrecision(4)})`;
    };

    // ------------------- traces and data ---------------

    /** A new trace with the first name and the first color that no other trace has. */
    generateDefaultYAxis = (): type_yAxis => {
        const labels = this.yAxes.map(({ label }) => label);
        let nameIndex = 0;
        while (labels.includes(`y${nameIndex}`)) nameIndex++;
        const colors = Array.from({ length: numTraceColors }, (_, index) => generateRgbaColor(index));
        // the same color can be written in several ways
        const usedColors = this.yAxes.map(({ lineColor }) => `${rgbaStrToRgbaArray(lineColor)}`);
        return {
            ...structuredClone(defaultXYPlotYAxis),
            label: `y${nameIndex}`,
            // the colors begin again when all of them are in use
            lineColor: colors.find(color => !usedColors.includes(`${rgbaStrToRgbaArray(color)}`)) ?? colors[this.yAxes.length % numTraceColors],
        }
    };

    /** Forget the data of all traces: when the display switches between editing and operating mode, and after a trace is added or removed. */
    initRuntimeData = () => {
        for (const yAxis of this.yAxes) {
            yAxis["xData"] = [];
            yAxis["yData"] = [];
        }
        this._xKind.clear();
        this._indices.length = 0;
        this._cursorPoint = undefined;
        // the axes are drawn also before the first data arrives
        this.updateAllTicksInfo();
        // the selected trace may have been removed
        this.selectedTraceIndex = Math.max(Math.min(this.selectedTraceIndex, this.yAxes.length - 1), 0);
    };

    /**
     * When new channel data arrives:
     * (1) update the corresponding yAxis["xData"], yAxis["yData"]
     * (2) calculate the yAxis["ticksInfo"]
     */
    mapDbrDataWitNewData = (newChannelNames: string[]) => {
        if (g_widgets1.isEditing()) {
            return;
        }

        const channelsManager = g_widgets1.getChannelsManager();
        const updatedTraces: Set<number> = new Set();

        const names = this.getMainWidget().getChannelNames();
        const changed = (name: string) => name && newChannelNames.includes(channelsManager.keyFor(name) ?? "");
        // An enum's coordinate is its numeric state, even when the PV also has labels.
        const sample = (name: string) => !name || channelsManager.isWaitingForSample(name)
            ? undefined : channelsManager.getWidgetValue(name, true);
        this.yAxes.forEach((yAxis, index) => {
            const xName = names[2 * index], yName = names[2 * index + 1];
            if (!changed(xName) && !changed(yName)) {
                return;
            }
            // Keep the last complete pair while either PV is disconnected. On reconnect pick up
            // any changes to the other PV too. Until the first x sample, indices are still usable.
            const y = sample(yName), x = sample(xName);
            if (y === undefined || (x === undefined && this._xKind.has(index))) {
                return;
            }
            if (x !== undefined) {
                yAxis.xData = this.toWaveform(xName, x);
                this._xKind.set(index, !Array.isArray(x) && yAxis.xData.length === 1 ? "scalar" : "waveform");
            }
            yAxis.yData = this.toWaveform(yName, y);
            updatedTraces.add(index);
        });

        // the x and y data of a trace mostly arrive together
        if (this.xAxis.autoScale && updatedTraces.size > 0) {
            this.updateAllTicksInfo(updatedTraces);
        } else {
            updatedTraces.forEach(index => this.updateTicksInfo(index));
        }
    };

    /**
     * A CA waveform that has one element arrives as a plain number.
     *
     * Text has no numbers. The PV may have had some before its server was restarted, they must not stay on the plot.
     */
    private toWaveform = (channelName: string, value: type_IaValue): number[] => {
        const elements = Array.isArray(value) ? value : [value];
        if (typeof elements[0] === "number") {
            return elements as number[];
        }
        return hasLongIntegers(g_widgets1.getChannelsManager().findChannel(channelName)) ? elements.map(Number) : [];
    };

    // ---------------------- getters and setters -------------------------------

    getMainWidget = () => {
        return this._mainWidget;
    };

    getElement = () => {
        return <this._Element></this._Element>;
    };

    getElementSettings = () => {
        return this._settings.getElementSettings();
    };

    getSelectedYAxis = (): type_yAxis | undefined => {
        return this.yAxes[this.selectedTraceIndex];
    }

    /**
     * Get the color of the selected trace
     */
    calcSelectedTraceColor = () => {
        const selectedYAxis = this.getSelectedYAxis();
        return selectedYAxis === undefined ? "rgba(0, 0, 0, 1)" : selectedYAxis.lineColor;
    }

    getPlotWidth = () => {
        return this._plotWidth;
    }

    getPlotHeight = () => {
        return this._plotHeight;
    }

    setPlotWidth = (newWidth: number) => {
        this._plotWidth = newWidth;
    }

    setPlotHeight = (newHeight: number) => {
        this._plotHeight = newHeight;
    }

    getSettings = () => {
        return this._settings;
    }
}
