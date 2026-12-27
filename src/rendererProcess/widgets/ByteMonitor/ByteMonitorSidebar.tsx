import * as React from "react";
import { ByteMonitor } from "./ByteMonitor";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarColor } from "../../helperWidgets/SidebarComponents/SidebarColor";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarByteMonitorBitValueColors } from "../../helperWidgets/SidebarComponents/SidebarByteMonitorBitValueColors";
import { SidebarByteMonitorBitNamesTable } from "../../helperWidgets/SidebarComponents/SidebarByteMonitorBitNamesTable";
import { SidebarStringChoices } from "../../helperWidgets/SidebarComponents/SidebarStringChoices";

export class ByteMonitorSidebar extends BaseWidgetSidebar {
    _sidebarLEDFallbackColor;
    _sidebarLEDShape;
    _sidebarByteMonitorBitStart;
    _sidebarByteMonitorBitLength;
    _sidebarByteMonitorBitValueColors: SidebarByteMonitorBitValueColors;
    _sidebarByteMonitorBitNamesTable: SidebarByteMonitorBitNamesTable;
    _sidebarByteMonitorSequence;

    constructor(byteMonitor: ByteMonitor) {
        super(byteMonitor);
        const text = this.getMainWidget().getText();
        this._sidebarLEDFallbackColor = new SidebarColor(this, text, "fallbackColor", "Fallback color");

        this._sidebarLEDShape = new SidebarStringChoices(this, text, "shape", "Shape",
            {
                Round: "round",
                Square: "square",
            }
        );
        this._sidebarByteMonitorBitStart = new SidebarNumberInput(this, text, "bitStart", "Start", false, {}, -Infinity, true);
        this._sidebarByteMonitorBitLength = new SidebarNumberInput(this, text, "bitLength", "Length", false, {}, -Infinity, true);
        this._sidebarByteMonitorBitValueColors = new SidebarByteMonitorBitValueColors(this);
        this._sidebarByteMonitorBitNamesTable = new SidebarByteMonitorBitNamesTable(this);
        this._sidebarByteMonitorSequence = new SidebarStringChoices(this, text, "sequence", "Sequence", {Positive: "positive", Reverse: "reverse"});
    }

    getSidebarLEDFallbackColor = () => {
        return this._sidebarLEDFallbackColor;
    };

    getSidebarLEDShape = () => {
        return this._sidebarLEDShape;
    };

    getSidebarByteMonitorBitStart = () => {
        return this._sidebarByteMonitorBitStart;
    };

    getSidebarByteMonitorBitLength = () => {
        return this._sidebarByteMonitorBitLength;
    };

    getSidebarByteMonitorBitValueColors = () => {
        return this._sidebarByteMonitorBitValueColors;
    };

    getSidebarByteMonitorBitNamesTable = () => {
        return this._sidebarByteMonitorBitNamesTable;
    };

    getSidebarByteMonitorSequence = () => {
        return this._sidebarByteMonitorSequence;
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
                <h3>Byte Monitor</h3>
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
                    {this.getSidebarAlarmBorder().getElement()}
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
                    {this.getSidebarLineWidth().getElement()}
                    {this.getSidebarLineColor().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ------------------ appearance ---------------------- */}
                <this._BlockTitle>
                    <b>Appearance</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarDirection().getElement()}
                    {this.getSidebarByteMonitorSequence().getElement()}
                    {this.getSidebarLEDShape().getElement()}
                    {this.getSidebarLEDFallbackColor().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* --------------------------- items -------------------------- */}
                <this._BlockTitle>
                    <b>Bits</b>
                </this._BlockTitle>
                {this.getSidebarByteMonitorBitStart().getElement()}
                {this.getSidebarByteMonitorBitLength().getElement()}
                {this.getSidebarByteMonitorBitValueColors().getElement()}
                <this._HorizontalLine />
                {this.getSidebarByteMonitorBitNamesTable().getElement()}
                <this._HorizontalLine />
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
