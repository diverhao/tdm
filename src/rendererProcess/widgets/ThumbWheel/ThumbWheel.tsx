import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { ThumbWheelSidebar } from "./ThumbWheelSidebar";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { ThumbWheelRule } from "./ThumbWheelRule";
import { defaultThumbWheelTdl, type_ThumbWheel_tdl } from "../../../common/types/type_widget_tdl";

export class ThumbWheel extends BaseWidget {
    _rules: BaseWidgetRules;

    constructor(widgetTdl: type_ThumbWheel_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("write");

        this._rules = new BaseWidgetRules(this, widgetTdl, ThumbWheelRule);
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
            <>
                <this._ElementBody></this._ElementBody>
                {this.showSidebar() ? this.getSidebar()?.getElement() : null}
            </>
        );
    };

    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={this.getElementBodyRawStyle()}>
                <this._ElementAreaRaw></this._ElementAreaRaw>
                {this.showResizers() ? <this._ElementResizer /> : null}
            </div>
        );
    };

    _ElementAreaRaw = ({ }: any): React.JSX.Element => {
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
                    whiteSpace: this.getAllText().wrapWord ? "normal" : "pre",
                    justifyContent: this.getAllText().horizontalAlign,
                    alignItems: this.getAllText().verticalAlign,
                    fontFamily: this.getAllText().fontFamily,
                    fontSize: this.getAllText().fontSize,
                    fontStyle: this.getAllText().fontStyle,
                    outline: this._getElementAreaRawOutlineStyle(),
                    position: "relative",
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementThumbWheel></this._ElementThumbWheel>
            </div>
        );
    };

    _ElementThumbWheel = () => {
        return <div>Thumb</div>;
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_ThumbWheel_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultThumbWheelTdl.type);
        return structuredClone({
            ...defaultThumbWheelTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = ThumbWheel.generateDefaultTdl;

    // --------------------- sidebar --------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new ThumbWheelSidebar(this);
        }
    }
}
