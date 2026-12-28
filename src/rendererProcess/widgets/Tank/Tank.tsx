import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { TankSidebar } from "./TankSidebar";
import * as GlobalMethods from "../../../common/GlobalMethods";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { TankRule } from "./TankRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { Scale } from "../../helperWidgets/SharedElements/Scale";
import { defaultTankTdl, type_Tank_tdl } from "../../../common/types/type_widget_tdl";
import { calcScaleFraction } from "../../global/PlotHelpers";
import { calcGaugeNumber, calcGaugeSeverity } from "../calcGaugeNumber";

export class Tank extends BaseWidget {
    _rules: BaseWidgetRules;

    constructor(widgetTdl: type_Tank_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("read");

        this._rules = new BaseWidgetRules(this, widgetTdl, TankRule);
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
        const { show: showScale, ...scaleParam } = this.calcScaleParam();
        const position = scaleParam["position"];

        return (
            <div
                style={{
                    display: "inline-flex",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    whiteSpace: allText.wrapWord ? "normal" : "pre",
                    outline: this._getElementAreaRawOutlineStyle(calcGaugeSeverity(this)),
                    color: this._getElementAreaRawTextStyle(),
                    backgroundColor: this._getElementAreaRawBackgroundStyle(),
                    position: "relative",
                    flexDirection: "row",
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <Scale
                    {...scaleParam}
                    show={position === "left" && showScale === true}
                    showTicks={true}
                    showLabels={true}
                    showAxis={false}
                >
                </Scale>
                <this._ElementWater></this._ElementWater>
                <Scale
                    {...scaleParam}
                    show={position === "right" && showScale === true}
                    showTicks={true}
                    showLabels={true}
                    showAxis={false}
                >
                </Scale>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());

    _ElementWater = () => {
        const tankColor = this._getElementAreaRawContainerStyle();
        const waterColor = this._getElementAreaRawFillStyle();
        const waterHeight = this.calcWaterLevel();

        return (
            <div
                style={{
                    position: "relative",
                    display: "inline-flex",
                    flexDirection: "column",
                    justifyContent: "flex-end",
                    alignItems: "flex-start",
                    height: "100%",
                    backgroundColor: tankColor,
                    borderRadius: 0,
                    // use all available space
                    flex: 1,
                    minWidth: 0,
                }}
            >
                <div
                    style={{
                        height: waterHeight,
                        width: "100%",
                        backgroundColor: waterColor,
                        borderRadius: 0,
                    }}
                ></div>
            </div>
        );
    };

    // ------------------ calculations -----------

    /**
     * Calculate water level, return pixel
     */
    calcWaterLevel = (): number => {
        const height = this.getAllStyle()["height"];
        if (g_widgets1.isEditing()) {
            return height * 0.33;
        }

        const channelValue = calcGaugeNumber(this._getChannelValue(true), this.getChannelNames()[0]);
        if (channelValue === undefined) {
            return 0;
        }
        const [minPvValue, maxPvValue] = this.calcPvLimits();
        return calcScaleFraction(channelValue, minPvValue, maxPvValue, this.getAllText()["displayScale"]) * height;
    };

    /**
     * calculate parameters for scale
     */
    calcScaleParam = () => {
        const allText = this.getAllText();
        const allStyle = this.getAllStyle();
        const [valueMin, valueMax] = this.calcPvLimits();

        return {
            min: valueMin,
            max: valueMax,
            numIntervals: allText["numTickIntervals"],
            position: allText["scalePosition"] as "left" | "top" | "bottom" | "right",
            show: allText["showLabels"],
            length: allStyle["height"],
            scale: allText["displayScale"],
            color: this._getElementAreaRawTextStyle(),
            fontSize: allStyle["fontSize"],
            compact: allText["compactScale"],
            fillDecade: true,
        }
    }

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Tank_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultTankTdl.type);
        return structuredClone({
            ...defaultTankTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Tank.generateDefaultTdl;

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new TankSidebar(this);
        }
    }
}
