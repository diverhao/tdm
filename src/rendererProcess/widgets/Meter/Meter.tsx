import * as GlobalMethods from "../../../common/GlobalMethods";
import * as React from "react";
import { g_widgets1 } from "../../global/GlobalVariables";
import { MeterSidebar } from "./MeterSidebar";
import { BaseWidget } from "../BaseWidget/BaseWidget";
import { BaseWidgetRules } from "../BaseWidget/BaseWidgetRules";
import { MeterRule } from "./MeterRule";
import { ErrorBoundary } from "../../helperWidgets/ErrorBoundary/ErrorBoundary";
import { defaultMeterTdl, type_Meter_tdl } from "../../../common/types/type_widget_tdl";
import { calcScaleFraction } from "../../global/PlotHelpers";
import { calcGaugeNumber, calcGaugeSeverity } from "../calcGaugeNumber";
import { MeterDialArc, MeterDialNumbers, MeterDialTicks } from "./MeterDial";

export class Meter extends BaseWidget {
    _rules: BaseWidgetRules;

    readonly pi = 3.1415926;

    constructor(widgetTdl: type_Meter_tdl) {
        super(widgetTdl);
        this.initStyle(widgetTdl);
        this.initText(widgetTdl);
        this.setReadWriteType("read");

        this._rules = new BaseWidgetRules(this, widgetTdl, MeterRule);
    }

    // ------------------------------ elements ---------------------------------

    // Body + sidebar
    _ElementRaw = () => {
        this.updateAllStyleAndText();

        // must do it for every widget
        g_widgets1.removeFromForceUpdateWidgets(this.getWidgetKey());
        this.widgetBeingRendered = true;
        React.useEffect(() => {
            this.widgetBeingRendered = false;
        });

        return (
            <ErrorBoundary style={this.getStyle()} widgetKey={this.getWidgetKey()}>
                <>
                    <this._ElementBody></this._ElementBody>
                    {this.showSidebar() ? this._sidebar?.getElement() : null}
                </>
            </ErrorBoundary>
        );
    };

    // Meter area and resizers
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
                    justifyContent: this.getAllText().horizontalAlign,
                    alignItems: this.getAllText().verticalAlign,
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
                <this._ElementMeter></this._ElementMeter>
            </div>
        );
    };

    _Element = React.memo(this._ElementRaw, () => this._useMemoedElement());
    _ElementArea = React.memo(this._ElementAreaRaw, () => this._useMemoedElement());
    _ElementBody = React.memo(this._ElementBodyRaw, () => this._useMemoedElement());

    /**
     * @param angle direction of the pointer in radian
     * @param circle1 center and radius of the pointer's thick end, in the center of the dial
     * @param circle2 center and radius of the pointer's tip
     */
    _ElementPointer = ({ angle, circle1, circle2 }: { angle: number; circle1: [number, number, number]; circle2: [number, number, number] }) => {
        const length = Math.hypot(circle2[0] - circle1[0], circle2[1] - circle1[1]);
        if (length <= Math.abs(circle2[2] - circle1[2])) {
            // the tip is inside the thick end
            return null;
        }
        const points = this.calcPointerTangentPoints(circle1, circle2);
        const arcBit = angle > this.pi / 2 && angle < (3 * this.pi) / 2 ? 0 : 1;

        return (
            <>
                <path
                    d={`M ${points[0][0]} ${points[0][1]} L ${points[1][0]} ${points[1][1]} A ${circle2[2]} ${circle2[2]} 0 0 ${arcBit} ${points[3][0]} ${points[3][1]} L ${points[2][0]} ${points[2][1]} A ${circle1[2]} ${circle1[2]} 0 0 ${arcBit} ${points[0][0]} ${points[0][1]}`}
                    fill={this._getElementAreaRawPointerStyle()}
                ></path>
            </>
        );
    };

    _ElementMeter = () => {
        const allText = this.getAllText();
        const [cX, cY, a, b, x1, y1, x2, y2] = this.calcArcXY();
        const angle = this.calcPointerAngle();
        const pointerLength = allText["pointerLengthPercentage"] / 100;
        const [minPvValue, maxPvValue] = this.calcPvLimits();
        const angleRange = this.calcAngleRange();
        const numTickIntervals = allText["numTickIntervals"];
        const dialColor = this._getElementAreaRawDialStyle();

        return (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    position: "relative",
                    display: "inline-flex",
                    justifyContent: "center",
                    alignItems: "center",
                    flexDirection: "column",
                    opacity: this.getAllText()["invisibleInOperation"] === true && !g_widgets1.isEditing() ? 0 : 1,
                }}
            >
                <div
                    style={{
                        width: "100%",
                        height: `${this.getAllText()["dialPercentage"]}%`,
                        position: "relative",
                        display: "inline-flex",
                        justifyContent: "center",
                        alignItems: "center",
                        flexDirection: "column",
                    }}
                >
                    <svg
                        width="100%"
                        height="100%"
                        x="0"
                        y="0"
                        style={{
                            position: "absolute",
                            overflow: "visible",
                        }}
                    >
                        {/* arc */}
                        <MeterDialArc
                            a={a}
                            b={b}
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            angleRange={angleRange}
                            thickness={allText["dialThickness"]}
                            color={dialColor}
                        />
                        {/* pointer */}
                        <this._ElementPointer
                            angle={angle}
                            circle1={[cX, cY, allText["pointerThickness"]]}
                            circle2={[
                                cX + pointerLength * a * Math.cos(angle),
                                cY - pointerLength * b * Math.sin(angle),
                                allText["pointerThickness"] / 2,
                            ]}
                        ></this._ElementPointer>
                        {/* ticks */}
                        <MeterDialTicks
                            cX={cX}
                            cY={cY}
                            a={a}
                            b={b}
                            minPvValue={minPvValue}
                            maxPvValue={maxPvValue}
                            numTickIntervals={numTickIntervals}
                            angleRange={angleRange}
                            color={dialColor}
                        />
                    </svg>
                    {/* labels */}
                    <MeterDialNumbers
                        cX={cX}
                        cY={cY}
                        a={a}
                        b={b}
                        minPvValue={minPvValue}
                        maxPvValue={maxPvValue}
                        numTickIntervals={numTickIntervals}
                        angleRange={angleRange}
                        positionPercentage={allText["labelPositionPercentage"]}
                    />
                </div>
                <div
                    style={{
                        width: "100%",
                        height: `${100 - this.getAllText()["dialPercentage"]}%`,
                        position: "relative",
                        display: "inline-flex",
                        justifyContent: "center",
                        alignItems: "center",
                        flexDirection: "column",
                    }}
                >
                    {" "}
                    {`${allText["showPvValue"] ? this.getFormattedChannelValue() : ""} ${allText["showUnit"] && allText["showPvValue"] ? this._getChannelUnit() : ""}`}
                </div>
            </div>
        );
    };

    // ------------------ calculations -----------

    /** The angle of the dial in degree. With more than a full turn, several values would be at the same place. */
    calcAngleRange = (): number => {
        return Math.min(this.getAllText()["angleRange"], 360);
    };

    /**
     * Center and half axes of the arc, and its right and left end
     */
    calcArcXY = () => {
        // an arc whose ends are at the same point is not drawn
        const angleRange = Math.min(this.getAllText()["angleRange"], 359.9);
        const w = this.getAllStyle()["width"];
        const h = (this.getAllStyle()["height"] * this.getAllText()["dialPercentage"]) / 100;
        const t = this.getAllText()["dialThickness"];

        if (angleRange > 180) {
            const theta = (((angleRange - 180) / 2) * this.pi) / 180;
            const rx0 = w / 2;
            const ry0 = h / (1 + Math.sin(theta));
            const rx1 = rx0 - t / 2;
            const ry1 = ry0 - t / 2;
            const x1A = rx1 * Math.cos(theta);
            const y1A = ry1 * Math.sin(theta);
            const x1 = w / 2 + x1A;
            const y1 = ry0 + y1A;
            const x2 = w / 2 - x1A;
            const y2 = ry0 + y1A;
            const a = rx1;
            const b = ry1;
            const cX = w / 2;
            const cY = ry0;
            return [cX, cY, a, b, x1, y1, x2, y2];
        } else {
            const theta = (((180 - angleRange) / 2) * this.pi) / 180;
            const rx0 = w / 2 / (1 - Math.sin(theta) * Math.tan(theta / 2));
            const ry0 = h;
            const rx1 = rx0 - t / 2;
            const ry1 = ry0 - t / 2;
            const x1A = rx1 * Math.cos(theta);
            const y1A = ry1 * Math.sin(theta);
            const x1 = w / 2 + x1A;
            const y1 = h - y1A;
            const x2 = w / 2 - x1A;
            const y2 = h - y1A;
            const a = rx1;
            const b = ry1;
            const cX = w / 2;
            const cY = h;
            return [cX, cY, a, b, x1, y1, x2, y2];
        }
    };

    /**
     * Calculate the angle of the pointer for the current PV value, in radian. In editing mode the pointer is upright.
     */
    calcPointerAngle = () => {
        if (g_widgets1.isEditing()) {
            return (90 * this.pi) / 180;
        } else {
            const value = calcGaugeNumber(this._getChannelValue(true), this.getChannelNames()[0]);
            if (value !== undefined) {
                const [minPvValue, maxPvValue] = this.calcPvLimits();
                const maxValueAngle = (180 - this.calcAngleRange()) / 2;
                const minValueAngle = 180 - maxValueAngle;
                const angle = minValueAngle + (maxValueAngle - minValueAngle) * calcScaleFraction(value, minPvValue, maxPvValue);
                return (angle * this.pi) / 180;
            } else {
                return (90 * this.pi) / 180;
            }
        }
    };

    /**
     * The points where the two lines that touch both circles of the pointer begin and end
     */
    calcPointerTangentPoints = ([x1, y1, r1]: [number, number, number], [x2, y2, r2]: [number, number, number]) => {
        const d0 = Math.abs(r1 - r2);
        const d1 = Math.sqrt(Math.pow(x1 - x2, 2) + Math.pow(y1 - y2, 2));
        const alpha = Math.atan((y2 - y1) / (x2 - x1));
        const beta = Math.asin(d0 / d1);

        const gamma1 = (3 * this.pi) / 2 + alpha - beta;
        const gamma2 = (5 * this.pi) / 2 + alpha + beta;

        const x3 = x1 + r1 * Math.cos(gamma1);
        const y3 = y1 + r1 * Math.sin(gamma1);
        const x4 = x2 + r2 * Math.cos(gamma1);
        const y4 = y2 + r2 * Math.sin(gamma1);

        const x5 = x1 + r1 * Math.cos(gamma2);
        const y5 = y1 + r1 * Math.sin(gamma2);
        const x6 = x2 + r2 * Math.cos(gamma2);
        const y6 = y2 + r2 * Math.sin(gamma2);
        return [
            [x3, y3],
            [x4, y4],
            [x5, y5],
            [x6, y6],
        ];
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

    static generateDefaultTdl = (): type_Meter_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultMeterTdl.type);
        return structuredClone({
            ...defaultMeterTdl,
            widgetKey: widgetKey,
        });
    };

    generateDefaultTdl: () => any = Meter.generateDefaultTdl;

    // -------------------------- sidebar ---------------------------
    createSidebar = () => {
        if (this._sidebar === undefined) {
            this._sidebar = new MeterSidebar(this);
        }
    }
}
