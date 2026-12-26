import * as GlobalMethods from "../../../common/GlobalMethods";
import { Channel_ACCESS_RIGHTS } from "../../../common/Epics";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { RadioButtonSidebar } from "./RadioButtonSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { RadioButtonRule } from "./RadioButtonRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { deepMerge } from "../../../common/GlobalMethods";
import { type_RadioButton_tdl, defaultRadioButtonTdl } from "../../../common/types/type_widget_tdl";

export class RadioButton extends BaseWidget {

    _rules: BaseWidgetRules;

    _itemNames: string[];
    _itemColors: string[];
    _itemValues: number[];

    constructor(widgetTdl: type_RadioButton_tdl) {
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
        const itemColors = deepMerge(defaultRadioButtonTdl.itemColors, widgetTdl.itemColors);
        this._itemColors = this._itemNames.map((_, index) => itemColors[index] ?? itemColors[0]);

        this._rules = new BaseWidgetRules(this, widgetTdl, RadioButtonRule);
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

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {

        const allText = this.getAllText();
        const whiteSpace = allText.wrapWord ? "normal" : "pre";

        const justifyContent = allText.horizontalAlign;
        const alignItems = allText.verticalAlign;
        const outline = this._getElementAreaRawOutlineStyle();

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
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    outline: outline,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementRadioButton></this._ElementRadioButton>
            </div>
        );
    };

    _ElementRadioButton = () => {

        const elementRef = React.useRef<HTMLDivElement>(null);

        const itemNames = this.calcItemTexts();

        const allText = this.getAllText();
        const isHorizontal = allText["direction"] === "horizontal";
        const flexDirection = isHorizontal ? "row" : "column";
        // justifyContent works along the direction of the items
        const justifyContent = isHorizontal ? allText["horizontalAlign"] : allText["verticalAlign"];
        const alignItems = isHorizontal ? allText["verticalAlign"] : allText["horizontalAlign"];
        const backgroundColor = this._getElementAreaRawBackgroundStyle();
        const formBackgroundColor = this.calcItemColor();

        return (
            <div
                style={{
                    position: "relative",
                    width: "100%",
                    height: "100%",
                    display: "inline-flex",
                    flexDirection: flexDirection,
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    backgroundColor: backgroundColor,
                }}
            >
                <div
                    ref={elementRef}
                    style={{
                        display: "inline-flex",
                        flexDirection: flexDirection,
                        justifyContent: "flex-start",
                        alignItems: "flex-start",
                        backgroundColor: formBackgroundColor,
                    }}
                    onMouseEnter={(event) => this.hanldeMouseEnterWriteWidget(event, elementRef)}
                    onMouseLeave={(event) => this.handleMouseLeaveWriteWidget(event, elementRef)}
                >

                    {itemNames.map((name: string, index: number) => {
                        return <this._ElementRadioButtonItem key={`${name}-${index}`} index={index} name={name} />;
                    })}
                </div>
            </div>
        );
    };

    _ElementRadioButtonItem = ({ index, name }: { index: number, name: string }) => {

        const isSelected = this.calcIsSelected(index);
        const itemValue = this.calcItemValues()[index];

        return (
            <div
                style={{
                    display: "inline-flex",
                    flexDirection: "row",
                    justifyContent: "flex-start",
                    alignItems: "center",
                    cursor: "pointer",
                    pointerEvents: this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.READ_WRITE ? "none" : "auto",
                    color: isSelected ? this._getElementAreaRawTextStyle() : this.getAllStyle()["color"],
                }}
            >
                <input
                    type="radio"
                    // one group for each widget
                    name={`radio-group-${this.getWidgetKey()}`}
                    id={`${this.getWidgetKey()}-${name}-${index}`}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                        if (event.target.checked) {
                            this.handleMouseClick(index);
                        }
                    }}
                    checked={isSelected}
                    value={String(itemValue)}
                    style={{
                        width: this.getAllText()["boxWidth"],
                        height: this.getAllText()["boxWidth"],
                        cursor: "pointer",
                    }}
                ></input>
                <label
                    htmlFor={`${this.getWidgetKey()}-${name}-${index}`}
                    style={{
                        marginLeft: "8px",
                        cursor: "pointer",
                    }}
                >
                    {name}
                </label>
            </div>
        )
    }

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());

    // -------------------- helper functions ----------------

    calcIsSelected = (index: number) => {
        const selectedIndex = this.calcItemIndex();
        return index === selectedIndex;
    }

    /**
     * when the radio button is selected, send the corresponding value to channel
     */
    handleMouseClick = (index: number) => {
        // do nothing during editing
        if (g_widgets1.isEditing()) {
            return;
        }

        // write permission
        if (this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.READ_WRITE) {
            return;
        }

        const itemValues = this.calcItemValues();
        const itemValue = itemValues[index];
        if (typeof itemValue !== "number") {
            return;
        }

        const channelName = this.getChannelNames()[0];
        this.putChannelValue(channelName, itemValue);
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_RadioButton_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultRadioButtonTdl.type);
        return structuredClone({
            ...defaultRadioButtonTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = RadioButton.generateDefaultTdl;

    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        result["itemColors"] = structuredClone(this.getItemColors());
        result["itemNames"] = structuredClone(this.getItemNames());
        result["itemValues"] = structuredClone(this.getItemValues());
        return result;
    }

    // --------------------- getters -------------------------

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
            this._sidebar = new RadioButtonSidebar(this);
        }
    }
}
