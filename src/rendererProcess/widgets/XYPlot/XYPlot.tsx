import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { XYPlotSidebar } from "./XYPlotSidebar";
import { XYPlotPlot } from "./XYPlotPlot";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { deepMerge, generateWidgetKey } from "../../../common/GlobalMethods";
import { defaultXYPlotTdl, type_XYPlot_tdl } from "../../../common/types/type_widget_tdl";

export class XYPlot extends BaseWidget {
    _plot: XYPlotPlot;
    showSettings: boolean = false;

    // The settings as they were edited, not undefined while the display operates. The user can change them on the
    // running plot, but these changes belong neither to the file nor to the next editing mode.
    private _editedSettings: ReturnType<XYPlot["copySettings"]> | undefined = undefined;

    constructor(widgetTdl: type_XYPlot_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._plot = new XYPlotPlot(this);
        this.getPlot().xAxis = deepMerge(this.generateDefaultTdl().xAxis, widgetTdl.xAxis);
        this.getPlot().yAxes = deepMerge(this.generateDefaultTdl().yAxes, widgetTdl.yAxes);
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {
        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div
                    id="XYPlot"
                    style={
                        this.getElementBodyRawStyle()
                    }
                >
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                    {this.showSettings ? this.getPlot().getElementSettings() : null}
                </div>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const overflow = this.getText().overflowVisible ? "visible" : "hidden";
        return (
            <div
                style={{
                    position: "relative",
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: overflow,
                    flexDirection: "column",
                    whiteSpace: "nowrap",
                    outline: this._getDisconnectOutlineStyle(this.getChannelNames()),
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

    // -------------------- helper functions ----------------

    mapDbrDataWitNewData = (newChannelNames: string[]) => {
        this.getPlot().mapDbrDataWitNewData(newChannelNames);
    };

    /** The plot finds its channels by their position, so a channel that is used twice stays in the list twice. */
    processChannelNames() {
        super.processChannelNames(false);
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_XYPlot_tdl => {
        const widgetKey = generateWidgetKey(defaultXYPlotTdl.type);
        return structuredClone({
            ...defaultXYPlotTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl = XYPlot.generateDefaultTdl;

    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        const { showLegend, xAxis, yAxes } = structuredClone(this._editedSettings ?? this.copySettings());
        result["text"]["showLegend"] = showLegend;
        result["xAxis"] = xAxis;
        result["yAxes"] = yAxes;
        return result;
    }

    /** The settings that can also be changed on the running plot, and the other settings of the axes. */
    private copySettings() {
        return {
            showLegend: this.getText()["showLegend"],
            xAxis: { ...this.getPlot().xAxis },
            // exclude runtime data
            yAxes: this.getPlot().yAxes.map(({ xData, yData, ticksInfo, ...rest }) => rest),
        };
    }

    // --------------------- getters -------------------------

    getPlot = () => {
        return this._plot;
    };

    getYAxes = () => {
        return this.getPlot().yAxes;
    };

    // --------------------- sidebar --------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new XYPlotSidebar(this);
        }
    }

    // ----------------------- mode ---------------------------

    jobsAsEditingModeBegins() {
        super.jobsAsEditingModeBegins();
        if (this._editedSettings !== undefined) {
            const { showLegend, xAxis, yAxes } = this._editedSettings;
            this._editedSettings = undefined;
            this.getText()["showLegend"] = showLegend;
            Object.assign(this.getPlot().xAxis, xAxis);
            this.getPlot().yAxes.forEach((yAxis, index) => Object.assign(yAxis, yAxes[index]));
        }
        // the editor shows no curves, long waveforms do not have to stay in the memory
        this.getPlot().initRuntimeData();
    }

    jobsAsOperatingModeBegins() {
        super.jobsAsOperatingModeBegins();
        this._editedSettings ??= this.copySettings();
        this.getPlot().initRuntimeData();
        // Another widget may have the channels already, for example if this one is in an Embedded Display. Then no
        // event brings the present waveforms.
        const channelsManager = g_widgets1.getChannelsManager();
        this.mapDbrDataWitNewData(this.getChannelNames().map(name => channelsManager.keyFor(name) ?? ""));
        if (this.showSettings) {
            // left open before editing, the traces may be different now
            this.getPlot().getSettings().createComponents();
        }
    }
}
