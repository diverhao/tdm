import * as React from "react";
import { Rectangle } from "./Rectangle";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";

export class RectangleSidebar extends BaseWidgetSidebar {
    _sidebarPolylineFill;
    _sidebarRectangleCornerWidth;
    _sidebarRectangleCornerHeight;

    constructor(rectangle: Rectangle) {
        super(rectangle);
        const text = this.getMainWidget().getText();
        this._sidebarPolylineFill = new SidebarCheckBox(this, text, "fill", "Fill");
        this._sidebarRectangleCornerWidth = new SidebarNumberInput(this, text, "cornerWidth", "Width");
        this._sidebarRectangleCornerHeight = new SidebarNumberInput(this, text, "cornerHeight", "Height");
    }

    getSidebarPolylineFill = () => {
        return this._sidebarPolylineFill;
    };

    getSidebarRectangleCornerWidth = () => {
        return this._sidebarRectangleCornerWidth;
    };

    getSidebarRectangleCornerHeight = () => {
        return this._sidebarRectangleCornerHeight;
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
                <h3>Rectangle</h3>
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
                    {this.getSidebarLineWidth().getElement()}
                    {this.getSidebarLineStyle().getElement()}
                    {this.getSidebarLineColor().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- filling -------------------------- */}
                <this._BlockTitle>
                    <b>Filling</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarPolylineFill().getElement()}
                    {this.getSidebarFillColor().getElement()}
                    {this.getSidebarInvisibleInOperation().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />

                {/* -------------------- Corner radius -------- */}
                <this._BlockTitle>
                    <b>Corner</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarRectangleCornerWidth().getElement()}
                    {this.getSidebarRectangleCornerHeight().getElement()}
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
