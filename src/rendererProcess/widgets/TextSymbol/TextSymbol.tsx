import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { TextSymbolSidebar } from "./TextSymbolSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { TextSymbolRule } from "./TextSymbolRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { calcTextAlign } from "../calcTextAlign";
import { isTextWrapped } from "../BaseWidget/isTextWrapped";
import { expandCaption } from "../BaseWidget/phoebusState";
import { type_TextSymbol_tdl, defaultTextSymbolTdl } from "../../../common/types/type_widget_tdl";

export class TextSymbol extends BaseWidget {

    _rules: BaseWidgetRules;

    _itemNames: string[];
    _itemColors: string[];
    _itemValues: number[];

    constructor(widgetTdl: type_TextSymbol_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("read");

        // a list that is shorter than the default is complete: the user removed the other states
        const numStates = Math.min(widgetTdl.itemNames.length, widgetTdl.itemValues.length);
        this._itemNames = widgetTdl.itemNames.slice(0, numStates);
        this._itemValues = widgetTdl.itemValues.slice(0, numStates);
        // a state without a color keeps its name and value
        this._itemColors = this._itemNames.map((_, index) => widgetTdl.itemColors[index] ?? widgetTdl.text.fallbackColor);

        this._rules = new BaseWidgetRules(this, widgetTdl, TextSymbolRule);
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
                    <this._ElementArea></this._ElementArea>
                    {this.showResizers() ? <this._ElementResizer /> : null}
                </div>
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {

        const allText = this.getAllText();

        const whiteSpace = isTextWrapped(this) ? "normal" : "pre";
        const justifyContent = allText.horizontalAlign;
        const alignItems = allText.verticalAlign;
        const outline = this._getElementAreaRawOutlineStyle();
        const backgroundColor = allText["invisibleInOperation"] ? "rgba(0,0,0,0)" : this._getElementAreaRawBackgroundStyle();
        const color = this._getElementAreaRawTextStyle();

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    position: "absolute",
                    overflow: "visible",
                    whiteSpace: whiteSpace,
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    outline: outline,
                    backgroundColor: backgroundColor,
                    color: color,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementTextSymbol></this._ElementTextSymbol>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementTextSymbol = () => {
        const { horizontalAlign: justifyContent, verticalAlign: alignItems, alarmBackground, invisibleInOperation } = this.getAllText();
        // It covers the widget's background, so it must show the alarm, too.
        const backgroundColor = this.calcAlarmColor(alarmBackground && !invisibleInOperation, this.calcItemColor());

        return (
            <div
                style={{
                    display: "inline-flex",
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    justifyContent: justifyContent,
                    alignItems: alignItems,
                    textAlign: calcTextAlign(justifyContent),
                    backgroundColor: backgroundColor,
                }}
            >
                {this.calcShownText()}
            </div>
        );
    };

    /**
     * As long as the PV has no value, it shows the text of the value 0, as in Phoebus. A text that the user has chosen for
     * this case comes first. The texts of the PV are not known without a connection.
     */
    private calcShownText = (): string => {
        const { fallbackText, useChannelItems } = this.getAllText();
        if (g_widgets1.isEditing() || this._hasFirstChannelValue() || fallbackText !== "" || useChannelItems) {
            return this.calcItemText();
        }
        return expandCaption(this, this.getItemNames()[this.calcItemValues().indexOf(0)] ?? "");
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_TextSymbol_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultTextSymbolTdl.type);
        return structuredClone({
            ...defaultTextSymbolTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = TextSymbol.generateDefaultTdl;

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
            this._sidebar = new TextSymbolSidebar(this);
        }
    }
}
