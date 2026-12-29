import * as React from "react";
import { Image } from "./Image";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarImageRegionsOfInterest } from "../../helperWidgets/SidebarComponents/SidebarImageRegionsOfInterest";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarStringChoices } from "../../helperWidgets/SidebarComponents/SidebarStringChoices";
import { colorMapNames } from "./ImageColorMapData";
import { SidebarStringInput } from "../../helperWidgets/SidebarComponents/SidebarStringInput";

export class ImageSidebar extends BaseWidgetSidebar {
    sidebarImageAxisMode;
    sidebarImageXmin;
    sidebarImageXmax;
    sidebarImageYmin;
    sidebarImageYmax;
    sidebarImageZmin;
    sidebarImageZmax;
    sidebarImageAutoZ;
    sidebarImageColorMap;
    sidebarImageXLabel;
    sidebarImageYLabel
    sidebarImageRegionsOfInterest: SidebarImageRegionsOfInterest;

    constructor(image: Image) {
        super(image);
        const text = this.getMainWidget().getText();
        this.sidebarImageAxisMode = new SidebarStringChoices(this, text, "axisMode", "Axes", {
            "Pixel window": "pixels", "From PV": "pv", "Fixed axes": "fixed",
        });
        this.sidebarImageXmin = new SidebarNumberInput(this, text, "xMin", "X min");
        this.sidebarImageXmax = new SidebarNumberInput(this, text, "xMax", "X max");
        this.sidebarImageYmin = new SidebarNumberInput(this, text, "yMin", "Y min");
        this.sidebarImageYmax = new SidebarNumberInput(this, text, "yMax", "Y max");
        this.sidebarImageZmin = new SidebarNumberInput(this, text, "zMin", "Z min");
        this.sidebarImageZmax = new SidebarNumberInput(this, text, "zMax", "Z max");
        this.sidebarImageAutoZ = new SidebarCheckBox(this, text, "autoZ", "Auto range");
        this.sidebarImageXLabel = new SidebarStringInput(this, text, "xLabel", "X label");
        this.sidebarImageYLabel = new SidebarStringInput(this, text, "yLabel", "Y label");
        this.sidebarImageColorMap = new SidebarStringChoices(this, text, "colorMap", "Style", 
            Object.fromEntries(colorMapNames.map((s) => [s.toUpperCase(), s]))
        )
        this.sidebarImageRegionsOfInterest = new SidebarImageRegionsOfInterest(this);
    }

    // ------------------------------------- elements --------------------------------------
    /** Defined by useSidebarUpdates(). */
    updateFromWidget: BaseWidgetSidebar["updateFromWidget"] = () => { };

    _Element = (): React.JSX.Element => {
        useSidebarUpdates(this);
        const axisMode = this.getMainWidget().getText().axisMode;

        return (
            <div style={{ ...this.getStyle() }}
                onMouseDown={this.handleMouseDown}
            >
                <h3>Image</h3>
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
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- xy area -------------------------- */}
                <this._BlockTitle>
                    <b>XY Area</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.sidebarImageAxisMode.getElement()}
                    {axisMode === "fixed" &&
                        <small>X min and max set the left and right edges. Y min and max set the bottom and top edges.</small>}
                    {axisMode !== "pv" && this.getSidebarImageXmin().getElement()}
                    {axisMode !== "pv" && this.getSidebarImageXmax().getElement()}
                    {axisMode !== "pv" && this.getSidebarImageYmin().getElement()}
                    {axisMode !== "pv" && this.getSidebarImageYmax().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- color map -------------------------- */}
                <this._BlockTitle>
                    <b>Color Map</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarImageColorMap().getElement()}
                    {this.getSidebarImageAutoZ().getElement()}
                    {this.getSidebarImageZmin().getElement()}
                    {this.getSidebarImageZmax().getElement()}

                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- regions of interest -------------------------- */}
                <this._BlockBody>
                    {this.getSidebarImageRegionsOfInterest().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- background -------------------------- */}
                <this._BlockTitle>
                    <b>Background</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarBackgroundColor().getElement()}
                    {this.getSidebarInvisibleInOperation().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- text -------------------------- */}
                <this._BlockTitle>
                    <b>Text</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarImageXLabel().getElement()}
                    {this.getSidebarImageYLabel().getElement()}
                    {this.getSidebarTextColor().getElement()}
                </this._BlockBody>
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
                {/* an Image has no rules */}
                {/* ------------------------- widgets list ---------------------------- */}
                {this.getSidebarWidgetsList().getElement()}
                <this._HorizontalLine />
            </div>
        );
    };

    // ---------------------- getters --------------------------

    getSidebarImageXmin = () => {
        return this.sidebarImageXmin;
    }

    getSidebarImageXmax = () => {
        return this.sidebarImageXmax;
    }

    getSidebarImageYmin = () => {
        return this.sidebarImageYmin;
    }

    getSidebarImageYmax = () => {
        return this.sidebarImageYmax;
    }

    getSidebarImageZmin = () => {
        return this.sidebarImageZmin;
    }

    getSidebarImageZmax = () => {
        return this.sidebarImageZmax;
    }

    getSidebarImageAutoZ = () => {
        return this.sidebarImageAutoZ;
    }

    getSidebarImageColorMap = () => {
        return this.sidebarImageColorMap;
    }

    getSidebarImageRegionsOfInterest = () => {
        return this.sidebarImageRegionsOfInterest;
    }

    getSidebarImageXLabel = () => {
        return this.sidebarImageXLabel;
    }

    getSidebarImageYLabel = () => {
        return this.sidebarImageYLabel;
    }
}
