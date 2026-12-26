import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { type_rules_tdl, BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import { EdlConverter } from "../../EdlConverter";
import { v4 as uuidv4 } from "uuid";
import { defaultChoiceButtonTdl, type_ActionButton_tdl, type_ChoiceButton_tdl } from "../../../../common/types/type_widget_tdl";
import { generateWidgetKey } from "../../../../common/GlobalMethods";
import { ActionButtonHelper } from "../ActionButton/ActionButtonHelper";


export class ChoiceButtonHelper extends BaseWidgetHelper {

    static generateDefaultTdl = (): type_ChoiceButton_tdl => {
        const widgetKey = generateWidgetKey(defaultChoiceButtonTdl.type);
        return structuredClone({
            ...defaultChoiceButtonTdl,
            widgetKey: widgetKey,
        });
    };

    static convertEdlToTdl = (edl: Record<string, string>): type_ChoiceButton_tdl => {
        Log.info("\n------------", `Parsing "Choice Button"`, "------------------\n");
        Log.info(edl)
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
            "selectColor",
            "inconsistentColor", // ! what is it?
            "topShadowColor", // not in tdm
            "botShadowColor", // not in tdm
            "controlPv",
            "indicatorPv", // ! not in tdm, "Reacback PV", if controlPv does not exist, use it
            "font",
            "visPv",
            "visMin",
            "visMax",
            "colorPv",
            "orientation",
            "endObjectProperties", // not in tdm
        ];

        const alarmPropertyNames: string[] = [];

        // default differences
        tdl["text"]["alarmBorder"] = true;
        tdl["text"]["showUnit"] = true;
        tdl["text"]["direction"] = "vertical";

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
                    // it is a control-type widget, only use real channel name, i.e. "val0" or "loc://abc"
                    tdl["channelNames"].push(EdlConverter.convertEdlPv(propertyValue, true, true));
                } else if (propertyName === "indicatorPv") {
                    if (edl["controlPv"] === undefined || edl["controlPv"].trim() === "") {
                        tdl["channelNames"].push(EdlConverter.convertEdlPv(propertyValue, true, true));
                    }
                } else if (propertyName === "fgColor") {
                    tdl["style"]["color"] = EdlConverter.convertEdlColor(
                        propertyValue
                        // EdlConverter.convertEdlPv(edl["controlPv"]),
                        // "Text Color",
                        // tdl
                    );
                } else if (propertyName === "bgColor") {
                    tdl["text"]["unselectedBackgroundColor"] = EdlConverter.convertEdlColor(
                        propertyValue,
                        EdlConverter.convertEdlPv(edl["colorPv"]),
                        "Unselected BG Color",
                        tdl
                    );
                } else if (propertyName === "selectColor") {
                    // does not honor ruled-color
                    tdl["text"]["selectedBackgroundColor"] = EdlConverter.convertEdlColor(propertyValue);
                } else if (propertyName === "fgAlarm") {
                    alarmPropertyNames.push(propertyName);
                } else if (propertyName === "orientation") {
                    tdl["text"]["direction"] = propertyValue.includes("horizontal") ? "horizontal" : "vertical";
                } else if (propertyName === "visPv") {
                    const newRules = EdlConverter.convertEdlVisPv(EdlConverter.convertEdlPv(propertyValue), edl["visMin"], edl["visMax"], edl["visInvert"]) as type_rules_tdl;
                    tdl["rules"].push(...newRules);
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
            }
            // else if (alarmPropertyName === "lineAlarm") {
            // the border is not shown at all in operating mode
            // const newRules_border = EdlConverter.convertEdlColorAlarm(edl["indicatorPv"], 1, "Border Color") as type_rules_tdl;
            // tdl["rules"].push(...newRules_border);
            // }
            else {
                Log.info("Skip alarm-sensitive property", alarmPropertyName);
            }
        }
        if (edl["controlPv"] !== undefined) {
            tdl["rules"].push({
                boolExpression: EdlConverter.generatePvUndefinedExpression(edl["controlPv"]),
                propertyName: "Invisible in Operation",
                propertyValue: "true",
                id: uuidv4(),
            });
        }
        if (edl["colorPv"] !== undefined) {
            tdl["rules"].push({
                boolExpression: EdlConverter.generatePvUndefinedExpression(edl["colorPv"]),
                propertyName: "Invisible in Operation",
                propertyValue: "true",
                id: uuidv4(),
            });
        }

        return tdl;
    };


    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_ChoiceButton_tdl | type_ActionButton_tdl => {
        Log.debug("\n------------", `Parsing "choice"`, "------------------\n");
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
            "background_color",
            "selected_color",
            "items",
            "items_from_pv",
            "horizontal",
            "enabled",
            "show_confirm_dialog",
            "confirm_message", // not in tdm
            "password",
        ];

        // an item from the file is looked up among the states of the PV when it is written, see findListedStates()
        tdl["text"]["useChannelItems"] = true;

        tdl["style"]["left"] = 0;
        tdl["style"]["top"] = 0;
        tdl["style"]["width"] = 100;
        tdl["style"]["height"] = 43;
        tdl["itemNames"] = ["Item 1", "Item 2"];
        tdl["text"]["appearance"] = "contemporary";
        tdl["text"]["unselectedBackgroundColor"] = "rgba(210, 210, 210, 1)";
        tdl["text"]["selectedBackgroundColor"] = "rgba(200, 200, 200, 1)";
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
                } else if (propertyName === "background_color") {
                    // no background color in TDL
                    tdl["text"]["unselectedBackgroundColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "selected_color") {
                    tdl["text"]["selectedBackgroundColor"] = BobPropertyConverter.convertBobColor(propertyValue);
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

        // like Phoebus, write the index of the item to a numeric PV
        tdl["itemValues"] = tdl["itemNames"].map((_, index) => index);
        // the widget shows only the items that have a color
        tdl["itemColors"] = tdl["itemNames"].map((_, index) => tdl["itemColors"][index] ?? tdl["itemColors"][0]);

        const { unselectedBackgroundColor, selectedBackgroundColor } = tdl["text"];
        const textColor = BobPropertyConverter.calcBobButtonTextColor(unselectedBackgroundColor);
        if (textColor === BobPropertyConverter.calcBobButtonTextColor(selectedBackgroundColor)) {
            // otherwise the one in the file is used, because TDM has the same text color for all buttons
            tdl["style"]["color"] = textColor;
        }
        tdl["text"]["selectedBackgroundColor"] = BobPropertyConverter.calcBobSelectedColor(selectedBackgroundColor);

        if (BobPropertyConverter.isLocalTextPv(tdl["channelNames"][0])) {
            return ActionButtonHelper.generateTextMenuTdl(tdl, tdl["text"]["unselectedBackgroundColor"], BobPropertyConverter.isBobDisabled(bobWidgetJson));
        }
        BobPropertyConverter.protectDisabledPv(bobWidgetJson, tdl);

        return tdl;
    };
}
