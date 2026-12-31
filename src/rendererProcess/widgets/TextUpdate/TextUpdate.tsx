import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { TextUpdateSidebar } from "./TextUpdateSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { TextUpdateRule } from "./TextUpdateRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { isTextWrapped } from "../BaseWidget/isTextWrapped";
import { calcTextAlign } from "../calcTextAlign";
import { type_TextUpdate_tdl, defaultTextUpdateTdl } from "../../../common/types/type_widget_tdl";

export class TextUpdate extends BaseWidget {
    _rules: BaseWidgetRules;

    constructor(widgetTdl: type_TextUpdate_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("read");
        this._rules = new BaseWidgetRules(this, widgetTdl, TextUpdateRule);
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
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()} >
                {
                    g_widgets1.isEditing() ?
                        // in editing mode, show everything
                        <div style={this.getElementBodyRawStyle()}>
                            <this._ElementArea></this._ElementArea>
                            {this.showResizers() ? <this._ElementResizer /> : null}
                        </div>
                        :
                        // in operating mode, skip the body layer
                        // the CPU usage is reduced by 10% 
                        // this trick is only used in TextUpdate, TextEntry and Table
                        <this._ElementArea></this._ElementArea>
                }
                {this.showSidebar() ? this._sidebar?.getElement() : null}
            </ErrorBoundary>
        );
    };

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
        const allText = this.getAllText();

        const whiteSpace = isTextWrapped(this) ? "normal" : "pre";
        const horizontalAlign = allText.horizontalAlign;
        const verticalAlign = allText.verticalAlign;
        const { height, fontSize } = this.getAllStyle();
        // A value that does not fit loses its end, never the first digits of a number or the first lines. The name of a
        // PV without a value is cut off where the alignment says: most names of a display have the same beginning.
        const overflow = this._hasFirstChannelValue() ? "safe " : "";
        // A line that is higher than the widget stays in the middle. Of several lines this must be the first one, so the text
        // gets a box then that is not higher than the widget or one line.
        const hasRoomForALine = height >= 1.5 * fontSize;
        const needsBox = !hasRoomForALine && overflow !== "" && verticalAlign !== "flex-start";
        const outline = this._getElementAreaRawOutlineStyle();
        const backgroundColor = this._getElementAreaRawBackgroundStyle();
        const color = this._getElementAreaRawTextStyle();

        const additionalStyle = g_widgets1.isEditing() ? {} : this.getElementBodyRawStyle();

        const shownText = this.getFormattedChannelValue(allText["showUnit"]);

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    // in operation mode, the appearance is defined in here as body layer is skipped
                    // the runtime appearance is after this
                    ...additionalStyle,
                    userSelect: "none",
                    overflow: "hidden",
                    whiteSpace: whiteSpace,
                    justifyContent: `${overflow}${horizontalAlign}`,
                    alignItems: hasRoomForALine ? `${overflow}${verticalAlign}` : verticalAlign,
                    textAlign: calcTextAlign(horizontalAlign),
                    outline: outline,
                    backgroundColor: backgroundColor,
                    color: color,
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                {needsBox ? <div style={{ maxHeight: height, minHeight: "1lh" }}>{shownText}</div> : shownText}
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_TextUpdate_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultTextUpdateTdl.type);
        return structuredClone({
            ...defaultTextUpdateTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = TextUpdate.generateDefaultTdl;

    // --------------------- sidebar --------------------------

    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new TextUpdateSidebar(this);
        }
    }
}
