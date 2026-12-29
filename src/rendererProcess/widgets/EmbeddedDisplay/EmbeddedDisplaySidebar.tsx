import * as React from "react";
import { EmbeddedDisplay } from "./EmbeddedDisplay";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarEmbeddedDisplayItems } from "../../helperWidgets/SidebarComponents/SidebarEmbeddedDisplayItems";
import { SidebarStringChoices } from "../../helperWidgets/SidebarComponents/SidebarStringChoices";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarColor } from "../../helperWidgets/SidebarComponents/SidebarColor";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";

export class EmbeddedDisplaySidebar extends BaseWidgetSidebar {

    _sidebarEmbeddedDisplayItems: SidebarEmbeddedDisplayItems;
    _sidebarEmbeddedDisplayTabPosition;
    _sidebarEmbeddedDisplayTabSelectedColor;
    _sidebarEmbeddedDisplayTabDefaultColor;
    _sidebarEmbeddedDisplayTabWidth;
    _sidebarEmbeddedDisplayTabHeight;
    _sidebarEmbeddedDisplayShowTab;
    _sidebarEmbeddedDisplayResize;
    private readonly _transparent: SidebarCheckBox;

    beingUpdatedItemIndex: number = -1;

    constructor(embeddedDisplay: EmbeddedDisplay) {
        super(embeddedDisplay);
        const text = this.getMainWidget().getText();
        this._sidebarEmbeddedDisplayItems = new SidebarEmbeddedDisplayItems(this);
        this._sidebarEmbeddedDisplayTabPosition = new SidebarStringChoices(this, text, "tabPosition", "Position", {top: "top", left: "left", bottom: "bottom", right: "right"});
        this._sidebarEmbeddedDisplayTabSelectedColor = new SidebarColor(this, text, "tabSelectedColor", "Selected color");
        this._sidebarEmbeddedDisplayTabDefaultColor = new SidebarColor(this, text, "tabDefaultColor", "Default color");
        this._sidebarEmbeddedDisplayTabWidth = new SidebarNumberInput(this, text, "tabWidth", "Width");
        this._sidebarEmbeddedDisplayTabHeight = new SidebarNumberInput(this, text, "tabHeight", "Height");
        this._sidebarEmbeddedDisplayShowTab = new SidebarCheckBox(this, text, "showTab", "Show tab");
        this._transparent = new SidebarCheckBox(this, text, "transparent", "Transparent");
        this._sidebarEmbeddedDisplayResize = new SidebarStringChoices(this, text, "resize", "Match", {None: "none", "Fit content into widget": "fit"});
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
                <h3>Embedded Display</h3>
                {/* ---------------- positions -------------------------- */}
                <this._BlockTitle>
                    <b>Position</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarX().getElement()}
                    {this.getSidebarY().getElement()}
                    {this.getSidebarWidth().getElement()}
                    {this.getSidebarHeight().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- channel -------------------------- */}
                <this._BlockTitle>
                    <b>Channel</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarChannelName().getElement()}
                    {this.getSidebarShowUnit().getElement()}
                    {this.getSidebarAlarmBorder().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- background -------------------------- */}
                <this._BlockTitle>
                    <b>Background</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this._transparent.getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- text -------------------------- */}
                <this._BlockTitle>
                    <b>Text</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {/* color */}
                    {this.getSidebarTextColor().getElement()}
                    {this.getSidebarXAlign().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------------------- tab ------------------------ */}
                <this._BlockTitle>
                    <b>Tabs</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarEmbeddedDisplayTabPosition().getElement()}
                    {this.getSidebarEmbeddedDisplayTabDefaultColor().getElement()}
                    {this.getSidebarEmbeddedDisplayTabSelectedColor().getElement()}
                    {this.getSidebarEmbeddedDisplayTabWidth().getElement()}
                    {this.getSidebarEmbeddedDisplayTabHeight().getElement()}
                    {this.getSidebarEmbeddedDisplayShowTab().getElement()}
                    {this.getSidebarEmbeddedDisplayResize().getElement()}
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
                {/* ---------------------- Items -------------------------- */}

                {this.getSidebarEmbeddedDisplayItems().getElement()}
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

    getSidebarEmbeddedDisplayItems = () => {
        return this._sidebarEmbeddedDisplayItems;
    }

    getSidebarEmbeddedDisplayTabPosition = () => {
        return this._sidebarEmbeddedDisplayTabPosition;
    }

    getSidebarEmbeddedDisplayTabSelectedColor = () => {
        return this._sidebarEmbeddedDisplayTabSelectedColor;
    }

    getSidebarEmbeddedDisplayTabDefaultColor = () => {
        return this._sidebarEmbeddedDisplayTabDefaultColor;
    }

    getSidebarEmbeddedDisplayTabWidth = () => {
        return this._sidebarEmbeddedDisplayTabWidth;
    }

    getSidebarEmbeddedDisplayTabHeight = () => {
        return this._sidebarEmbeddedDisplayTabHeight;
    }

    getSidebarEmbeddedDisplayShowTab = () => {
        return this._sidebarEmbeddedDisplayShowTab;
    }

    getSidebarEmbeddedDisplayResize = () => {
        return this._sidebarEmbeddedDisplayResize;
    }
}
