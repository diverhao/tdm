import { generateWidgetKey } from "../../../../common/GlobalMethods";
import { Log } from "../../../../common/Log";
import { defaultTextSymbolTdl, type_TextSymbol_tdl } from "../../../../common/types/type_widget_tdl";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";


export class TextSymbolHelper extends BaseWidgetHelper {

    static generateDefaultTdl = (): type_TextSymbol_tdl => {
        const widgetKey = generateWidgetKey(defaultTextSymbolTdl.type);
        return structuredClone({
            ...defaultTextSymbolTdl,
            widgetKey: widgetKey,
        });
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>): type_TextSymbol_tdl => {
        Log.debug("\n------------", `Parsing text-symbol`, "------------------\n");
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
            "symbols",
            "font",
            "foreground_color",
            "background_color",
            "transparent",
            "horizontal_alignment",
            "vertical_alignment",
            "rotation_step",
            "wrap_words",
            "array_index", // not in tdm
            "enabled", // not in tdm
        ];

        let isTransparent = true;

        tdl["style"]["width"] = 32;
        tdl["style"]["height"] = 32;
        tdl["style"]["top"] = 0;
        tdl["style"]["left"] = 0;
        tdl["style"]["backgroundColor"] = "rgba(255, 255, 255, 1)";
        tdl["text"]["horizontalAlign"] = "center";
        tdl["text"]["verticalAlign"] = "center";
        tdl["text"]["wrapWord"] = true;
        tdl["itemNames"] = [];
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
                } else if (propertyName === "symbols") {
                    tdl["itemNames"] = BobPropertyConverter.convertBobStrings(propertyValue, "symbol");
                } else if (propertyName === "font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(propertyValue));
                } else if (propertyName === "foreground_color") {
                    tdl["style"]["color"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "background_color") {
                    tdl["style"]["backgroundColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "horizontal_alignment") {
                    tdl["text"]["horizontalAlign"] = BobPropertyConverter.convertBobAlignment(propertyValue);
                } else if (propertyName === "vertical_alignment") {
                    tdl["text"]["verticalAlign"] = BobPropertyConverter.convertBobAlignment(propertyValue);
                } else if (propertyName === "rotation_step") {
                    tdl["style"]["transform"] = BobPropertyConverter.convertBobAngle(propertyValue);
                } else if (propertyName === "wrap_words") {
                    tdl["text"]["wrapWord"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "transparent") {
                    isTransparent = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }


        }

        if (tdl["itemNames"].length === 0) {
            // Phoebus shows a smiley for every value
            tdl["itemNames"] = ["\u263A"];
            tdl["text"]["fallbackText"] = "\u263A";
        }
        tdl["itemValues"] = tdl["itemNames"].map((_, index) => index);
        // Phoebus has no background color for a single symbol
        tdl["itemColors"] = tdl["itemNames"].map(() => "rgba(0, 0, 0, 0)");

        if (isTransparent) {
            tdl["style"]["backgroundColor"] = BobPropertyConverter.makeTransparent(tdl["style"]["backgroundColor"]);
        }

        BobPropertyConverter.swapSizeForRotation(tdl["style"]);
        BobPropertyConverter.unwrapSingleLine(tdl);

        return tdl;
    };
}
