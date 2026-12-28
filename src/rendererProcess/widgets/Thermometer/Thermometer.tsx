import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { ThermometerSidebar } from "./ThermometerSidebar";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { ThermometerRule } from "./ThermometerRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { defaultThermometerTdl, type_Thermometer_tdl } from "../../../common/types/type_widget_tdl";
import { calcScaleFraction } from "../../global/PlotHelpers";
import { calcGaugeNumber, calcGaugeSeverity } from "../calcGaugeNumber";
import { ThermometerScale } from "./ThermometerScale";

/**
 * The round bulb overlaps the straight tube. Calculate the height of the part of the bulb that is inside the tube.
 */
const calcBulbAdjustment = (bulbRadius: number, tubeWidth: number): number => {
    if (bulbRadius <= 0) {
        return 0;
    }
    // the tube may be wider than the bulb
    const halfWidth = Math.min(Math.abs(tubeWidth) / 2, bulbRadius);
    return bulbRadius - Math.sqrt(bulbRadius * bulbRadius - halfWidth * halfWidth);
};

export class Thermometer extends BaseWidget {
    _rules: BaseWidgetRules;

    readonly containerWallThickness = 1;

    constructor(widgetTdl: type_Thermometer_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("read");

        this._rules = new BaseWidgetRules(this, widgetTdl, ThermometerRule);
    }

    // ------------------------------ elements ---------------------------------

    // Body + sidebar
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
                <>
                    <this._ElementBody></this._ElementBody>
                    {this.showSidebar() ? this._sidebar?.getElement() : null}
                </>
            </ErrorBoundary>
        );
    };

    // Thermometer area and resizers
    _ElementBodyRaw = (): React.JSX.Element => {
        return (
            <div style={this.getElementBodyRawStyle()}>
                <this._ElementArea></this._ElementArea>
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
                    whiteSpace: this.getAllText().wrapWord ? "normal" : "pre",
                    fontFamily: this.getAllStyle().fontFamily,
                    fontSize: this.getAllStyle().fontSize,
                    fontStyle: this.getAllStyle().fontStyle,
                    fontWeight: this.getAllStyle().fontWeight,
                    outline: this._getElementAreaRawOutlineStyle(calcGaugeSeverity(this)),
                    color: this._getElementAreaRawTextStyle(),
                    backgroundColor: this.getAllText()["invisibleInOperation"] ? "rgba(0,0,0,0)" : this._getElementAreaRawBackgroundStyle(),
                }}
                onMouseDown={this._handleMouseDown}
                onDoubleClick={this._handleMouseDoubleClick}
            >
                <this._ElementThermometer></this._ElementThermometer>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    _ElementThermometer = () => {
        return (
            <div
                style={{
                    display: "inline-flex",
                    position: "relative",
                    flexDirection: "column",
                    width: "100%",
                    height: "100%",
                    opacity: this.getAllText()["invisibleInOperation"] === true && !g_widgets1.isEditing() ? 0 : 1,
                    justifyContent: "center",
                    alignItems: "center",
                }}
            >
                <this._ElementMercuryContainer></this._ElementMercuryContainer>
                <this._ElementMercury></this._ElementMercury>
                {this.getAllText()["showLabels"] === true ? <this._ElementScale></this._ElementScale> : null}
            </div>
        );
    };

    _ElementMercuryContainer = () => {
        const { widthTube, rBulb } = this.calcTubeAndBulb();
        // where the tube meets the bulb
        const height = this.calcTubeLength();

        return (
            <svg
                width={`${widthTube}`}
                height="100%"
                style={{
                    overflow: "visible",
                    position: "absolute",
                }}
            >
                <path
                    d={`M 0 ${widthTube / 2} A ${widthTube / 2} ${widthTube / 2} 0 0 1 ${widthTube} ${widthTube / 2
                        } L ${widthTube} ${height} A ${rBulb} ${rBulb} 0 1 1 0 ${height} z`}
                    strokeWidth={`${this.containerWallThickness}`}
                    stroke={this._getElementAreaRawContainerStyle()}
                    fill={this._getElementAreaRawContainerStyle()}
                ></path>
            </svg>
        );
    };

    _ElementMercury = () => {
        const { widthTube, rBulb } = this.calcTubeAndBulb();
        const { widthMercury, rMercury } = this.calcMercurySize();
        const left = (widthTube - widthMercury) / 2;
        const bulbCenter = this.getAllStyle()["height"] - rBulb;
        // where the column meets the bulb
        const fullHeight = bulbCenter - rMercury + calcBulbAdjustment(rMercury, widthMercury);
        // The end of the column is round, its highest point is at the tick of the value.
        const rTop = widthMercury / 2;
        const tickPosition = this.calcScaleLength() * (1 - this.calcMercuryLevel() / 100);
        const top = tickPosition + rTop;

        const path = top <= fullHeight
            ? `M ${left} ${top} A ${rTop} ${rTop} 0 0 1 ${widthMercury + left} ${top} `
            + `L ${widthMercury + left} ${fullHeight} A ${rMercury} ${rMercury} 0 1 1 ${left} ${fullHeight} z`
            // the round end is partly inside the bulb: draw both as circles
            : `M ${left} ${top} a ${rTop} ${rTop} 0 1 1 ${widthMercury} 0 a ${rTop} ${rTop} 0 1 1 ${-widthMercury} 0 z `
            + `M ${widthTube / 2 - rMercury} ${bulbCenter} a ${rMercury} ${rMercury} 0 1 1 ${2 * rMercury} 0 `
            + `a ${rMercury} ${rMercury} 0 1 1 ${-2 * rMercury} 0 z`;

        return (
            <svg
                width={`${widthTube}`}
                height="100%"
                style={{
                    overflow: "visible",
                    position: "absolute",
                }}
            >
                <path
                    d={path}
                    fill={this._getElementAreaRawFillStyle()}
                ></path>
            </svg>
        );
    };

    /**
     * Line, ticks, and values
     */
    _ElementScale = () => {
        const allText = this.getAllText();
        const allStyle = this.getAllStyle();
        const { widthTube } = this.calcTubeAndBulb();
        const [minPvValue, maxPvValue] = this.calcPvLimits();

        return (
            <ThermometerScale
                left={allStyle["width"] / 2 + widthTube / 2 + 2}
                width={allStyle["width"] / 2 - (widthTube / 2 + 2)}
                length={this.calcScaleLength()}
                minPvValue={minPvValue}
                maxPvValue={maxPvValue}
                numTickIntervals={allText["numTickIntervals"]}
                displayScale={allText["displayScale"]}
                fontSize={allStyle["fontSize"]}
                color={this._getElementAreaRawTextStyle()}
                compactText={allText["compactScale"] ? this.getFormattedChannelValue() : undefined}
            />
        );
    };

    // ------------------ calculations -----------

    /**
     * Width of the tube and radius of the bulb, in pixel. The bulb is at least as wide as the tube. If the widget is
     * not higher than the bulb, both are smaller than their settings: the column needs some way to move.
     */
    calcTubeAndBulb = (): { widthTube: number; rBulb: number } => {
        const { bulbDiameter, tubeWidth } = this.getAllText();
        const { height } = this.getAllStyle();
        const diameter = Math.max(bulbDiameter, tubeWidth);
        const factor = diameter >= height && diameter > 0 ? height / 2 / diameter : 1;
        return { widthTube: tubeWidth * factor, rBulb: diameter * factor / 2 };
    };

    /** Width of the column and radius of the mercury in the bulb, in pixel. There is a gap to the wall. */
    calcMercurySize = (): { widthMercury: number; rMercury: number } => {
        const { widthTube, rBulb } = this.calcTubeAndBulb();
        const distance = 2;
        // a narrow tube has only a thin column
        const widthMercury = Math.max(widthTube - 2 * distance - this.containerWallThickness, 1);
        return { widthMercury, rMercury: Math.max(rBulb - distance - this.containerWallThickness / 2, widthMercury / 2) };
    };

    /**
     * Length of the scale from the top, in pixel. It ends where the tube meets the bulb. With a wide tube this is below the
     * top of the mercury in the bulb, which is always full: then the scale ends at this top, so that each value can be seen.
     */
    calcScaleLength = (): number => {
        const { rBulb } = this.calcTubeAndBulb();
        return Math.min(this.calcTubeLength(), this.getAllStyle()["height"] - rBulb - this.calcMercurySize().rMercury);
    };

    /**
     * Length of the tube above the bulb, in pixel.
     */
    calcTubeLength = (): number => {
        const { widthTube, rBulb } = this.calcTubeAndBulb();
        return this.getAllStyle()["height"] - 2 * rBulb + calcBulbAdjustment(rBulb, widthTube);
    };

    /**
     * Calculate mercury level, return percentage
     */
    calcMercuryLevel = (): number => {
        if (g_widgets1.isEditing()) {
            return 33;
        }

        const channelValue = calcGaugeNumber(this._getChannelValue(true), this.getChannelNames()[0]);
        if (channelValue === undefined) {
            return 0;
        }
        const [minPvValue, maxPvValue] = this.calcPvLimits();
        return calcScaleFraction(channelValue, minPvValue, maxPvValue, this.getAllText()["displayScale"]) * 100;
    };

    // -------------------- channel ----------------

    _getChannelValue = (raw: boolean = false) => {
        const value = this._getFirstChannelValue(raw);
        if (value === undefined) {
            return "";
        } else {
            return value;
        }
    };

    // -------------------------- tdl -------------------------------

    static generateDefaultTdl = (): type_Thermometer_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultThermometerTdl.type);
        return structuredClone({
            ...defaultThermometerTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl = Thermometer.generateDefaultTdl;

    // --------------------- sidebar --------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new ThermometerSidebar(this);
        }
    };
}
