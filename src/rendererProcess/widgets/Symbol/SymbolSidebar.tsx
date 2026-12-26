import * as React from "react";
import { Symbol } from "./Symbol";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarPictureOpacity } from "../../helperWidgets/SidebarComponents/SidebarPictureOpacity";
import { SidebarSymbolItems } from "../../helperWidgets/SidebarComponents/SidebarSymbolItems";
import { SidebarMediaOpenFile } from "../../helperWidgets/SidebarComponents/SidebarMediaOpenFile";

export class SymbolSidebar extends BaseWidgetSidebar {
    _sidebarPictureStretchToFit;
    _sidebarPictureOpacity: SidebarPictureOpacity;
    _sidebarSymbolItems: SidebarSymbolItems;
    _sidebarMediaOpenFile: SidebarMediaOpenFile;

    beingUpdatedItemIndex: number = -1;

    constructor(symbol: Symbol) {
        super(symbol);
        const text = this.getMainWidget().getText();
        this._sidebarPictureStretchToFit = new SidebarCheckBox(this, text, "stretchToFit", "Stretch to fit");
        this._sidebarPictureOpacity = new SidebarPictureOpacity(this);
        this._sidebarSymbolItems = new SidebarSymbolItems(this);
        this._sidebarMediaOpenFile = new SidebarMediaOpenFile(this);
    }

    getSidebarPictureStretchToFit = () => {
        return this._sidebarPictureStretchToFit;
    };

    getSidebarPictureOpacity = () => {
        return this._sidebarPictureOpacity;
    };

    getSidebarSymbolItems = () => {
        return this._sidebarSymbolItems;
    }

    getSidebarMediaOpenFile = () => {
        return this._sidebarMediaOpenFile;
    }

    setBeingUpdatedItemIndex = (newIndex: number) => {
        this.beingUpdatedItemIndex = newIndex;
    }

    // ------------------------------------- elements --------------------------------------
    /** Defined by useSidebarUpdates(). */
    updateFromWidget: BaseWidgetSidebar["updateFromWidget"] = () => { };

    _Element = (): React.JSX.Element => {
        useSidebarUpdates(this, {
            "select-a-file": (fileName) => this.getSidebarSymbolItems().getUpdateFromWidget()(fileName),
            "select-a-file-fallback-image": (fileName) => this.getSidebarMediaOpenFile().getUpdateFromWidget()(fileName),
        });

        return (
            <div style={{ ...this.getStyle() }}
                onMouseDown={this.handleMouseDown}
            >
                <h3>Symbol</h3>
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
                    {this.getSidebarShowUnit().getElement()}
                    {this.getSidebarAlarmBorder().getElement()}
                    {this.getSidebarAlarmBackground().getElement()}
                    {this.getSidebarAlarmLevel().getElement()}
                    {this.getSidebarShowPvValue().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ------------------ fallback image ------------------- */}
                <this._BlockTitle>
                    <b>Fallback image</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarMediaOpenFile().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* --------------------------- items -------------------------- */}
                {this.getSidebarSymbolItems().getElement()}
                <this._HorizontalLine />

                {/* ---------------- background -------------------------- */}
                <this._BlockTitle>
                    <b>Background</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {/* color */}
                    {this.getSidebarBackgroundColor().getElement()}
                    {this.getSidebarPictureStretchToFit().getElement()}
                    {this.getSidebarPictureOpacity().getElement()}
                    {this.getSidebarInvisibleInOperation().getElement()}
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
