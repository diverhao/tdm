import * as React from "react";
import { BaseWidgetSidebar } from "../../widgets/BaseWidget/BaseWidgetSidebar";
import { SidebarComponent } from "./SidebarComponent";
import { XYPlot } from "../../widgets/XYPlot/XYPlot";
import { SidebarXYPlotYAxis } from "./SidebarXYPlotYAxis";

/**
 * The settings of all traces in the sidebar of the XY Plot. Each trace has its own SidebarXYPlotYAxis, which
 * also updates the widget.
 */
export class SidebarXYPlotYAxes extends SidebarComponent {
    yAxes: SidebarXYPlotYAxis[] = [];

    constructor(sidebar: BaseWidgetSidebar) {
        super(sidebar);
        const mainWidget = this.getMainWidget() as XYPlot;
        this.yAxes = mainWidget.getYAxes().map((_, yIndex) => new SidebarXYPlotYAxis(this, yIndex));
    }

    _Element = () => {
        return (
            <div style={{
                display: "inline-flex",
                width: "100%",
                flexDirection: "column",
            }}>
                {this.yAxes.map((sidebarXYPlotYAxis: SidebarXYPlotYAxis, yIndex: number) => {
                    const channelName = this.getMainWidget().getChannelNamesLevel0()[2 * yIndex + 1];
                    return <sidebarXYPlotYAxis._Element key={`${channelName}-${yIndex}`}></sidebarXYPlotYAxis._Element>;
                })}
            </div>
        );
    };

    // required by SidebarComponent
    updateWidget = () => { };
}
