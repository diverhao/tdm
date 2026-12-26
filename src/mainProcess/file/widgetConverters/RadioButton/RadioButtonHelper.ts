import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { estimateTextWidth } from "../../estimateTextWidth";
import { type_rules_tdl, BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import { EdlConverter } from "../../EdlConverter";
import { v4 as uuidv4 } from "uuid";
import { defaultActionButtonTdl, defaultRadioButtonTdl, type_ActionButton_tdl, type_RadioButton_tdl } from "../../../../common/types/type_widget_tdl";
import { generateWidgetKey } from "../../../../common/GlobalMethods";
import { ActionButtonHelper } from "../ActionButton/ActionButtonHelper";


export class RadioButtonHelper extends BaseWidgetHelper {

    static generateDefaultTdl = (): type_RadioButton_tdl => {
        const widgetKey = generateWidgetKey(defaultRadioButtonTdl.type);
        return structuredClone({
            ...defaultRadioButtonTdl,
            widgetKey: widgetKey,
        });
    };

    static convertEdlToTdl = (edl: Record<string, string>): type_RadioButton_tdl => {
        Log.info("\n------------", `Parsing "Radio Box"`, "------------------\n");
        const tdl = this.generateDefaultTdl();

        const propertyNames: string[] = [
            "beginObjectProperties", // not in tdm
            "major", // not in tdm
            "minor", // not in tdm
            "release", // not in tdm
            "x",
            "y",
            "w",
            "h",
            "fgColor",
            "fgAlarm",
            "bgColor",
            "buttonColor", // not in tdm
            "selectColor", // not in tdm
            "topShadowColor", // not in tdm
            "botShadowColor", // not in tdm
            "controlPv",
            "font",
            "endObjectProperties", // not in tdm
        ];

        const alarmPropertyNames: string[] = [];

        // default differences
        tdl["text"]["alarmBorder"] = false;
        tdl["text"]["useChannelItems"] = true;
        tdl["text"]["bit"] = -1; // use whole value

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
                } else if (propertyName === "fgColor") {
                    tdl["style"]["color"] = EdlConverter.convertEdlColor(
                        propertyValue
                        // EdlConverter.convertEdlPv(edl["controlPv"]),
                        // "Text Color",
                        // tdl
                    );
                } else if (propertyName === "fgAlarm") {
                    alarmPropertyNames.push(propertyName);
                } else if (propertyName === "bgColor") {
                    tdl["style"]["backgroundColor"] = EdlConverter.convertEdlColor(propertyValue);
                } else if (propertyName === "controlPv") {
                    // it is a control-type widget, only use real channel name, i.e. "val0" or "loc://abc"
                    tdl["channelNames"].push(EdlConverter.convertEdlPv(propertyValue, true, true));
                } else if (propertyName === "font") {
                    const { fontFamily, fontWeight, fontSize, fontStyle } = EdlConverter.convertEdlFont(propertyValue);
                    tdl["style"]["fontFamily"] = fontFamily;
                    tdl["style"]["fontStyle"] = fontStyle;
                    tdl["style"]["fontSize"] = fontSize;
                    tdl["style"]["fontWeight"] = fontWeight;
                } else {
                    Log.info("Skip property", `"${propertyName}"`);
                }
            }
        }

        // all alarm-sensitive rules override others
        for (let alarmPropertyName of alarmPropertyNames) {
            if (alarmPropertyName === "fgAlarm") {
                const newRules_Labels = EdlConverter.convertEdlColorAlarm(
                    EdlConverter.convertEdlPv(edl["controlPv"]),
                    1,
                    "Text Color"
                ) as type_rules_tdl;
                tdl["rules"].push(...newRules_Labels);
            } else {
                Log.info("Skip alarm-sensitive property", alarmPropertyName);
            }
        }
        if (edl["controlPv"] !== undefined) {
            tdl["rules"].push({
                boolExpression: EdlConverter.generatePvUndefinedExpression(edl["controlPv"]),
                propertyName: "Invisible in Operation ",
                propertyValue: "true",
                id: uuidv4(),
            });
        }

        return tdl;
    };


    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_RadioButton_tdl | type_ActionButton_tdl => {
        Log.debug("\n------------", `Parsing "radio"`, "------------------\n");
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
            "foreground_color",
            "items",
            "items_from_pv",
            "horizontal",
            "enabled",
            "show_confirm_dialog",
            "confirm_message", // not in tdm
            "password",
        ];

        tdl["style"]["left"] = 0;
        tdl["style"]["top"] = 0;
        tdl["style"]["width"] = 100;
        tdl["style"]["height"] = 60;
        tdl["text"]["useChannelItems"] = true;
        tdl["itemNames"] = ["Item 1", "Item 2"];
        tdl["text"]["direction"] = "horizontal";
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
                } else if (propertyName === "foreground_color") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "items") {
                    tdl["itemNames"] = BobPropertyConverter.convertBobStrings(propertyValue, "item");
                } else if (propertyName === "items_from_pv") {
                    tdl["text"]["useChannelItems"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "horizontal") {
                    const isHorizontal = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                    tdl["text"]["direction"] = isHorizontal === true ? "horizontal" : "vertical";
                } else if (propertyName === "show_confirm_dialog") {
                    tdl["text"]["confirmOnWrite"] = BobPropertyConverter.convertBobConfirmDialog(propertyValue);
                } else if (propertyName === "password") {
                    Object.assign(tdl["text"], BobPropertyConverter.convertBobPassword(propertyValue));
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        // like Phoebus, write the index of the item
        tdl["itemValues"] = tdl["itemNames"].map((_, index) => index);
        // the widget shows only the items that have a color
        tdl["itemColors"] = tdl["itemNames"].map((_, index) => tdl["itemColors"][index] ?? tdl["itemColors"][0]);
        // the circles in Phoebus grow with the font
        tdl["text"]["boxWidth"] = Math.round(tdl["style"]["fontSize"] * 4 / 3);
        if (tdl["text"]["direction"] === "horizontal" && !this.fitsSideBySide(tdl)) {
            tdl["text"]["direction"] = "vertical";
        }

        if (BobPropertyConverter.isLocalTextPv(tdl["channelNames"][0])) {
            return ActionButtonHelper.generateTextMenuTdl(tdl, defaultActionButtonTdl.style.backgroundColor, BobPropertyConverter.isBobDisabled(bobWidgetJson));
        }
        BobPropertyConverter.protectDisabledPv(bobWidgetJson, tdl["channelNames"]);

        return tdl;
    };

    /**
     * Phoebus puts the items below each other if not even two of them fit in one row. All items are as wide as the
     * longest one. The names that come from the PV are not known here, those in the file are about as long.
     */
    private static fitsSideBySide = (tdl: type_RadioButton_tdl) => {
        const { fontSize, width } = tdl["style"];
        const itemWidth = tdl["text"]["boxWidth"] + 6 + Math.max(...tdl["itemNames"].map((name) => estimateTextWidth(name, fontSize)));
        const gap = 5;
        return tdl["itemNames"].length < 2 || 2 * itemWidth + gap <= width;
    };
}
