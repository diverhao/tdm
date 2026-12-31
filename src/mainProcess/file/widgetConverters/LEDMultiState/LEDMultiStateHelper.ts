import { generateWidgetKey } from "../../../../common/GlobalMethods";
import { stripIaDeclaration } from "../../../../common/Epics";
import { Log } from "../../../../common/Log";
import { defaultLEDMultiStateTdl, type_LEDMultiState_tdl } from "../../../../common/types/type_widget_tdl";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { BobExpressionParser } from "../../BobExpressionParser";
import { BobRuleConverter } from "../../BobRuleConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import { v4 as uuidv4 } from "uuid";

export class LEDMultiStateHelper extends BaseWidgetHelper {

    static generateDefaultTdl = (): type_LEDMultiState_tdl => {
        const widgetKey = generateWidgetKey(defaultLEDMultiStateTdl.type);
        return structuredClone({
            ...defaultLEDMultiStateTdl,
            widgetKey: widgetKey,
        });
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_LEDMultiState_tdl => {
        Log.debug("\n------------", `Parsing "led multi-state"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "actions", // not in tdm
            "border_alarm_sensitive",
            "class", // not in tdm
            "color", // in "states"
            "fallback_color",
            "fallback_label",
            "font",
            "foreground_color",
            "height",
            "label", // in "states"
            "line_color",
            "name", // not in tdm
            "pv_name",
            "rules",
            "scripts", // not in tdm
            "square",
            "states",
            "tooltip", // not in tdm
            "type", // not in tdm
            "value", // in "states"
            "visible",
            "width",
            "x",
            "y",
        ];

        tdl["style"]["top"] = 0;
        tdl["style"]["left"] = 0;
        tdl["style"]["width"] = 20;
        tdl["style"]["height"] = 20;
        tdl["itemNames"][0] = "State 1";
        tdl["itemNames"][1] = "State 2";
        tdl["text"]["useChannelItems"] = false;
        tdl["text"]["fallbackText"] = "Err";
        Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(undefined));

        for (const propertyName of propertyNames) {
            const propertyValue = bobWidgetJson[propertyName];
            if (propertyValue === undefined) {
                Log.debug("Property", `"${propertyName}"`, "is not in bob file");
                continue;
            } else {
                if (propertyName === "border_alarm_sensitive") {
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
                } else if (propertyName === "fallback_color") {
                    tdl["text"]["fallbackColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "fallback_label") {
                    tdl["text"]["fallbackText"] = BobPropertyConverter.convertBobString(propertyValue);
                } else if (propertyName === "line_color") {
                    tdl["text"]["lineColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "pv_name") {
                    tdl["channelNames"].push(convertBobPvName(BobPropertyConverter.convertBobString(propertyValue)));
                } else if (propertyName === "square") {
                    const isSquare = BobPropertyConverter.convertBobBoolean(propertyValue, false);
                    tdl["text"]["shape"] = isSquare === true ? "square" : "round";
                } else if (propertyName === "states") {
                    const statesData = BobPropertyConverter.convertBobStates(propertyValue);
                    tdl["itemColors"] = statesData["itemColors"];
                    tdl["itemNames"] = statesData["itemNames"];
                    tdl["itemValues"] = statesData["itemValues"];
                } else if (propertyName === "visible") {
                    tdl["text"]["invisibleInOperation"] = !BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        if (!BobRuleConverter.keepsTextColor(bobWidgetJson)) {
            this.addTextColorRules(tdl);
        }

        return tdl;
    };

    /**
     * As in Phoebus, the text is black or white in the states in which its color is not visible on the LED.
     */
    private static addTextColorRules = (tdl: type_LEDMultiState_tdl) => {
        const channelName = stripIaDeclaration(tdl["channelNames"][0] ?? "");
        const textColor = tdl["style"]["color"];
        const fallbackTextColor = BobPropertyConverter.visibleTextColor(textColor, tdl["text"]["fallbackColor"]);
        tdl["style"]["color"] = fallbackTextColor;
        if (channelName === "") {
            return;
        }
        // the decimals do not count
        const value = BobExpressionParser.parse("pvInt0", [channelName]).text;
        tdl["itemValues"].forEach((itemValue, index) => {
            const stateTextColor = BobPropertyConverter.visibleTextColor(textColor, tdl["itemColors"][index]);
            if (tdl["itemNames"][index] !== "" && stateTextColor !== fallbackTextColor) {
                tdl["rules"].push({ boolExpression: `${value} == ${itemValue}`, propertyName: "Text Color", propertyValue: stateTextColor, id: uuidv4() });
            }
        });
    };
}
