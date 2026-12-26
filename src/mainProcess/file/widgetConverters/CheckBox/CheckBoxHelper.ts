import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import * as GlobalMethods from "../../../../common/GlobalMethods";
import { defaultCheckBoxTdl, type_CheckBox_tdl } from "../../../../common/types/type_widget_tdl";

export class CheckBoxHelper extends BaseWidgetHelper {

    static generateDefaultTdl = (): type_CheckBox_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultCheckBoxTdl.type);
        return structuredClone({
            ...defaultCheckBoxTdl,
            widgetKey: widgetKey,
        });
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_CheckBox_tdl => {
        Log.debug("\n------------", `Parsing "checkbox"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "type", // not in tdm
            "name", // not in tdm
            "x",
            "y",
            "width",
            "height",
            "actions", // not in tdm
            "rules",
            "scripts", // not in tdm
            "visible",
            "tooltip", // not in tdm
            "class", // not in tdm
            "macros", // not in tdm
            "pv_name",
            "border_alarm_sensitive",
            "bit",
            "label",
            "font",
            "foreground_color",
            "auto_size", // not in tdm
            "enabled",
            "show_confirm_dialog",
            "confirm_message", // not in tdm
            "password",
        ];

        tdl["style"]["top"] = 0;
        tdl["style"]["left"] = 0;
        tdl["style"]["width"] = 100;
        tdl["style"]["height"] = 20;
        tdl["text"]["verticalAlign"] = "center";
        tdl["text"]["useChannelItems"] = false;
        let label = "Label";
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
                } else if (propertyName === "bit") {
                    tdl["text"]["bit"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "label") {
                    label = BobPropertyConverter.convertBobString(propertyValue);
                } else if (propertyName === "font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(propertyValue));
                } else if (propertyName === "foreground_color") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "show_confirm_dialog") {
                    tdl["text"]["confirmOnWrite"] = BobPropertyConverter.convertBobConfirmDialog(propertyValue);
                } else if (propertyName === "password") {
                    Object.assign(tdl["text"], BobPropertyConverter.convertBobPassword(propertyValue));
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        // Phoebus shows the label for every value of the PV, and also without a value
        tdl["text"]["text"] = label;
        tdl["itemNames"] = [label, label];
        tdl["text"]["fallbackText"] = label;
        BobPropertyConverter.protectDisabledPv(bobWidgetJson, tdl["channelNames"]);
        // the box in Phoebus grows with the font, TDM adds a border of 1 pixel
        tdl["text"]["size"] = Math.round(tdl["style"]["fontSize"] * 4 / 3) - 2;

        return tdl;
    };
}
