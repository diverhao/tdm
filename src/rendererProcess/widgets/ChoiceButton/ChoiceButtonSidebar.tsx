import * as React from "react";
import { ChoiceButton } from "./ChoiceButton";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarColor } from "../../helperWidgets/SidebarComponents/SidebarColor";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarDiscreteStateItems } from "../../helperWidgets/SidebarComponents/SidebarDiscreteStateItems";

export class ChoiceButtonSidebar extends BaseWidgetSidebar {
    _sidebarChoiceButtonSelectedBackgroundColor;
    _sidebarChoiceButtonUnselectedBackgroundColor;
    _sidebarChoiceButtonUseChannelItems;
    _sidebarDiscreteStateItems: SidebarDiscreteStateItems;

    useItemColor: boolean = false;
    variableItems: boolean = true;

    constructor(choiceButton: ChoiceButton) {
        super(choiceButton);
        const text = this.getMainWidget().getText();
        this._sidebarChoiceButtonSelectedBackgroundColor = new SidebarColor(this, text, "selectedBackgroundColor", "Selected color");
        this._sidebarChoiceButtonUnselectedBackgroundColor = new SidebarColor(this, text, "unselectedBackgroundColor", "Unselected color");
        this._sidebarChoiceButtonUseChannelItems = new SidebarCheckBox(this, text, "useChannelItems", "Use channel items");
        this._sidebarDiscreteStateItems = new SidebarDiscreteStateItems(this);
    }

    getSidebarChoiceButtonUnselectedBackgroundColor = () => {
        return this._sidebarChoiceButtonUnselectedBackgroundColor;
    };

    getSidebarChoiceButtonSelectedBackgroundColor = () => {
        return this._sidebarChoiceButtonSelectedBackgroundColor;
    };

    getSidebarChoiceButtonUseChannelItems = () => {
        return this._sidebarChoiceButtonUseChannelItems;
    };

    getSidebarDiscreteStateItems = () => {
        return this._sidebarDiscreteStateItems;
    }

    // ------------------------------------- elements --------------------------------------
    /** Defined by useSidebarUpdates(). */
    updateFromWidget: BaseWidgetSidebar["updateFromWidget"] = () => { };

    // override
    _Element = (): React.JSX.Element => {
        useSidebarUpdates(this);

        return (
            <div style={{ ...this.getStyle() }}
                onMouseDown={this.handleMouseDown}
            >
                <h3>Choice Button</h3>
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
                    {this.getSidebarAlarmText().getElement()}
                    {this.getSidebarAlarmBackground().getElement()}
                    {this.getSidebarAlarmBorder().getElement()}
                    {this.getSidebarAlarmLevel().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* --------------------------- items -------------------------- */}
                {this.getSidebarDiscreteStateItems().getElement()}
                {this.getSidebarChoiceButtonUseChannelItems().getElement()}
                <this._HorizontalLine />
                {/* ---------------- background -------------------------- */}
                <this._BlockTitle>
                    <b>Background</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {/* color */}
                    {this.getSidebarChoiceButtonSelectedBackgroundColor().getElement()}
                    {this.getSidebarChoiceButtonUnselectedBackgroundColor().getElement()}
                    {this.getSidebarInvisibleInOperation().getElement()}
                    {this.getSidebarDirection().getElement()}
                    {this.getSidebarWidgetAppearance().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ---------------- text -------------------------- */}
                <this._BlockTitle>
                    <b>Text</b>
                </this._BlockTitle>
                <this._BlockBody>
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
                {/* ---------------- confirm on write -------------------- */}
                <this._BlockTitle>
                    <b>Change confirmation</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarConfirmOnWrite().getElement()}
                    {this.getSidebarConfirmOnWriteUsePassword().getElement()}
                    {this.getSidebarConfirmOnWritePasword().getElement()}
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
