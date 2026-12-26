import * as GlobalMethods from "../../../common/GlobalMethods";
import { Channel_ACCESS_RIGHTS } from "../../../common/Epics";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { CheckBoxSidebar } from "./CheckBoxSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { CheckBoxRule } from "./CheckBoxRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { deepMerge } from "../../../common/GlobalMethods";
import { type_CheckBox_tdl, defaultCheckBoxTdl } from "../../../common/types/type_widget_tdl";
import { calcToggledItem, writeItem } from "../BaseWidget/twoStateWrite";

export class CheckBox extends BaseWidget {

    _rules: BaseWidgetRules;
    _itemNames: string[];
    _itemColors: string[];
    _itemValues: number[];

    constructor(widgetTdl: type_CheckBox_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._itemNames = deepMerge(defaultCheckBoxTdl.itemNames, widgetTdl.itemNames);
        this._itemColors = deepMerge(defaultCheckBoxTdl.itemColors, widgetTdl.itemColors);
        this._itemValues = deepMerge(defaultCheckBoxTdl.itemValues, widgetTdl.itemValues);
        // ensure the same number of states
        const numStates = 2;
        this._itemNames.splice(numStates);
        this._itemColors.splice(numStates);
        this._itemValues.splice(numStates);

        this._rules = new BaseWidgetRules(this, widgetTdl, CheckBoxRule);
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
                <this._ElementCheckBox></this._ElementCheckBox>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());

    _ElementCheckBox = () => {
        const elementRef = React.useRef<HTMLDivElement>(null);
        const allText = this.getAllText();
        const size = allText["size"];
        const widgetKey = this.getWidgetKey();
        const showLabels = allText["showLabels"];
        // the text of the rule "Label" comes before the texts of the items
        const text = showLabels === true ? this.getRulesText()["text"] ?? this.calcItemText() : "";
        const backgroundColor = this.calcItemColor();

        return (
            <div
                ref={elementRef}
                style={{
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center",
                    backgroundColor: backgroundColor,
                }}
                onMouseEnter={(event) => this.hanldeMouseEnterWriteWidget(event, elementRef)}
                onMouseLeave={(event) => this.handleMouseLeaveWriteWidget(event, elementRef)}
            >
                <div
                    style={{
                        display: "inline-flex",
                        padding: 0,
                        border: "1px solid #444",
                        borderRadius: 3,
                        lineHeight: 0,
                        marginRight: 3,
                    }}
                >
                    <input
                        type="checkbox"
                        name="checkbox"
                        id={widgetKey}
                        onClick={(event) => {
                            this.handleMouseClick(event);
                        }}
                        style={{
                            width: size,
                            height: size,
                            accentColor: "rgba(240,240,240,1)",
                            margin: 0,
                            cursor: "inherit",
                        }}
                        checked={this.calcCheckState()}
                        readOnly
                    ></input>
                </div>
                <label htmlFor={widgetKey} style={{ cursor: "inherit" }}>{text}</label>
            </div>
        );
    };

    // -------------------- helper functions ----------------

    /**
     * The box is checked for each value that is not item 0. In operating mode a PV without a value, for example a
     * disconnected one, leaves it unchecked.
     */
    calcCheckState = () => {
        return this.calcItemIndex() !== 0 && (g_widgets1.isEditing() || this._hasFirstChannelValue());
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

        writeItem(this, calcToggledItem(this));
    };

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

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_CheckBox_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultCheckBoxTdl.type);
        return structuredClone({
            ...defaultCheckBoxTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = CheckBox.generateDefaultTdl;

    // override
    getTdlCopy(newKey: boolean = true): Record<string, any> {
        const result = super.getTdlCopy(newKey);
        result["itemColors"] = structuredClone(this.getItemColors());
        result["itemNames"] = structuredClone(this.getItemNames());
        result["itemValues"] = structuredClone(this.getItemValues());
        return result;
    }

    // -------------------------- sidebar ---------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new CheckBoxSidebar(this);
        }
    }
}
