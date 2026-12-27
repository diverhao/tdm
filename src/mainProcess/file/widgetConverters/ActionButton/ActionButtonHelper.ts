import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { convertBobPvName } from "../../convertBobPvName";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import { EdlConverter } from "../../EdlConverter";
import { v4 as uuidv4 } from "uuid";
import path from "path";
import {
    defaultActionButtonTdl,
    type_ActionButton_tdl,
    type_ChoiceButton_tdl,
    type_ComboBox_tdl,
    type_RadioButton_tdl,
    type_action_opendisplay_tdl_schema,
    type_action_opendisplay_tdl,
    type_actions_tdl,
} from "../../../../common/types/type_widget_tdl";
import { generateWidgetKey } from "../../../../common/GlobalMethods";
import { isOfType } from "../../../../common/types/type_checker";
import { stripIaDeclaration } from "../../../../common/Epics";


export class ActionButtonHelper extends BaseWidgetHelper {
    static generateDefaultTdl = (): type_ActionButton_tdl => {
        const widgetKey = generateWidgetKey(defaultActionButtonTdl.type);
        return structuredClone({
            ...defaultActionButtonTdl,
            widgetKey: widgetKey,
        });
    };

    static convertEdlToTdl_ShellCommand = (edl: Record<string, any>, convertEdlSuffix: boolean = false): type_ActionButton_tdl => {
        Log.info("\n------------", `Parsing "Shell Command"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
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
            "fgColor",
            "bgColor",
            "topShadowColor", // not in tdm
            "botShadowColor", // not in tdm
            "font",
            "invisible",
            "closeDisplay", // not in tdm
            "buttonLabel",
            "autoExecPeriod", // not in tdm
            "initialDelay", // not in tdm
            "lock", // not in tdm
            "oneShot", // not in tdm
            "swapButtons",
            "multipleInstances", // not in tdm
            "requiredHostName", // not in tdm
            "numCmds", // not in tdm
            "commandLabel",
            "command",
            "includeHelpIcon", // not in tdm
            "execCursor", // not in tdm
            "endObjectProperties", // not in tdm
        ];

        // default differences
        tdl["text"]["wrapWord"] = false;
        tdl["text"]["alarmBorder"] = false;
        tdl["text"]["horizontalAlign"] = "center";
        // tdl["text"]["swapButtons"] = false;
        tdl["text"]["appearance"] = "traditional";
        tdl["text"]["text"] = "";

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
                    tdl["style"]["color"] = EdlConverter.convertEdlColor(propertyValue);
                } else if (propertyName === "bgColor") {
                    tdl["style"]["backgroundColor"] = EdlConverter.convertEdlColor(propertyValue);
                } else if (propertyName === "font") {
                    const { fontFamily, fontWeight, fontSize, fontStyle } = EdlConverter.convertEdlFont(propertyValue);
                    tdl["style"]["fontFamily"] = fontFamily;
                    tdl["style"]["fontStyle"] = fontStyle;
                    tdl["style"]["fontSize"] = fontSize;
                    tdl["style"]["fontWeight"] = fontWeight;
                } else if (propertyName === "buttonLabel") {
                    tdl["text"]["text"] = propertyValue.replaceAll(`"`, "");
                } else if (propertyName === "invisible") {
                    tdl["text"]["invisibleInOperation"] = EdlConverter.convertEdlBoolean(propertyValue);
                } else if (propertyName === "commandLabel") {
                    tdl["actions"] = EdlConverter.convertEdlShellCommands(propertyValue, edl["command"], convertEdlSuffix) as type_actions_tdl;
                } else if (propertyName === "swapButtons") {
                    // tdl["text"]["swapButtons"] = true;
                } else {
                    Log.info("Skip property", `"${propertyName}"`);
                }
            }
        }

        return tdl;
    };

    static convertEdlToTdl_RelatedDisplay = (edl: Record<string, any>, convertEdlSuffix: boolean = false): type_ActionButton_tdl => {
        Log.info("\n------------", `Parsing "Related Display"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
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
            "fgColor",
            "bgColor",
            "topShadowColor", // not in tdm
            "botShadowColor", // not in tdm
            "font",
            "noEdit", // not in tdm
            "useFocus", // not in tdm
            "invisible",
            "buttonLabel",
            "button3Popup",
            "numPvs", // not in tdm
            "pv", // ! not in tdm, a list of PVs, when we click the button, the pv value is changed to the below value
            "value", // ! not in tdm, see above "pv"
            "numDsps", // not in tdm
            "displayFileName",
            "menuLabel",
            "closeAction", // not in tdm
            "setPosition", // not in tdm
            "allowDups", // not in tdm
            "symbols",
            "replaceSymbols", // ! not in tdm, ("0"|"1")[], each display has one element, what does it do?
            "propagateMacros", // ! not in tdm,  ("0"|"1")[], each display has one element, what does it do?
            "closeDisplay", // not in tdm
            "colorPv",
            "icon", // not in tdm
            "swapButtons", // not in tdm
            "helpCommand", // not in tdm
            "endObjectProperties", // not in tdm
        ];

        // default differences
        tdl["text"]["wrapWord"] = false;
        tdl["text"]["alarmBorder"] = false;
        tdl["text"]["horizontalAlign"] = "center";
        // tdl["text"]["swapButtons"] = false;
        // tdl["text"]["button3Popup"] = false;
        tdl["text"]["text"] = "";
        tdl["text"]["appearance"] = "traditional";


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
                    tdl["style"]["color"] = EdlConverter.convertEdlColor(propertyValue);
                } else if (propertyName === "bgColor") {
                    tdl["style"]["backgroundColor"] = EdlConverter.convertEdlColor(propertyValue, EdlConverter.convertEdlPv(edl["colorPv"]), "Background Color", tdl);
                } else if (propertyName === "font") {
                    const { fontFamily, fontWeight, fontSize, fontStyle } = EdlConverter.convertEdlFont(propertyValue);
                    tdl["style"]["fontFamily"] = fontFamily;
                    tdl["style"]["fontStyle"] = fontStyle;
                    tdl["style"]["fontSize"] = fontSize;
                    tdl["style"]["fontWeight"] = fontWeight;
                } else if (propertyName === "buttonLabel") {
                    tdl["text"]["text"] = propertyValue.replaceAll(`"`, "").replaceAll(/\x01/g, " ");
                } else if (propertyName === "displayFileName") {
                    tdl["actions"] = EdlConverter.convertEdlRelatedDisplays(edl["menuLabel"], edl["displayFileName"], edl["symbols"], edl["propagateMacros"]) as any;
                } else if (propertyName === "invisible") {
                    tdl["text"]["invisibleInOperation"] = EdlConverter.convertEdlBoolean(propertyValue);
                } else if (propertyName === "swapButtons") {
                    // tdl["text"]["swapButtons"] = true;
                } else if (propertyName === "button3Popup") {
                    // tdl["text"]["button3Popup"] = true;
                } else {
                    Log.info("Skip property", `"${propertyName}"`);
                }
            }
        }

        // if colorPv exists in edl setting, but its value is not available in operation, the widget becomes invisible
        // These behaviors override the alarm-sensitive
        if (edl["colorPv"] !== undefined) {
            tdl["rules"].push({
                boolExpression: EdlConverter.generatePvUndefinedExpression(edl["colorPv"]),
                propertyName: "Invisible in Operation",
                propertyValue: "true",
                id: uuidv4(),
            });
        }

        // change .edl to ".tdl" so that TDM can read it
        for (const action of tdl["actions"]) {
            if (isOfType(action, type_action_opendisplay_tdl_schema)) {
                const openDisplayAction = action as type_action_opendisplay_tdl;
                const fileName = openDisplayAction["fileName"];
                if (path.extname(fileName) === ".edl" && convertEdlSuffix === true) {
                    openDisplayAction["fileName"] = openDisplayAction["fileName"].trim().replace(".edl", ".tdl");
                }
            }
        }

        return tdl;
    };

    static convertEdlToTdl_ExitButton = (edl: Record<string, any>): type_ActionButton_tdl => {
        Log.info("\n------------", `Parsing "Exit Button"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [

            "beginObjectProperties", // not in tdm
            "major",  // not in tdm
            "minor",  // not in tdm
            "release",  // not in tdm
            "x",
            "y",
            "w",
            "h",
            "fgColor",
            "bgColor",
            "topShadowColor",  // not in tdm
            "botShadowColor",  // not in tdm
            "label",
            "font",
            "3d", // not in tdm
            "invisible",
            "iconify", // not in tdm
            "exitProgram",
            "controlParent", // not in tdm
            "endObjectProperties", // not in tdm
        ];

        // default differences
        tdl["text"]["wrapWord"] = false;
        tdl["text"]["alarmBorder"] = false;
        tdl["text"]["horizontalAlign"] = "center";
        // tdl["text"]["swapButtons"] = false;
        tdl["text"]["appearance"] = "traditional";
        tdl["text"]["text"] = "EXIT";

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
                    tdl["style"]["color"] = EdlConverter.convertEdlColor(propertyValue);
                } else if (propertyName === "bgColor") {
                    tdl["style"]["backgroundColor"] = EdlConverter.convertEdlColor(propertyValue);
                } else if (propertyName === "font") {
                    const { fontFamily, fontWeight, fontSize, fontStyle } = EdlConverter.convertEdlFont(propertyValue);
                    tdl["style"]["fontFamily"] = fontFamily;
                    tdl["style"]["fontStyle"] = fontStyle;
                    tdl["style"]["fontSize"] = fontSize;
                    tdl["style"]["fontWeight"] = fontWeight;
                } else if (propertyName === "label") {
                    tdl["text"]["text"] = propertyValue.replaceAll(`"`, "");
                } else if (propertyName === "invisible") {
                    tdl["text"]["invisibleInOperation"] = EdlConverter.convertEdlBoolean(propertyValue);
                } else {
                    Log.info("Skip property", `"${propertyName}"`);
                }
            }
        }
        tdl["actions"] = EdlConverter.convertEdlExitButton(edl["exitProgram"]) as type_actions_tdl;
        if (tdl["actions"].length > 0) {
            tdl["actions"][0]["label"] = tdl["text"]["text"];
        }
        return tdl;
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>, convertBobSuffix: boolean): type_ActionButton_tdl => {
        Log.debug("\n------------", `Parsing "action_button"`, "------------------\n");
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
            "actions",
            "rules",
            "scripts", // not in tdm
            "visible",
            "tooltip", // not in tdm
            "pv_name",
            "border_alarm_sensitive",
            "text",
            "font",
            "foreground_color",
            "background_color",
            "transparent",
            "horizontal_alignment",
            "vertical_alignment",
            "rotation_step",
            "enabled",
            "show_confirm_dialog",
            "confirm_message", // not in tdm
            "password",
        ];

        let confirmDialog = false;
        let password = "";
        let isTransparent = false;
        tdl["style"]["left"] = 0;
        tdl["style"]["top"] = 0;
        tdl["style"]["width"] = 100;
        tdl["style"]["height"] = 30;
        tdl["text"]["appearance"] = "contemporary";
        tdl["text"]["text"] = "$(actions)";
        tdl["text"]["alarmBorder"] = true;
        // the button has no border in Phoebus, a transparent button is only its text
        tdl["style"]["borderWidth"] = 0;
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
                } else if (propertyName === "actions") {
                    tdl["actions"] = BobPropertyConverter.convertBobActions(propertyValue, convertBobSuffix);
                } else if (propertyName === "visible") {
                    tdl["text"]["invisibleInOperation"] = !BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "pv_name") {
                    tdl["channelNames"].push(convertBobPvName(BobPropertyConverter.convertBobString(propertyValue)));
                } else if (propertyName === "border_alarm_sensitive") {
                    tdl["text"]["alarmBorder"] = BobPropertyConverter.convertBobBoolean(propertyValue, true);
                } else if (propertyName === "text") {
                    tdl["text"]["text"] = BobPropertyConverter.convertBobString(propertyValue);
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
                } else if (propertyName === "show_confirm_dialog") {
                    confirmDialog = BobPropertyConverter.convertBobConfirmDialog(propertyValue);
                } else if (propertyName === "password") {
                    password = BobPropertyConverter.convertBobString(propertyValue);
                } else if (propertyName === "transparent") {
                    isTransparent = BobPropertyConverter.convertBobBoolean(propertyValue, false);
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        // in old files, an action can have the question for a confirmation
        const bobActions: Record<string, any>[] = bobWidgetJson["actions"]?.[0]?.["action"] ?? [];
        confirmDialog ||= bobActions.some((action) => BobPropertyConverter.convertBobString(action["confirm_message"]).trim() !== "");
        const actions = tdl["actions"];
        for (const action of actions) {
            if (action["type"] === "WritePV" || action["type"] === "ExecuteCommand") {
                (action as any)["confirmOnWrite"] = confirmDialog;
                (action as any)["confirmOnWriteUsePassword"] = password === "" ? false : true;
                (action as any)["confirmOnWritePassword"] = password;
            }
        }
        if (tdl["text"]["text"] === "$(pv_value)") {
            // the button shows the value of its PV
            tdl["text"]["text"] = "";
            if (tdl["channelNames"].length > 0) {
                tdl["rules"].push(BobPropertyConverter.showPvValueAsText(tdl["channelNames"][0]));
            }
        } else if (tdl["text"]["text"] === "$(actions)") {
            if (actions.length === 0) {
                tdl["text"]["text"] = "EMPTY";
            } else if (actions.length === 1) {
                tdl["text"]["text"] = actions[0]["label"];
            } else {
                tdl["text"]["text"] = `Choose 1 of ${actions.length}`;
            }
        }

        if (isTransparent) {
            tdl["style"]["backgroundColor"] = BobPropertyConverter.makeTransparent(tdl["style"]["backgroundColor"]);
            if (tdl["text"]["text"] === "" && tdl["rules"].length === 0) {
                // the button lies over another widget, so the arrow of a menu must not be in the middle
                tdl["text"]["horizontalAlign"] = "flex-end";
            }
        }

        if (BobPropertyConverter.isNeverEnabled(bobWidgetJson)) {
            tdl["actions"] = [];
        }
        const { execute_as_one, hook_all } = bobWidgetJson["actions"]?.[0]?.["$"] ?? {};
        if (tdl["actions"].length > 1 && [execute_as_one, hook_all].includes("true")) {
            Log.warn("Phoebus action button", `"${tdl["text"]["text"]}"`, "runs all its actions with one click, TDM shows a menu of them");
        }

        BobPropertyConverter.swapSizeForRotation(tdl["style"]);
        // the arrow of a menu and the gap beside it
        BobPropertyConverter.wrapButtonTexts(tdl, [tdl["text"]["text"]], tdl["actions"].length > 1 ? tdl["style"]["fontSize"] * 0.7 + 5 : 0);

        return tdl;
    };

    /**
     * A menu that writes one of these texts to the PV and shows the present one.
     *
     * The choice widgets of TDM write only numbers, so this takes the place of a Phoebus combo box, choice button or
     * radio button whose PV holds a text.
     *
     * @param tdl the widget as it was converted for a PV that is not a text
     * @param isDisabled the user cannot choose anything
     */
    static generateTextMenuTdl = (
        tdl: type_ComboBox_tdl | type_ChoiceButton_tdl | type_RadioButton_tdl,
        backgroundColor: string,
        isDisabled: boolean,
    ): type_ActionButton_tdl => {
        const result = this.generateDefaultTdl();
        Object.assign(result["style"], tdl["style"], { backgroundColor });
        const { alarmBorder, invisibleInOperation, confirmOnWrite, confirmOnWriteUsePassword, confirmOnWritePassword } = tdl["text"];
        Object.assign(result["text"], { text: "", horizontalAlign: "flex-start", alarmBorder, invisibleInOperation });
        result["channelNames"] = tdl["channelNames"];
        result["rules"].push(BobPropertyConverter.showPvValueAsText(tdl["channelNames"][0]));
        result["actions"] = isDisabled ? [] : tdl["itemNames"].map((text) => ({
            type: "WritePV",
            label: text,
            channelName: stripIaDeclaration(tdl["channelNames"][0]),
            channelValue: text,
            confirmOnWrite,
            confirmOnWriteUsePassword,
            confirmOnWritePassword,
        }));
        return result;
    };
}
