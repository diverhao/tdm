import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { ChannelBatch, stripIaDeclaration } from "../../../common/Epics";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { DataViewerSidebar } from "./DataViewerSidebar";
import { DataViewerPlot, settingsIndexChoices } from "./DataViewerPlot";
import { type_DataViewer_yAxis, defaultDataViewerYAxis } from "../../../common/types/type_widget_tdl";
import { type_DataViewer_tdl, defaultDataViewerTdl, defaultDataViewerTicksInfo } from "../../../common/types/type_widget_tdl";
import { DataViewerMainSettings } from "./DataViewerMainSettings";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { DataViewerTraceSetting } from "./DataViewerTraceSetting";

export class DataViewer extends BaseWidget {
    _plot: DataViewerPlot;
    _mainSettings: DataViewerMainSettings;
    _traceSetting: DataViewerTraceSetting;
    private _updateInterval: ReturnType<typeof setInterval> | undefined = undefined;
    // the update period that _updateInterval runs with, in ms
    private _runningPeriod: number = 0;

    constructor(widgetTdl: type_DataViewer_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        // plot region
        this._plot = new DataViewerPlot(this);
        this._plot.setYAxes(this.createYAxes(widgetTdl));

        // 2 setting pages
        this._mainSettings = new DataViewerMainSettings(this);
        this._traceSetting = new DataViewerTraceSetting(this);

        // the settings pages need sidebar components
        this.createSidebar();

        this.startUpdateInterval();
        this.addCleanup(() => clearInterval(this._updateInterval));
        // ensure there is one update after 1 second
        this.addSchedule(setTimeout(this.updateMovingPlot, 1000));

        // single-window DataViewer does not use "100%" for width or height
        // it needs explicit dimension for proper plotting of traces
        // when the window is resized
        // In other utility windows the plot is one part of the page, which sets its size.
        if (this.getText()["singleWidget"] === true) {
            this.registerUtilityWindowResizeCallback(() => {
                this.updatePlot();
            });
        }
    }

    /**
     * The y axes, which hold the settings of the traces, are matched to the channel names by their position.
     * A TDL made by TDM itself may have only the channel names, and an old one only the y axes.
     */
    private createYAxes = (widgetTdl: type_DataViewer_tdl): type_DataViewer_yAxis[] => {
        const yAxes: type_DataViewer_yAxis[] = widgetTdl.yAxes.map(yAxis => GlobalMethods.deepMerge(defaultDataViewerYAxis, yAxis));
        const channelNames = this.getChannelNamesLevel0();
        for (let ii = channelNames.length; ii < yAxes.length; ii++) {
            channelNames.push(yAxes[ii]["label"]);
        }
        for (let ii = yAxes.length; ii < channelNames.length; ii++) {
            yAxes.push(this.getPlot().getPlotTraceHelper().createYAxis(ii, stripIaDeclaration(channelNames[ii])));
        }
        return yAxes;
    };

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        // the web mode needs this to adjust the plot area in the beginning
        React.useEffect(() => {
            if (g_widgets1.getRoot().getDisplayWindowClient().getMainProcessMode() === "web") {
                window.dispatchEvent(new Event("resize"));
            }
        }, [])

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div
                    style={
                        this.getElementBodyRawStyle()
                    }
                    id="DataViewer"
                >
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                    {this.getMainSettings().getElement()}
                    {this.getTraceSetting().getElement()}
                </div>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        // Invoked upon the widget rendered for the first time, and again after it was selected or deselected.
        // So it must not change anything that belongs to the display.
        React.useEffect(() => {
            const plot = this.getPlot();
            plot.setSelectedTraceIndex(0);
            // in an Embedded Display the PVs may be connected already
            plot.yAxes.forEach(yAxis => void plot.getPlotDataHelper().addPresentSample(yAxis));
            plot.updatePlot(true);
        }, [])

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: this.getText().overflowVisible ? "visible" : "hidden",
                    flexDirection: "column",
                    fontFamily: this.getStyle().fontFamily,
                    fontSize: this.getStyle().fontSize,
                    fontStyle: this.getStyle().fontStyle,
                    whiteSpace: "nowrap",
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                {this.getPlot().getElement()}
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    // -------------------- update ----------------

    /** The update period in ms. An unusable value counts as the default, and the redraws leave time for other work. */
    calcUpdatePeriod = () => {
        const period = this.getText()["updatePeriod"];
        const seconds = Number.isFinite(period) && period > 0 ? period : defaultDataViewerTdl.text.updatePeriod;
        // setInterval() cannot wait longer than 2^31 - 1 ms
        return Math.min(Math.max(seconds * 1000, 50), 2 ** 31 - 1);
    };

    private startUpdateInterval = () => {
        clearInterval(this._updateInterval);
        this._runningPeriod = this.calcUpdatePeriod();
        this._updateInterval = setInterval(this.updateMovingPlot, this._runningPeriod);
    };

    /** Periodic update: a new sample does not redraw the plot on its own. */
    private updateMovingPlot = () => {
        if (g_widgets1 === undefined || g_widgets1.isEditing()) {
            return;
        }
        if (this.isHidden()) {
            // only the lines go on
            this.getPlot().getPlotDataHelper().beginGaps();
            this.getPlot().getPlotDataHelper().extendLines();
            return;
        }
        this.moveAndUpdatePlot(true);
    };

    private moveAndUpdatePlot = (doFlush: boolean) => {
        const plot = this.getPlot();
        if (plot.traceIsMoving === true) {
            plot.moveXAxisToNow();
        }
        this.updatePlot(doFlush);
    };

    /** The plot was not updated while it was hidden. */
    unhide(flush: boolean) {
        this.moveAndUpdatePlot(false);
        super.unhide(flush);
    }

    updatePlot = (doFlush: boolean = true) => {
        // the period can be changed on the settings page
        if (this.calcUpdatePeriod() !== this._runningPeriod) {
            this.startUpdateInterval();
        }
        this.getPlot().updatePlot(doFlush);
    };

    // -------------------- channels and data ----------------

    /** The traces find their channels by position, so a PV that is plotted twice stays in the list twice. */
    processChannelNames() {
        super.processChannelNames(false);
    }

    /** @param incomplete for the channels with missing samples: some are missing right before the samples with these indices */
    mapDbrDataWitNewData = (newDbrData: ChannelBatch, incomplete?: Record<string, number[]>) => {
        this.getPlot().mapDbrDataWitNewData(newDbrData, incomplete);
    };

    /** The plot is drawn with its own period, not when new samples arrive. */
    isChangedByNewData = () => false;

    mapDbrDataWitNewArchiveData = (data: {
        displayWindowId: string,
        widgetKey: string,
        channelName: string,
        startTime: number, // ms since epoch
        endTime: number,
        archiveData: [number[], number[]],
    }) => {
        this.getPlot().mapDbrDataWitNewArchiveData(data);
    };

    // override
    handleChannelDisconnected() {
        this.getPlot().getPlotDataHelper().handleChannelDisconnected();
    }

    hasData = () => {
        for (const yAxis of this.getPlot().yAxes) {
            if (yAxis["xData"].length > 0 && yAxis["yData"].length > 0) {
                return true;
            }
        }
        return false;
    }

    private clearData = () => {
        const plot = this.getPlot();
        plot.yAxes.forEach(yAxis => plot.getPlotDataHelper().clearData(yAxis));
    };

    // ----------------- getters and setters ------------------

    getMainSettings = () => {
        return this._mainSettings;
    };

    setSettingsIndex = (newIndex: settingsIndexChoices) => {
        this.getPlot().setSettingsIndex(newIndex);
    }

    getSettingsIndex = () => {
        return this.getPlot().getSettingsIndex();
    }

    getPlot = () => {
        return this._plot;
    };

    getTraceSetting = () => {
        return this._traceSetting;
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_DataViewer_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultDataViewerTdl.type);
        return structuredClone({
            ...defaultDataViewerTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => type_DataViewer_tdl = DataViewer.generateDefaultTdl;

    getTdlCopy(newKey: boolean = true) {
        const result = super.getTdlCopy(newKey);
        // exclude runtime data
        result["yAxes"] = this.getPlot().yAxes.map(({ xData, yData, ticksInfo, ...rest }) => {
            return { ...structuredClone(rest), xData: [], yData: [], ticksInfo: structuredClone(defaultDataViewerTicksInfo) };
        });
        return result;
    }

    static generateWidgetTdl = (utilityOptions: Record<string, any>): type_DataViewer_tdl => {
        const result = this.generateDefaultTdl();
        result.style["borderWidth"] = 0;
        result.channelNames = utilityOptions.channelNames as string[];
        return result;
    };

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new DataViewerSidebar(this);
        }
    }

    // -------------------------- mode ---------------------------

    jobsAsEditingModeBegins() {
        super.jobsAsEditingModeBegins();
        // the settings pages belong to the running plot
        this.setSettingsIndex(settingsIndexChoices.NONE);
        this.clearData();
    }

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        this.clearData();
    }
}
