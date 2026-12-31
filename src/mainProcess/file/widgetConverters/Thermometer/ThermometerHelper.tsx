import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { Log } from "../../../../common/Log";
import { type_BaseWidget_tdl, BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../../common/GlobalVariables";

export class ThermometerHelper extends BaseWidgetHelper {
    static _defaultTdl: type_BaseWidget_tdl = {
        type: "Thermometer",
        widgetKey: "", // "key" is a reserved keyword
        key: "",
        // the style for outmost div
        // these properties are explicitly defined in style because they are
        // (1) different from default CSS settings, or
        // (2) they may be modified
        style: {
            position: "absolute",
            display: "inline-flex",
            backgroundColor: "rgba(240, 240, 240, 1)",
            left: 100,
            top: 100,
            width: 150,
            height: 80,
            outlineStyle: "none",
            outlineWidth: 1,
            outlineColor: "black",
            transform: "rotate(0deg)",
            color: "rgba(0,0,0,1)",
            borderStyle: "solid",
            borderWidth: 0,
            borderColor: "rgba(255, 0, 0, 1)",
            fontFamily: defaultFontFamily,
            fontSize: defaultFontSize,
            fontStyle: defaultFontStyle,
            fontWeight: defaultFontWeight,
        },
        // the ElementBody style
        text: {
            wrapWord: false,
            showUnit: true,
            usePvLimits: false,
            minPvValue: 0,
            maxPvValue: 100,
            useLogScale: false,
            fillColor: "rgba(60,255,60,1)",
            containerColor: "rgba(210,210,210,1)",
            showLabels: true,
            bulbDiameter: 30,
            tubeWidth: 15,
            invisibleInOperation: false,
            // decimal, exponential, hexadecimal
            format: "default",
            // scale, >= 0
            scale: 0,
            numTickIntervals: 5,
            compactScale: false,
            displayScale: "Linear", // "Linear" | "Log10"
            alarmContainer: false,
            alarmFill: false,
            alarmText: false,
            alarmBorder: true,
            alarmBackground: false,
            alarmLevel: "MINOR",
        },
        channelNames: [],
        groupNames: [],
        rules: [],
    };

    static generateDefaultTdl = (): type_BaseWidget_tdl => {
        const result = super.generateDefaultTdl("Thermometer") as type_BaseWidget_tdl;
        result.style = structuredClone(this._defaultTdl.style);
        result.text = structuredClone(this._defaultTdl.text);
        result.channelNames = structuredClone(this._defaultTdl.channelNames);
        result.groupNames = structuredClone(this._defaultTdl.groupNames);
        return result;
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_BaseWidget_tdl => {
        Log.debug("\n------------", `Parsing "thermometer"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "type", // not in tdm
            "name", // not in tdm
            "class", // not in tdm
            "x",
            "y",
            "width",
            "height",
            "actions", // not in tdm
            "rules",
            "scripts", // not in tdm
            "visible",
            "tooltip", // not in tdm
            "pv_name",
            "border_alarm_sensitive",
            "fill_color",
            "limits_from_pv",
            "minimum",
            "maximum",
        ];

        tdl["text"]["showLabels"] = false;
        tdl["style"]["top"] = 0;
        tdl["style"]["left"] = 0;
        tdl["style"]["width"] = 40;
        tdl["style"]["height"] = 160;
        tdl["style"]["backgroundColor"] = "rgba(240, 240, 240, 0)";
        tdl["text"]["usePvLimits"] = true;

        for (const propertyName of propertyNames) {
            const propertyValue = bobWidgetJson[propertyName];
            if (propertyValue === undefined) {
                Log.debug("Property", `"${propertyName}"`, "is not in bob file");
                continue;
            } else {
                if (propertyName === "x") {
                    tdl["style"]["left"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "y") {
                    tdl["style"]["top"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "width") {
                    tdl["style"]["width"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["width"]);
                } else if (propertyName === "height") {
                    tdl["style"]["height"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["height"]);
                } else if (propertyName === "visible") {
                    tdl["text"]["invisibleInOperation"] = !BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "pv_name") {
                    tdl["channelNames"].push(convertBobPvName(BobPropertyConverter.convertBobString(propertyValue)));
                } else if (propertyName === "border_alarm_sensitive") {
                    tdl["text"]["alarmBorder"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "fill_color") {
                    tdl["text"]["fillColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "limits_from_pv") {
                    tdl["text"]["usePvLimits"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "minimum") {
                    tdl["text"]["minPvValue"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "maximum") {
                    tdl["text"]["maxPvValue"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["text"]["maxPvValue"]);
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        // the bulb is as wide as the widget, but not wider than 40 pixels, the tube is half as wide
        const { width, height } = tdl["style"];
        tdl["text"]["bulbDiameter"] = Math.min(width, 40, height);
        tdl["text"]["tubeWidth"] = Math.min(width / 2, 20);

        return tdl;
    };
}
