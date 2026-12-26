import * as React from "react";
import { Thermometer } from "./Thermometer";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarStringChoices } from "../../helperWidgets/SidebarComponents/SidebarStringChoices";

export class ThermometerSidebar extends BaseWidgetSidebar {
    _sidebarTankShowLabels;
    _sidebarThermometerBulbDiameter;
    _sidebarThermometerTubeWidth;
    _sidebarScaledSliderNumTickIntervals;
    _sidebarScaledSliderCompactScale;
    _sidebarDisplayScale;

    constructor(thermometer: Thermometer) {
        super(thermometer);
        const text = this.getMainWidget().getText();
        this._sidebarTankShowLabels = new SidebarCheckBox(this, text, "showLabels", "Show labels");
        this._sidebarThermometerBulbDiameter = new SidebarNumberInput(this, text, "bulbDiameter", "Bulb size");
        this._sidebarThermometerTubeWidth = new SidebarNumberInput(this, text, "tubeWidth", "Tube width", true);
        this._sidebarScaledSliderNumTickIntervals = new SidebarNumberInput(this, text, "numTickIntervals", "# intervals");
        this._sidebarScaledSliderCompactScale = new SidebarCheckBox(this, text, "compactScale", "Compact scale");
        this._sidebarDisplayScale = new SidebarStringChoices(this, text, "displayScale", "Scale", {Linear: "Linear", Log10: "Log10"});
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
                <h3>Thermometer</h3>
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
                    {this.getSidebarAlarmText().getElement()}
                    {this.getSidebarAlarmFill().getElement()}
                    {this.getSidebarTankAlarmContainer().getElement()}
                    {this.getSidebarAlarmBackground().getElement()}
                    {this.getSidebarAlarmBorder().getElement()}
                    {this.getSidebarAlarmLevel().getElement()}
                    {this.getSidebarInvisibleInOperation().getElement()}
                    {this.getSidebarNumberFormat().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- font -------------------------- */}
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
                {/* ---------------- background -------------------------- */}
                <this._BlockTitle>
                    <b>Background</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {/* color */}
                    {this.getSidebarBackgroundColor().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- container -------------------------- */}
                <this._BlockTitle>
                    <b>Container</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarThermometerTubeWidth().getElement()}
                    {this.getSidebarThermometerBulbDiameter().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- mercury -------------------------- */}
                <this._BlockTitle>
                    <b>Mercury</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarFillColor().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />

                {/* ---------------- ticks -------------------- */}
                <this._BlockTitle>
                    <b>Ticks</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarScaledSliderNumTickIntervals().getElement()}
                    {this.getSidebarScaledSliderCompactScale().getElement()}
                    {this.getSidebarTankShowLabels().getElement()}
                    {this.getSidebarMinPvValue().getElement()}
                    {this.getSidebarMaxPvValue().getElement()}
                    {this.getSidebarUsePvLimits().getElement()}
                    {this.getSidebarDisplayScale().getElement()}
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

    // ---------------------- getters --------------------------

    getSidebarTankShowLabels = () => {
        return this._sidebarTankShowLabels;
    };

    getSidebarThermometerBulbDiameter = () => {
        return this._sidebarThermometerBulbDiameter;
    };

    getSidebarThermometerTubeWidth = () => {
        return this._sidebarThermometerTubeWidth;
    };

    getSidebarScaledSliderNumTickIntervals = () => {
        return this._sidebarScaledSliderNumTickIntervals;
    }

    getSidebarScaledSliderCompactScale = () => {
        return this._sidebarScaledSliderCompactScale;
    }

    getSidebarDisplayScale = () => {
        return this._sidebarDisplayScale;
    }
}
