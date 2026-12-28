import { XYPlot } from "./XYPlot";
import * as React from "react";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import type { type_IaValue } from "../../../common/Epics";
import { hasLongIntegers } from "../../channel/hasLongIntegers";
import { generateRgbaColor } from "../../../common/GlobalMethods";
import { g_widgets1, getBasePath, getMouseEventClientX, getMouseEventClientY } from "../../global/GlobalVariables";
import { XYPlotPlotLegend } from "./XYPlotPlotLegend";
import { XYPlotPlotSettings } from "./XYPlotPlotSettings";
import { XYPlotPlotWebGl } from "./XYPlotPlotWebGl";
import { GridLines } from "../../helperWidgets/SharedElements/GridLines";
import { fixedLabelSpace, Scale } from "../../helperWidgets/SharedElements/Scale";
import { type_XYPlot_yAxis as type_yAxis, type_XYPlot_xAxis as type_xAxis, defaultXYPlotYAxis } from "../../../common/types/type_widget_tdl";
import { calcLog10Limits, calcTickPositions, calcTicks, mapPointToXy, mapXYsToPointsWebGl, mapXYsToSegmentsWebGl, minMaxOnScale, undoRotation } from "../../global/PlotHelpers";

// the colors of new traces repeat after this number
const numTraceColors = 8;
const yAxisLabelWidth = 30;
const yAxisTickWidth = 30;
const xAxisLabelHeight = 30;
const xAxisTickHeight = 30;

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
        autoScale: false, // always false
        valMin: 0,
        valMax: 100,
        showGrid: true,
        numGrids: 5,
    };

    // multiple y axes
    yAxes: type_yAxis[] = [];

    selectedTraceIndex: number = 0;

    // positions in the channel list that have got a waveform since the operating mode began,
    // 2n is the x and 2n + 1 is the y channel of trace n
    private readonly _channelsWithData: Set<number> = new Set();

    // the traces whose x channel has a single value and not a waveform
    private readonly _tracesWithOneX: Set<number> = new Set();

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
                            display: "inline-flex",
                            flexFlow: "row",
                            justifyContent: "space-between",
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
                        overflow: "visible",
                        whiteSpace: "nowrap",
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
                <Scale
                    min={yValMin}
                    max={yValMax}
                    numIntervals={numYgrid}
                    position={"left"}
                    show={true}
                    length={this.getPlotHeight()}
                    scale={scale}
                    color={color}
                    fontSize={this.getMainWidget().getAllStyle().fontSize}
                    labelSpace={fixedLabelSpace}
                    compact={false}
                    fillDecade={true}
                    showTicks={false}
                    showLabels={true}
                    showAxis={false}
                >
                </Scale>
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

                <Scale
                    min={xValMin}
                    max={xValMax}
                    numIntervals={numXgrid}
                    position={"bottom"}
                    show={true}
                    length={this.getPlotWidth()}
                    scale={"Linear"}
                    color={color}
                    fontSize={this.getMainWidget().getAllStyle().fontSize}
                    labelSpace={fixedLabelSpace}
                    compact={false}
                    showTicks={false}
                    showLabels={true}
                    showAxis={false}
                >
                </Scale>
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
                    display: "inline-flex",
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
                    width: 0,
                    overflow: "visible",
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
                    color: color,
                }}
            >
                {this.calcCursorValue()}
            </div>
        );
    };

    // ------------------- coordinates and ranges --------------

    /** The points of a trace, for its markers. */
    mapXYsToPointsWebGl = (index: number): Float32Array => {
        const { yData, ticksInfo } = this.yAxes[index];
        const { scale, xValMin, xValMax, yValMin, yValMax } = ticksInfo;
        return mapXYsToPointsWebGl(this.getXData(index), yData, xValMin, xValMax, yValMin, yValMax, scale);
    };

    /** The line segments between the points of a trace. */
    mapXYsToSegmentsWebGl = (index: number): Float32Array => {
        const { yData, ticksInfo, lineStyle, lineWidth } = this.yAxes[index];
        const { scale, xValMin, xValMax, yValMin, yValMax, xLength } = ticksInfo;
        const xData = this.getXData(index);
        let start = 0;
        let end = Math.min(xData.length, yData.length);
        // The points outside of the plot are not drawn if they are easy to find. The dashes begin at the first point.
        if (xData === this._indices && lineStyle === "solid") {
            // the ends of a thick line are round
            const margin = Math.abs(xValMax - xValMin) / xLength * lineWidth;
            start = Math.max(start, Math.floor(Math.min(xValMin, xValMax) - margin));
            end = Math.min(end, Math.ceil(Math.max(xValMin, xValMax) + margin) + 1);
        }
        return mapXYsToSegmentsWebGl(xData, yData, xValMin, xValMax, yValMin, yValMax, start, end, scale);
    };

    /**
     * The x values of a trace. The y values are drawn against their index as long as there is no x data,
     * and also when the x channel has one value for a whole y waveform.
     */
    private getXData = (index: number): number[] => {
        const { xData, yData } = this.yAxes[index];
        if (this._channelsWithData.has(2 * index) && !(this._tracesWithOneX.has(index) && yData.length > 1)) {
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
        return xData === this._indices ? yData : yData.filter((_, ii) => Number.isFinite(xData[ii]));
    };

    /**
     * Recalculate the ranges and ticks of one trace and store them in its `ticksInfo`, so that the grid lines,
     * the labels, the WebGL canvas and the cursor position all use the same coordinates.
     *
     * Called for new data and for new settings.
     */
    updateTicksInfo = (index: number) => {
        this.updatePlotWidthHeight();

        const yAxis = this.yAxes[index];

        if (yAxis === undefined) {
            return;
        }
        // the x axis is always linear
        const scale = yAxis.displayScale;

        const { xValMin, xValMax, yValMin, yValMax } = this.calcXyValMinMax(index);
        const xLength = this.getPlotWidth();
        const yLength = this.getPlotHeight();
        const numXgrid = this.xAxis["numGrids"];
        const numYgrid = yAxis["numGrids"];
        const xTickValues = calcTicks(xValMin, xValMax, numXgrid + 1, { scale: "Linear" });
        const xTickPositions = calcTickPositions(xTickValues, xValMin, xValMax, xLength, { scale: "Linear" }, "horizontal");
        const yTickValues = calcTicks(yValMin, yValMax, numYgrid + 1, { scale: scale, fillDecade: true });
        const yTickPositions = calcTickPositions(yTickValues, yValMin, yValMax, yLength, { scale: scale }, "vertical");
        yAxis["ticksInfo"] = {
            scale,
            xValMin,
            xValMax,
            yValMin,
            yValMax,
            xLength,
            yLength,
            numXgrid,
            numYgrid,
            xTickValues,
            xTickPositions,
            yTickValues,
            yTickPositions,
        };
    }

    /** The ticks have positions in pixels. While operating, the rules of an Embedded Display can change the size of its content. */
    private updateTicksInfoOfOldSize = () => {
        this.yAxes.forEach(({ ticksInfo }, index) => {
            if (ticksInfo.xLength !== this.getPlotWidth() || ticksInfo.yLength !== this.getPlotHeight()) {
                this.updateTicksInfo(index);
            }
        });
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

    /** The ranges of the x and y axis for one trace. */
    private calcXyValMinMax = (index: number) => {
        const yAxis = this.yAxes[index];
        const [xValMin, xValMax] = this.widenEmptyRange(this.xAxis.valMin, this.xAxis.valMax);
        // as long as there is no number in the data, use the range in the settings
        const autoRange = yAxis.autoScale ? minMaxOnScale(this.getDrawnYData(index), yAxis.displayScale) : undefined;
        const yRange = this.widenEmptyRange(...(autoRange ?? [yAxis.valMin, yAxis.valMax]));
        const [yValMin, yValMax] = yAxis.displayScale === "Log10" ? calcLog10Limits(...yRange) : yRange;
        return { xValMin, xValMax, yValMin, yValMax };
    }

    /** A constant waveform has no range, but nothing can be drawn on an axis without one. */
    private widenEmptyRange = (valMin: number, valMax: number): [number, number] => {
        if (valMin !== valMax) {
            return [valMin, valMax];
        }
        const margin = Math.abs(valMin) * 0.05 || 1;
        return [valMin - margin, valMax + margin];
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

        const [valX, valY] = mapPointToXy(pointX, pointY, xValMin, xValMax, yValMin, yValMax, this.getPlotWidth(), this.getPlotHeight(), scale);
        return `(${valX.toPrecision(4)}, ${valY.toPrecision(4)})`;
    };

    // ------------------- traces and data ---------------

    generateDefaultYAxis = (index: number): type_yAxis => {
        return {
            ...structuredClone(defaultXYPlotYAxis),
            label: `y${index}`,
            lineColor: generateRgbaColor(index % numTraceColors),
        }
    };

    /** Forget the data of all traces: when the display switches between editing and operating mode, and after a trace is added or removed. */
    initRuntimeData = () => {
        for (const yAxis of this.yAxes) {
            yAxis["xData"] = [];
            yAxis["yData"] = [];
        }
        this._channelsWithData.clear();
        this._tracesWithOneX.clear();
        this._indices.length = 0;
        this._cursorPoint = undefined;
        // the axes are drawn also before the first data arrives
        this.yAxes.forEach((_, index) => this.updateTicksInfo(index));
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

        this.getMainWidget().getChannelNames().forEach((channelName, ii) => {
            const index = Math.floor(ii / 2);
            const yAxis = this.yAxes[index];
            // a file that was written by hand may have more channels than axes
            if (yAxis === undefined || !newChannelNames.includes(channelsManager.keyFor(channelName) ?? "")) {
                return;
            }
            const value = channelsManager.getWidgetValue(channelName);
            if (value === undefined) {
                return;
            }
            const newData = this.toWaveform(channelName, value);
            if (ii % 2 === 1) {
                yAxis["yData"] = newData;
            } else {
                yAxis["xData"] = newData;
                // text has no value at all
                const hasOneValue = !Array.isArray(value) && newData.length === 1;
                this._tracesWithOneX[hasOneValue ? "add" : "delete"](index);
            }
            this._channelsWithData.add(ii);
            updatedTraces.add(index);
        });

        // the x and y data of a trace mostly arrive together
        updatedTraces.forEach(index => this.updateTicksInfo(index));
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
