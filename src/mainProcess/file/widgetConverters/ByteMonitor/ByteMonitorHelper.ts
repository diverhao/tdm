import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import * as GlobalMethods from "../../../../common/GlobalMethods";
import { rgbaArrayToRgbaStr } from "../../../../common/GlobalMethods";
import { EdlConverter } from "../../EdlConverter";
import { LEDHelper } from "../LED/LEDHelper";
import { v4 as uuidv4 } from "uuid";
import { defaultByteMonitorTdl, type_ByteMonitor_tdl, type_LED_tdl } from "../../../../common/types/type_widget_tdl";

/** The distance of a label from its bit */
const labelGap = 4;

export class ByteMonitorHelper extends BaseWidgetHelper {

    static generateDefaultTdl = (): type_ByteMonitor_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultByteMonitorTdl.type);
        return structuredClone({
            ...defaultByteMonitorTdl,
            widgetKey: widgetKey,
        });
    };

    static convertEdlToTdl = (edl: Record<string, string>): type_ByteMonitor_tdl => {
        Log.info("\n------------", `Parsing "Byte"`, "------------------\n");
        const tdl = this.generateDefaultTdl() as type_ByteMonitor_tdl;
        // all properties for this widget
        const propertyNames: string[] = [
            "beginObjectProperties", // not in tdm
            "major", // not in tdm
            "minor", // not in tdm
            "release", // not in tdm
            "x",
            "y",
            "w",
            "h",
            "controlPv",
            "lineColor",
            "onColor",
            "offColor",
            "lineWidth",
            "lineStyle",
            "endian",
            "numBits",
            "shift",
            "endObjectProperties", // not in tdm
        ];

        // default differences
        tdl["text"]["lineWidth"] = 1;
        tdl["text"]["shape"] = "square";
        tdl["text"]["bitLength"] = 16;
        let onColorIsRuledColor = false;

        for (const propertyName of propertyNames) {
            const propertyValue = edl[propertyName];

            if (propertyValue === undefined) {
                Log.info("Property", `"${propertyName}"`, "is not in edl file");
                continue;
            } else {
                if (propertyName === "x") {
                    tdl["style"]["left"] = parseInt(propertyValue);
                } else if (propertyName === "y") {
                    tdl["style"]["top"] = parseInt(propertyValue);
                } else if (propertyName === "w") {
                    tdl["style"]["width"] = parseInt(propertyValue);
                } else if (propertyName === "h") {
                    tdl["style"]["height"] = parseInt(propertyValue);
                } else if (propertyName === "controlPv") {
                    tdl["channelNames"].push(EdlConverter.convertEdlPv(propertyValue, true, true));
                } else if (propertyName === "lineColor") {
                    tdl["text"]["lineColor"] = EdlConverter.convertEdlColor(propertyValue);
                } else if (propertyName === "onColor") {
                    // ! seems like if the onColor is a ruled-color, then the offColor is overriden
                    // ! if the onColor is a regular color, then the offColor can be converted using regular method
                    const indexStr = propertyValue.split(" ")[1].replaceAll(`"`, "").trim();
                    if (EdlConverter.isRuledColor(indexStr)) {
                        // then tdl["itermColors"][0] and [1] are determined by this property
                        const dynamicColorRules = EdlConverter.ruledColors[indexStr];
                        const [colorValue0, colorValue1] = Object.values(dynamicColorRules) as [number, number, number][];
                        tdl["itemColors"][0] = rgbaArrayToRgbaStr([...colorValue0, 100]);
                        tdl["itemColors"][1] = rgbaArrayToRgbaStr([...colorValue1, 100]);
                        onColorIsRuledColor = true;
                    } else {
                        tdl["itemColors"][1] = EdlConverter.convertEdlColor(propertyValue);
                    }
                } else if (propertyName === "offColor") {
                    if (onColorIsRuledColor === false) {
                        tdl["itemColors"][0] = EdlConverter.convertEdlColor(propertyValue);
                    }
                } else if (propertyName === "lineWidth") {
                    tdl["text"]["lineWidth"] = EdlConverter.convertEdlNumber(propertyValue);
                } else if (propertyName === "lineStyle") {
                    tdl["text"]["lineStyle"] = EdlConverter.convertEdlLineStyle(propertyValue);
                } else if (propertyName === "endian") {
                    tdl["text"]["sequence"] = EdlConverter.convertEdlEndian(propertyValue);
                } else if (propertyName === "numBits") {
                    tdl["text"]["bitLength"] = EdlConverter.convertEdlNumber(propertyValue);
                } else if (propertyName === "shift") {
                    tdl["text"]["bitStart"] = EdlConverter.convertEdlNumber(propertyValue);
                } else {
                    Log.info("Skip property", `"${propertyName}"`);
                }
            }
        }

        // if (tdl["channelNames"].length >= 1) {
        //     // there is a control pv, controlling colors
        //     const onColorPropertyValue = edl["onColor"];
        //     if (onColorPropertyValue !== undefined) {
        //         const controlPv = tdl["channelNames"];
        //         EdlConverter.convertEdlColor(onColorPropertyValue, controlPv[0], "Background Color", tdl);
        //     }
        // }

        if (tdl["style"]["width"] > tdl["style"]["height"]) {
            tdl["text"]["direction"] = "horizontal";
        } else {
            tdl["text"]["direction"] = "vertical";
        }

        return tdl;
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_ByteMonitor_tdl => {
        Log.debug("\n------------", `Parsing "byte_monitor"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "actions", // not in tdm
            "bitReverse",
            "border_alarm_sensitive",
            "class", // not in tdm
            "font",
            "foreground_color",
            "height",
            "horizontal",
            "labels",
            "name", // not in tdm
            "numBits",
            "off_color",
            "on_color",
            "pv_name",
            "rules",
            "scripts", // not in tdm
            "square",
            "startBit",
            "tooltip", // not in tdm
            "type", // not in tdm
            "visible",
            "width",
            "x",
            "y",
        ];

        tdl["style"]["top"] = 0;
        tdl["style"]["left"] = 0;
        tdl["style"]["width"] = 160;
        tdl["style"]["height"] = 20;
        tdl["text"]["lineColor"] = "rgba(50, 50, 50, 0.7)"; // cannot be changed in Phoebus
        Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(undefined));

        for (const propertyName of propertyNames) {
            const propertyValue = bobWidgetJson[propertyName];
            if (propertyValue === undefined) {
                Log.debug("Property", `"${propertyName}"`, "is not in bob file");
                continue;
            } else {
                if (propertyName === "bitReverse") {
                    const bitReversed = BobPropertyConverter.convertBobBoolean(propertyValue, false);
                    tdl["text"]["sequence"] = bitReversed === true ? "reverse" : "positive";
                } else if (propertyName === "border_alarm_sensitive") {
                    tdl["text"]["alarmBorder"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(propertyValue));
                } else if (propertyName === "foreground_color") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "x") {
                    tdl["style"]["left"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "y") {
                    tdl["style"]["top"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "width") {
                    tdl["style"]["width"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["width"]);
                } else if (propertyName === "height") {
                    tdl["style"]["height"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["height"]);
                } else if (propertyName === "horizontal") {
                    const horizontalDirection = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                    tdl["text"]["direction"] = horizontalDirection === true ? "horizontal" : "vertical";
                } else if (propertyName === "labels") {
                    tdl["bitNames"] =  BobPropertyConverter.convertBobStrings(propertyValue, "text");
                } else if (propertyName === "numBits") {
                    tdl["text"]["bitLength"] =  BobPropertyConverter.convertBobNum(propertyValue, tdl["text"]["bitLength"]);
                } else if (propertyName === "startBit") {
                    tdl["text"]["bitStart"] =  BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "off_color") {
                    tdl["itemColors"][0] =  BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "on_color") {
                    tdl["itemColors"][1] =  BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "pv_name") {
                    tdl["channelNames"].push(convertBobPvName(BobPropertyConverter.convertBobString(propertyValue)));
                } else if (propertyName === "square") {
                    const isSquare = BobPropertyConverter.convertBobBoolean(propertyValue, false);
                    tdl["text"]["shape"] = isSquare === true? "square" : "round";
                } else if (propertyName === "visible") {
                    tdl["text"]["invisibleInOperation"] = !BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }
        // As in Phoebus all bits are off, not invalid, as long as the PV has no value. A rule for off_color changes this, too.
        tdl["text"]["fallbackColor"] = tdl["itemColors"][0];
        const { length, breadth } = this.getBitSize(tdl);
        if (tdl["text"]["shape"] === "round" && breadth - length < labelGap) {
            // Phoebus shows no labels if there is no space beside the lights
            tdl["bitNames"] = [];
        }
        return tdl;
    };

    /** The size of one bit in Phoebus: its part of the widget in the direction of the bits, and across. */
    private static getBitSize = ({ style, text }: type_ByteMonitor_tdl) => {
        const { width, height } = style;
        const [totalLength, breadth] = text["direction"] === "horizontal" ? [width, height] : [height, width];
        return { length: totalLength / text["bitLength"], breadth };
    };

    /**
     * Phoebus draws square bits as rectangles that fill the widget, with their labels inside. TDM draws squares that are as
     * long as a bit and has the labels beside them, over other widgets if there is no space. So each bit becomes an LED if
     * it has a label, or if a square would be too large.
     *
     * @returns undefined if a Byte Monitor can show it
     */
    static convertBobToLeds = (bobWidgetJson: Record<string, any>): type_LED_tdl[] | undefined => {
        const monitorTdl = this.convertBobToTdl(bobWidgetJson);
        const { style, text, itemColors, bitNames, channelNames } = monitorTdl;
        const { left, top, fontSize } = style;
        const numBits = text["bitLength"];
        const isHorizontal = text["direction"] === "horizontal";
        const { length, breadth } = this.getBitSize(monitorTdl);
        const needsLeds = length > 1.25 * breadth || bitNames.some((bitName) => bitName !== "");
        // only a rule for the visibility can be given to all LEDs
        const rules: Record<string, any>[] = bobWidgetJson["rules"]?.[0]?.["rule"] ?? [];
        const hasOtherRules = rules.some((rule) => rule["$"]?.["prop_id"] !== "visible");
        if (text["shape"] !== "square" || !needsLeds || numBits < 1 || hasOtherRules) {
            return undefined;
        }

        // so that they are selected together
        const groupName = uuidv4();
        return Array.from({ length: numBits }, (_, index) => {
            const bit = text["sequence"] === "reverse" ? index : numBits - 1 - index;
            const tdl = LEDHelper.generateDefaultTdl();
            Object.assign(tdl["style"], {
                color: style["color"], fontFamily: style["fontFamily"], fontSize, fontStyle: style["fontStyle"], fontWeight: style["fontWeight"],
                left: isHorizontal ? left + index * length : left,
                top: isHorizontal ? top : top + index * length,
                width: isHorizontal ? length : breadth,
                height: isHorizontal ? breadth : length,
                // the labels of horizontal bits are read from below
                transform: isHorizontal ? "rotate(270deg)" : "rotate(0deg)",
            });
            BobPropertyConverter.swapSizeForRotation(tdl["style"]);
            tdl["text"]["bit"] = text["bitStart"] + bit;
            tdl["text"]["shape"] = "square";
            tdl["text"]["lineColor"] = text["lineColor"];
            tdl["text"]["alarmBorder"] = text["alarmBorder"];
            tdl["text"]["invisibleInOperation"] = text["invisibleInOperation"];
            tdl["text"]["useChannelItems"] = false;
            tdl["itemNames"] = [bitNames[bit] ?? "", bitNames[bit] ?? ""];
            tdl["itemColors"] = [...itemColors];
            tdl["channelNames"] = [...channelNames];
            tdl["groupNames"] = [groupName];
            LEDHelper.addStateRules(tdl, false, true);
            return tdl;
        });
    };
}
