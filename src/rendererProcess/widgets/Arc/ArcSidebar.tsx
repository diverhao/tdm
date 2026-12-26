import * as React from "react";
import { Arc } from "./Arc";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarStringChoices } from "../../helperWidgets/SidebarComponents/SidebarStringChoices";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";

export class ArcSidebar extends BaseWidgetSidebar {
    _sidebarPolylineFill;
    _sidebarArcAngleStart;
    _sidebarArcAngleRange;
    _sidebarArcShowRadius;

    constructor(arc: Arc) {
        super(arc);
        const text = this.getMainWidget().getText();
        this._sidebarPolylineFill = new SidebarCheckBox(this, text, "fill", "Fill");
        this._sidebarArcAngleStart = new SidebarNumberInput(this, text, "angleStart", "Start");
        this._sidebarArcAngleRange = new SidebarNumberInput(this, text, "angleRange", "Range");
        this._sidebarArcShowRadius = new SidebarStringChoices(this, text, "showRadius", "Show", 
            {
                None: "none",
                Radius: "radius",
                Secant: "secant",
            }
        )
    }

    getSidebarPolylineFill = () => {
        return this._sidebarPolylineFill;
    };

    getSidebarArcAngleStart = () => {
        return this._sidebarArcAngleStart;
    };

    getSidebarArcAngleRange = () => {
        return this._sidebarArcAngleRange;
    };

    getSidebarArcShowRadius = () => {
        return this._sidebarArcShowRadius;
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
                <h3>Arc</h3>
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
                {/* ---------------- line -------------------------- */}
                <this._BlockTitle>
                    <b>Line</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarArcShowRadius().getElement()}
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
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ------------------- arrow ----------------------------- */}
                {this.getSidebarLineShowArrowHead().getElement()}
                {this.getSidebarLineShowArrowTail().getElement()}
                {this.getSidebarLineArrowLength().getElement()}
                {this.getSidebarLineArrowWidth().getElement()}
                {/* ---------------- angle -------------------------- */}
                <this._BlockTitle>
                    <b>Angle</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarArcAngleStart().getElement()}
                    {this.getSidebarArcAngleRange().getElement()}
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
