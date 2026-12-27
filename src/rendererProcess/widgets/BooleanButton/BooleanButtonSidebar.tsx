import * as React from "react";
import { BooleanButton } from "./BooleanButton";
import { BaseWidgetSidebar } from "../BaseWidget/BaseWidgetSidebar";
import { useSidebarUpdates } from "../BaseWidget/useSidebarUpdates";
import { SidebarNumberInput } from "../../helperWidgets/SidebarComponents/SidebarNumberInput";
import { SidebarCheckBox } from "../../helperWidgets/SidebarComponents/SidebarCheckBox";
import { SidebarColor } from "../../helperWidgets/SidebarComponents/SidebarColor";
import { SidebarStringChoices } from "../../helperWidgets/SidebarComponents/SidebarStringChoices";
import { SidebarDiscreteStateItems } from "../../helperWidgets/SidebarComponents/SidebarDiscreteStateItems";
import { SidebarStringInput } from "../../helperWidgets/SidebarComponents/SidebarStringInput";

export class BooleanButtonSidebar extends BaseWidgetSidebar {
    _sidebarLEDBit;
    _sidebarChoiceButtonUseChannelItems;
    _sidebarBooleanButtonUsePictures;
    _sidebarBooleanButtonShowLED;
    _sidebarLEDFallbackColor;
    _sidebarBooleanButtonMode;
    _sidebarDiscreteStateItems: SidebarDiscreteStateItems;
    _sidebarLEDMultiStateFallbackText;

    useItemColor: boolean = true;
    variableItems: boolean = false;

    constructor(booleanButton: BooleanButton) {
        super(booleanButton);
        const text = this.getMainWidget().getText();
        this._sidebarLEDBit = new SidebarNumberInput(this, text, "bit", "Bit", false, {}, -Infinity, true);
        this._sidebarChoiceButtonUseChannelItems = new SidebarCheckBox(this, text, "useChannelItems", "Use channel items");
        this._sidebarBooleanButtonUsePictures = new SidebarCheckBox(this, text, "usePictures", "Use pictures");
        this._sidebarBooleanButtonShowLED = new SidebarCheckBox(this, text, "showLED", "Show LED");
        this._sidebarLEDFallbackColor = new SidebarColor(this, text, "fallbackColor", "Fallback color");
        this._sidebarBooleanButtonMode = new SidebarStringChoices(this, text, "mode", "Mode", {Toggle: "Toggle", Push: "Push", "Push (inverted)": "Push (inverted)"}, {}, (newMode) => {
            // a push button writes while it is held, it cannot wait for an answer
            if (newMode !== "Toggle") {
                text["confirmOnWrite"] = false;
            }
        });
        this._sidebarDiscreteStateItems = new SidebarDiscreteStateItems(this);
        this._sidebarLEDMultiStateFallbackText = new SidebarStringInput(this, text, "fallbackText", "Text");
    }

    getSidebarLEDBit = () => {
        return this._sidebarLEDBit;
    };

    getSidebarChoiceButtonUseChannelItems = () => {
        return this._sidebarChoiceButtonUseChannelItems;
    };

    getSidebarBooleanButtonUsePictures = () => {
        return this._sidebarBooleanButtonUsePictures;
    }

    getSidebarBooleanButtonShowLED = () => {
        return this._sidebarBooleanButtonShowLED;
    }

    getSidebarLEDFallbackColor = () => {
        return this._sidebarLEDFallbackColor;
    }

    getSidebarBooleanButtonMode = () => {
        return this._sidebarBooleanButtonMode;
    }

    getSidebarDiscreteStateItems = () => {
        return this._sidebarDiscreteStateItems;
    }

    getSidebarLEDMultiStateFallbackText = () => {
        return this._sidebarLEDMultiStateFallbackText;
    }

    /** A push button cannot ask for a confirmation. If a file has both, the confirmation can be switched off. */
    private canConfirm = () => {
        const { mode, confirmOnWrite } = this.getMainWidget().getText();
        return mode === "Toggle" || confirmOnWrite === true;
    }

    // ------------------------------------- elements --------------------------------------
    private _BlockConfirmOnWrite = () => {
        return (
            <>
                <this._BlockTitle>
                    <b>Change confirmation</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarConfirmOnWrite().getElement()}
                    {this.getSidebarConfirmOnWriteUsePassword().getElement()}
                    {this.getSidebarConfirmOnWritePasword().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
            </>
        );
    };

    /** Defined by useSidebarUpdates(). */
    updateFromWidget: BaseWidgetSidebar["updateFromWidget"] = () => { };

    // override
    _Element = (): React.JSX.Element => {
        useSidebarUpdates(this);

        return (
            <div style={{ ...this.getStyle() }}
                onMouseDown={this.handleMouseDown}>
                <h3>Boolean Button</h3>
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
                    {this.getSidebarWidgetAppearance().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />
                {/* ----------------- Box ---------------------------- */}
                <this._BlockTitle>
                    <b>LED Indicator</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarLEDBit().getElement()}
                    {this.getSidebarBooleanButtonShowLED().getElement()}
                    {this.getSidebarLEDFallbackColor().getElement()}
                    {this.getSidebarLEDMultiStateFallbackText().getElement()}
                    {this.getSidebarBooleanButtonMode().getElement()}
                </this._BlockBody>
                <this._HorizontalLine />

                {/* --------------------------- items -------------------------- */}
                {this.getSidebarDiscreteStateItems().getElement()}
                {this.getSidebarChoiceButtonUseChannelItems().getElement()}
                {this.getSidebarBooleanButtonUsePictures().getElement()}
                <this._HorizontalLine />
                {/* ---------------- text -------------------------- */}
                <this._BlockTitle>
                    <b>Text</b>
                </this._BlockTitle>
                <this._BlockBody>
                    {this.getSidebarWrapWord().getElement()}
                    {this.getSidebarXAlign().getElement()}
                    {this.getSidebarYAlign().getElement()}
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
                {this.canConfirm() ? <this._BlockConfirmOnWrite /> : null}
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
