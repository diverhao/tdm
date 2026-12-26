import * as React from "react";
import { Polyline } from "./Polyline";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarPolylinePointsTable } from "../../helperWidgets/SidebarComponents/SidebarPolylinePointsTable";

export class PolylineSidebar extends BaseWidgetSidebar {
    _sidebarPolylineSmootherize;
    _sidebarPolylineFill;
    _sidebarPolylineClosed;
    _sidebarPolylinePointsTable: SidebarPolylinePointsTable;

    constructor(polyline: Polyline) {
        super(polyline);
        const text = this.getMainWidget().getText();
        this._sidebarPolylineSmootherize = new SidebarCheckBox(this, text, "smootherize", "Smootherize");
        this._sidebarPolylineFill = new SidebarCheckBox(this, text, "fill", "Fill");
        this._sidebarPolylineClosed = new SidebarCheckBox(this, text, "closed", "Closed");
        this._sidebarPolylinePointsTable = new SidebarPolylinePointsTable(this);
    }

    getSidebarPolylineSmootherize = () => {
        return this._sidebarPolylineSmootherize;
    };

    getSidebarPolylineFill = () => {
        return this._sidebarPolylineFill;
    }

    getSidebarPolylineClosed = () => {
        return this._sidebarPolylineClosed;
    }

    getSidebarPolylinePointsTable = () => {
        return this._sidebarPolylinePointsTable;
    }

    // ------------------------------------- elements --------------------------------------
    /** Defined by useSidebarUpdates(). */
    updateFromWidget: BaseWidgetSidebar["updateFromWidget"] = () => { };

    _Element = (): React.JSX.Element => {
        useSidebarUpdates(this);

        return (
            <div style={{ ...this.getStyle() }}
                onMouseDown={this.handleMouseDown}
            >
                <h3>Polyline</h3>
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

                {/* ---------------- line -------------------------- */}
                <this._BlockTitle>
                    <b>Line</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarPolylineSmootherize().getElement()}
                    {this.getSidebarPolylineClosed().getElement()}
                    {this.getSidebarLineWidth().getElement()}
                    {this.getSidebarLineStyle().getElement()}
                    {this.getSidebarLineColor().getElement()}

                </this._BlockBody>
                <this._HorizontalLine />

                {/* ------------------- arrow ----------------------------- */}
                <this._BlockTitle>
                    <b>Arrow</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarLineShowArrowHead().getElement()}
                    {this.getSidebarLineShowArrowTail().getElement()}
                    {this.getSidebarLineArrowLength().getElement()}
                    {this.getSidebarLineArrowWidth().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />

                {/* ---------------- points table -------------------------- */}
                {this.getSidebarPolylinePointsTable().getElement()}
                <this._HorizontalLine />

                {/* ---------------- background -------------------------- */}
                <this._BlockTitle>
                    <b>Background</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {/* color */}
                    {this.getSidebarBackgroundColor().getElement()}
                    {this.getSidebarInvisibleInOperation().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />

                {/* ---------------- filling -------------------------- */}
                <this._BlockTitle>
                    <b>Filling</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarPolylineFill().getElement()}
                    {this.getSidebarFillColor().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />

                {/* ---------------- channel -------------------------- */}
                <this._BlockTitle>
                    <b>Channel</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarChannelName().getElement()}
                    {this.getSidebarAlarmShape().getElement()}
                    {this.getSidebarAlarmFill().getElement()}
                    {this.getSidebarAlarmBackground().getElement()}
                    {this.getSidebarAlarmBorder().getElement()}
                    {this.getSidebarAlarmLevel().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />

                {/* ---------------- border -------------------------- */}
                <this._BlockTitle>
                    <b>Border</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarBorderWidth().getElement()}
                    {this.getSidebarBorderColor().getElement()}
                </this._BlockBody>{" "}
                <this._HorizontalLine />
                {/* ------------------------- rules ---------------------------- */}
                {this.getMainWidget().getRules()?.getElement()}
                <this._HorizontalLine />
                {/* ------------------------- widgets list ---------------------------- */}
                {this.getSidebarWidgetsList().getElement()}
                <this._HorizontalLine />
            </div>
        );
    };
}
