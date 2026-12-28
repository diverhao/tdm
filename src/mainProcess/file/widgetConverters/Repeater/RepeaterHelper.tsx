import { Log } from "../../../../common/Log";
import { BobMacroReplacer } from "../../BobMacroReplacer";
import { BobPropertyConverter } from "../../BobPropertyConverter";
import { BaseWidgetHelper } from "../BaseWidget/BaseWidgetHelper";
import * as GlobalMethods from "../../../../common/GlobalMethods";
import { FileReader } from "../../../file/FileReader";
import path from "path";
import { EmbeddedDisplayHelper } from "../EmbeddedDisplay/EmbeddedDisplayHelper";
import { defaultRepeaterTdl, type_Repeater_tdl } from "../../../../common/types/type_widget_tdl";

/** A Repeater is this much higher than its row of widgets. With more space other widgets could be inside. */
const maxLineGap = 20;

export class RepeaterHelper extends BaseWidgetHelper {
    static generateDefaultTdl = (): type_Repeater_tdl => {
        const widgetKey = GlobalMethods.generateWidgetKey(defaultRepeaterTdl.type);
        return structuredClone({
            ...defaultRepeaterTdl,
            widgetKey: widgetKey,
        });
    };

    /**
     * A template is shown once for each instance, one below or beside the other. In TDM the rows of a Repeater are below
     * each other, so each column becomes a Repeater of its own.
     */
    static convertBobToTdl = async (
        bobWidgetJson: Record<string, any>,
        fullTdlFileName: string,
        convertBobSuffix: boolean,
        openFileNames: string[],
    ) => {
        Log.debug("\n------------", `Parsing "template"`, "------------------\n");
        // all properties for this widget
        const propertyNames: string[] = [
            "type", // not in tdm
            "name", // not in tdm
            "class", // not in tdm
            "x",
            "y",
            "width", // follows from the size and number of the instances
            "height", // the same
            "actions", // not in tdm
            "rules",
            "visible", // hides the widgets inside, see BobRuleConverter
            "tooltip", // not in tdm
            "file",
            "instances",
            "horizontal",
            "gap",
            "wrap_count",
            "transparent", // not in tdm
        ];

        let left = 0;
        let top = 0;
        let gap = 10;
        let wrapCount = 0;
        let isHorizontal = false;
        let fileName = "";
        let templateTdl: Record<string, any> | undefined = undefined;
        let instanceMacros: [string, string][][] = [[]]; // a new widget has one instance

        for (const propertyName of propertyNames) {
            const propertyValue = bobWidgetJson[propertyName];
            if (propertyValue === undefined) {
                Log.debug("Property", `"${propertyName}"`, "is not in bob file");
                continue;
            } else {
                if (propertyName === "x") {
                    left = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "y") {
                    top = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "instances") {
                    instanceMacros = BobPropertyConverter.convertBobTemplateInstances(propertyValue, convertBobSuffix);
                } else if (propertyName === "horizontal") {
                    isHorizontal = BobPropertyConverter.convertBobBoolean(propertyValue, false);
                } else if (propertyName === "wrap_count") {
                    wrapCount = BobPropertyConverter.convertBobNum(propertyValue);
                } else if (propertyName === "gap") {
                    gap = BobPropertyConverter.convertBobNum(propertyValue, gap);
                } else if (propertyName === "file") {
                    fileName = BobPropertyConverter.convertBobFileName(propertyValue, convertBobSuffix);
                    const currentFolder = path.dirname(fullTdlFileName);
                    const templateFile = await FileReader.readTdlFile(BobPropertyConverter.convertBobNameToRead(propertyValue), undefined, currentFolder, convertBobSuffix, openFileNames);
                    templateTdl = templateFile?.["tdl"];
                } else {
                    Log.debug("Skip property", `"${propertyName}"`);
                }
            }
        }

        const columns = this.arrangeInstances(instanceMacros, isHorizontal, wrapCount);
        if (templateTdl === undefined || Object.keys(templateTdl).length === 1) {
            // there is nothing to repeat
            const tdl = this.createRepeater([], columns.flat(), gap);
            Object.assign(tdl["style"], { left, top });
            return { [tdl["widgetKey"]]: tdl };
        }

        const { Canvas, ...templateWidgetsTdl } = templateTdl;
        const { width: templateWidth, height: templateHeight } = Canvas["style"];
        const templateWidgetTdls: Record<string, any>[] = Object.values(templateWidgetsTdl);

        // the widgets of the template are only repeated themselves if they are on one line. The first row is below a gap.
        const lineTop = Math.min(...templateWidgetTdls.map(({ style }) => style["top"]));
        const lineHeight = Math.max(...templateWidgetTdls.map(({ style }) => style["top"] + style["height"])) - lineTop;
        const lineGap = templateHeight + gap - lineHeight;
        // and a rule for the vertical position would put the widgets of all rows at the same height
        const hasPositionRule = templateWidgetTdls.some(({ rules }) => rules.some((rule: { propertyName: string }) => rule.propertyName === "Y"));
        // with a macro from outside the rows can have another template when the display is open
        const isLine = !fileName.includes("$") && !hasPositionRule && templateWidgetTdls.every(({ style }) => style["top"] === lineTop) && lineGap >= 0 && lineGap <= maxLineGap;

        if (columns.length === 1 && isLine) {
            const templateMacros: [string, string][] = Canvas["macros"] ?? [];
            const rowsMacros = columns[0].map((macros) => {
                // the macros of a .bob file win over the ones of the instance, those of a .tdl file do not
                const isUsed = ([name]: [string, string]) => Canvas["phoebus"] === true || !macros.some(([otherName]) => otherName === name);
                return BobMacroReplacer.addTemplateMacros(macros, templateMacros.filter(isUsed));
            });
            const tdl = this.createRepeater(templateWidgetTdls, rowsMacros, lineGap);
            for (const { style } of [tdl, ...templateWidgetTdls]) {
                style["left"] = style["left"] + left;
                style["top"] = style["top"] + top;
            }
            // the Repeater and all its children widgets
            return { [tdl["widgetKey"]]: tdl, ...templateWidgetsTdl };
        }

        // otherwise a row is one widget that shows the template
        const result: Record<string, any> = {};
        for (const [index, rowsMacros] of columns.entries()) {
            const rowTdl = EmbeddedDisplayHelper.generateDefaultTdl();
            Object.assign(rowTdl["style"], { left: left + index * (templateWidth + gap), top, width: templateWidth, height: templateHeight });
            rowTdl["displays"] = [{ tdlFileName: fileName, name: "", macros: [], isWebpage: false }];
            const tdl = this.createRepeater([rowTdl], rowsMacros.map((macros) => this.convertFileNames(macros, fileName)), gap);
            result[tdl["widgetKey"]] = tdl;
            result[rowTdl["widgetKey"]] = rowTdl;
        }
        return result;
    };

    /**
     * Phoebus looks for the files of a template in the folder of the display that contains it, an EmbeddedDisplay in the
     * folder of the template. So the names of display files in the macros get the way back to the folder of the display.
     */
    private static convertFileNames = (macros: [string, string][], templateFileName: string): [string, string][] => {
        const wayBack = templateFileName.includes("$") || path.isAbsolute(templateFileName) ? "" : path.posix.relative(path.posix.dirname(templateFileName), "");
        // not a macro, an absolute name or a web address
        const isRelativeName = (value: string) => /^[^$:]+\.(bob|plt|tdl)$/i.test(value) && !path.isAbsolute(value);
        return macros.map(([name, value]) => [name, wayBack !== "" && isRelativeName(value) ? path.posix.join(wayBack, value) : value]);
    };

    /** The macros of the instances, sorted by columns. After `wrapCount` instances a new row or column begins. */
    private static arrangeInstances = (instanceMacros: [string, string][][], isHorizontal: boolean, wrapCount: number) => {
        const columns: [string, string][][][] = [[]];
        instanceMacros.forEach((macros, index) => {
            const numBefore = wrapCount > 0 ? Math.floor(index / wrapCount) : 0;
            const column = isHorizontal ? index - numBefore * wrapCount : numBefore;
            // a Repeater has no row without macros
            (columns[column] ??= []).push(macros.length > 0 ? macros : [["INSTANCE", `${index + 1}`]]);
        });
        return columns;
    };

    /**
     * A Repeater around these widgets, whose first row is where they are. In TDM the widgets inside a Repeater are its
     * template, so it must not be larger than necessary.
     */
    private static createRepeater = (templateWidgetTdls: Record<string, any>[], rowsMacros: [string, string][][], gap: number) => {
        const tdl = this.generateDefaultTdl();
        tdl["style"]["borderWidth"] = 0;
        tdl["style"]["left"] = 0;
        tdl["style"]["top"] = 0;
        tdl["text"]["gap"] = gap;
        tdl["widgetsMacros"] = rowsMacros;
        tdl["widgetKeys"] = templateWidgetTdls.map(({ widgetKey }) => widgetKey);
        if (templateWidgetTdls.length > 0) {
            // a line is at least this wide and high, and it can go beyond its size, see Polyline
            const minSize = 5;
            const right = Math.max(...templateWidgetTdls.map(({ style, pointsX = [] }) => style["left"] + Math.max(style["width"], minSize, ...pointsX)));
            const bottom = Math.max(...templateWidgetTdls.map(({ style, pointsY = [] }) => style["top"] + Math.max(style["height"], minSize, ...pointsY)));
            const { style } = tdl;
            style["left"] = Math.min(...templateWidgetTdls.map((widgetTdl) => widgetTdl["style"]["left"]));
            style["top"] = Math.min(...templateWidgetTdls.map((widgetTdl) => widgetTdl["style"]["top"])) - gap;
            // up to one pixel more, so that no template widget is outside because of a rounding error
            style["width"] = Math.floor(right - style["left"]) + 1;
            style["height"] = Math.floor(bottom - style["top"]) + 1;
        }
        return tdl;
    };
}
