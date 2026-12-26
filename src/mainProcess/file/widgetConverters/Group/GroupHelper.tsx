import { Log } from "../../../../common/Log";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import { LabelHelper } from "../Label/LabelHelper";
import { RectangleHelper } from "../Rectangle/RectangleHelper";
import { v4 as uuidv4 } from "uuid";
import { defaultGroupTdl, type_Group_tdl, type_Label_tdl, type_Rectangle_tdl } from "../../../../common/types/type_widget_tdl";
import { generateWidgetKey } from "../../../../common/GlobalMethods";

export class GroupHelper extends BaseWidgetHelper {

    static legacyArraysToItems = (
        itemNames: string[],
        itemBackgroundColors: string[],
        widgetKeys: string[][],
    ): type_Group_tdl["items"] => {
        return itemNames.map((itemName, index) => ({
            name: itemName,
            backgroundColor: itemBackgroundColors[index] ?? defaultGroupTdl.items[0].backgroundColor,
            widgetKeys: structuredClone(widgetKeys[index] ?? []),
        }));
    };

    static generateDefaultTdl = (): type_Group_tdl => {
        const widgetKey = generateWidgetKey(defaultGroupTdl.type);
        return structuredClone({
            ...defaultGroupTdl,
            widgetKey: widgetKey,
            key: widgetKey,
        });
    };

    /**
     * "group" and "tabs" are converted to Group
     */
    static convertBobToTdl = async (
        bobWidgetJson: Record<string, any>,
        type: "group" | "tabs",
        fullTdlFileName: string,
        convertBobSuffix: boolean,
        openFileNames: string[],
    ): Promise<Record<string, any>> => {
        Log.debug("\n------------", `Parsing "${type}"`, "------------------\n");
        const tdl = this.generateDefaultTdl();
        // all properties for this widget
        const propertyNames: string[] = [
            "name",
            "type", // not in tdm
            "x",
            "y",
            "width",
            "height",
            "tooltip", // not in tdm
            "scripts", // not in tdm
            "rules",
            "class", // not in tdm
            "visible", // hides the widgets inside, see BobRuleConverter
            "macros", // filled in by BobMacroReplacer
            "style",
            "font",
            "foreground_color",
            "background_color",
            "transparent",
            "widget",
            "direction", // in Tabs, only moves the widgets inside
            "tab_height", // in Tabs, only moves the widgets inside
            "active_tab", // in Tabs, not in tdm
            "tabs", // in Tabs
            "line_color",
        ];

        tdl["style"]["width"] = 300;
        tdl["style"]["height"] = 200;
        if (type === "tabs") {
            tdl["style"]["width"] = 400;
            tdl["style"]["height"] = 300;
        }

        tdl["style"]["top"] = 0;
        tdl["style"]["left"] = 0;
        Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(undefined));

        let transparent = false;
        let lineColor = "rgba(0,0,0,1)";
        let groupStyle = 0;
        let itemNames = tdl["items"].map((item) => item["name"]);
        let itemWidgetKeys = tdl["items"].map((item) => structuredClone(item["widgetKeys"]));
        if (type === "group") {
            itemNames[0] = ""; // the title of a group without a name
            tdl["text"]["showTab"] = false;
            tdl["text"]["showBox"] = true;
            tdl["style"]["borderWidth"] = 0;
        } else {
            itemNames = ["Tab 1", "Tab 2"]; // the tabs of a new widget
        }

        tdl["style"]["backgroundColor"] = "rgba(255,255,255,1)";

        let isVertical = false;
        let tabHeight = 30;

        let widgetsTdl: Record<string, any> = {};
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
                } else if (propertyName === "name") {
                    if (type === "group") {
                        itemNames[0] = BobPropertyConverter.convertBobString(propertyValue);
                    }
                } else if (propertyName === "width") {
                    tdl["style"]["width"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["width"]);
                } else if (propertyName === "height") {
                    tdl["style"]["height"] = BobPropertyConverter.convertBobNum(propertyValue, tdl["style"]["height"]);
                } else if (propertyName === "font") {
                    Object.assign(tdl["style"], BobPropertyConverter.convertBobFont(propertyValue));
                } else if (propertyName === "background_color") {
                    const rgbaColor = BobPropertyConverter.convertBobColor(propertyValue);
                    tdl["style"]["backgroundColor"] = rgbaColor;
                } else if (propertyName === "foreground_color") {
                    const rgbaColor = BobPropertyConverter.convertBobColor(propertyValue);
                    tdl["style"]["color"] = rgbaColor;
                } else if (propertyName === "direction") {
                    isVertical = BobPropertyConverter.convertBobNum(propertyValue) === 1;
                } else if (propertyName === "tab_height") {
                    tabHeight = BobPropertyConverter.convertBobNum(propertyValue, tabHeight);
                } else if (propertyName === "line_color") {
                    lineColor = BobPropertyConverter.convertBobColor(propertyValue);
                } else if (propertyName === "transparent") {
                    transparent = BobPropertyConverter.convertBobBoolean(propertyValue, false);
                } else if (propertyName === "style") {
                    tdl["text"]["showBox"] = BobPropertyConverter.convertBobGroupStyle(propertyValue);
                    groupStyle = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "widget" && type === "group") {
                    widgetsTdl = await BobPropertyConverter.convertBobWidgets(propertyValue, fullTdlFileName, convertBobSuffix, openFileNames);
                } else if (propertyName === "tabs" && type === "tabs") {
                    const tabsResult = await BobPropertyConverter.convertBobTabsTabs(propertyValue, fullTdlFileName, convertBobSuffix, openFileNames);
                    itemNames = tabsResult["itemNames"];
                    widgetsTdl = tabsResult["widgetsTdl"];
                    itemWidgetKeys = tabsResult["widgetKeys"];
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        if (type === "group" && this.isBeforeVersion3(bobWidgetJson)) {
            // there was no color for the lines yet
            if (bobWidgetJson["foreground_color"] !== undefined) {
                lineColor = tdl["style"]["color"];
            }
            if (groupStyle === 1 && bobWidgetJson["background_color"] !== undefined) {
                tdl["style"]["color"] = tdl["style"]["backgroundColor"];
            }
        }

        if (type === "tabs") {
            // Phoebus has no color for the names of the tabs, they are black or white
            tdl["style"]["color"] = BobPropertyConverter.visibleTextColor(tdl["style"]["color"], tdl["style"]["backgroundColor"]);
        }

        let background: type_Rectangle_tdl | undefined = undefined;
        if (type === "group" && groupStyle === 0 && transparent === false) {
            background = this.createBackground(tdl);
            transparent = true;
        }

        const titleColor = tdl["style"]["color"];
        const itemBackgroundColors = itemNames.map(() => tdl["style"]["backgroundColor"]);

        if (transparent === true) {
            const newColor = BobPropertyConverter.makeTransparent(tdl["style"]["backgroundColor"]);
            tdl["style"]["backgroundColor"] = newColor;
            if (itemBackgroundColors[0] !== undefined) {
                itemBackgroundColors[0] = newColor;
            }
        }

        tdl["items"] = this.legacyArraysToItems(itemNames, itemBackgroundColors, itemWidgetKeys);

        const contentOffset = type === "tabs"
            ? this.placeTabs(tdl["style"], tabHeight, isVertical)
            : this.placeGroup(tdl["style"], groupStyle, lineColor);
        for (const widgetTdl of Object.values(widgetsTdl)) {
            widgetTdl["style"]["left"] = widgetTdl["style"]["left"] + contentOffset.left;
            widgetTdl["style"]["top"] = widgetTdl["style"]["top"] + contentOffset.top;
        }

        if (type === "group" && groupStyle === 1) {
            const titleBar = this.createTitleBar(tdl, itemNames[0], titleColor, lineColor, contentOffset.top);
            widgetsTdl = { [titleBar["widgetKey"]]: titleBar, ...widgetsTdl };
        }

        // result is an object that contains the Group widget and all its children widgets
        return {
            ...(background === undefined ? {} : { [background["widgetKey"]]: background }),
            [tdl["widgetKey"]]: tdl,
            ...widgetsTdl,
        };
    };

    static isBeforeVersion3 = (bobWidgetJson: Record<string, any>) => {
        return parseInt(bobWidgetJson["$"]?.["version"] ?? "2") < 3;
    };

    /** The height of the title of a group, which is also the distance of the widgets from the sides in a group box */
    static titleHeight = (fontSize: number) => 2 + Math.floor(1.2 * fontSize);

    /**
     * Phoebus has the lines of a group inside its place, and the widgets inside of the lines.
     *
     * @param style the place in Phoebus, it is changed to the place in TDM
     *
     * @returns the position that the widgets inside refer to
     */
    private static placeGroup = (style: type_Group_tdl["style"], groupStyle: number, lineColor: string): { left: number, top: number } => {
        const { left, top, width, height, fontSize } = style;
        const titleHeight = this.titleHeight(fontSize);

        if (groupStyle === 1 || groupStyle === 2) {
            // a line on each side, the title bar is a widget of its own. The border of a TDM widget is around its place.
            style["left"] = left + 1;
            style["top"] = top + 1;
            style["width"] = width - 2;
            style["height"] = height - 2;
            style["borderWidth"] = 1;
            style["borderColor"] = lineColor;
            style["color"] = "rgba(0,0,0,0)";
            return { left: left + 1, top: top + 1 + (groupStyle === 1 ? titleHeight : 0) };
        } else if (groupStyle === 3) {
            style["color"] = "rgba(0,0,0,0)";
            return { left, top };
        } else {
            // the lines go through the middle of the title
            const lineOffset = Math.floor(titleHeight / 2);
            style["left"] = left + lineOffset;
            style["top"] = top + lineOffset - fontSize / 2;
            style["width"] = width - 2 * lineOffset;
            style["height"] = height - 2 * lineOffset + fontSize / 2;
            return { left: left + titleHeight, top: top + titleHeight };
        }
    };

    /**
     * Phoebus has the tabs above of their widgets, or on their left side. TDM has them always in the upper line.
     *
     * @param style the place in Phoebus, it is changed if the tabs need more space
     *
     * @returns the position that the widgets on the tabs refer to
     */
    private static placeTabs = (style: type_Group_tdl["style"], tabHeight: number, isVertical: boolean): { left: number, top: number } => {
        const { left, top, fontSize } = style;
        // the tabs are never smaller than their text
        const tabsSize = Math.max(tabHeight, 17, Math.round(1.15 * fontSize)) + 8;
        const margin = 2;
        if (!isVertical) {
            return { left: left + margin, top: top + tabsSize };
        }
        // the names of the tabs come above, as far as there is space in the display
        const spaceAbove = Math.max(0, Math.min(top, fontSize));
        style["top"] = top - spaceAbove;
        style["height"] = style["height"] + spaceAbove;
        return { left: left + tabsSize, top: top + margin + fontSize - spaceAbove };
    };

    /** The background of a group box goes beyond its lines, in TDM it ends there. */
    private static createBackground = (groupTdl: type_Group_tdl): type_Rectangle_tdl => {
        const tdl = RectangleHelper.generateDefaultTdl();
        const { left, top, width, height, backgroundColor } = groupTdl["style"];
        Object.assign(tdl["style"], { left, top, width, height });
        Object.assign(tdl["text"], { lineWidth: 0, fillColor: backgroundColor });
        // so that they are selected and moved together
        const groupName = uuidv4();
        tdl["groupNames"] = [groupName];
        groupTdl["groupNames"] = [groupName];
        return tdl;
    };

    /** The title of a group with a title bar. TDM groups have their title in the upper line. */
    private static createTitleBar = (groupTdl: type_Group_tdl, title: string, color: string, backgroundColor: string, contentTop: number): type_Label_tdl => {
        const tdl = LabelHelper.generateDefaultTdl();
        const { left, top, width, fontFamily, fontSize, fontStyle, fontWeight } = groupTdl["style"];
        // the border is the distance of the text from the sides
        const padding = 3;
        Object.assign(tdl["style"], {
            left: left + padding,
            top: top + padding,
            width: width - 2 * padding,
            height: contentTop - top - 2 * padding,
            borderWidth: padding,
            borderColor: backgroundColor,
            backgroundColor, color, fontFamily, fontSize, fontStyle, fontWeight,
        });
        tdl["text"]["text"] = title;
        tdl["text"]["verticalAlign"] = "center";
        tdl["text"]["wrapWord"] = false;
        return tdl;
    };
}
