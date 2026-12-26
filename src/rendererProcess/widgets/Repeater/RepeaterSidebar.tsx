import * as React from "react";
import { Repeater } from "./Repeater";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarRepeaterRowsConfig } from "../../helperWidgets/SidebarComponents/SidebarRepeaterRowsConfig"
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";

export class RepeaterSidebar extends BaseWidgetSidebar {

    _sidebarRepeaterRowsConfig: SidebarRepeaterRowsConfig;
    _sidebarRepeaterGap;

    constructor(repeater: Repeater) {
        super(repeater);
        const text = this.getMainWidget().getText();
        this._sidebarRepeaterRowsConfig = new SidebarRepeaterRowsConfig(this);
        this._sidebarRepeaterGap = new SidebarNumberInput(this, text, "gap", "Gap");
    }

    getSidebarRepeaterRowsConfig = () => {
        return this._sidebarRepeaterRowsConfig;
    }

    getSidebarRepeaterGap = () => {
        return this._sidebarRepeaterGap;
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
                <h3>Repeater</h3>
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
                {/* ---------------- background -------------------------- */}
                <this._BlockTitle>
                    <b>Background</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {/* color */}
                    {this.getSidebarBackgroundColor().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------------- rows ---------------------- */}
                <this._BlockTitle>
                    <b>Rows</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarRepeaterGap().getElement()}
                    {this.getSidebarRepeaterRowsConfig().getElement()}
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
