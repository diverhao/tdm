import { DataViewer } from "./DataViewer";
import * as React from "react";
import { ElementProfileBlockNameInput } from "../../mainWindow/MainWindowStyledComponents";
import { defaultFontSize } from "../../../common/GlobalVariables";
import { ChannelBatch } from "../../../common/Epics";
import { g_widgets1 } from "../../global/GlobalVariables";
import { g_flushWidgets } from "../../helperWidgets/Root/Root";
import { GridLines } from "../../helperWidgets/SharedElements/GridLines";
import { fixedLabelSpace, Scale } from "../../helperWidgets/SharedElements/Scale";
import { DataViewerPlotControls } from "./DataViewerPlotControls";
import { DataViewerPlotTraceHelper } from "./DataViewerPlotTraceHelper";
import { DataViewerPlotDataHelper } from "./DataViewerPlotDataHelper";
import { DataViewerPlotMouseHelper } from "./DataViewerPlotMouseHelper";
import { DataViewerPlotWebGl } from "./DataViewerPlotWebGl";
import { findVisiblePoints } from "./traceData";
import { type_DataViewer_yAxis } from "../../../common/types/type_widget_tdl";
import { EpicsDate } from "../../../common/EpicsDate";
import { calcLog10Limits, calcMousePosition, calcTickPositions, calcTicks, changeAxisLimits, mapPointToXy, mapXYsToSegmentsWebGl, minMaxOnScale, separateEqualLimits } from "../../global/PlotHelpers";

type type_xAxis = {
    label: string;
    valMin: number;
    valMax: number;
};

/** Which settings page is shown. A number from 0 on is the page of the trace with this index. */
export enum settingsIndexChoices {
    NONE = -2,
    MAIN = -1,
}

// layout
const titleHeight = 50;
const yAxisLabelWidth = 30;
const yAxisTickWidth = 30;
const xAxisLabelHeight = 30;
const xAxisTickHeight = 30;
export const toolbarHeight = 30;
const legendWidth = 170;

// limits for the zoom of the time axis [ms]
const minTimeWindow = 1;
const maxTimeWindow = 100 * 365 * 24 * 60 * 60 * 1000;

/**
 * -----------------------------------------------------------------------------------
 * |                                                                                 |
 * |                                 ElementTitle                                    |
 * |                                                                                 |
 * ----------------------------------------------------------------------------------|
 * |    |   |                                                              |         |
 * | E  | E |                                                              |   E     |
 * | l  | l |                                                              |   l     |
 * | e  | e |                                                              |   e     |
 * | m  | m |                                                              |   m     |
 * | e  | e |                                                              |   e     |
 * | n  | n |                                                              |   n     |
 * | t  | t |                      ElementPlot                             |   t     |
 * | Y  | Y |                                                              |   L     |
 * | L  | T |                                                              |   e     |
 * | a  | i |                                                              |   g     |
 * | b  | c |                                                              |   e     |
 * | e  | k |                                                              |   n     |
 * | l  | s |                                                              |   d     |
 * |    |   |                                                              |         |
 * |-----------------------------------------------------------------------|         |
 * |        |                                                              |         |
 * | E B    |                                                              |         |
 * | l l    |                      ElementXTicks                           |         |
 * | e a    |                                                              |         |
 * | m n    |                                                              |         |
 * | e k    |--------------------------------------------------------------|         |
 * | n A    |                                                              |         |
 * | t r    |                                                              |         |
 * |   e    |                      ElementXLabel                           |         |
 * |   a    |                                                              |         |
 * |---------------------------------------------------------------------------------|
 * |                                                                                 |
 * |                               ElementControls                                   |
 * |                                                                                 |
 * -----------------------------------------------------------------------------------
 */

export class DataViewerPlot {
    _mainWidget: DataViewer;

    // helper class for toolbar controls
    _controls: DataViewerPlotControls;
    // helper class for trace management
    _plotTraceHelper: DataViewerPlotTraceHelper;
    // helper class for data operations
    _plotDataHelper: DataViewerPlotDataHelper;
    // helper class for mouse event handlers
    _plotMouseHelper: DataViewerPlotMouseHelper;
    // helper class for drawing the traces
    private readonly _plotWebGl: DataViewerPlotWebGl;

    // Whether the right button was clicked less than 300 ms ago. The next click is a double click then.
    rightButtonClicked: boolean = false;

    // update cursor values without updating everything
    setCursorValue: React.Dispatch<React.SetStateAction<string>> | ((input: string) => void) = () => { };

    // trace
    // which trace is being selected
    _selectedTraceIndex: number = 0;
    _settingsIndex: settingsIndexChoices = settingsIndexChoices.NONE;
    traceIsMoving: boolean = true;

    // the title was changed since the last undo step
    private _isTitleChanged: boolean = false;

    // plot
    _plotWidth: number = 0;
    _plotHeight: number = 0;
    readonly plotRegionRef = React.createRef<HTMLDivElement>();
    // where the mouse is in the window
    lastCursorPointXY: [number, number] = [-100000, -100000];

    // only one x axis
    xAxis: type_xAxis = {
        label: "Time from now",
        valMin: -10 * 60 * 1000,
        valMax: 0,
    };

    // multiple y axes
    yAxes: type_DataViewer_yAxis[] = [];

    constructor(mainWidget: DataViewer) {
        this._mainWidget = mainWidget;
        this.moveXAxisToNow();

        this._controls = new DataViewerPlotControls(this);
        this._plotTraceHelper = new DataViewerPlotTraceHelper(this);
        this._plotDataHelper = new DataViewerPlotDataHelper(this);
        this._plotMouseHelper = new DataViewerPlotMouseHelper(this);
        this._plotWebGl = new DataViewerPlotWebGl(this);

        this.updatePlotWidthHeight();
    }

    // --------------------------- element ------------------------------------

    _Element = () => {

        // everytime resize the widget, update the sizes
        if (g_widgets1.isEditing()) {
            this.updatePlotWidthHeight();
        }

        if (g_widgets1.getRoot().getDisplayWindowClient().getIsUtilityWindow() && this.yAxes.length === 0) {
            this.updatePlotWidthHeight();
        }

        const width = this.getStyle()["width"];
        const height = this.getStyle()["height"];
        const plotHeight = this.getPlotHeight();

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
                    alignItems: "center",
                    overflow: "hidden",
                }}
            >
                {/* title */}
                <this._ElementTitle></this._ElementTitle>
                <div
                    style={{
                        height: height - titleHeight - toolbarHeight,
                        width: "100%",
                        display: "inline-flex",
                        flexFlow: "row",
                        justifyContent: "flex-start",
                        alignItems: "flex-start",
                    }}
                >
                    <div
                        style={{
                            width: width - legendWidth,
                            height: "100%",
                            display: "inline-flex",
                            flexFlow: "column",
                            justifyContent: "flex-start",
                            alignItems: "center",
                        }}
                    >
                        <div
                            style={{
                                display: "inline-flex",
                                width: "100%",
                                height: plotHeight,
                                flexDirection: "row",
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
                                display: "inline-flex",
                                width: "100%",
                                flexDirection: "column",
                                justifyContent: "flex-start",
                                alignItems: "flex-end",
                            }}
                        >
                            {/* x axis ticks */}
                            <this._ElementXTicks></this._ElementXTicks>
                            {/* x axis label */}
                            <this._ElementXLabel></this._ElementXLabel>
                        </div>
                    </div>
                    {/* legend */}
                    <this._ElementLegend></this._ElementLegend>
                </div>
                {/* control area */}
                <this._controls._ElementControls></this._controls._ElementControls>
            </div>
        );
    };

    _ElementTitle = () => {
        // the macros are not expanded while the title is edited, otherwise their values would be saved instead of them
        const [hasFocus, setHasFocus] = React.useState(false);
        const title = `${this.getText().title}`;
        return (
            <div
                onFocus={() => setHasFocus(true)}
                onBlur={() => {
                    setHasFocus(false);
                    this.registerTitle();
                }}
                style={{
                    position: "relative",
                    width: `100%`,
                    height: titleHeight,
                    display: "inline-flex",
                    flexFlow: "row",
                    justifyContent: "center",
                    alignItems: "center",
                    flexShrink: 0,
                    flexGrow: 0,
                }}
            >

                <ElementProfileBlockNameInput
                    additionalStyle={{
                        fontSize: 25,
                    }}
                    value={g_widgets1.isEditing() || hasFocus ? title : this.getMainWidget().getAllMacros().apply(title)}
                    onChange={(event) => {
                        event.preventDefault();
                        this.changeTitle(event.target.value);
                    }}
                ></ElementProfileBlockNameInput>
            </div>
        );
    };

    _ElementYLabel = () => {
        const color = this.calcSelectedTraceColor();
        const yAxis = this.getSelectedYAxis();

        if (g_widgets1.isEditing() || yAxis === undefined) {
            return (
                <div
                    style={{
                        display: "inline-flex",
                        justifyContent: "center",
                        alignItems: "center",
                        width: yAxisLabelWidth,
                        height: "100%",
                        color: color,
                    }}
                >
                    Y
                </div>
            );
        }

        return (
            <div
                style={{
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center",
                    width: yAxisLabelWidth,
                    height: "100%",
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
                    {this.getMainWidget().expandText(yAxis["label"])}
                </div>
            </div>
        );
    };

    _ElementYTicks = () => {

        const color = this.calcSelectedTraceColor();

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
                    <Scale
                        min={0}
                        max={10}
                        numIntervals={5}
                        position={"left"}
                        show={true}
                        length={this.getPlotHeight()}
                        scale={"Linear"}
                        color={color}
                        fontSize={this.getStyle().fontSize}
                        labelSpace={fixedLabelSpace}
                        compact={false}
                        showTicks={false}
                        showLabels={true}
                        showAxis={false}
                    >
                    </Scale>
                </div>
            );
        }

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
                    fontSize={this.getStyle().fontSize}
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

    // plot body
    _ElementPlot = () => {
        const isUtilityWindow = g_widgets1.getRoot().getDisplayWindowClient().getIsUtilityWindow();
        const showDummy = g_widgets1.isEditing() || (isUtilityWindow && this.yAxes.length === 0);

        React.useEffect(() => {
            window.addEventListener("keydown", this.handleKeyDown);
            return () => window.removeEventListener("keydown", this.handleKeyDown);
        }, []);

        React.useEffect(() => {
            const element = this.plotRegionRef.current;
            const { handleWheelOnPlot } = this.getPlotMouseHelper();
            // React listens to the wheel passively, then the page would scroll while the plot is zoomed
            element?.addEventListener("wheel", handleWheelOnPlot, { passive: false });
            return () => {
                element?.removeEventListener("wheel", handleWheelOnPlot);
                // An element that disappears under the mouse gets no "mouseleave" or "mouseup" event.
                this.removeMouseListeners();
            };
        }, [showDummy]);

        if (showDummy) {
            return <this._ElementPlotDummy></this._ElementPlotDummy>
        }

        return (
            <div
                // the start of this id tells that a right click belongs to the plot
                id={"DataViewerPlot-" + this.getMainWidget().getWidgetKey()}
                ref={this.plotRegionRef}
                style={{
                    width: `${this.getPlotWidth()}px`,
                    height: `${this.getPlotHeight()}px`,
                    outline: "1px solid black",
                }}
                onMouseEnter={() => {
                    window.addEventListener("mousemove", this.updateCursorElement);
                }}
                onMouseLeave={() => {
                    this.lastCursorPointXY = [-100000, -100000];
                    this.setCursorValue("");
                    window.removeEventListener("mousemove", this.updateCursorElement);
                }}
                onMouseDown={this.getPlotMouseHelper().handleMouseDownOnPlot}
                onDoubleClick={() => {
                    this.fetchArchiveData();
                }}

                // a double click with the right button scales the selected Y axis
                onContextMenu={(event: React.MouseEvent) => {
                    // right click
                    if (event.button !== 2) {
                        return;
                    }
                    if (this.rightButtonClicked === true) {
                        this.rightButtonClicked = false;

                        this.autoScaleYAxis(this.getSelectedTraceIndex());
                        this.updatePlot();
                    } else {
                        this.rightButtonClicked = true;
                        setTimeout(() => {
                            this.rightButtonClicked = false;
                        }, 300)
                    }
                }}
            >
                {/* tick lines first */}
                <this._ElementGridLines></this._ElementGridLines>
                {/* data */}
                <this._plotWebGl._ElementLines></this._plotWebGl._ElementLines>
            </div>
        );
    };

    /** The plot in editing mode. */
    _ElementPlotDummy = () => {
        const width = this.getPlotWidth();
        const height = this.getPlotHeight();

        const xTickPositions = calcTickPositions(calcTicks(-10, 0, 10 + 1, { scale: "Linear" }), -10, 0, width, { scale: "Linear" }, "horizontal");
        const yTickPositions = calcTickPositions(calcTicks(0, 10, 5 + 1, { scale: "Linear" }), 0, 10, height, { scale: "Linear" }, "vertical");

        return (
            <div
                style={{
                    width: width,
                    height: height,
                    outline: "1px solid black",
                }}
            >
                <GridLines width={width} height={height} xPositions={xTickPositions} yPositions={yTickPositions} />
            </div>
        );
    };

    _ElementGridLines = () => {
        const yAxis = this.getSelectedYAxis();
        if (yAxis === undefined) {
            return null;
        }

        const { xTickPositions, yTickPositions } = yAxis["ticksInfo"];
        return (
            <GridLines width={this.getPlotWidth()} height={this.getPlotHeight()} xPositions={xTickPositions} yPositions={yTickPositions} />
        );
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
                    <Scale
                        min={-10}
                        max={0}
                        numIntervals={10}
                        position={"bottom"}
                        show={true}
                        length={this.getPlotWidth()}
                        scale={"Linear"}
                        color={"rgba(0,0,0,1)"}
                        fontSize={this.getStyle().fontSize}
                        labelSpace={fixedLabelSpace}
                        compact={false}
                        showTicks={false}
                        showLabels={true}
                        showAxis={false}
                    >
                    </Scale>
                </div>
            );
        }

        const { numXgrid, xTickValMin, xTickValMax } = yAxis["ticksInfo"];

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
                    min={xTickValMin}
                    max={xTickValMax}
                    numIntervals={numXgrid}
                    position={"bottom"}
                    show={true}
                    length={this.getPlotWidth()}
                    scale={"Linear"}
                    color={color}
                    fontSize={this.getStyle().fontSize}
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
        const yAxis = this.getSelectedYAxis();
        if (g_widgets1.isEditing() || yAxis === undefined) {
            return (
                <div
                    style={{
                        position: "relative",
                        height: xAxisTickHeight,
                        width: this.getPlotWidth(),
                        display: "inline-flex",
                        justifyContent: "center",
                        flexGrow: 0,
                        flexShrink: 0,
                    }}
                >
                    Time since now (minute)
                </div>
            );
        }

        const { xTickUnit } = yAxis["ticksInfo"];

        return (
            <div
                style={{
                    width: `${this.getPlotWidth()}px`,
                    height: "100%",
                    display: "inline-flex",
                    flexFlow: "row",
                    justifyContent: "center",
                    alignItems: "center",
                }}
            >
                {this.xAxis.label}&nbsp;{"(" + xTickUnit + ")"}
            </div>
        );
    };

    _ElementLegend = () => {
        const elementAddTraceRef = React.useRef<HTMLDivElement>(null);

        if (g_widgets1.isEditing()) {
            return (
                <div
                    style={{
                        width: legendWidth,
                        height: this.getPlotHeight(),
                        display: "inline-flex",
                        flexFlow: "column",
                        justifyContent: "flex-start",
                        alignItems: "flex-start",
                        overflowY: "auto",
                        overflowX: "hidden",
                    }}
                >
                </div>
            )
        }

        return (
            <div
                style={{
                    width: legendWidth,
                    height: this.getPlotHeight(),
                    display: "inline-flex",
                    flexFlow: "column",
                    justifyContent: "flex-start",
                    alignItems: "flex-start",
                    overflowY: "auto",
                    overflowX: "hidden",
                }}
            >
                {this.yAxes.map((yAxis: type_DataViewer_yAxis, index: number) => {
                    let timeStr = "0000-00-00 00:00:00.000";
                    // a PV without a sample has no value, the line stays free
                    let valueStr = "\u00a0";
                    const lastSample = this.getPlotDataHelper().findLastSample(yAxis);
                    if (lastSample !== undefined) {
                        timeStr = EpicsDate.fromUnixTimeMs(lastSample[0]).toString();
                        valueStr = lastSample[1].toString();
                    }
                    const backgroundColor = this.getSelectedTraceIndex() === index ? "rgba(210, 210, 210, 1)" : "rgba(0,0,0,0)";
                    const color = yAxis.show ? yAxis.lineColor : "rgba(0,0,0,0.5)";
                    return (
                        <div
                            key={yAxis.label + `-${index}`}
                            style={{
                                display: "inline-flex",
                                flexFlow: "column",
                                justifyContent: "flex-start",
                                alignItems: "flex-start",
                                width: "100%",
                                height: "fit-content",
                                color: color,
                                margin: "3px",
                                backgroundColor: backgroundColor,
                            }}
                            onMouseEnter={() => {
                                this.setCursorValue("Click to select the trace, double-click to configure the trace.")
                            }}
                            onMouseLeave={() => {
                                this.setCursorValue("")
                            }}
                            onMouseDown={(event: React.MouseEvent) => {
                                if (event.button !== 0) {
                                    return;
                                }

                                this.setSelectedTraceIndex(index);
                                this.updatePlot();
                            }}

                            onDoubleClick={(event: React.MouseEvent) => {
                                if (event.button !== 0) {
                                    return;
                                }

                                this.getMainWidget().setSettingsIndex(index);
                                this.updatePlot();
                            }}
                        >
                            <div>{yAxis.show === true ? "" : "(hidden) "} {this.getMainWidget().expandText(yAxis.label)}&nbsp;</div>
                            <div>{timeStr}</div>
                            <div>{`${valueStr}`}</div>
                        </div>
                    );
                })}
                <div
                    ref={elementAddTraceRef}
                    style={{
                        display: "inline-flex",
                        flexFlow: "column",
                        justifyContent: "flex-start",
                        alignItems: "flex-start",
                        width: "100%",
                        height: "fit-content",
                        paddingTop: 5,
                        paddingBottom: 5,
                        paddingLeft: 5,
                        boxSizing: "border-box",
                        margin: "3px",
                        opacity: 0.3,
                    }}
                    onMouseDown={(event: React.MouseEvent) => {
                        if (event.button !== 0) {
                            return;
                        }
                        this.addTrace("");
                        this.getMainWidget().setSettingsIndex(this.getSelectedTraceIndex());
                        this.updatePlot();
                    }}
                    onMouseEnter={() => {
                        if (elementAddTraceRef.current !== null) {
                            elementAddTraceRef.current.style["opacity"] = "1";
                        }
                        this.setCursorValue("Add trace")
                    }}
                    onMouseLeave={() => {
                        if (elementAddTraceRef.current !== null) {
                            elementAddTraceRef.current.style["opacity"] = "0.3";
                        }
                        this.setCursorValue("")
                    }}
                >
                    <div style={{ fontSize: defaultFontSize * 1.5 }}>+</div>
                </div>
            </div >
        );
    };

    private changeTitle = (title: string) => {
        this.getText().title = title;
        this._isTitleChanged = true;
        this.updatePlot();
    };

    /** Make one undo step of the changes of the title. */
    registerTitle = () => {
        if (this._isTitleChanged) {
            this._isTitleChanged = false;
            g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
        }
    };

    // ------------------------ keyboard and mouse ----------------------------

    /** The space key stops and resumes the moving trace. A key that is held down does it once. */
    private handleKeyDown = (event: KeyboardEvent) => {
        const target = event.target;
        const isTyping = target instanceof HTMLElement
            && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
        if (event.code !== "Space" || event.repeat || isTyping || g_widgets1.isEditing()) {
            return;
        }
        // the page of a Group that is not shown still has its plots
        if (this.getMainWidget().isHidden() || this.getSettingsIndex() !== settingsIndexChoices.NONE) {
            return;
        }
        this.toggleTraceIsMoving();
    };

    private removeMouseListeners = () => {
        window.removeEventListener("mousemove", this.updateCursorElement);
        this.getPlotMouseHelper().stopDragging();
    };

    // ------------------------ trace (delegated to _plotTraceHelper) ----------------------------

    addTrace = (newChannelName: string) => {
        this.getPlotTraceHelper().addTrace(newChannelName);
    };

    renameTrace = (index: number, newTraceName: string) => {
        this.getPlotTraceHelper().renameTrace(index, newTraceName);
    };

    removeTrace = (index: number) => {
        this.getPlotTraceHelper().removeTrace(index);
    };

    // ---------------------- data (delegated to _plotDataHelper) -------------------------------

    fetchArchiveData = () => {
        this.getPlotDataHelper().fetchArchiveData();
    };

    mapDbrDataWitNewArchiveData = (data: {
        displayWindowId: string;
        widgetKey: string;
        channelName: string;
        startTime: number;
        endTime: number;
        archiveData: [number[], number[]];
    }) => {
        this.getPlotDataHelper().mapDbrDataWitNewArchiveData(data);
    };

    mapDbrDataWitNewData = (dbrDataList: ChannelBatch, incomplete?: Record<string, number[]>) => {
        this.getPlotDataHelper().mapDbrDataWitNewData(dbrDataList, incomplete);
    };

    exportData = () => {
        this.getPlotDataHelper().exportData();
    };

    prepareExportData = () => {
        return this.getPlotDataHelper().prepareExportData();
    };

    // ----------------------------- update -----------------------

    /**
     * Invoked when the plot should be updated, i.e.
     *
     * (1) scheduled periodic plot update, or
     *
     * (2) user operations: zoom in/out, pan left/right/up/down, change plot x/y plot range, add/remove trace, start/stop play
     *
     * Note: the lines of the traces are calculated during rendering, only for the visible time range.
     *
     * It does:
     *
     * (1) patch the data, this is a low-cost operation, do it anyway
     *    (1.1) end the line of a PV that is not connected
     *    (1.2) move the last point to the present time, so that the last value reaches it
     *
     * (2) update runtime plot info, such as x/y value min/max, tick positions
     *
     * (3) calculate cursor value
     *
     * (4) update the widget
     */
    updatePlot = (doFlush: boolean = true) => {
        if (g_widgets1.isEditing()) {
            return;
        }

        // (1)
        this.getPlotDataHelper().beginGaps();
        this.getPlotDataHelper().extendLines();

        // (2)
        for (let ii = 0; ii < this.yAxes.length; ii++) {
            this.updateTicksInfo(ii);
        }

        // (3)
        this.updateCursorElement();

        // (4)
        g_widgets1.addToForceUpdateWidgets(this.getMainWidget().getWidgetKey());
        if (doFlush) {
            g_flushWidgets();
        }
    };

    /**
     * Move the time window to the present time. It keeps its width.
     */
    moveXAxisToNow = () => {
        const width = this.xAxis.valMax - this.xAxis.valMin;
        this.xAxis.valMax = Date.now();
        this.xAxis.valMin = this.xAxis.valMax - width;
    };

    /**
     * Change the time window. One that is too short for the resolution of the times, or longer than any archive, is not
     * taken: the plot could not be zoomed back.
     */
    zoomXAxis = (valMin: number, valMax: number) => {
        const width = valMax - valMin;
        if (width >= minTimeWindow && width <= maxTimeWindow) {
            this.xAxis.valMin = valMin;
            this.xAxis.valMax = valMax;
        }
    };

    /** Stop the plot at the present time window, or let it follow the time again. */
    toggleTraceIsMoving = () => {
        this.traceIsMoving = !this.traceIsMoving;
        if (this.traceIsMoving) {
            this.moveXAxisToNow();
        }
        this.updatePlot();
    };

    // ----------------------------- ranges and coordinates -----------------------

    /**
     * Fit the Y axis of a trace to its visible values, with some space above and below.
     *
     * It changes the axis itself and does not replace it, because the data and the settings page belong to this object.
     */
    autoScaleYAxis = (index: number) => {
        const yAxis = this.yAxes[index];
        if (yAxis === undefined) {
            return;
        }
        const range = this.findVisibleYValueRange(index);
        if (yAxis.displayScale === "Log10") {
            if (range !== undefined) {
                [yAxis.valMin, yAxis.valMax] = changeAxisLimits(...range, "Log10", (logMin, logMax) => {
                    // a constant value needs a range, too
                    const margin = (logMax - logMin) * 0.1 || 0.05;
                    return [logMin - margin, logMax + margin];
                });
            }
            return;
        }
        if (range !== undefined) {
            const margin = (range[1] - range[0]) * 0.1;
            yAxis.valMin = range[0] - margin;
            yAxis.valMax = range[1] + margin;
        }

        // a constant value needs a range, too
        [yAxis.valMin, yAxis.valMax] = separateEqualLimits(yAxis.valMin, yAxis.valMax, "Linear");
    };

    /** The limits that a Y axis shows. Those in the settings can be anything. */
    private calcYLimits = ({ valMin, valMax, displayScale }: type_DataViewer_yAxis): [number, number] => {
        return separateEqualLimits(...(displayScale === "Log10" ? calcLog10Limits(valMin, valMax) : [valMin, valMax] as const), displayScale);
    };

    /**
     * Zoom or pan a Y axis. The function `change` gets and returns the limits, on a Log10 scale their logarithms.
     */
    changeYRange = (yAxis: type_DataViewer_yAxis, change: (min: number, max: number) => [number, number]) => {
        const [valMin, valMax] = changeAxisLimits(...this.calcYLimits(yAxis), yAxis.displayScale, change);
        // a range without a width could not be zoomed back
        if (valMin !== valMax && Number.isFinite(valMax - valMin)) {
            yAxis.valMin = valMin;
            yAxis.valMax = valMax;
        }
    };

    /**
     * Smallest and largest number that a trace has on the plot, or undefined if there is none. On a Log10 scale
     * these are the smallest and the largest number above 0.
     */
    findVisibleYValueRange = (index: number): [number, number] | undefined => {
        const yAxis = this.yAxes[index];
        if (yAxis === undefined) {
            return undefined;
        }
        const { xData, yData } = yAxis;
        const [start, end] = findVisiblePoints(xData, this.xAxis.valMin, this.xAxis.valMax);
        // one point alone is beside the plot, there is no line to it
        return end - start < 2 ? undefined : minMaxOnScale(yData.slice(start, end), yAxis.displayScale);
    }

    /**
     * The visible part of a trace in WebGL coordinates, see mapXYsToSegmentsWebGl() in PlotHelpers.
     */
    mapXYsToSegmentsWebGl = (index: number): Float32Array => {
        const { xData, yData, ticksInfo } = this.yAxes[index];
        const { scale, xValMin, xValMax, yValMin, yValMax } = ticksInfo;
        const [start, end] = findVisiblePoints(xData, xValMin, xValMax);
        return mapXYsToSegmentsWebGl(xData, yData, xValMin, xValMax, yValMin, yValMax, start, end, scale);
    };

    /**
     * Show the time and the value under the mouse in the toolbar.
     *
     * The place comes from the element and not from the settings of the widget: in Casw, CA Snooper and the Profiles
     * Viewer the plot is moved into another part of the page.
     *
     * @param event undefined if the mouse did not move, but the axes
     */
    updateCursorElement = (event?: MouseEvent) => {
        const yAxis = this.getSelectedYAxis();
        const plotRegion = this.plotRegionRef.current;
        if (yAxis === undefined || plotRegion === null) {
            return;
        }

        if (event !== undefined) {
            this.lastCursorPointXY = [event.clientX, event.clientY];
        }
        const [clientX, clientY] = this.lastCursorPointXY;
        // special case: the mouse is not on the plot region
        if (clientX === -100000) {
            return;
        }

        const [width, height] = [this.getPlotWidth(), this.getPlotHeight()];
        const [pointX, pointY] = calcMousePosition({ clientX, clientY }, plotRegion, width, height, this.getStyle().transform);
        const { scale, xValMin, xValMax, yValMin, yValMax } = yAxis["ticksInfo"];
        const [valX, valY] = mapPointToXy(pointX, pointY, xValMin, xValMax, yValMin, yValMax, width, height, scale);

        const timeStr = EpicsDate.fromUnixTimeMs(valX).toString();
        const valYStr = valY.toPrecision(4);
        this.setCursorValue(`(${timeStr}, ${valYStr})`);
    };

    updateTicksInfo = (index: number) => {
        this.updatePlotWidthHeight();

        const yAxis = this.yAxes[index];

        if (yAxis === undefined) {
            return;
        }
        // the time axis is always linear
        const scale = yAxis.displayScale;

        const { xValMin, xValMax, yValMin, yValMax } = this.calcXyValMinMax(index);

        const xLength = this.getPlotWidth();
        const yLength = this.getPlotHeight();
        // fixed numbers
        const numXgrid = 10;
        const numYgrid = 5;

        const { xTickValMin, xTickValMax, xTickUnit } = this.calcXTickRange(xValMin, xValMax);

        const xTickValues = calcTicks(xTickValMin, xTickValMax, numXgrid + 1, { scale: "Linear" });
        const xTickPositions = calcTickPositions(xTickValues, xTickValMin, xTickValMax, xLength, { scale: "Linear" }, "horizontal");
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
            xTickValMin,
            xTickValMax,
            xTickValues,
            xTickPositions,
            yTickValues,
            yTickPositions,
            xTickUnit,
        };
    }

    updatePlotWidthHeight = () => {
        // getAllStyle() has the old size until the widget is drawn, but the ticks are calculated before that
        const { width, height } = { ...this.getMainWidget().getStyle(), ...this.getMainWidget().getRulesStyle() };
        // a small widget has no space for the plot
        this.setPlotWidth(Math.max(width - yAxisLabelWidth - yAxisTickWidth - legendWidth, 0));
        this.setPlotHeight(Math.max(height - titleHeight - xAxisLabelHeight - xAxisTickHeight - toolbarHeight, 0));
    }

    calcXyValMinMax = (index: number) => {
        const yAxis = this.yAxes[index];

        // x
        const xValMin = this.xAxis["valMin"];
        const xValMax = this.xAxis["valMax"];

        // y
        const [yValMin, yValMax] = this.calcYLimits(yAxis);

        return { xValMin, xValMax, yValMin, yValMax };
    }

    /**
     * Convert epoch millisecond bounds to human-readable values relative to now.
     */
    calcXTickRange = (xValMin: number, xValMax: number): { xTickValMin: number; xTickValMax: number; xTickUnit: string } => {
        const xRangeMs = xValMax - xValMin;
        const absRange = Math.abs(xRangeMs);
        const oneSecond = 1000;
        const oneMinute = 60 * oneSecond;
        const oneHour = 60 * oneMinute;
        const oneDay = 24 * oneHour;
        const oneMonth = 30 * oneDay;

        let divisor: number;
        let unit: string;

        if (absRange < 6 * oneMinute) {
            divisor = oneSecond;
            unit = "second";
        } else if (absRange < 2 * oneHour) {
            divisor = oneMinute;
            unit = "minute";
        } else if (absRange < 2 * oneDay) {
            divisor = oneHour;
            unit = "hour";
        } else if (absRange < 6 * oneMonth) {
            divisor = oneDay;
            unit = "day";
        } else {
            divisor = oneMonth;
            unit = "month";
        }

        if (this.traceIsMoving || xValMax <= 0) {
            return {
                xTickValMin: -(absRange / divisor),
                xTickValMax: 0,
                xTickUnit: unit,
            };
        }

        const now = Date.now();
        return {
            xTickValMin: (xValMin - now) / divisor,
            xTickValMax: (xValMax - now) / divisor,
            xTickUnit: unit,
        };
    };

    // ---------------------- getters and setters -------------------------------

    /**
     * Get the color of the selected trace
     */
    calcSelectedTraceColor = () => {
        const selectedYAxis = this.getSelectedYAxis();
        return selectedYAxis === undefined ? "rgba(0, 0, 0, 1)" : selectedYAxis.lineColor;
    }

    getMainWidget = () => {
        return this._mainWidget;
    };

    getPlotTraceHelper = () => {
        return this._plotTraceHelper;
    };

    getPlotDataHelper = () => {
        return this._plotDataHelper;
    };

    getPlotMouseHelper = () => {
        return this._plotMouseHelper;
    };

    getStyle = () => {
        return this.getMainWidget().getStyle();
    };

    getText = () => {
        return this.getMainWidget().getText();
    };

    getChannelNames = () => {
        return this.getMainWidget().getChannelNames();
    };

    getElement = () => {
        return <this._Element></this._Element>;
    };

    setYAxes = (yAxes: type_DataViewer_yAxis[]) => {
        // deep copy
        this.yAxes = structuredClone(yAxes);
    };

    setSelectedTraceIndex = (newIndex: number) => {
        this._selectedTraceIndex = newIndex;
    }

    getSelectedTraceIndex = () => {
        return this._selectedTraceIndex;
    }

    getSelectedYAxis = (): type_DataViewer_yAxis | undefined => {
        return this.yAxes[this.getSelectedTraceIndex()];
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

    setSettingsIndex = (newIndex: settingsIndexChoices) => {
        this._settingsIndex = newIndex;
    }

    getSettingsIndex = () => {
        return this._settingsIndex;
    }
}
