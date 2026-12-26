import * as React from "react";
import { XYPlot } from "./XYPlot";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarXYPlotYAxes } from "../../helperWidgets/SidebarComponents/SidebarXYPlotYAxes";
import { SidebarXYPlotXAxis } from "../../helperWidgets/SidebarComponents/SidebarXYPlotXAxis";

export class XYPlotSidebar extends BaseWidgetSidebar {
    _sidebarXYPlotYAxes: SidebarXYPlotYAxes;
    _sidebarXYPlotXAxis: SidebarXYPlotXAxis;

    constructor(xyPlot: XYPlot) {
        super(xyPlot);
        this._sidebarXYPlotYAxes = new SidebarXYPlotYAxes(this);
        this._sidebarXYPlotXAxis = new SidebarXYPlotXAxis(this);
    }

    getYAxes = () => {
        return this.getSidebarXYPlotYAxes().yAxes;
    };

    getSidebarXYPlotYAxes = () => {
        return this._sidebarXYPlotYAxes;
    };

    getSidebarXYPlotXAxis = () => {
        return this._sidebarXYPlotXAxis;
    };

    // ------------------------------------- elements --------------------------------------
    /** Defined by useSidebarUpdates(). */
    updateFromWidget: BaseWidgetSidebar["updateFromWidget"] = () => { };

    _Element = (): React.JSX.Element => {
        useSidebarUpdates(this);

        return (
            <div style={{ ...this.getStyle() }}
                onMouseDown={this.handleMouseDown}
            >
                <h3>XY Plot</h3>
                {/* ---------------- positions -------------------------- */}
                <this._BlockTitle>
                    <b>Position</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarX().getElement()}
                    {this.getSidebarY().getElement()}
                    {this.getSidebarWidth().getElement()}
                    {this.getSidebarHeight().getElement()}
                    {this.getSidebarAngle().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* --------------------- background color ------------------ */}
                <this._BlockTitle>
                    <b>Background</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarBackgroundColor().getElement()}
                    {this.getSidebarShowLegend().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- channel -------------------------- */}
                {this.getSidebarXYPlotXAxis().getElement()}
                {this.getSidebarXYPlotYAxes().getElement()}
                <this._HorizontalLine />
                {/* ---------------- text -------------------------- */}
                {/* ----------------------- font --------------------------- */}
                <this._BlockTitle>
                    <b>Font</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarFontFamily().getElement()}
                    {this.getSidebarFontSize().getElement()}
                    {this.getSidebarFontStyle().getElement()}
                    {this.getSidebarFontWeight().getElement()}
                    {this.getSidebarTextColor().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- border -------------------------- */}
                <this._BlockTitle>
                    <b>Border</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarOverflowVisible().getElement()}
                    {this.getSidebarBorderWidth().getElement()}
                    {this.getSidebarBorderColor().getElement()}
                </this._BlockBody>{" "}
                <this._HorizontalLine />
                {/* ------------------------- widgets list ---------------------------- */}
                {this.getSidebarWidgetsList().getElement()}
                <this._HorizontalLine />
            </div>
        );
    };
}
