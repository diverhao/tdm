import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import * as GlobalMethods from "../../../../common/GlobalMethods";
import { EdlConverter } from "../../EdlConverter";
import { v4 as uuidv4 } from "uuid";
import { defaultEmbeddedDisplayTdl, type_EmbeddedDisplay_display_tdl, type_EmbeddedDisplay_tdl } from "../../../../common/types/type_widget_tdl";

export class EmbeddedDisplayHelper extends BaseWidgetHelper {
    static generateDefaultTdl = (): type_EmbeddedDisplay_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultEmbeddedDisplayTdl.type);
        return structuredClone({
            ...defaultEmbeddedDisplayTdl,
            widgetKey: widgetKey,
        });
    };

    static createDisplay = (
        tdlFileName: string = "",
        name: string = "",
        macros: [string, string][] = [],
        isWebpage: boolean = false
    ): type_EmbeddedDisplay_display_tdl => {
        return {
            tdlFileName,
            name,
            macros,
            isWebpage,
        };
    };

    static legacyArraysToDisplays = (
        tdlFileNames: unknown[] = [],
        itemNames: unknown[] = [],
        itemMacros: unknown[] = [],
        itemIsWebpage: unknown[] = []
    ): type_EmbeddedDisplay_display_tdl[] => {
        const displayCount = Math.max(tdlFileNames.length, itemNames.length, itemMacros.length, itemIsWebpage.length);

        return Array.from({ length: displayCount }, (_, index) =>
            this.createDisplay(
                typeof tdlFileNames[index] === "string" ? tdlFileNames[index] : "",
                typeof itemNames[index] === "string" ? itemNames[index] : "",
                Array.isArray(itemMacros[index]) ? (itemMacros[index] as [string, string][]) : [],
                itemIsWebpage[index] === true
            )
        );
    };

    static convertEdlToTdl = (edl: Record<string, any>, convertEdlSufffix: boolean = false): type_EmbeddedDisplay_tdl | void => {
        Log.info("\n------------", `Parsing "Embedded Window"`, "------------------\n");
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
            "fgColor", // not in tdm
            "bgColor", // not in tdm
            "topShadowColor", // not in tdm
            "botShadowColor", // not in tdm
            "displaySource",
            "filePv",
            "labelPv", // ! not in tdm, shall we implement it?
            "file",
            "sizeOfs",
            "numDsps",
            "displayFileName",
            "menuLabel",
            "symbols",
            "endObjectProperties", // not in tdm
        ];

        // default differences
        // tdl["text"]["verticalAlign"] = "center";
        // tdl["text"]["wrapWord"] = false;
        tdl["text"]["showTab"] = false;
        tdl["displays"] = [];
        tdl["text"]["useParentMacros"] = true;
        tdl["text"]["useExternalMacros"] = true;
        // const alarmPropertyNames: string[] = [];

        for (const propertyName of propertyNames) {
            const propertyValue = edl[propertyName];
            if (propertyValue === undefined) {
                Log.info("Property", `"${propertyName}"`, "is not in edl file");
                continue;
            } else {
                if (propertyName === "x") {
                    tdl["style"]["left"] = EdlConverter.convertEdlXorY(propertyValue, edl["lineWidth"]);
                } else if (propertyName === "y") {
                    tdl["style"]["top"] = EdlConverter.convertEdlXorY(propertyValue, edl["lineWidth"]);
                } else if (propertyName === "w") {
                    tdl["style"]["width"] = EdlConverter.convertEdlWorH(propertyValue, edl["lineWidth"]);
                } else if (propertyName === "h") {
                    tdl["style"]["height"] = EdlConverter.convertEdlWorH(propertyValue, edl["lineWidth"]);
                } else if (propertyName === "displaySource") {
                    if (propertyValue.replaceAll(`"`, "") === "menu") {
                        // Menu
                        const { tdlFileNames, itemNames, itemMacros, itemIsWebpage } = EdlConverter.convertEdlEmbeddedWindowMenu(
                            edl["displayFileName"],
                            edl["menuLabel"],
                            edl["symbols"],
                            convertEdlSufffix
                        );
                        tdl["displays"] = this.legacyArraysToDisplays(tdlFileNames, itemNames, itemMacros, itemIsWebpage);
                        const filePv = EdlConverter.convertEdlPv(edl["filePv"]);
                        tdl["rules"].push({
                            boolExpression: `true`,
                            propertyName: "Select Tab Index",
                            propertyValue: `[${filePv}]`,
                            id: uuidv4(),
                        });
                    } else if (propertyValue.replaceAll(`"`, "") === "file") {
                        // Form
                        if (edl["file"] !== undefined) {
                            let edlFile = edl["file"].replaceAll(`"`, "");
                            if (!edlFile.includes(".edl")) {
                                edlFile = edlFile + ".edl";
                            }
                            const tdlFileName = convertEdlSufffix === true ? edlFile.replaceAll(".edl", ".tdl") : edlFile;
                            tdl["displays"] = [this.createDisplay(tdlFileName, "", [], false)];
                        }
                    } else {
                        // ! stringPv
                        Log.info("PV as embedded window file name not implemented");
                    }
                    // --------------------------------
                    // } else if (propertyName === "controlPv") {
                    // 	tdl["channelNames"].push(EdlConverter.convertEdlPv(propertyValue));
                    // } else if (propertyName === "fgColor") {
                    // 	// the text color honors the ruled-color
                    // 	tdl["style"]["color"] = EdlConverter.convertEdlColor(propertyValue, edl["controlPv"], "Text Color", tdl);
                    // 	// edm border color does not honor the ruled-color, it uses the default color if it is
                    // 	// set as ruled-color
                    // 	tdl["style"]["borderColor"] = EdlConverter.convertEdlColor(propertyValue);
                    // } else if (propertyName === "bgColor") {
                    // 	// edm background border color does not honor the ruled-color, it used the default color if it is
                    // 	// set as ruled-color
                    // 	tdl["style"]["backgroundColor"] = EdlConverter.convertEdlColor(propertyValue);
                    // } else if (propertyName === "font") {
                    // 	const { fontFamily, fontWeight, fontSize, fontStyle } = EdlConverter.convertEdlFont(propertyValue);
                    // 	tdl["style"]["fontFamily"] = fontFamily;
                    // 	tdl["style"]["fontStyle"] = fontStyle;
                    // 	tdl["style"]["fontSize"] = fontSize;
                    // 	tdl["style"]["fontWeight"] = fontWeight;
                    // } else if (propertyName === "fontAlign") {
                    // 	tdl["text"]["horizontalAlign"] = EdlConverter.convertEdlFontAlign(propertyValue);
                    // } else if (propertyName === "lineWidth") {
                    // 	tdl["style"]["borderWidth"] = parseInt(propertyValue);
                    // } else if (propertyName === "lineAlarm") {
                    // 	alarmPropertyNames.push(propertyName);
                    // } else if (propertyName === "fgAlarm") {
                    // 	alarmPropertyNames.push(propertyName);
                    // } else if (propertyName === "bgAlarm") {
                    // 	alarmPropertyNames.push(propertyName);
                } else {
                    Log.info("Skip property", `"${propertyName}"`);
                }
            }
        }

        // Log.info(tdl);

        // // all alarm-sensitive rules override others
        // for (let alarmPropertyName of alarmPropertyNames) {
        // 	if (alarmPropertyName === "lineAlarm") {
        // 		const newRules = EdlConverter.convertEdlBorderAlarm(edl["controlPv"], 0) as type_rules_tdl;
        // 		tdl["rules"].push(...newRules);
        // 		if (edl["controlPv"] !== undefined) {
        // 			tdl["rules"].push({
        // 				boolExpression: `[${edl["controlPv"].replaceAll(`"`, "")}.SEVR] < 0.5`,
        // 				propertyName: "Border Width",
        // 				propertyValue: "0",
        // 				id: uuidv4(),
        // 			});
        // 		}
        // 	} else if (alarmPropertyName === "fgAlarm") {
        // 		const newRules = EdlConverter.convertEdlFgAlarm(edl["controlPv"], 0) as type_rules_tdl;
        // 		tdl["rules"].push(...newRules);
        // 	} else if (alarmPropertyName === "bgAlarm") {
        // 		// only "Text Monitor" has it
        // 		const newRules = EdlConverter.convertEdlBgAlarm(edl["controlPv"], 0) as type_rules_tdl;
        // 		tdl["rules"].push(...newRules);
        // 	} else {
        // 		Log.info("Skip alarm-sensitive property", alarmPropertyName);
        // 	}
        // }

        // if (edl["fill"] === "false" || edl["fill"] === undefined) {
        // 	const colorArray = rgbaStrToRgbaArray(tdl["style"]["backgroundColor"]);
        // 	colorArray[3] = 0;
        // 	const colorStr = rgbaArrayToRgbaStr(colorArray);
        // 	tdl["style"]["backgroundColor"] = colorStr;
        // }

        // // if alarmPv exists in edl setting, but its value is not available in operation, the widget becomes invisible
        // // These behaviors override the alarm-sensitive
        // if (edl["colorPv"] !== undefined) {
        // 	tdl["rules"].push({
        // 		boolExpression: `[${edl["colorPv"].replaceAll(`"`, "")}] == undefined`,
        // 		propertyName: "Text Color",
        // 		propertyValue: "rgba(255,255,255,1)",
        // 		id: uuidv4(),
        // 	});
        // 	// tdl["rules"].push({
        // 	// 	boolExpression: `[${edl["colorPv"].replaceAll(`"`, "")}] == undefined`,
        // 	// 	propertyName: "Background Color",
        // 	// 	propertyValue: "rgba(255,255,255,0)",
        // 	// 	id: uuidv4(),
        // 	// });
        // 	// tdl["rules"].push({
        // 	// 	boolExpression: `[${edl["colorPv"].replaceAll(`"`, "")}] == undefined`,
        // 	// 	propertyName: "Border Width",
        // 	// 	propertyValue: "1",
        // 	// 	id: uuidv4(),
        // 	// });
        // 	// tdl["rules"].push({
        // 	// 	boolExpression: `[${edl["colorPv"].replaceAll(`"`, "")}] == undefined`,
        // 	// 	propertyName: "Border Color",
        // 	// 	propertyValue: "rgba(255,255,255,1)",
        // 	// 	id: uuidv4(),
        // 	// });
        // }
        // // if controlPv exists in edl setting, but its value is not available in operation, the widget becomes invisible
        // // These behaviors override the alarm-sensitive
        // if (edl["controlPv"] !== undefined) {
        // 	tdl["rules"].push({
        // 		boolExpression: `[${edl["controlPv"].replaceAll(`"`, "")}] == undefined`,
        // 		propertyName: "Text Color",
        // 		propertyValue: "rgba(255,255,255,1)",
        // 		id: uuidv4(),
        // 	});
        // 	// tdl["rules"].push({
        // 	// 	boolExpression: `[${edl["controlPv"].replaceAll(`"`, "")}] == undefined`,
        // 	// 	propertyName: "Background Color",
        // 	// 	propertyValue: "rgba(255,255,255,0)",
        // 	// 	id: uuidv4(),
        // 	// });
        // 	// tdl["rules"].push({
        // 	// 	boolExpression: `[${edl["controlPv"].replaceAll(`"`, "")}] == undefined`,
        // 	// 	propertyName: "Border Width",
        // 	// 	propertyValue: "1",
        // 	// 	id: uuidv4(),
        // 	// });
        // 	// tdl["rules"].push({
        // 	// 	boolExpression: `[${edl["controlPv"].replaceAll(`"`, "")}] == undefined`,
        // 	// 	propertyName: "Border Color",
        // 	// 	propertyValue: "rgba(255,255,255,1)",
        // 	// 	id: uuidv4(),
        // 	// });
        // }
        return tdl;
    };

    static convertBobToTdl = (bobWidgetJson: Record<string, any>, type: "embedded" | "navtabs" | "webbrowser", convertBobSuffix: boolean = false): type_EmbeddedDisplay_tdl => {
        Log.debug("\n------------", `Parsing "embedded"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "name", // not in tdm
            "type", // not in tdm
            "x",
            "y",
            "width",
            "height",
            "tooltip", // not in tdm
            "scripts", // not in tdm
            "rules",
            "class", // not in tdm
            "visible", // moves the widget, see BobRuleConverter
            "macros",
            "file",
            "resize",
            "group_name", // not in tdm
            "transparent",
            "border_width",
            "border_color",
            // belows are only in "navtabs"
            "direction",
            "tab_width",
            "tab_height",
            "tab_spacing",
            "selected_color",
            "deselected_color",
            "font",
            "active_tab",
            "tabs",
            // below are only in webbrowser
            "url",
            "show_toolbar", // not in tdm
        ];

        tdl["style"]["width"] = type === "embedded" ? 400: type === "navtabs" ? 500: 800;
        tdl["style"]["height"] = type === "webbrowser"? 600: 300;
        tdl["style"]["top"] = 0;
        tdl["style"]["left"] = 0;
        tdl["style"]["borderColor"] = "rgba(0, 0, 0, 1)";
        Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(undefined));
        // the ones of BOY, see upgradeBobWidget(), and those that Phoebus wrote at first
        tdl["text"]["transparent"] = type === "embedded" && parseInt(bobWidgetJson["$"]?.["version"] ?? "2") < 2;
        const tabs = { isVertical: true, width: 100, height: 30, spacing: 2, active: 0 };
        if (type === "navtabs") {
            tdl["text"]["tabSelectedColor"] = "rgba(236, 236, 236, 1)";
            tdl["text"]["tabDefaultColor"] = "rgba(200, 200, 200, 1)";
        }
        let tdlFileNames: string[] = [];
        let itemNames: string[] = [];
        let itemMacros: [string, string][][] = [];
        let itemIsWebpage: boolean[] = [];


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
                } else if (propertyName === "macros") {
                    itemMacros.push(BobPropertyConverter.convertBobMacros(propertyValue, convertBobSuffix));
                } else if (propertyName === "file") {
                    tdlFileNames.push(BobPropertyConverter.convertBobFileName(propertyValue, convertBobSuffix));
                    itemNames.push("")
                } else if (propertyName === "border_width") {
                    tdl["style"]["borderWidth"] = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "border_color") {
                    tdl["style"]["borderColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "resize") {
                    tdl["text"]["resize"] = BobPropertyConverter.convertBobEmbeddedDisplayResize(propertyValue);
                } else if (propertyName === "transparent" && type === "embedded") {
                    tdl["text"]["transparent"] = BobPropertyConverter.convertBobBoolean(propertyValue, false);
                } else if (propertyName === "font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(propertyValue));
                } else if (propertyName === "direction") {
                    tabs.isVertical = BobPropertyConverter.convertBobNum(propertyValue, 1) !== 0;
                } else if (propertyName === "tab_width") {
                    tabs.width = BobPropertyConverter.convertBobNum(propertyValue, tabs.width);
                } else if (propertyName === "tab_height") {
                    tabs.height = BobPropertyConverter.convertBobNum(propertyValue, tabs.height);
                } else if (propertyName === "tab_spacing") {
                    tabs.spacing = BobPropertyConverter.convertBobNum(propertyValue, tabs.spacing);
                } else if (propertyName === "selected_color") {
                    tdl["text"]["tabSelectedColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "deselected_color") {
                    tdl["text"]["tabDefaultColor"] = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "active_tab") {
                    tabs.active = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "tabs") {
                    const tabsResult = BobPropertyConverter.convertBobNavTabsTabs(propertyValue, convertBobSuffix);
                    tdlFileNames = tabsResult["tdlFileNames"];
                    itemMacros = tabsResult["itemMacros"];
                    itemNames = tabsResult["itemNames"];
                } else if (propertyName === "url") {
                    tdlFileNames.push(BobPropertyConverter.convertBobString(propertyValue));
                    itemIsWebpage.push(true);
                    itemNames.push("");
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        if (type === "navtabs") {
            this.placeNavigationTabs(tdl, tabs);
        } else if (type === "webbrowser") {
            tdl["text"]["showTab"] = false;
        } else if (!tdlFileNames[0]) {
            // Phoebus shows nothing instead of a file
            [tdlFileNames, itemNames, itemMacros] = [[], [], []];
            tdl["style"]["backgroundColor"] = "rgba(255, 255, 255, 0)";
        }

        const displays = this.legacyArraysToDisplays(tdlFileNames, itemNames, itemMacros, itemIsWebpage);
        if (type === "navtabs" && displays.length > 1 && Number.isInteger(tabs.active) && tabs.active > 0) {
            // TDM opens the first page. Move the requested page first and keep the other tabs in order.
            // A permanent Select Tab Index rule would prevent manual switching.
            // Phoebus selects the last tab when the requested index is too large.
            const index = Math.min(tabs.active, displays.length - 1);
            const [initial] = displays.splice(index, 1);
            displays.unshift(initial);
        }
        tdl["displays"] = displays;

        return tdl;
    };

    /**
     * In Phoebus the tabs and a frame around the content are inside of the widget, in TDM the tabs are outside of it.
     */
    private static placeNavigationTabs = (
        tdl: type_EmbeddedDisplay_tdl,
        tabs: { isVertical: boolean, width: number, height: number, spacing: number },
    ) => {
        const { style, text } = tdl;
        const frame = 6;
        // each tab in TDM has a margin of 3 and a padding of 4 pixels on all sides, which are not a part of its size
        const padding = 4;
        const margin = 3;
        style["left"] = style["left"] + frame + (tabs.isVertical ? tabs.width : 0);
        style["top"] = style["top"] + frame + (tabs.isVertical ? 0 : tabs.height);
        style["width"] = Math.max(0, style["width"] - 2 * frame - (tabs.isVertical ? tabs.width : 0));
        style["height"] = Math.max(0, style["height"] - 2 * frame - (tabs.isVertical ? 0 : tabs.height));
        text["showTab"] = tabs.width > 0 && tabs.height > 0;
        text["tabPosition"] = tabs.isVertical ? "left" : "top";
        text["tabWidth"] = tabs.isVertical ? tabs.width : Math.max(1, tabs.width + tabs.spacing - 2 * (padding + margin));
        text["tabHeight"] = Math.max(1, tabs.height + (tabs.isVertical ? tabs.spacing - 2 * margin : 0) - 2 * padding);
    };
}
