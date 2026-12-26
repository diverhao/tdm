import { g_widgets1 } from "../../global/GlobalVariables";
import { settingsIndexChoices } from "./DataViewerPlot";
import type { DataViewerPlot } from "./DataViewerPlot";
import { defaultDataViewerYAxis, type type_DataViewer_yAxis } from "../../../common/types/type_widget_tdl";
import { generateRgbaColor } from "../../../common/GlobalMethods";

/** Adds, renames and removes the traces of a DataViewerPlot, together with their channels. */
export class DataViewerPlotTraceHelper {
    _plot: DataViewerPlot;

    constructor(plot: DataViewerPlot) {
        this._plot = plot;
    }

    getPlot = () => {
        return this._plot;
    };

    // ------------------------ trace ----------------------------

    /** The settings of a new trace. Its color depends on its position. */
    createYAxis = (index: number, label: string): type_DataViewer_yAxis => {
        const yAxis = structuredClone(defaultDataViewerYAxis);
        yAxis["label"] = label;
        yAxis["lineColor"] = generateRgbaColor(index);
        return yAxis;
    };

    /**
     * Append a trace to the end.
     *
     * (1) insert the channel name to the channel names of the widget and expand them
     *
     * (2) add a y axis, which holds the settings and the data of the trace
     *
     * (3) select this trace
     *
     * (4) make the change undoable, after the channel names and the y axes match again
     *
     * (5) update the plot
     *
     * (6) connect and monitor this channel
     */
    addTrace = (newChannelName: string) => {
        const plot = this.getPlot();
        // (1)
        const mainWidget = plot.getMainWidget();
        mainWidget.getChannelNamesLevel0().push(newChannelName);
        mainWidget.processChannelNames();

        // (2)
        const index = plot.yAxes.length;
        plot.yAxes.push(this.createYAxis(index, newChannelName));

        // (3)
        plot.setSelectedTraceIndex(index);

        // (4)
        this.registerAction();

        // (5)
        plot.updatePlot();

        // (6)
        this.connectTrace(index);
    };

    /**
     * Change the trace (channel) name
     *
     * The steps are the same as in addTrace(). The trace starts without data, and the old channel is released.
     */
    renameTrace = (index: number, newTraceName: string) => {
        const plot = this.getPlot();
        const yAxis = plot.yAxes[index];
        const oldTraceName = plot.getChannelNames()[index];
        if (yAxis === undefined || newTraceName === oldTraceName) {
            // no change
            return;
        }

        // (1)
        const mainWidget = plot.getMainWidget();
        mainWidget.getChannelNamesLevel0()[index] = newTraceName;
        mainWidget.processChannelNames();

        // (2)
        plot.getPlotDataHelper().clearData(yAxis);
        yAxis["label"] = newTraceName;

        // (3)
        plot.setSelectedTraceIndex(index);

        // (4)
        this.registerAction();

        // (5)
        plot.updatePlot();

        // (6)
        this.releaseChannelIfUnused(oldTraceName);
        this.connectTrace(index);
    };

    /**
     * Remove a trace
     *
     * (1) remove its channel name, and expand the channel names again
     *
     * (2) remove its y axis
     *
     * (3) release its channel
     *
     * (4) select the previous trace, or the first one that is left
     *
     * (5) hide the trace setting page
     *
     * (6) make the change undoable
     *
     * (7) update plot
     */
    removeTrace = (index: number) => {
        const plot = this.getPlot();
        const mainWidget = plot.getMainWidget();
        const traceName = mainWidget.getChannelNames()[index];
        if (traceName === undefined) {
            return;
        }

        // (1)
        mainWidget.getChannelNamesLevel0().splice(index, 1);
        mainWidget.processChannelNames();

        // (2)
        plot.yAxes.splice(index, 1);

        // (3)
        this.releaseChannelIfUnused(traceName);

        // (4)
        plot.setSelectedTraceIndex(Math.min(Math.max(index - 1, 0), plot.yAxes.length - 1));

        // (5)
        mainWidget.setSettingsIndex(settingsIndexChoices.NONE);

        // (6)
        this.registerAction();

        // (7)
        plot.updatePlot();
    };

    // ------------------------ helpers ----------------------------

    private registerAction = () => {
        g_widgets1.getRoot().getDisplayWindowClient().getActionHistory().registerAction();
    };

    /** Start to monitor the PV of a trace. A new trace has no name yet, and in editing mode nothing is monitored. */
    private connectTrace = (index: number) => {
        const plot = this.getPlot();
        const mainWidget = plot.getMainWidget();
        // the macros are expanded, but the initial value of a local channel is still there
        const channelName = mainWidget.getChannelNamesLevel3()[index];
        if (!channelName?.trim()) {
            return;
        }
        g_widgets1.getChannelsManager().connectChannel(channelName, mainWidget.getWidgetKey());
        void plot.getPlotDataHelper().addPresentSample(plot.yAxes[index]);
    };

    /** Stop to monitor a PV when no other trace needs it. "X", "ca://X" and "X.SEVR" share one channel. */
    private releaseChannelIfUnused = (channelName: string) => {
        const mainWidget = this.getPlot().getMainWidget();
        const channelsManager = g_widgets1.getChannelsManager();
        const key = channelsManager.keyFor(channelName);
        if (key !== undefined && !mainWidget.getChannelNames().some(name => channelsManager.keyFor(name) === key)) {
            channelsManager.destroyChannel(channelName, mainWidget.getWidgetKey());
        }
    };
}
