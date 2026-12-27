import { Log } from "../../../../common/Log";
import * as GlobalMethods from "../../../../common/GlobalMethods";
import { defaultSpinnerTdl, type_Spinner_tdl } from "../../../../common/types/type_widget_tdl";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";


export class SpinnerHelper extends BaseWidgetHelper {
    static generateDefaultTdl = (): type_Spinner_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultSpinnerTdl.type);
        return structuredClone({
            ...defaultSpinnerTdl,
            widgetKey: widgetKey,
        });
    };


    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_Spinner_tdl => {
        Log.debug("\n------------", `Parsing "spinner"`, "------------------\n");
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
            "font",
            "format",
            "precision",
            "show_units",
            "foreground_color",
            "background_color",
            "minimum",
            "maximum",
            "limits_from_pv",
            "increment",
            "buttons_on_left", // not in tdm
            "enabled",
            "horizontal_alignment",
            "vertical_alignment",
        ];

        tdl["style"]["left"] = 0;
        tdl["style"]["top"] = 0;
        tdl["style"]["width"] = 100;
        tdl["style"]["height"] = 20;
        tdl["text"]["showUnit"] = false;
        Object.assign(tdl["text"], { minPvValue: 0, maxPvValue: 100, usePvLimits: true });
        tdl["text"]["highlightBackgroundColor"] = "rgba(255, 255, 0, 1)";
        Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(undefined));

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
                } else if (propertyName === "font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(propertyValue));
                } else if (propertyName === "format") {
                    tdl["text"]["format"] =  BobPropertyConverter.convertBobDigitFormat(propertyValue);
                } else if (propertyName === "precision") {
                    tdl["text"]["scale"] =  BobPropertyConverter.convertBobNum(propertyValue, tdl["text"]["scale"]);
                } else if (propertyName === "show_units") {
                    tdl["text"]["showUnit"] =  BobPropertyConverter.convertBobBoolean(propertyValue, false);
                } else if (propertyName === "foreground_color") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "background_color") {
                    tdl["style"]["backgroundColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "increment") {
                    tdl["text"]["stepSize"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["text"]["stepSize"]);
                } else if (propertyName === "minimum") {
                    tdl["text"]["minPvValue"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "maximum") {
                    tdl["text"]["maxPvValue"] = BobPropertyConverter.convertBobNum(propertyValue, 100);
                } else if (propertyName === "limits_from_pv") {
                    tdl["text"]["usePvLimits"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "horizontal_alignment") {
                    tdl["text"]["horizontalAlign"] = BobPropertyConverter.convertBobAlignment(propertyValue);
                } else if (propertyName === "vertical_alignment") {
                    tdl["text"]["verticalAlign"] = BobPropertyConverter.convertBobAlignment(propertyValue);
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        const { minPvValue = 0, maxPvValue = 100 } = tdl["text"];
        if (minPvValue > maxPvValue) {
            Object.assign(tdl["text"], { minPvValue: 0, maxPvValue: 100 });
        }
        BobPropertyConverter.protectDisabledPv(bobWidgetJson, tdl);

        return tdl;
    };
}
