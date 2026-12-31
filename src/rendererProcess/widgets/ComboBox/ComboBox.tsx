import * as GlobalMethods from "../../../common/GlobalMethods";
import { Channel_ACCESS_RIGHTS } from "../../../common/Epics";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ComboBoxSidebar } from "./ComboBoxSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { writeChosenItem } from "../BaseWidget/writeChosenItem";
import { ComboBoxRule } from "./ComboBoxRule";
import { isPhoebusWidget } from "../BaseWidget/phoebusState";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { deepMerge } from "../../../common/GlobalMethods";
import { type_ComboBox_tdl, defaultComboBoxTdl } from "../../../common/types/type_widget_tdl";

export class ComboBox extends BaseWidget {

    _itemNames: string[];
    _itemColors: string[];
    _itemValues: (number | string)[];

    _rules: BaseWidgetRules;

    constructor(widgetTdl: type_ComboBox_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        // a list that is shorter than the default is complete: the user removed the other items
        this._itemNames = [...widgetTdl.itemNames];
        this._itemValues = [...widgetTdl.itemValues];
        // ensure the same number of states. A missing color does not hide an item: older files that
        // were converted from Phoebus have only two colors.
        const numStates = Math.min(this._itemNames.length, this._itemValues.length);
        this._itemNames.splice(numStates);
        this._itemValues.splice(numStates);
        const itemColors = deepMerge(defaultComboBoxTdl.itemColors, widgetTdl.itemColors);
        this._itemColors = this._itemNames.map((_, index) => itemColors[index] ?? itemColors[0]);

        this._rules = new BaseWidgetRules(this, widgetTdl, ComboBoxRule);
    }

    // ------------------------------ elements ---------------------------------

    _ElementRaw = () => {

        // guard the widget from double rendering
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());

        this.updateAllStyleAndText();

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <div style={this.getElementBodyRawStyle()}>
                    <this._ElementAreaRaw></this._ElementAreaRaw>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = (): React.JSX.Element => {
        const whiteSpace = this.getAllText().wrapWord ? "normal" : "pre";
        const outline = this._getElementAreaRawOutlineStyle();
        const backgroundColor = this.getAllText()["invisibleInOperation"] ? "rgba(0,0,0,0)" : this._getElementAreaRawBackgroundStyle();

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    overflow: "visible",
                    whiteSpace: whiteSpace,
                    outline: outline,
                    backgroundColor: backgroundColor,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementComboBox></this._ElementComboBox>
            </div>
        );
    };

    _ElementComboBox = () => {

        const elementRef = React.useRef<HTMLDivElement>(null);

        const allStyle = this.getAllStyle();
        const itemNames = this.calcItemTexts();
        const itemIndex = this.calcItemIndex();
        // the list can lack the present state. Of a .bob file it is shown as in Phoebus, otherwise the fallback text. It cannot be chosen.
        let otherText = "";
        if (itemIndex === undefined && this.showsOtherValue()) {
            otherText = `${this._getChannelValue() ?? ""}`;
        } else if (itemIndex === undefined && this._hasFirstChannelValue()) {
            otherText = this.calcItemText();
        }

        // font must be explicitly set in <select />
        const fontSize = allStyle["fontSize"];
        const fontFamily = allStyle["fontFamily"];
        const fontStyle = allStyle["fontStyle"];
        const fontWeight = allStyle["fontWeight"];

        // color must be explictly set in <select />
        const color = this._getElementAreaRawTextStyle();

        const pointerEvent = this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.READ_WRITE ? "none" : "auto";
        const textAlignLast = this.getAllText()["horizontalAlign"] === "flex-start"
            ? "left"
            : this.getAllText()["horizontalAlign"] === "flex-end"
                ? "right"
                : "center";

        // its color covers the background of the outer element
        const threeDButtonStyle = this.get3dButtonStyle(true, this._getElementAreaRawBackgroundStyle());

        return (
            <div
                ref={elementRef}
                style={{
                    display: "inline-flex",
                    backgroundColor: "rgba(0,0,0,0)",
                    ...threeDButtonStyle,
                    width: "100%",
                    height: "100%",
                    boxSizing: "border-box",
                }}
                onMouseEnter={(event) => this.hanldeMouseEnterWriteWidget(event, elementRef)}
                onMouseLeave={(event) => this.handleMouseLeaveWriteWidget(event, elementRef)}
            >
                <div
                    style={{
                        display: "inline-flex",
                        flexDirection: "column",
                        // a text that is higher than the widget is in the middle of it
                        justifyContent: "center",
                        overflow: "clip",
                        overflowClipMargin: "border-box",
                        alignItems: "flex-start",
                        width: "100%",
                        height: "100%",
                        boxSizing: "border-box",
                        // the line that browsers draw around a menu, it is complete also if the menu is too high
                        border: "1px solid rgb(118, 118, 118)",
                        // make the dropdown selection transparent to mouse event (in particular mosue down)
                        // so that we won't control it if it is not writable
                        pointerEvents: pointerEvent,
                    }}
                >
                    <select
                        style={{
                            color: color,
                            width: "100%",
                            height: "100%",
                            // otherwise the lower part of the text is cut off
                            minHeight: Math.floor(1.15 * fontSize),
                            border: "none",
                            fontSize: fontSize,
                            fontFamily: fontFamily,
                            fontStyle: fontStyle,
                            fontWeight: fontWeight,
                            backgroundColor: "rgba(0,0,0,0)",
                            outline: "none",
                            textAlignLast: textAlignLast,
                            cursor: "inherit",
                        }}
                        onChange={(event) => {
                            this.handleMouseClick(event, itemNames);
                        }}
                        value={`${itemIndex}`}
                    >
                        <option key={`empty-value`}
                            value={"undefined"}
                        >
                            {otherText}
                        </option>

                        {itemNames.map((name: string, index: number) => {
                            return (
                                <option key={`${name}-${index}`}
                                    value={`${index}`}
                                >
                                    {name}
                                </option>
                            );
                        })}
                    </select>
                </div>
            </div >
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());

    // -------------------- helper functions ----------------

    /** Whether a value that no item has is shown itself, instead of the fallback text. This is so in Phoebus, if the PV does not choose the items. */
    private showsOtherValue = (): boolean => {
        if (!isPhoebusWidget(this) || g_widgets1.isEditing()) {
            return false;
        }
        return this.getAllText()["useChannelItems"] !== true || (this._hasFirstChannelValue() && typeof this._getChannelValue(true) === "string");
    };

    /**
     * write the value of the selected item
     *
     * @param itemNames the items of the menu that is on the screen
     */
    handleMouseClick = (event: React.ChangeEvent<HTMLSelectElement>, itemNames: string[]) => {
        event.preventDefault();

        const index = parseInt((event.target as HTMLSelectElement).value);
        if (isNaN(index)) {
            return;
        }

        // write permission
        if (this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.READ_WRITE) {
            return;
        }

        writeChosenItem(this, index, itemNames[index]);
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_ComboBox_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultComboBoxTdl.type);
        return structuredClone({
            ...defaultComboBoxTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = ComboBox.generateDefaultTdl;

    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        result["itemColors"] = structuredClone(this.getItemColors());
        result["itemNames"] = structuredClone(this.getItemNames());
        result["itemValues"] = structuredClone(this.getItemValues());
        return result;
    }

    // --------------------- getters -------------------------

    // override
    getItemNames() {
        return this._itemNames;
    };
    getItemColors() {
        return this._itemColors;
    };
    getItemValues() {
        return this._itemValues;
    };

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new ComboBoxSidebar(this);
        }
    }
}
