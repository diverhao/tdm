import * as GlobalMethods from "../../../common/GlobalMethods";
import { Channel_ACCESS_RIGHTS } from "../../../common/Epics";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { SlideButtonSidebar } from "./SlideButtonSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { SlideButtonRule } from "./SlideButtonRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { deepMerge } from "../../../common/GlobalMethods";
import { type_SlideButton_tdl, defaultSlideButtonTdl } from "../../../common/types/type_widget_tdl";
import { toggleItem } from "../BaseWidget/twoStateWrite";

export class SlideButton extends BaseWidget {

    _rules: BaseWidgetRules;
    _itemNames: string[];
    _itemColors: string[];
    _itemValues: number[];

    constructor(widgetTdl: type_SlideButton_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._itemNames = deepMerge(defaultSlideButtonTdl.itemNames, widgetTdl.itemNames);
        this._itemColors = deepMerge(defaultSlideButtonTdl.itemColors, widgetTdl.itemColors);
        this._itemValues = deepMerge(defaultSlideButtonTdl.itemValues, widgetTdl.itemValues);
        // ensure the same number of states
        const numStates = 2;
        this._itemNames.splice(numStates);
        this._itemColors.splice(numStates);
        this._itemValues.splice(numStates);

        this._rules = new BaseWidgetRules(this, widgetTdl, SlideButtonRule);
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
        // the ordinary background is behind it
        const backgroundColor = this.calcAlarmColor(allText.alarmBackground, "rgba(0,0,0,0)");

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
                    color: this._getElementAreaRawTextStyle(),
                    backgroundColor: backgroundColor,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementSlideButton></this._ElementSlideButton>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());

    _ElementSlideButton = () => {
        const boxHeight = this.getAllText()["boxWidth"] * 0.54;
        const elementRef = React.useRef<HTMLDivElement>(null);
        const backgroundColor = this.calcItemColor();
        const buttonPosition = this.calcButtonPosition();
        const border = "solid 1px rgba(30,30,30,1)";
        // the text of the rule "Label" comes before the texts of the items
        const text = this.getRulesText()["text"] ?? this.calcItemText();

        return (
            <div
                style={{
                    position: "relative",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                }}
            >
                {/* sliding area, the text does not react to the mouse */}
                <div
                    ref={elementRef}
                    onMouseEnter={(event) => this.hanldeMouseEnterWriteWidget(event, elementRef)}
                    onMouseLeave={(event) => this.handleMouseLeaveWriteWidget(event, elementRef)}
                    onClick={(event) => {
                        this.handleMouseClick(event);
                    }}
                    style={{
                        width: this.getAllText()["boxWidth"],
                        height: boxHeight,
                        // a long text must not squeeze it, the knob would have no room to show the state
                        flexShrink: 0,
                        display: "inline-flex",
                        borderRadius: boxHeight / 2,
                        backgroundColor: backgroundColor,
                        flexDirection: "row",
                        justifyContent: buttonPosition,
                        alignItems: "center",
                        border: border,
                    }}
                >
                    {/* slide knob */}
                    <div
                        style={{
                            width: boxHeight,
                            height: boxHeight,
                            borderRadius: boxHeight / 2,
                            backgroundColor: "rgba(210,210,210,1)",
                            border: border,
                        }}
                    ></div>
                </div>
                {/* text */}
                <div>{text}</div>
            </div>
        );
    };

    // -------------------- helper functions ----------------

    calcButtonPosition = () => {
        const index = this.calcItemIndex();
        if (index === 0) {
            return "flex-start";
        } else if (index === 1) {
            return "flex-end";
        } else {
            return "center";
        }
    }

    /**
     * write the other one of the two items
     */
    handleMouseClick = (event: React.MouseEvent<HTMLElement>) => {
        event.preventDefault();
        // left button only
        if (event.button !== 0) {
            return;
        }
        // do nothing during editing
        if (g_widgets1.isEditing()) {
            return;
        }
        // write permission
        if (this._getChannelAccessRight() < Channel_ACCESS_RIGHTS.READ_WRITE) {
            return;
        }

        if (typeof this._getChannelValue(true) !== "number") {
            return;
        }

        toggleItem(this);
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_SlideButton_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultSlideButtonTdl.type);
        return structuredClone({
            ...defaultSlideButtonTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = SlideButton.generateDefaultTdl;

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
            this._sidebar = new SlideButtonSidebar(this);
        }
    }
}
