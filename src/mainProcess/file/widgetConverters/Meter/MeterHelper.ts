import { defaultFontSize, defaultFontFamily, defaultFontStyle, defaultFontWeight } from "../../../../common/GlobalVariables";
import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { type_BaseWidget_tdl, BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";

export class MeterHelper extends BaseWidgetHelper {
    static _defaultTdl: type_BaseWidget_tdl = {
        type: "Meter",
        widgetKey: "", // "key" is a reserved keyword
        key: "",
        style: {
            // basics
            position: "absolute",
            display: "inline-flex",
            // dimensions
            left: 0,
            top: 0,
            width: 100,
            height: 100,
            // overall background color
            backgroundColor: "rgba(255, 255, 255, 1)",
            // angle
            transform: "rotate(0deg)",
            // font in the bottom channel value area
            color: "rgba(0,0,0,1)",
            fontFamily: defaultFontFamily,
            fontSize: defaultFontSize,
            fontStyle: defaultFontStyle,
            fontWeight: defaultFontWeight,
            // border, it is different from the "alarmBorder" below
            borderStyle: "solid",
            borderWidth: 0,
            borderColor: "rgba(0, 0, 0, 1)",
            // shows when the widget is selected
            outlineStyle: "none",
            outlineWidth: 1,
            outlineColor: "black",
        },
        text: {
            // channel display on bottom
            showPvValue: true,
            horizontalAlign: "flex-start",
            verticalAlign: "flex-start",
            wrapWord: false,
            showUnit: true,
            // PV
            usePvLimits: true,
            minPvValue: 0,
            maxPvValue: 100,
            useLogScale: false,
            // dial
            angleRange: 275, // dial arc angle range
            dialColor: "rgba(0,0,0,1)", // dial arc and ticks color
            dialPercentage: 90, // dial height percentage
            dialThickness: 5, // dial arc thickness
            // pointer
            pointerColor: "rgba(255,5,7,1)",
            pointerLengthPercentage: 75, // pointer length percentage
            pointerThickness: 5,
            // label on dial
            labelPositionPercentage: 85, // tick label relative position
            invisibleInOperation: false,
            // decimal, exponential, hexadecimal
            format: "default",
            // number of decimals, the precision of the PV if it is below 0
            scale: -1,
            alarmText: false,
            alarmPointer: false,
            alarmDial: false,
            alarmBackground: false,
            alarmBorder: true,
            alarmLevel: "MINOR",
        },
        channelNames: [],
        groupNames: [],
        rules: [],
    };

    static generateDefaultTdl = (): type_BaseWidget_tdl => {
        const result = super.generateDefaultTdl("Meter") as type_BaseWidget_tdl;
        result.style = structuredClone(this._defaultTdl.style);
        result.text = structuredClone(this._defaultTdl.text);
        result.channelNames = structuredClone(this._defaultTdl.channelNames);
        result.groupNames = structuredClone(this._defaultTdl.groupNames);
        return result;
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_BaseWidget_tdl => {
        Log.debug("\n------------", `Parsing "meter"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "actions", // not in tdm
            "background_color",
            "border_alarm_sensitive",
            "class", // not in tdm
            "font",
            "foreground_color",
            "format",
            "height",
            "knob_color", // not in tdm
            "limits_from_pv",
            "maximum",
            "minimum",
            "name", // not in tdm
            "needle_color",
            "precision",
            "pv_name",
            "rules",
            "scripts", // not in tdm
            "show_limits", // not in tdm
            "show_units",
            "show_value",
            "tooltip", // not in tdm
            "type", // not in tdm
            "visible",
            "width",
            "x",
            "y",
        ];

        tdl["style"]["left"] = 0;
        tdl["style"]["top"] = 0;
        tdl["style"]["width"] = 240;
        tdl["style"]["height"] = 120;
        // a thin arc of 140 degrees, and a pointer that reaches it
        tdl["text"]["angleRange"] = 140;
        tdl["text"]["dialThickness"] = 2;
        tdl["text"]["pointerLengthPercentage"] = 90;
        Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(undefined));

        for (const propertyName of propertyNames) {
            const propertyValue = bobWidgetJson[propertyName];
            if (propertyValue === undefined) {
                Log.debug("Property", `"${propertyName}"`, "is not in bob file");
                continue;
            } else {
                if (propertyName === "background_color") {
                    tdl["style"]["backgroundColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "border_alarm_sensitive") {
                    tdl["text"]["alarmBorder"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(propertyValue));
                } else if (propertyName === "foreground_color") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobColor(propertyValue);
                    tdl["text"]["dialColor"] = tdl["style"]["color"];
                } else if (propertyName === "format") {
                    tdl["text"]["format"] = BobPropertyConverter.convertBobDigitFormat(propertyValue);
                } else if (propertyName === "x") {
                    tdl["style"]["left"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "y") {
                    tdl["style"]["top"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "width") {
                    tdl["style"]["width"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["width"]);
                } else if (propertyName === "height") {
                    tdl["style"]["height"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["height"]);
                } else if (propertyName === "limits_from_pv") {
                    tdl["text"]["usePvLimits"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "maximum") {
                    tdl["text"]["maxPvValue"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["text"]["maxPvValue"]);
                } else if (propertyName === "minimum") {
                    tdl["text"]["minPvValue"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "needle_color") {
                    tdl["text"]["pointerColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "precision") {
                    tdl["text"]["scale"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["text"]["scale"]);
                } else if (propertyName === "pv_name") {
                    tdl["channelNames"].push(convertBobPvName(BobPropertyConverter.convertBobString(propertyValue)));
                } else if (propertyName === "show_units") {
                    tdl["text"]["showUnit"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "show_value") {
                    tdl["text"]["showPvValue"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "visible") {
                    tdl["text"]["invisibleInOperation"] = !BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        // The value stands below the dial. Without it there is only space for the thick end of the pointer.
        const { height, fontSize } = tdl["style"];
        const spaceBelowDial = tdl["text"]["showPvValue"] ? 1.2 * fontSize + tdl["text"]["pointerThickness"] : tdl["text"]["pointerThickness"];
        tdl["text"]["dialPercentage"] = Math.max(Math.round(100 * (1 - spaceBelowDial / height)), 50);

        return tdl;
    };
}
