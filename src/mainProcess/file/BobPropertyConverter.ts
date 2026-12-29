import { CanvasHelper } from "./widgetConverters/Canvas/CanvasHelper";
import { ActionButtonHelper } from "./widgetConverters/ActionButton/ActionButtonHelper";
import { ArcHelper } from "./widgetConverters/Arc/ArcHelper";
import { BooleanButtonHelper } from "./widgetConverters/BooleanButton/BooleanButtonHelper";
import { ByteMonitorHelper } from "./widgetConverters/ByteMonitor/ByteMonitorHelper";
import { LEDHelper } from "./widgetConverters/LED/LEDHelper";
import { LEDMultiStateHelper } from "./widgetConverters/LEDMultiState/LEDMultiStateHelper";
import { LabelHelper } from "./widgetConverters/Label/LabelHelper";
import { MeterHelper } from "./widgetConverters/Meter/MeterHelper";
import { MediaHelper } from "./widgetConverters/Media/MediaHelper";
import { PolylineHelper } from "./widgetConverters/Polyline/PolylineHelper";
import { RectangleHelper } from "./widgetConverters/Rectangle/RectangleHelper";
import { TextEntryHelper } from "./widgetConverters/TextEntry/TextEntryHelper";
import { TextUpdateHelper } from "./widgetConverters/TextUpdate/TextUpdateHelper";
import { Log } from "../../common/Log";
import { stripIaDeclaration } from "../../common/Epics";
import { v4 as uuidv4 } from "uuid";
import { TankHelper } from "./widgetConverters/Tank/TankHelper";
import { SymbolHelper } from "./widgetConverters/Symbol/SymbolHelper";
import { TextSymbolHelper } from "./widgetConverters/TextSymbol/TextSymbolHelper";
import { ThermometerHelper } from "./widgetConverters/Thermometer/ThermometerHelper";
import { CheckBoxHelper } from "./widgetConverters/CheckBox/CheckBoxHelper";
import { ChoiceButtonHelper } from "./widgetConverters/ChoiceButton/ChoiceButtonHelper";
import { ComboBoxHelper } from "./widgetConverters/ComboBox/ComboBoxHelper";
import { RadioButtonHelper } from "./widgetConverters/RadioButton/RadioButtonHelper";
import { ScaledSliderHelper } from "./widgetConverters/ScaledSlider/ScaledSliderHelper";
import { SlideButtonHelper } from "./widgetConverters/SlideButton/SlideButtonHelper";
import { SpinnerHelper } from "./widgetConverters/Spinner/SpinnerHelper";
import { DataViewerHelper } from "./widgetConverters/DataViewer/DataViewerHelper";
import { ImageHelper } from "./widgetConverters/Image/ImageHelper";
import { XYPlotHelper } from "./widgetConverters/XYPlot/XYPlotHelper";
import { EmbeddedDisplayHelper } from "./widgetConverters/EmbeddedDisplay/EmbeddedDisplayHelper";
import { GroupHelper } from "./widgetConverters/Group/GroupHelper";
import { RepeaterHelper } from "./widgetConverters/Repeater/RepeaterHelper";
import { BobExpressionParser } from "./BobExpressionParser";
import { BobMacroReplacer } from "./BobMacroReplacer";
import { BobRuleConverter } from "./BobRuleConverter";
import { splitBobGroup } from "./splitBobGroup";
import { truthOf } from "./bobTerms";
import { convertBobPvName } from "./convertBobPvName";
import { estimateTextWidth } from "./estimateTextWidth";
import { upgradeBobSeverities, upgradeBobWidget } from "./upgradeBobWidget";
import { UtilityWindowFactory } from "../windows/UtilityWindow/UtilityWindowFactory";
import { rgbaArrayToRgbaStr, rgbaStrToRgbaArray } from "../../common/GlobalMethods";
import { Macros } from "../../common/Macros";
import { replaceForeignDisplayExtension } from "../../common/types/type_Files";
import { defaultDataViewerTicksInfo, type_action_executecommand_tdl, type_Image_roi, type_macros_tdl, type_XYPlot_xAxis } from "../../common/types/type_widget_tdl";

export class BobPropertyConverter {
    // ------------------------- files and widgets -------------------------

    /**
     * Convert the content of a .bob file and add the widgets to `tdl`.
     *
     * `openFileNames` are the files that are being read at the moment: this file and the ones that contain it.
     * `outerMacros` are the macros that the display is opened with, see FileReader.readTdlFile().
     */
    static parseBob = async (
        originalJson: Record<string, any>,
        tdl: Record<string, any>,
        fullTdlFileName: string,
        convertBobSuffix: boolean = false,
        openFileNames: string[] = [],
        outerMacros?: type_macros_tdl,
    ) => {
        const bobJson = BobMacroReplacer.replaceIn(upgradeBobSeverities(originalJson), outerMacros);
        // the '$' and 'widget' are ignored, all other fields are going to be part of Canvas
        const canvasTdl = CanvasHelper.convertBobToTdl(bobJson, convertBobSuffix);
        tdl[canvasTdl["widgetKey"]] = canvasTdl;

        // a display without widgets has no "widget" field
        const bobWidgetsJson = [...this.getDisplayBackground(bobJson), ...(bobJson["widget"] ?? [])];
        Object.assign(tdl, await this.convertBobWidgets(bobWidgetsJson, fullTdlFileName, convertBobSuffix, openFileNames));
    };

    /**
     * The Canvas has no rules. A display with a rule for its background color gets a rectangle behind all widgets.
     */
    private static getDisplayBackground = (bobJson: Record<string, any>): Record<string, any>[] => {
        const isForBackground = (rule: Record<string, any>) => rule["$"]?.["prop_id"] === "background_color";
        const rules: Record<string, any>[] = bobJson["rules"]?.[0]?.["rule"] ?? [];
        for (const rule of rules.filter((rule) => !isForBackground(rule))) {
            BobRuleConverter.report(rule["$"]?.["name"], bobJson, `TDM has no rule for "${rule["$"]?.["prop_id"]}" of a display`);
        }
        if (!rules.some(isForBackground)) {
            return [];
        }
        const { width = ["800"], height = ["600"], background_color = [{ color: [{ "$": { name: "Background" } }] }], macros } = bobJson;
        return [{
            "$": { type: "rectangle" }, name: ["Background"], width, height, background_color, macros, line_width: ["0"],
            rules: [{ rule: rules.filter(isForBackground) }],
        }];
    };

    /**
     * Convert the content of a .plt file: a display that is filled with one DataViewer.
     */
    static parsePlt = async (bobJson: Record<string, any>, tdl: Record<string, any>) => {
        const canvasWidgetTdl = UtilityWindowFactory.creatUtilityBlankTdl("DataViewer")["Canvas"];
        tdl["Canvas"] = canvasWidgetTdl;

        const databrowserData = bobJson["databrowser"];
        const widgetTdl = DataViewerHelper.convertBobToTdl_databrowser(databrowserData);
        const widgetKey = widgetTdl["widgetKey"];

        widgetTdl.text.singleWidget = true; // make it 100% width and height
        widgetTdl.style.boxSizing = "border-box";
        widgetTdl.style.borderWidth = 0;

        tdl[widgetKey] = widgetTdl;
    }

    /**
     * What TDM does not have of a file, for the message of the File Converter. It converts one file after the other in a
     * thread of its own. Otherwise this is undefined, then it is only in the log.
     */
    static missingParts: Set<string> | undefined = undefined;

    static reportMissing = (part: string) => {
        Log.warn("Skip converting Phoebus", part);
        this.missingParts?.add(part);
    };

    /**
     * Convert the widgets of a display, a group or a tab.
     *
     * Each element of `bobWidgetsJson` is a JSON representing a Bob widget. The result maps
     * the widget keys to the widgets, including the widgets inside of groups, tabs and templates.
     */
    static convertBobWidgets = async (
        bobWidgetsJson: Record<string, any>[],
        fullTdlFileName: string,
        convertBobSuffix: boolean,
        openFileNames: string[],
    ) => {
        const tdl: Record<string, any> = {};
        for (const originalJson of bobWidgetsJson) {
            // one widget that cannot be converted must not keep the whole display from opening
            try {
                const bobWidgetJson = this.limitPlace(upgradeBobWidget(this.takeLastProperties(originalJson)));
                Object.assign(tdl, await this.convertBobWidget(bobWidgetJson, bobWidgetJson["$"]?.["type"], fullTdlFileName, convertBobSuffix, openFileNames));
            } catch (e) {
                const { type, typeId } = originalJson["$"] ?? {};
                const widgetName = `widget ${type ?? typeId} "${this.convertBobString(originalJson["name"])}"`;
                Log.error("Cannot convert Phoebus", widgetName, "in", fullTdlFileName, e);
                this.missingParts?.add(widgetName);
            }
        }
        return tdl;
    };

    /** If a property is twice in the file, the last one counts. A widget with an empty PV name has no PV. */
    private static takeLastProperties = (bobWidgetJson: Record<string, any>): Record<string, any> => {
        const properties = Object.entries(bobWidgetJson).map(([name, value]) => [name, name === "widget" || !Array.isArray(value) ? value : value.slice(-1)]);
        return Object.fromEntries(properties.filter(([name, value]) => name !== "pv_name" || this.convertBobString(value).trim() !== ""));
    };

    /** In Phoebus nothing begins left of the display or group around it, or above it, and a widget has at least one pixel. */
    private static limitPlace = (bobWidgetJson: Record<string, any>): Record<string, any> => {
        const smallestValues = Object.entries({ x: 0, y: 0, width: 1, height: 1 });
        const tooSmall = smallestValues.filter(([name, smallest]) => this.convertBobNum(bobWidgetJson[name], smallest) < smallest);
        return { ...bobWidgetJson, ...Object.fromEntries(tooSmall.map(([name, smallest]) => [name, [`${smallest}`]])) };
    };

    /**
     * Convert one widget. The result has more than one widget if it is a container.
     */
    private static convertBobWidget = async (
        bobWidgetJson: Record<string, any>,
        type: string | undefined,
        fullTdlFileName: string,
        convertBobSuffix: boolean,
        openFileNames: string[],
    ): Promise<Record<string, any>> => {
        if (type === "group" || type === "tabs" || type === "template") {
            const widgetsTdl = type === "template"
                ? await RepeaterHelper.convertBobToTdl(bobWidgetJson, fullTdlFileName, convertBobSuffix, openFileNames)
                : await GroupHelper.convertBobToTdl(
                    type === "group" && BobRuleConverter.hasRuleFor(bobWidgetJson, "visible") ? splitBobGroup(bobWidgetJson) : bobWidgetJson,
                    type, fullTdlFileName, convertBobSuffix, openFileNames,
                );
            BobRuleConverter.moveRules(Object.values(widgetsTdl));
            BobRuleConverter.addContainerRules(bobWidgetJson, Object.values(widgetsTdl));
            return widgetsTdl;
        }

        const ledTdls = type === "byte_monitor" ? ByteMonitorHelper.convertBobToLeds(bobWidgetJson) : undefined;
        if (ledTdls !== undefined) {
            ledTdls.forEach(this.markAsPhoebus);
            BobRuleConverter.addContainerRules(bobWidgetJson, ledTdls);
            return Object.fromEntries(ledTdls.map((ledTdl) => [ledTdl["widgetKey"], ledTdl]));
        }

        // a rule that enables and disables a control becomes a rule of TDM, the control itself is converted as an enabled one
        const enabled = BobRuleConverter.hasRuleFor(bobWidgetJson, "enabled") ? { enabled: ["true"] } : {};
        const convertWidget = (widgetJson: Record<string, any>) => this.convertSingleBobWidget({ ...this.limitPlace(widgetJson), ...enabled }, type, convertBobSuffix);
        const widgetTdl = type === "stripchart" || type === "databrowser"
            ? await DataViewerHelper.convertBobToTdl(bobWidgetJson, type, fullTdlFileName, openFileNames)
            : convertWidget(bobWidgetJson);
        const widgetName = `widget ${type} "${this.convertBobString(bobWidgetJson["name"])}"`;
        if (widgetTdl === undefined) {
            this.reportMissing(widgetName);
            return {};
        }
        // an embedded display or its tabs
        for (const { group_name } of [bobWidgetJson, ...(bobWidgetJson["tabs"]?.[0]?.["tab"] ?? [])]) {
            const groupName = this.convertBobString(group_name);
            if (groupName !== "") {
                this.reportMissing(`group_name "${groupName}" of ${widgetName}, it shows the whole file`);
            }
        }
        const obstacle = this.controlTypes.includes(type ?? "") ? this.findWriteObstacle(bobWidgetJson) : undefined;
        if (obstacle !== undefined) {
            Log.warn("Phoebus widget", type, `"${this.convertBobString(bobWidgetJson["name"])}"`, "only shows its value:", obstacle);
        }
        if (this.isOpenSetting(bobWidgetJson["enabled"])) {
            Log.warn("Phoebus", widgetName, 'has the default for "enabled", it depends on a macro from outside');
        }
        // a DataViewer has no rules, so its files need not be read again for them
        BobRuleConverter.addRules(bobWidgetJson, widgetTdl, (widgetJson) => convertWidget(widgetJson) ?? widgetTdl);
        return { [widgetTdl["widgetKey"]]: widgetTdl };
    };

    /**
     * Convert a widget that is not a container and that reads no other files. Returns undefined if TDM does not have it.
     */
    private static convertSingleBobWidget = (
        bobWidgetJson: Record<string, any>,
        type: string | undefined,
        convertBobSuffix: boolean,
    ): Record<string, any> | undefined => {
        let widgetTdl: Record<string, any>;
        if (type === "arc" || type === "ellipse") {
            widgetTdl = ArcHelper.convertBobToTdl(bobWidgetJson, type);
        } else if (type === "label") {
            widgetTdl = LabelHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "picture") {
            widgetTdl = MediaHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "polygon" || type === "polyline") {
            widgetTdl = PolylineHelper.convertBobToTdl(bobWidgetJson, type);
        } else if (type === "rectangle") {
            widgetTdl = RectangleHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "byte_monitor") {
            widgetTdl = ByteMonitorHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "led") {
            widgetTdl = LEDHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "multi_state_led") {
            widgetTdl = LEDMultiStateHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "meter") {
            widgetTdl = MeterHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "tank" || type === "progressbar") {
            widgetTdl = TankHelper.convertBobToTdl(bobWidgetJson, type);
        } else if (type === "symbol") {
            widgetTdl = SymbolHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "text-symbol") {
            widgetTdl = TextSymbolHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "textupdate") {
            widgetTdl = TextUpdateHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "thermometer") {
            widgetTdl = ThermometerHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "action_button") {
            widgetTdl = ActionButtonHelper.convertBobToTdl(bobWidgetJson, convertBobSuffix);
        } else if (type === "bool_button") {
            widgetTdl = BooleanButtonHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "checkbox") {
            widgetTdl = CheckBoxHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "choice") {
            widgetTdl = ChoiceButtonHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "combo") {
            widgetTdl = ComboBoxHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "radio") {
            widgetTdl = RadioButtonHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "scaledslider" || type === "scrollbar") {
            widgetTdl = ScaledSliderHelper.convertBobToTdl(bobWidgetJson, type);
        } else if (type === "slide_button") {
            widgetTdl = SlideButtonHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "spinner") {
            widgetTdl = SpinnerHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "textentry") {
            widgetTdl = TextEntryHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "image") {
            widgetTdl = ImageHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "xyplot") {
            widgetTdl = XYPlotHelper.convertBobToTdl(bobWidgetJson);
        } else if (type === "embedded" || type === "webbrowser" || type === "navtabs") {
            widgetTdl = EmbeddedDisplayHelper.convertBobToTdl(bobWidgetJson, type, convertBobSuffix);
        } else {
            return undefined;
        }
        this.markAsPhoebus(widgetTdl);
        return widgetTdl;
    };

    /** Widgets of Phoebus that write to their own PV */
    private static readonly controlTypes = [
        "bool_button", "checkbox", "choice", "combo", "radio", "scaledslider", "scrollbar", "slide_button", "spinner", "textentry",
    ];

    /** Controls, LEDs and symbols that react in another way than those of TDM, see "Phoebus Mark" in type_widget_tdl.ts */
    private static readonly markedTypes = [
        "ActionButton", "BooleanButton", "CheckBox", "ChoiceButton", "ComboBox", "LED", "LEDMultiState", "RadioButton", "ScaledSlider", "SlideButton", "Spinner",
        "Symbol", "TextSymbol",
    ];

    private static markAsPhoebus = (widgetTdl: Record<string, any>) => {
        if (this.markedTypes.includes(widgetTdl["type"])) {
            widgetTdl["text"]["phoebus"] = true;
        }
    };

    // ------------------------- texts and numbers -------------------------

    /**
     * The text of an XML element. It is a string, or { _: "true", "$": { use_class: "true" } }
     * if the element has an attribute.
     */
    private static textOf = (element: unknown): string => {
        const text = typeof element === "object" && element !== null ? (element as Record<string, unknown>)["_"] : element;
        return typeof text === "string" ? text : "";
    };

    /**
      * from
      *
      *     [
      *         "MPS Ops"
      *     ]
      *
      * to "MPS Ops"
      */
    static convertBobString = (
        propertyValue: string[] | undefined
    ) => {
        return this.textOf(propertyValue?.[0]);
    };

    /**
     * From
     *
     *          [
     *              {
     *                  "text": [
     *                      "Label 0",
     *                      "Label 1"
     *                  ]
     *              }
     *          ]
     * to ["Label 0", "Label 1"]
     */
    static convertBobStrings = (
        propertyValue: Record<string, string[]>[],
        label: string,
    ) => {
        const data = propertyValue[0]?.[label] ?? [];
        return data.map(this.textOf);
    }

    /**
     * The name of a display file. When a folder is converted, the links must point to the converted files.
     *
     * An .opi file is the older version of a .bob file with the same name. Phoebus opens the new one, and TDM can only read this one.
     * The name can be the default value of a macro: $(FILE=pump.bob)
     */
    static convertBobFileName = (
        propertyValue: string[] | undefined,
        convertBobSuffix: boolean,
    ) => {
        const text = this.convertBobString(propertyValue);
        const [brackets] = /\$[({][^=]*=/.test(text) ? /[)}]*$/.exec(text) ?? [""] : [""];
        const fileName = text.slice(0, text.length - brackets.length).replace(/\.opi$/, ".bob");
        return (convertBobSuffix ? replaceForeignDisplayExtension(fileName) : fileName) + brackets;
    };

    /** The name of a file that is read during the conversion, see convertBobSetting() for its macros */
    static convertBobNameToRead = (propertyValue: string[] | undefined): string => {
        return this.convertBobFileName([this.convertBobSetting(propertyValue)], false);
    };

    /** The text of a number, or of true and false. A macro whose value is not known here can have a default: $(WIDTH=30) */
    private static convertBobSetting = (propertyValue: string[] | undefined): string => {
        const text = this.convertBobString(propertyValue);
        return text.includes("$") ? new Macros([], true).apply(text) : text;
    };

    /**
     * from
     *     [
     *         "30"
     *     ]
     * or [ { _: '0', '$': { use_class: 'true' } } ]
     * to 30
     *
     * `defaultValue` is the default of the property in Phoebus. It is used for a missing or empty element, and
     * for a macro whose value is not known here.
     */
    static convertBobNum = (
        propertyValue: string[] | undefined,
        defaultValue: number = 0,
    ) => {
        const numValue = parseFloat(this.convertBobSetting(propertyValue));
        return isNaN(numValue) ? defaultValue : numValue;
    };

    /**
     * From
     *
     *  [
     *      "false"
     *  ]
     *
     * to false
     *
     * Phoebus also reads "yes", "no", "1", "0" and any upper and lower case. Everything else gives `defaultValue`,
     * the default of the property in Phoebus: a missing or empty element, or a macro, whose value is not known here.
     */
    static convertBobBoolean = (
        propertyValue: string[] | undefined,
        defaultValue: boolean,
    ): boolean => {
        const text = this.convertBobSetting(propertyValue).toLowerCase();
        if (["true", "yes", "1"].includes(text)) {
            return true;
        } else if (["false", "no", "0"].includes(text)) {
            return false;
        } else {
            return defaultValue;
        }
    }

    /**
     * From
     *
     *    [
     *        {
     *            "P": [
     *                "ICS_MPS"
     *            ],
     *            "S": [
     *                "ICS_MPS:TrgCtl"
     *            ]
     *        }
     *    ]
     *
     * to [["P", "ICS_MPS"], ["S", "ICS_MPS:TrgCtl"]]
     *
     * A value can also be the name of a display file.
     */
    static convertBobMacros = (
        propertyValue: Record<string, string[]>[] | undefined,
        convertBobSuffix: boolean,
    ) => {
        const result: [string, string][] = [];
        const data = propertyValue?.[0];
        if (data !== undefined && typeof data !== "string") {
            for (const [key, val] of Object.entries(data)) {
                if (typeof val[0] === "string") {
                    result.push([key, this.convertBobFileName(val, convertBobSuffix)]);
                }
            }
        }
        return result;
    };

    // ------------------------- colors, fonts and styles -------------------------

    static readonly disconnectedColor = `rgba(200, 0, 200, ${200 / 255})`;

    /** The predefined colors of Phoebus. Old files give only their names. */
    private static readonly namedBobColors: Record<string, string> = {
        OK: "rgba(0, 255, 0, 1)",
        MINOR: "rgba(255, 128, 0, 1)",
        MAJOR: "rgba(255, 0, 0, 1)",
        INVALID: "rgba(255, 0, 255, 1)",
        DISCONNECTED: this.disconnectedColor,
        Text: "rgba(0, 0, 0, 1)",
        ActiveText: "rgba(255, 255, 0, 1)",
        Background: "rgba(255, 255, 255, 1)",
        Read_Background: "rgba(240, 240, 240, 1)",
        Write_Background: "rgba(128, 255, 255, 1)",
        Button_Background: "rgba(210, 210, 210, 1)",
        Header_Background: "rgba(77, 77, 77, 1)",
        Header_ForeGround: "rgba(255, 255, 255, 1)",
        On: "rgba(0, 255, 0, 1)",
        Off: "rgba(60, 100, 60, 1)",
        Attention: "rgba(255, 160, 0, 1)",
        STOP: "rgba(255, 0, 0, 1)",
        Grid: "rgba(128, 128, 128, 1)",
        Transparent: "rgba(255, 255, 255, 0)",
    };

    /**
     * From
     *
     * [
     *      {
     *          "color": [
     *              {
     *                  "$": {
     *                      "name": "DISCONNECTED",
     *                      "red": "200",
     *                      "green": "0",
     *                      "blue": "200",
     *                      "alpha": "200"
     *                  }
     *              }
     *          ]
     *      }
     *  ]
     *
     * to "rgba(200, 0, 200, 0.7843137254901961)"
     */
    static convertBobColor = (
        propertyValue: {
            color: {
                "$": {
                    name?: string;
                    red: string,
                    green: string,
                    blue: string,
                    alpha?: string,
                } & Record<string, any>
            }[]
        }[]
    ) => {
        try {
            const data = propertyValue[0]["color"][0]["$"];
            const redStr = data["red"];
            const greenStr = data["green"];
            const blueStr = data["blue"];
            const alphaStr = data["alpha"];
            const red = parseInt(redStr);
            const green = parseInt(greenStr);
            const blue = parseInt(blueStr);
            if (isNaN(red) || isNaN(green) || isNaN(blue)) {
                return this.namedBobColors[data["name"] ?? ""] ?? "rgba(0, 0, 0, 1)";
            }
            let alpha = 1;
            if (alphaStr !== undefined) {
                alpha = parseInt(alphaStr) / 255;
            }
            return "rgba(" + red.toString() + ", " + green.toString() + ", " + blue.toString() + ", " + alpha.toString() + ")";

        } catch (e) {
            Log.error(e);
            return "rgba(0,0,0,0)";
        }
    };

    /** The colors that Phoebus gives to the traces of a plot one after the other */
    private static readonly bobTraceColors = [
        [0, 0, 255], [255, 0, 0], [0, 255, 0], [170, 0, 255], [255, 255, 0], [0, 234, 255], [255, 127, 0], [191, 255, 0],
        [0, 149, 255], [255, 0, 170], [255, 212, 0], [237, 185, 185], [185, 215, 237], [231, 233, 185], [220, 185, 237], [185, 237, 224],
        [143, 35, 35], [35, 98, 143], [143, 106, 35], [107, 35, 143], [79, 143, 35], [0, 0, 0], [115, 115, 115], [204, 204, 204],
    ].map((rgb) => `rgba(${rgb.join(", ")}, 1)`);

    private static convertBobTraceColor = (
        propertyValue: Parameters<typeof BobPropertyConverter.convertBobColor>[0] | undefined,
        traceIndex: number,
    ) => {
        return propertyValue === undefined ? this.bobTraceColors[traceIndex % this.bobTraceColors.length] : this.convertBobColor(propertyValue);
    };

    /**
     * The same color, but fully transparent: "rgba(1, 2, 3, 1)" to "rgba(1, 2, 3,0)"
     */
    static makeTransparent = (rgbaColor: string) => {
        const rgbaColorArray = rgbaColor.split(",");
        rgbaColorArray[3] = "0)";
        return rgbaColorArray.join(",");
    };

    /**
     * From
     *
     *           [
     *               {
     *                   "font": [
     *                       {
     *                           "$": {
     *                               "family": "Libian SC",
     *                               "style": "REGULAR",
     *                               "size": "14.0"
     *                           }
     *                       }
     *                   ]
     *               }
     *           ]
     *
     * to {fontFamily: "Libian SC", fontStyle: "normal", fontWeight: "normal", fontSize: 14}
     *
     * A widget without a font gets the default font of Phoebus.
     */
    static convertBobFont = (propertyValue:
        { font: { "$": { family: string, style: "REGULAR" | "BOLD" | "BOLD_ITALIC" | "ITALIC", size: string } }[] }[] | undefined
    ) => {
        const data = propertyValue?.[0]?.["font"]?.[0]?.["$"];
        const fontSize = Math.round(parseFloat(data?.["size"] ?? ""));
        if (!data?.["family"] || isNaN(fontSize)) {
            return { ...this.defaultBobFont };
        }
        const fontStyleRaw = data["style"];
        let fontStyle = "normal";
        let fontWeight = "normal";
        if (fontStyleRaw === "BOLD") {
            fontWeight = "bold";
        } else if (fontStyleRaw === "BOLD_ITALIC") {
            fontStyle = "italic";
            fontWeight = "bold";
        } else if (fontStyleRaw === "ITALIC") {
            fontStyle = "italic";
        }
        return {
            fontFamily: this.convertBobFontFamily(data["family"]),
            fontWeight: fontWeight,
            fontStyle: fontStyle,
            fontSize: fontSize,
        }
    }

    /** The font "Default" of Phoebus */
    private static readonly defaultBobFont = { fontFamily: "Liberation Sans", fontWeight: "normal", fontStyle: "normal", fontSize: 14 };

    /** Fonts that TDM brings, and others that every computer has or replaces by a similar one */
    private static readonly availableFonts = [
        "Liberation Sans", "IBM Plex Mono", "Courier Prime", "Nimbus Roman", "Inter", "TDM Default", "Arial", "Helvetica", "Times New Roman", "Courier New",
    ].map((family) => family.toLowerCase());

    /**
     * If a font is not installed, or for a general name like "Sans", Phoebus shows a sans-serif font while a browser
     * shows a serif one. So the font gets a substitute that TDM brings. A mono font gets one that is equally wide.
     */
    private static convertBobFontFamily = (family: string) => {
        const name = family.toLowerCase();
        if (this.availableFonts.includes(name)) {
            return family;
        }
        const substitute = name.includes("mono") ? "IBM Plex Mono" : /(^| )serif/.test(name) ? "Nimbus Roman" : "Liberation Sans";
        const isGeneralName = ["sans", "sansserif", "sans-serif", "system", "mono", "monospace", "monospaced", "serif"].includes(name);
        return isGeneralName ? substitute : `"${family}", "${substitute}"`;
    };

    /**
     * From
     *            [
     *                "1"
     *            ]
     * to "center"
     */
    static convertBobAlignment = (propertyValue: string[]) => {
        const numValue = this.convertBobNum(propertyValue);
        if (numValue === 0) {
            return "flex-start";
        } else if (numValue === 1) {
            return "center";
        } else if (numValue === 2) {
            return "flex-end";
        } else {
            return "flex-start";
        }
    }

    /**
     * from
     *     [
     *         "1"
     *     ]
     * to "decimal"
     */
    static convertBobDigitFormat = (propertyValue: string[]) => {
        const numValue = this.convertBobNum(propertyValue);
        if (numValue === 0) {
            return "default";
        } else if (numValue === 1) {
            return "decimal";
        } else if (numValue === 2 || numValue === 3 || numValue === 5) {
            // exponential, engineering, compact
            return "exponential";
        } else if (numValue === 4) {
            return "hexadecimal";
        } else if (numValue === 6) {
            return "string";
        } else {
            return "default";
        }
    }

    static convertBobLineStyle = (
        propertyValue: string[]
    ) => {
        const lineStyleNum = this.convertBobNum(propertyValue);
        if (lineStyleNum === 0) {
            return "solid";
        } else if (lineStyleNum === 1) {
            return "dashed"
        } else if (lineStyleNum === 2) {
            return "dotted"
        } else if (lineStyleNum === 3) {
            return "dash-dot";
        } else if (lineStyleNum === 4) {
            return "dash-dot-dot";
        } else {
            return "solid";
        }
    }

    // ------------------------- geometry -------------------------

    /**
     * From
     *            [
     *                "1"
     *            ]
     * to "rotate(270deg)"
     *
     * We must also change the width, height, top and left of the widget, see swapSizeForRotation()
     */
    static convertBobAngle = (propertyValue: string[]) => {
        const numValue = this.convertBobNum(propertyValue);
        if (numValue === 0) {
            return "rotate(0deg)";
        } else if (numValue === 1) {
            return "rotate(270deg)";
        } else if (numValue === 2) {
            return "rotate(180deg)";
        } else if (numValue === 3) {
            return "rotate(90deg)";
        } else {
            return "rotate(0deg)";
        }
    }

    /**
     * From
     *            [
     *                "55"
     *            ]
     * to "rotate(55deg)"
     */
    static convertBobAngleNum = (propertyValue: string[]) => {
        const numValue = this.convertBobNum(propertyValue);
        return `rotate(${numValue}deg)`
    }

    /**
     * Phoebus gives the size of a widget after its rotation, TDM the size before it. If the widget
     * is turned by 90 or 270 degrees, swap width and height, and keep the center where it is.
     */
    static swapSizeForRotation = (style: { transform: string, left: number, top: number, width: number, height: number }) => {
        if (style.transform.includes("rotate(270deg)") || style.transform.includes("rotate(90deg)")) {
            const { width, height } = style;
            style.width = height;
            style.height = width;
            style.left = style.left + (width - height) / 2;
            style.top = style.top - (width - height) / 2;
        }
    };

    /**
     * Phoebus only shows the lines of a text that fit into the height of the widget, TDM shows all of them. So the text
     * must not be wrapped if there is space for one line only, otherwise its end is shown below the widget.
     *
     * The size must be the one before the rotation, see swapSizeForRotation()
     */
    static unwrapSingleLine = ({ style, text }: { style: { height: number, fontSize: number }, text: { wrapWord: boolean } }) => {
        // the distance of two lines, in units of the font size
        const lineHeight = 1.15;
        if (style.height < 2 * lineHeight * style.fontSize) {
            text.wrapWord = false;
        }
    };

    /**
     * Convert
     *
     * [
     *     {
     *         "point": [
     *             {
     *                 "$": {
     *                     "x": "105.0",
     *                     "y": "0.0"
     *                 }
     *             },
     *             {
     *                 "$": {
     *                     "x": "270.0",
     *                     "y": "30.0"
     *                 }
     *             },
     *             {
     *                 "$": {
     *                     "x": "195.0",
     *                     "y": "195.0"
     *                 }
     *             }
     *         ]
     *     }
     * ]
     *
     * to {pointsX: [105.0, 270.0, 195.0], pointsY: [0.0, 30.0, 195.0]}
     */
    static convertBobPoints = (propertyValue:
        { point: { "$": { x: string, y: string } }[] }[]
    ) => {
        try {
            const result: { pointsX: number[], pointsY: number[] } = { pointsX: [], pointsY: [] };
            const data = propertyValue[0]["point"];
            for (const point of data) {
                const x = parseFloat(point["$"]["x"]);
                const y = parseFloat(point["$"]["y"]);
                result['pointsX'].push(x);
                result['pointsY'].push(y);
            }
            return result;
        } catch (e) {
            return {
                pointsX: [],
                pointsY: [],
            }
        }
    }

    /**
     * From
     * [ "0" ]
     * to {showArrowHead: false, showArrowTail: false}
     */
    static convertBobArrows = (propertyValue: string[]) => {
        const numValue = this.convertBobNum(propertyValue);
        if (numValue === 0) {
            return {
                "showArrowHead": false,
                "showArrowTail": false,
            }
        } else if (numValue === 1) {
            return {
                "showArrowHead": false,
                "showArrowTail": true,
            }

        } else if (numValue === 2) {
            return {
                "showArrowHead": true,
                "showArrowTail": false,
            }

        } else if (numValue === 3) {
            return {
                "showArrowHead": true,
                "showArrowTail": true,
            }
        } else {
            return {
                "showArrowHead": false,
                "showArrowTail": false,
            }
        }
    }

    // ------------------------- buttons and LEDs -------------------------

    /**
     * The color of the text on an LED or a tab. If the text is almost as bright as this, Phoebus shows it in black or white.
     */
    static visibleTextColor = (textColor: string, backgroundColor: string) => {
        const brightnessOf = (color: string) => {
            const [red, green, blue] = rgbaStrToRgbaArray(color);
            return (red * 299 + green * 587 + blue * 114) / 255;
        };
        const backgroundBrightness = brightnessOf(backgroundColor);
        if (Math.abs(brightnessOf(textColor) - backgroundBrightness) >= 350) {
            return textColor;
        }
        return backgroundBrightness > 410 ? "rgba(0, 0, 0, 1)" : "rgba(255, 255, 255, 1)";
    };

    /**
     * Convert
     *
     *            [
     *                {
     *                    "state": [
     *                        {
     *                            "value": [
     *                                "0"
     *                            ],
     *                            "label": [
     *                                "State 1"
     *                            ],
     *                            "color": [
     *                                {
     *                                    "color": [
     *                                        {
     *                                            "$": {
     *                                                "name": "Off",
     *                                                "red": "60",
     *                                                "green": "100",
     *                                                "blue": "60"
     *                                            }
     *                                        }
     *                                    ]
     *                                }
     *                            ]
     *                        },
     *                        {
     *                            "value": [
     *                                "1"
     *                            ],
     *                            "label": [
     *                                "State 2"
     *                            ],
     *                            "color": [
     *                                {
     *                                    "color": [
     *                                        {
     *                                            "$": {
     *                                                "name": "On",
     *                                                "red": "0",
     *                                                "green": "255",
     *                                                "blue": "0"
     *                                            }
     *                                        }
     *                                    ]
     *                                }
     *                            ]
     *                        }
     *                    ]
     *                }
     *            ]
     * to {itemNames: ["State 1", "State 2"], itemValues: [0, 1], itemColors: ["rgba(60, 100, 60, 1)", "rgba(0, 255, 0, 1)"]}
     */
    static convertBobStates = (
        propertyValue: { state: { value: string[], label: string[], color: { color: { "$": { name?: string, red: string, green: string, blue: string, alpha?: string } }[] }[] }[] }[]
    ) => {
        const result: { itemNames: string[], itemValues: number[], itemColors: string[] } = {
            itemNames: [],
            itemValues: [],
            itemColors: [],
        };
        for (const [index, stateData] of (propertyValue[0]?.["state"] ?? []).entries()) {
            // the fallbacks are the defaults in Phoebus
            result["itemNames"].push(stateData["label"] === undefined ? `State ${index + 1}` : this.convertBobString(stateData["label"]));
            result["itemValues"].push(this.convertBobNum(stateData["value"], index));
            result["itemColors"].push(stateData["color"] === undefined ? this.defaultBobStateColor(index) : this.convertBobColor(stateData["color"]));
        }

        return result;
    }

    /** The color that Phoebus gives to a state of a multi-state LED that has none */
    private static defaultBobStateColor = (index: number) => {
        if (index === 0) {
            return "rgba(60, 100, 60, 1)";
        } else if (index === 1) {
            return "rgba(0, 255, 0, 1)";
        } else {
            return `rgba(10, 0, ${Math.min(255, 40 * index)}, 1)`;
        }
    }

    /**
     * from
     *     [
     *         "1"
     *     ]
     * to "Push"
     */
    static convertBobBoolenButtonMode = (propertyValue: any) => {
        const numVal = this.convertBobNum(propertyValue);
        if (numVal === 0) {
            return "Toggle";
        } else if (numVal === 1) {
            return "Push";
        } else if (numVal === 2) {
            return "Push (inverted)";
        } else {
            return "Toggle";
        }
    }

    /**
     * Whether a widget asks before it writes: "true" or "false", or for buttons with two states 0 (never),
     * 1 (always), 2 (only for on) or 3 (only for off). TDM asks each time for 2 and 3.
     *
     * Phoebus also reads "no" and any upper and lower case. Everything else, e.g. a macro, asks.
     */
    static convertBobConfirmDialog = (propertyValue: string[] | undefined): boolean => {
        return !["", "0", "false", "no"].includes(this.convertBobString(propertyValue).trim().toLowerCase());
    }

    /**
     * The password for the confirmation. Without a password the user only has to confirm.
     */
    static convertBobPassword = (propertyValue: string[] | undefined) => {
        const password = this.convertBobString(propertyValue);
        return { confirmOnWriteUsePassword: password !== "", confirmOnWritePassword: password };
    }

    /**
     * Whether a control only shows its value: it is disabled, or TDM would write something else than Phoebus.
     */
    static isBobDisabled = (bobWidgetJson: Record<string, any>): boolean => {
        return this.isNeverEnabled(bobWidgetJson) || this.findWriteObstacle(bobWidgetJson) !== undefined;
    };

    /** Whether the user can never operate the widget. A widget with a rule for this property is converted as an enabled one. */
    static isNeverEnabled = (bobWidgetJson: Record<string, any>): boolean => {
        return !this.convertBobBoolean(bobWidgetJson["enabled"], true);
    };

    /** Why TDM cannot write what this control writes in Phoebus, undefined if it can. */
    static findWriteObstacle = (bobWidgetJson: Record<string, any>): string | undefined => {
        // TDM cannot give a widget another PV while the display is open
        if (BobRuleConverter.hasRuleFor(bobWidgetJson, "pv_name")) return 'TDM has no rule for "pv_name"';
        const limits = this.convertBobBoolean(bobWidgetJson["limits_from_pv"], true) ? [] : ["minimum", "maximum"];
        const settings = ["bit", "mode", "format", "items_from_pv", "increment", "limits_from_pv", ...limits];
        const setting = settings.find((name) => this.isOpenSetting(bobWidgetJson[name]));
        if (setting !== undefined) return `"${setting}" depends on a macro from outside`;
        // the numbers of FormatOption in Phoebus: a text means hours, degrees or a binary number there
        return [8, 9, 10].includes(this.convertBobNum(bobWidgetJson["format"])) ? "TDM cannot read a number in this format" : undefined;
    };

    /** Whether a setting still has a macro, which is only known when the display is open. See BobMacroReplacer */
    static isOpenSetting = (propertyValue: string[] | undefined): boolean => this.convertBobString(propertyValue).includes("$");

    /**
     * Nothing is written to a PV name in brackets, a calculation. The name of a local PV has its initial value behind it,
     * which cannot be inside of brackets, so the widget itself gets a mark.
     */
    static protectDisabledPv = (bobWidgetJson: Record<string, any>, tdl: { channelNames: string[], text: { disabled?: boolean } }) => {
        const [channelName] = tdl["channelNames"];
        if (!channelName || !this.isBobDisabled(bobWidgetJson)) {
            return;
        }
        if (/^(loc|glb):|\[/.test(channelName)) {
            tdl["text"]["disabled"] = true;
        } else {
            tdl["channelNames"][0] = `[${channelName}]`;
        }
    };

    /**
     * Whether a PV name stands for a local PV that holds a text: loc://a = "On"
     */
    static isLocalTextPv = (channelName: string | undefined): boolean => {
        return /^loc:\/\/.* = ".*"$/.test(channelName ?? "");
    };

    /**
     * Phoebus breaks the text of a button into lines if there is space for them. TDM shows either these or the
     * line breaks of the text. Of a line or a word that is too long Phoebus shows the start, TDM would show the middle.
     *
     * @param usedWidth the part of the width that the text cannot have
     */
    static wrapButtonTexts = (
        tdl: { style: { width: number, height: number, fontSize: number }, text: { wrapWord: boolean, horizontalAlign: string } },
        texts: string[],
        usedWidth: number = 0,
    ) => {
        const { style, text } = tdl;
        text["wrapWord"] = !texts.some((buttonText) => buttonText.includes("\n"));
        this.unwrapSingleLine(tdl);
        // the length of a macro is not known
        const parts = texts.filter((buttonText) => !buttonText.includes("$")).flatMap((buttonText) => buttonText.split(text["wrapWord"] ? " " : "\n"));
        if (parts.some((part) => estimateTextWidth(part, style["fontSize"]) > style["width"] - usedWidth)) {
            text["horizontalAlign"] = "flex-start";
        }
    };

    /**
     * The color of the text on a Boolean button or a choice button. Phoebus ignores the one in the file and takes white,
     * black or dark grey, whichever can be read on the color of the button.
     */
    static calcBobButtonTextColor = (buttonColor: string): string => {
        const [red, green, blue] = rgbaStrToRgbaArray(buttonColor);
        const brightness = (0.3 * red + 0.59 * green + 0.11 * blue) / 255;
        return brightness < 0.455 ? "rgba(255, 255, 255, 1)" : brightness < 0.595 ? "rgba(0, 0, 0, 1)" : "rgba(51, 51, 51, 1)";
    };

    /** A disconnected Boolean or slide button shows its OFF color at 40% opacity. */
    static calcBobButtonFallbackColor = (offColor: string): string => {
        const [red, green, blue, opacity] = rgbaStrToRgbaArray(offColor);
        return rgbaArrayToRgbaStr([red, green, blue, opacity * 0.4]);
    };

    /** Phoebus draws a selected choice button darker than its color, so that it differs from the others with the same color. */
    static calcBobSelectedColor = (buttonColor: string): string => {
        const [red, green, blue, opacity] = rgbaStrToRgbaArray(buttonColor);
        return `rgba(${[red, green, blue].map((value) => Math.round(value * 0.87)).join(", ")}, ${opacity / 100})`;
    };

    /** The rule that makes the value of a PV the text of an action button */
    static showPvValueAsText = (channelName: string) => {
        return { id: uuidv4(), boolExpression: "true", propertyName: "Text", propertyValue: `[${stripIaDeclaration(channelName)}]` };
    };

    /**
     * The rule that changes a setting of a button while the button is on in Phoebus: its bit is set, or without a bit
     * number the whole part of the value is not 0.
     */
    static changeWhenOn = (tdl: { channelNames: string[], text: { bit: number } }, propertyName: string, propertyValue: string) => {
        const channelName = tdl["channelNames"][0];
        const bit = tdl["text"]["bit"];
        if (!channelName || bit > 31) {
            return [];
        }
        const isOn = truthOf(BobExpressionParser.parse(bit < 0 ? "abs(pv0) >= 1" : `pvInt0 & ${2 ** bit}`, [stripIaDeclaration(channelName)]));
        return [{ id: uuidv4(), boolExpression: isOn.text, propertyName, propertyValue }];
    };

    /**
     * Without a bit number, a button in Phoebus is on for every value but 0. In TDM only 1 is on, any other
     * number gives the fallback color.
     */
    static convertBobWholeValue = (tdl: { channelNames: string[], itemColors: string[], text: { bit: number } }) => {
        return tdl["text"]["bit"] < 0 ? this.changeWhenOn(tdl, "Fallback Color", tdl["itemColors"][1]) : [];
    };

    // ------------------------- actions -------------------------

    /**
     * Convert
     *
     * [
     *   {
     *      action: [
     *                 ... each action
     *              ]
     *   }
     * ]
     *
     * to each-action[]
     *
     */
    static convertBobActions = (propertyValue: any, convertBobSuffix: boolean) => {
        const result: any[] = [];
        for (const actionData of propertyValue[0]?.["action"] ?? []) {
            // old files have the types in upper case, and other names for some of them
            const type = actionData["$"]["type"].toLowerCase();
            if (type === "open_display" || type === "open_opi_in_view" || type === "open_phoebus") {
                result.push(this.convertBobAction_open_display(actionData, convertBobSuffix));
            } else if (type === "write_pv") {
                result.push(this.convertBobAction_write_pv(actionData));
            } else if (type === "command" || type === "execute_cmd") {
                result.push(this.convertBobAction_command(actionData));
            } else if (type === "open_webpage") {
                result.push(this.convertBobAction_open_webpage(actionData));
            } else if (type === "close_display") {
                result.push(this.convertBobAction_close_display(actionData));
            } else if (type === "execute" || type === "execute_pythonscript" || type === "execute_javascript") { // execute script, not in tdm
                result.push(this.convertBobAction_execute(actionData));
            } else if (type === "open_file") {
                result.push(this.convertBobAction_open_file(actionData, convertBobSuffix));
            } else {
                Log.warn("Skip converting Phoebus action", type);
                // without its place in the menu, a click on the button would run the only other action at once
                result.push(this.createMissingAction(`${this.convertBobString(actionData["description"])} (${type})`));
            }
        }
        return result;
    }

    /**
     * Convert
     *
     * {
     *      "$": {
     *          "type": "open_display"
     *      },
     *      "description"?: [
     *          "Open Display 111"
     *      ],
     *      "file": [
     *          "abc.tdl"
     *      ],
     *      "macros"?: [
     *          {
     *              "a": [
     *                  "b"
     *              ],
     *              "c": [
     *                  "d"
     *              ]
     *          }
     *      ],
     *      "target": [
     *          "tab"
     *      ],
     *      "name"?: [
     *          "def"
     *      ]
     * }
     *
     * to {    type: "OpenDisplay",
     *         label: "Open Display 111",
     *         fileName: "abc.tdl",
     *         externalMacros: [["a", "b"], ["c", "d"]],
     *         useParentMacros: true,
     *         openInSameWindow: false, // true if the target is "replace"
     *    }
     */
    static convertBobAction_open_display = (
        propertyValue: {
            "$": {
                "type": "open_display"
            },
            description?: string[],
            file?: string[],
            path?: string[], // instead of the file in old files
            macros?: Record<string, string[]>[],
            target?: string[], // "tab", "replace", "window"
            replace?: string[], // instead of the target in old files
            mode?: string[], // instead of the target in old files
            name?: string[], // the pane in which Phoebus opens the display, not in tdm
        },
        convertBobSuffix: boolean
    ) => {
        const label = this.convertBobString(propertyValue["description"]) || "Open Display";
        const externalMacros = this.convertBobMacros(propertyValue["macros"], convertBobSuffix);
        const openInSameWindow = this.convertBobTarget(propertyValue);
        const fileName = this.convertBobFileName(propertyValue["file"] ?? propertyValue["path"], convertBobSuffix);

        return {
            type: "OpenDisplay",
            label: label,
            fileName: fileName,
            externalMacros: externalMacros,
            useParentMacros: true,
            openInSameWindow: openInSameWindow,
        }
    }

    /**
     * Whether a display opens in the same window. This is the default in Phoebus. Old files have a number
     * in <replace> (0: tab, 1: same window, 2: new window) or <mode> (0: same window) instead of the <target>.
     */
    private static convertBobTarget = (
        propertyValue: { target?: string[], replace?: string[], mode?: string[] }
    ): boolean => {
        if (propertyValue["target"] !== undefined) {
            return this.convertBobString(propertyValue["target"]).toLowerCase() === "replace";
        } else if (propertyValue["replace"] !== undefined) {
            return !["0", "2"].includes(this.convertBobString(propertyValue["replace"]));
        } else {
            return this.convertBobNum(propertyValue["mode"]) === 0;
        }
    }

    /**
     * From
     *
     *  {
     *       "$": {
     *           "type": "write_pv"
     *       },
     *       "description": [
     *           "Write PV 111"
     *       ],
     *       "pv_name": [
     *           "val1"
     *       ],
     *       "value": [
     *           "0"
     *       ]
     *   }
     *
     * to {
     *       type: "WritePV",
     *       label: "Write PV 111",
     *       channelName: "val1",
     *       channelValue: "0",
     *       confirmOnWrite: false,
     *       confirmOnWriteUsePassword: false,
     *       confirmOnWritePassword: "",
     *   }
     *
     * The confirmation and the password are assigned later
     */
    static convertBobAction_write_pv = (
        propertyValue: {
            "$": {
                "type": "write_pv"
            },
            description?: string[],
            pv_name: string[],
            value: string[],
        }
    ) => {
        const label = this.convertBobString(propertyValue["description"]) || "Write PV";
        // the initial value of a local PV is not a part of the name
        const channelName = stripIaDeclaration(convertBobPvName(this.convertBobString(propertyValue["pv_name"])));
        const channelValue = this.convertBobString(propertyValue["value"]);

        return {
            type: "WritePV",
            label: label,
            channelName: channelName,
            channelValue: channelValue,
            confirmOnWrite: false,
            confirmOnWriteUsePassword: false,
            confirmOnWritePassword: "",
        }
    }

    /**
     * From
     *  {
     *      "$": {
     *          "type": "command"
     *      },
     *      "description": [
     *          "Execute Command 111"
     *      ],
     *      "command": [
     *          "abcd"
     *      ]
     *  }
     * to
     *   {
     *       type: "ExecuteCommand",
     *       label: "Execute Command 111",
     *       command: "abcd",
     *       confirmOnWrite: false,
     *       confirmOnWriteUsePassword: false,
     *       confirmOnWritePassword: "",
     *    }
     */
    static convertBobAction_command = (
        propertyValue: {
            "$": {
                "type": "command"
            },
            description?: string[],
            command: string[],
            command_directory?: string[], // only in old files
        }
    ) => {
        const label = this.convertBobString(propertyValue["description"]) || "Execute Command";
        const directory = this.convertBobString(propertyValue["command_directory"]);
        const commandInDirectory = this.convertBobString(propertyValue["command"]);
        const command = ["", "$(opi.dir)", "$(user.home)"].includes(directory) ? commandInDirectory : `${directory}/${commandInDirectory}`;

        return {
            type: "ExecuteCommand",
            label: label,
            command: command,
            confirmOnWrite: false,
            confirmOnWriteUsePassword: false,
            confirmOnWritePassword: "",
        }
    }

    /**
     * From
     *
     *     {
     *         "$": {
     *             "type": "open_webpage"
     *         },
     *         "description": [
     *             "Open Web Page 111"
     *         ],
     *         "url": [
     *             "abc"
     *         ]
     *     }
     * to {
     *       type: "OpenWebPage",
     *       label: "Open Web Page 111",
     *       url: "abc",
     *    }
     */
    static convertBobAction_open_webpage = (
        propertyValue: {
            "$": {
                "type": "open_webpage"
            },
            description?: string[],
            url?: string[],
            hyperlink?: string[], // instead of the url in old files
        }
    ) => {
        const label = this.convertBobString(propertyValue["description"]) || "Open Web Page";
        const url = this.convertBobString(propertyValue["url"] ?? propertyValue["hyperlink"]);

        return {
            type: "OpenWebPage",
            label: label,
            url: url,
        }
    }

    /**
     * Convert
     *
     *     {
     *         "$": {
     *             "type": "execute"
     *         },
     *         "description": [
     *             "Execute Script"
     *         ],
     *         "script": [
     *             {
     *                 "$": {
     *                     "file": "EmbeddedPy"
     *                 },
     *                 "text": [
     *                     "# Embedded python script\nfrom org.csstudio.display.builder.runtime.script import PVUtil, ScriptUtil\nprint 'Hello'\n# widget.setPropertyValue('text', PVUtil.getString(pvs[0]))"
     *                 ]
     *             }
     *         ]
     *     }
     *
     * to an action that does nothing
     */
    static convertBobAction_execute = (
        propertyValue: any
    ) => {
        return this.createMissingAction(`${this.convertBobString(propertyValue["description"])} (Execute Script)`);
    }

    /** An action that does nothing, in the place of one that TDM does not have */
    static createMissingAction = (label: string): type_action_executecommand_tdl => ({
        type: "ExecuteCommand",
        label: `${label} not available`,
        command: "",
        confirmOnWrite: false,
        confirmOnWriteUsePassword: false,
        confirmOnWritePassword: "",
    });

    /**
     * Convert
     *
     *     {
     *         "$": {
     *             "type": "open_file"
     *         },
     *         "description": [
     *             "Open File"
     *         ],
     *         "file": [
     *             "abc"
     *         ]
     *     }
     *
     * to an OpenDisplay if TDM can show the file, otherwise to an action that does nothing
     */
    static convertBobAction_open_file = (
        propertyValue: any,
        convertBobSuffix: boolean,
    ) => {
        const fileName = this.convertBobFileName(propertyValue["file"] ?? propertyValue["path"], convertBobSuffix);
        if (/\.(bob|plt|tdl)$/i.test(fileName)) {
            return {
                type: "OpenDisplay",
                label: this.convertBobString(propertyValue["description"]) || "Open File",
                fileName: fileName,
                externalMacros: [],
                useParentMacros: false,
                openInSameWindow: false,
            };
        }

        return this.createMissingAction(`${this.convertBobString(propertyValue["description"])} (Open File)`);
    }

    /**
     * Convert
     *
     *     {
     *         "$": {
     *             "type": "close_display"
     *         },
     *         "description": [
     *             "Close Display"
     *         ]
     *     }
     *
     * to { type: "CloseDisplayWindow", label: "Close Display", quitTDM: false }
     */
    static convertBobAction_close_display = (propertyValue: { description?: string[] }) => {
        return {
            type: "CloseDisplayWindow",
            label: this.convertBobString(propertyValue["description"]) || "Close Display",
            quitTDM: false,
        };
    };

    // ------------------------- groups, tabs and embedded displays -------------------------

    /**
     * Convert ["1"] to true or false
     *
     * The true/false is for tdl["text"]["showBox"]
     */
    static convertBobGroupStyle = (
        propertyValue: string[]
    ) => {
        const numVal = this.convertBobNum(propertyValue);
        if (numVal === 3) {
            return false;
        } else {
            return true;
        }
    }

    /**
     * Convert
     *
     *    [
     *          {
     *              "tab": [
     *                  {
     *                      "name": [
     *                          "Tab 1"
     *                      ],
     *                      "children": [
     *                          "\n        "
     *                      ]
     *                  },
     *                  {
     *                      "name": [
     *                          "Tab 2"
     *                      ],
     *                      "children": [
     *                          {
     *                              "widget": [
     *                                  {
     *                                      "$": {
     *                                          "type": "text-symbol",
     *                                          "version": "2.0.0"
     *                                      },
     *                                      "name": [
     *                                          "Text Symbol_1"
     *                                      ],
     *                                      "x": [
     *                                          "118"
     *                                      ],
     *                                      "y": [
     *                                          "89"
     *                                      ],
     *                                      "width": [
     *                                          "135"
     *                                      ],
     *                                      "height": [
     *                                          "60"
     *                                      ]
     *                                  }
     *                              ]
     *                          }
     *                      ]
     *                  }
     *              ]
     *          }
     *      ]
     * to {itemNames: ["Tab 1", "Tab 2"], widgetKeys: [[], ["TextSymbol_xxx"]], widgetsTdl: {"TextSymbol_xxx": widgetTdl}}
     */
    static convertBobTabsTabs = async (
        propertyValue: {
            tab: {
                name: string[],
                children: { widget: Record<string, any>[] }[]
            }[]
        }[],
        fullTdlFileName: string,
        convertBobSuffix: boolean,
        openFileNames: string[],
    ) => {
        const tabsData = propertyValue[0]?.["tab"] ?? [];
        const result: { itemNames: string[], widgetKeys: string[][], widgetsTdl: Record<string, any> } = {
            itemNames: [], // ["tab-1", "tab-2"]
            widgetsTdl: {}, // list of widget tdls
            widgetKeys: [], // [["TextUpdate-xxx", "TextUpdate-xxx"], ["TextUpdate-xxx", "TextUpdate-xxx"]]
        };
        for (const [index, tabData] of tabsData.entries()) {
            const widgetsData = tabData["children"]?.[0]?.["widget"] ?? [];
            const widgetsTdl = await this.convertBobWidgets(widgetsData, fullTdlFileName, convertBobSuffix, openFileNames);
            result["itemNames"].push(tabData["name"] === undefined ? `Tab ${index + 1}` : this.convertBobString(tabData["name"]));
            Object.assign(result["widgetsTdl"], widgetsTdl);
            result["widgetKeys"].push(Object.keys(widgetsTdl));
        }
        return result;
    }

    /**
     * From
     *
     *      [
     *           {
     *               "tab": [
     *                   {
     *                       "name": [
     *                           "Tab 1"
     *                       ],
     *                       "file": [
     *                           "abc"
     *                       ],
     *                       "macros": [
     *                           {
     *                               "a": [
     *                                   "b"
     *                               ],
     *                               "c": [
     *                                   "d"
     *                               ]
     *                           }
     *                       ],
     *                       "group_name": [
     *                           ""
     *                       ]
     *                   },
     *                   {
     *                       "name": [
     *                           "Tab 2"
     *                       ],
     *                       "file": [
     *                           "def"
     *                       ],
     *                       "macros": [
     *                           "\n        "
     *                       ],
     *                       "group_name": [
     *                           ""
     *                       ]
     *                   }
     *               ]
     *           }
     *       ]
     *
     * to {itemNames: ["Tab 1", "Tab 2"], tdlFileNames: ["abc", "def"], itemMacros: [[["a", "b"], ["c", "d"]], []]}
     */
    static convertBobNavTabsTabs = (
        propertyValue: {
            tab: {
                name: string[],
                file: string[],
                group_name: string[],
                macros: Record<string, string[]>[]
            }[]
        }[],
        convertBobSuffix: boolean,
    ) => {
        const tabsData = propertyValue[0]?.["tab"] ?? [];
        const result: { itemNames: string[], tdlFileNames: string[], itemMacros: [string, string][][] } = {
            itemNames: [], // ["tab-1", "tab-2"]
            tdlFileNames: [], // ["file1.tdl", "file2.tdl"]
            itemMacros: [], // [[["A", "Ring"], ["B", "Linac"]], [["A", "Ring"], ["B", "Linac"]]]
        };
        for (const [index, tabData] of tabsData.entries()) {
            result["itemNames"].push(tabData["name"] === undefined ? `Tab ${index + 1}` : this.convertBobString(tabData["name"]));
            result["tdlFileNames"].push(this.convertBobFileName(tabData["file"], convertBobSuffix));
            result["itemMacros"].push(this.convertBobMacros(tabData["macros"], convertBobSuffix));
        }
        return result;
    }

    /**
     * Convert ["1"] to "fit"
     *
     * 0 is no change, 1 resizes the content, 2 resizes the widget, 3 stretches the content, and 4 crops it.
     * The widget has the size of its content in files with 2.
     */
    static convertBobEmbeddedDisplayResize = (
        propertyValue: string[]
    ) => {
        const numVal = this.convertBobNum(propertyValue);
        if (numVal === 0) {
            return "none";
        } else if (numVal === 1) {
            return "fit";
        } else if (numVal === 2) {
            return "none";
        } else if (numVal === 3) {
            return "fit";
        } else if (numVal === 4) {
            return "crop";
        } else {
            return "fit";
        }
    }

    /**
     * Convert
     *
     * [
     *      {
     *          "instance": [
     *              {
     *                  "macros": [
     *                      {
     *                          "a": [
     *                              "b"
     *                          ],
     *                          "c": [
     *                              "d"
     *                          ]
     *                      }
     *                  ]
     *              },
     *              {
     *                  "macros": [
     *                      {
     *                          "aa": [
     *                              "bb"
     *                          ],
     *                          "cc": [
     *                              "dd"
     *                          ]
     *                      }
     *                  ]
     *              }
     *          ]
     *      }
     *  ]
     *
     * to [[["a", "b"], ["c", "d"]], [["aa", "bb"], ["cc", "dd"]]]
     */
    static convertBobTemplateInstances = (
        propertyValue: { instance: { macros: Record<string, string[]>[] }[] }[],
        convertBobSuffix: boolean,
    ) => {
        const instancesData = propertyValue[0]?.["instance"] ?? [];
        const result: [string, string][][] = [];
        for (const instanceData of instancesData) {
            const macrosData = instanceData["macros"];
            result.push(this.convertBobMacros(macrosData, convertBobSuffix));
        }
        return result;
    }

    // ------------------------- stripchart -------------------------

    /**
     * The name of a trace. By default this is a macro for the name of its PV, "$(traces[0].y_pv)".
     */
    private static convertBobTraceName = (
        propertyValue: string[] | undefined,
        tracesData: { x_pv?: string[], y_pv?: string[] }[],
        traceIndex: number,
    ): string => {
        const name = propertyValue === undefined ? `$(traces[${traceIndex}].y_pv)` : this.convertBobString(propertyValue);
        return name.replace(/\$[({]traces\[(\d+)\]\.(x_pv|y_pv)[)}]/g, (_, index: string, pv: "x_pv" | "y_pv") => {
            return this.convertBobString(tracesData[Number(index)]?.[pv]).trim();
        });
    };

    /**
     * Convert
     *
     *  [
     *       {
     *           "trace": [
     *               {
     *                   "name": [
     *                       "$(traces[0].y_pv)"
     *                   ],
     *                   "y_pv": [
     *                       "val1"
     *                   ],
     *                   "axis": [
     *                       "0"
     *                   ],
     *                   "trace_type": [
     *                       "2"
     *                   ],
     *                   "color": [
     *                       {
     *                           "color": [
     *                               {
     *                                   "$": {
     *                                       "red": "0",
     *                                       "green": "0",
     *                                       "blue": "255"
     *                                   }
     *                               }
     *                           ]
     *                       }
     *                   ],
     *                   "line_width": [
     *                       "2"
     *                   ],
     *                   "point_type": [
     *                       "0"
     *                   ],
     *                   "point_size": [
     *                       "10"
     *                   ],
     *                   "visible": [
     *                       "true"
     *                   ]
     *               }
     *           ]
     *       }
     *   ]
     *
     * to
     *     {
     *          "label": "val1",
     *          "channelName": "val1",
     *          "valMin": -100.10000000000001,
     *          "valMax": 1101.1,
     *          "lineWidth": 2,
     *          "lineColor": "rgba(0,0,255,1)",
     *          "show": true,
     *          "bufferSize": 50000,
     *          "displayScale": "Linear",
     *          "axis": 0,
     *          "xData": [],
     *          "yData": [],
     *          "ticksInfo": {...}
     *      }
     */
    static convertBobStripchartTraces = (
        propertyValue: {
            trace: {
                name: string[],
                y_pv: string[],
                axis: string[],
                trace_type: string[],
                color: { color: { "$": { name?: string, red: string, green: string, blue: string, alpha?: string } }[] }[],
                line_width: string[],
                point_type: string[],
                point_size: string[],
                visible: ("true" | "false")[],
            }[]
        }[]
    ) => {
        const tracesData = propertyValue[0]?.["trace"] ?? [];
        const result: any[] = [];
        for (const [index, traceData] of tracesData.entries()) {
            const label = this.convertBobTraceName(traceData["name"], tracesData, index);
            const channelName = this.convertBobString(traceData["y_pv"]).trim();
            const lineWidth = this.convertBobNum(traceData["line_width"], 2);
            const lineColor = this.convertBobTraceColor(traceData["color"], index);
            const show = this.convertBobBoolean(traceData["visible"], true);
            const axis = this.convertBobNum(traceData["axis"]);
            result.push(
                {
                    "label": label,
                    "channelName": channelName, // additional data, will be removed later
                    "valMin": -100.10000000000001, // will be determined in axis
                    "valMax": 1101.1, // will be determined in axis
                    "lineWidth": lineWidth,
                    "lineColor": lineColor,
                    "show": show,
                    "bufferSize": 50000,
                    "displayScale": "Linear", // will be determined in axis
                    "axis": axis, // additional data, will be removed later
                    "xData": [],
                    "yData": [],
                    "ticksInfo": structuredClone(defaultDataViewerTicksInfo),
                }
            )
        }
        return result;
    }

    /**
     * Convert
     *
     *          [
     *              {
     *                  "y_axis": [
     *                      {
     *                          "title": [
     *                              "Y"
     *                          ],
     *                          "autoscale": [
     *                              "false"
     *                          ],
     *                          "log_scale": [
     *                              "false"
     *                          ],
     *                          "minimum": [
     *                              "22.0"
     *                          ],
     *                          "maximum": [
     *                              "100.0"
     *                          ],
     *                          "show_grid": [
     *                              "false"
     *                          ],
     *                          "visible": [
     *                              "true"
     *                          ],
     *                          "color": [
     *                              {
     *                                  "color": [
     *                                      {
     *                                          "$": {
     *                                              "name": "Text",
     *                                              "red": "0",
     *                                              "green": "0",
     *                                              "blue": "0"
     *                                          }
     *                                      }
     *                                  ]
     *                              }
     *                          ]
     *                      }
     *                  ]
     *              }
     *          ]
     * to {
     *       title: "Y",
     *       valMin: 22.0,
     *       valMax: 100.0,
     *       displayScale: "Linear"
     *    }
     */
    static convertBobStripchartYAxes = (
        propertyValue: {
            y_axis: {
                title: string[],
                autoscale: string[],
                log_scale: ("true" | "false")[],
                minimum: string[],
                maximum: string[],
                show_grid: string[],
                visible: string[],
                color: any
            }[]
        }[]
    ) => {
        const result: { title: string, valMin: number, valMax: number, displayScale: "Log10" | "Linear" }[] = [];
        const axesData = propertyValue[0]?.["y_axis"] ?? [];
        for (const axisData of axesData) {
            const valMin = this.convertBobNum(axisData["minimum"]);
            const valMax = this.convertBobNum(axisData["maximum"], 100);
            const displayScale = this.convertBobBoolean(axisData["log_scale"], false) === true ? "Log10" : "Linear";
            result.push({
                title: this.convertBobString(axisData["title"]),
                valMin: valMin,
                valMax: valMax,
                displayScale: displayScale,
            })
        }
        return result;
    }

    // ------------------------- data browser -------------------------

    /**
     * Convert [ { red: ["255"], green: ["0"], blue: ["0"] } ] to "rgba(255, 0, 0, 1)"
     */
    static convertBobDataBrowserColor = (propertyValue: { red?: string[], green?: string[], blue?: string[] }[]) => {
        const { red, green, blue } = propertyValue[0];
        return `rgba(${[red, green, blue].map((value) => this.convertBobNum(value)).join(", ")}, 1)`;
    };

    /**
     * Convert ["Liberation Sans|14|1"], a font with its size and its style: 0 regular, 1 bold, 2 italic, 3 both
     */
    static convertBobDataBrowserFont = (propertyValue: string[]) => {
        const [family, size, style] = this.convertBobString(propertyValue).split("|");
        const styles = ["REGULAR", "BOLD", "ITALIC", "BOLD_ITALIC"] as const;
        return this.convertBobFont([{ font: [{ "$": { family, size, style: styles[Number(style)] ?? "REGULAR" } }] }]);
    };

    /** The data browser of Phoebus gives the first unused color to a PV that has none */
    private static readonly bobDataBrowserColors = [
        [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 128, 0], [0, 255, 128], [128, 0, 255],
        [255, 255, 0], [0, 255, 255], [255, 0, 255], [128, 255, 0], [0, 128, 255], [255, 0, 128],
    ].map((rgb) => `rgba(${rgb.join(", ")}, 1)`);

    /**
     * Convert
     *
     *   [
     *       {
     *           "axis": [
     *               {
     *                   "visible": [
     *                       "true"
     *                   ],
     *                   "name": [
     *                       "Value 1"
     *                   ],
     *                   "use_axis_name": [
     *                       "false"
     *                   ],
     *                   "use_trace_names": [
     *                       "true"
     *                   ],
     *                   "right": [
     *                       "false"
     *                   ],
     *                   "color": [
     *                       {
     *                           "red": [
     *                               "0"
     *                           ],
     *                           "green": [
     *                               "0"
     *                           ],
     *                           "blue": [
     *                               "0"
     *                           ]
     *                       }
     *                   ],
     *                   "min": [
     *                       "336.5"
     *                   ],
     *                   "max": [
     *                       "342.5"
     *                   ],
     *                   "grid": [
     *                       "false"
     *                   ],
     *                   "autoscale": [
     *                       "false"
     *                   ],
     *                   "log_scale": [
     *                       "false"
     *                   ]
     *               }
     *           ]
     *       },
     *       ...
     *   ]
     *
     * to an array of type_yAxis subset in DataViewer,
     *   {
     *       valMin: number,
     *       valMax: number,
     *       displayScale: "Log10" | "Linear",
     *   }[]
     */
    static convertBobDataBrowserAxes = (
        propertyValue: {
            axis: {
                visible: ("true" | "false")[],
                name: string[],
                use_axis_name: ("true" | "false")[],
                use_trace_names: ("true" | "false")[],
                right: ("true" | "false")[],
                color: { red: string, green: string, blue: string }[],
                min: string[],
                max: string[],
                grid: ("true" | "false")[],
                autoscale: ("true" | "false")[],
                log_scale: ("true" | "false")[],
            }[]
        }[]
    ) => {
        const result: {
            valMin: number,
            valMax: number,
            displayScale: "Log10" | "Linear",
        }[] = [];

        for (const axisData of propertyValue[0]?.["axis"] ?? []) {
            result.push({
                valMin: this.convertBobNum(axisData["min"]),
                valMax: this.convertBobNum(axisData["max"], 10),
                displayScale: this.convertBobBoolean(axisData["log_scale"], false) === true ? "Log10" : "Linear",
            });
        }
        return result;
    }

    /**
     * Convert
     *
     *   [
     *       {
     *           "pv": [
     *               {
     *                   "display_name": [
     *                       "aaa"
     *                   ],
     *                   "visible": [
     *                       "true"
     *                   ],
     *                   "name": [
     *                       "val1"
     *                   ],
     *                   "axis": [
     *                       "0"
     *                   ],
     *                   "color": [
     *                       {
     *                           "red": [
     *                               "255"
     *                           ],
     *                           "green": [
     *                               "0"
     *                           ],
     *                           "blue": [
     *                               "0"
     *                           ]
     *                       }
     *                   ],
     *                   "trace_type": [
     *                       "AREA"
     *                   ],
     *                   "linewidth": [
     *                       "2"
     *                   ],
     *                   "line_style": [
     *                       "SOLID"
     *                   ],
     *                   "point_type": [
     *                       "NONE"
     *                   ],
     *                   "point_size": [
     *                       "2"
     *                   ],
     *                   "waveform_index": [
     *                       "0"
     *                   ],
     *                   "period": [
     *                       "0.0"
     *                   ],
     *                   "ring_size": [
     *                       "5000"
     *                   ],
     *                   "request": [
     *                       "OPTIMIZED"
     *                   ],
     *                   "archive": [
     *                       {
     *                           "name": [
     *                               "Accelerator"
     *                           ],
     *                           "url": [
     *                               "jdbc:oracle:thin:@(DESCRIPTION=(LOAD_BALANCE=OFF)(FAILOVER=ON)(ADDRESS=(PROTOCOL=TCP)(HOST=snsappa.sns.ornl.gov)(PORT=1610))(ADDRESS=(PROTOCOL=TCP)(HOST=snsappb.sns.ornl.gov)(PORT=1610))(CONNECT_DATA=(SERVICE_NAME=prod_controls)))"
     *                           ],
     *                           "key": [
     *                               "1"
     *                           ]
     *                       },
     *                       {
     *                           "name": [
     *                               "Instruments"
     *                           ],
     *                           "url": [
     *                               "jdbc:oracle:thin:@snsoroda-scan.sns.gov:1521/scprod_controls"
     *                           ],
     *                           "key": [
     *                               "2"
     *                           ]
     *                       }
     *                   ]
     *               }
     *           ]
     *       }
     *   ]
     *
     * to a subset of type_yAxis in DataViewer, together with the name of the PV and the index of its axis
     */
    static convertBobDataBrowserPvlist = (
        propertyValue: {
            pv: {
                display_name: string[],
                visible: string[],
                name: string[],
                axis: string[],
                color?: { red: string[], green: string[], blue: string[] }[],
                trace_type: string[],
                linewidth: string[],
                line_style: string[],
                point_type: string[],
                point_size: string[],
                waveform_index: string[],
                period: string[],
                ring_size: string[],
                request: string[],
                archive: { name: string[], url: string[], key: string[] }[],
            }[]
        }[]
    ) => {
        const result: {
            label: string,
            lineWidth: number,
            lineColor: string,
            show: boolean,
            bufferSize: number,
            // additional data, will be removed
            channelName: string,
            axisIndex: number,
        }[] = [];

        for (const pvData of propertyValue[0]?.["pv"] ?? []) {
            const channelName = this.convertBobString(pvData["name"]);
            const label = this.convertBobString(pvData["display_name"]) || channelName;
            const waveformIndex = this.convertBobNum(pvData["waveform_index"]);
            if (waveformIndex !== 0) {
                // a DataViewer cannot select an element, and an archive may have only the first one
                this.reportMissing(`trace "${label}" with element ${waveformIndex} of a waveform in a data browser`);
                continue;
            }
            let lineColor = this.bobDataBrowserColors.find((unused) => result.every((pv) => pv["lineColor"] !== unused)) ?? "rgba(0, 0, 0, 1)";
            if (pvData["color"] !== undefined) {
                lineColor = this.convertBobDataBrowserColor(pvData["color"]);
            }
            result.push({
                channelName,
                label,
                lineWidth: this.convertBobNum(pvData["linewidth"], 2),
                lineColor,
                show: this.convertBobBoolean(pvData["visible"], true),
                bufferSize: this.convertBobNum(pvData["ring_size"], 5000),
                axisIndex: this.convertBobNum(pvData["axis"]),
            });
        }
        return result;
    }

    // ------------------------- xyplot and image -------------------------

    /**
     * Convert
     *           [
     *               {
     *                   "title": [
     *                       "X1"
     *                   ],
     *                   "autoscale": [
     *                       "true"
     *                   ],
     *                   "log_scale": [
     *                       "true"
     *                   ],
     *                   "minimum": [
     *                       "5.0"
     *                   ],
     *                   "maximum": [
     *                       "55.0"
     *                   ],
     *                   "show_grid": [
     *                       "true"
     *                   ],
     *                   "title_font": [
     *                       {
     *                           "font": [
     *                               {
     *                                   "$": {
     *                                       "family": "Liberation Serif",
     *                                       "style": "BOLD",
     *                                       "size": "14.0"
     *                                   }
     *                               }
     *                           ]
     *                       }
     *                   ],
     *                   "scale_font": [
     *                       {
     *                           "font": [
     *                               {
     *                                   "$": {
     *                                       "family": "LingWai TC",
     *                                       "style": "REGULAR",
     *                                       "size": "14.0"
     *                                   }
     *                               }
     *                           ]
     *                       }
     *                   ],
     *                   "visible": [
     *                       "true"
     *                   ]
     *               }
     *           ]
     *
     * to  {
     *         label: "X1",
     *         displayScale: "Log10",
     *         valMin: 5.0,
     *         valMax: 55.0,
     *         autoScale: true,
     *         showGrid: true,
     *         numGrids: 5,
     *     }
     */
    static convertBobXYPlotXAxis = (
        propertyValue: {
            title?: string[],
            autoscale?: ("true" | "false")[],
            log_scale?: string[],
            minimum?: string[],
            maximum?: string[],
            show_grid?: ("true" | "false")[],
            title_font?: any,
            scale_font?: any,
            visible?: string[],
        }[]
    ): type_XYPlot_xAxis => {
        const data = propertyValue[0];
        const label = data["title"] === undefined ? "X" : this.convertBobString(data["title"]);
        const valMin = this.convertBobNum(data["minimum"]);
        const valMax = this.convertBobNum(data["maximum"], 100);
        const autoScale = this.convertBobBoolean(data["autoscale"], false);
        const showGrid = this.convertBobBoolean(data["show_grid"], false);
        const numGrids = 5;
        return {
            label: label,
            valMin: valMin,
            valMax: valMax,
            autoScale: autoScale,
            displayScale: this.convertBobBoolean(data["log_scale"], false) ? "Log10" : "Linear",
            showGrid: showGrid,
            numGrids: numGrids,
        }
    }

    /**
     * Convert
     *
     *  [
     *        {
     *            "y_axis": [
     *                {
     *                    "title": [
     *                        "abc"
     *                    ],
     *                    "autoscale": [
     *                        "true"
     *                    ],
     *                    "log_scale": [
     *                        "true"
     *                    ],
     *                    "minimum": [
     *                        "22.0"
     *                    ],
     *                    "maximum": [
     *                        "33.0"
     *                    ],
     *                    "show_grid": [
     *                        "true"
     *                    ],
     *                    "title_font": [
     *                        {
     *                            "font": [
     *                                {
     *                                    "$": {
     *                                        "family": "Liberation Serif",
     *                                        "style": "BOLD",
     *                                        "size": "14.0"
     *                                    }
     *                                }
     *                            ]
     *                        }
     *                    ],
     *                    "scale_font": [
     *                        {
     *                            "font": [
     *                                {
     *                                    "$": {
     *                                        "family": "Libian SC",
     *                                        "style": "REGULAR",
     *                                        "size": "14.0"
     *                                    }
     *                                }
     *                            ]
     *                        }
     *                    ],
     *                    "on_right": [
     *                        "true"
     *                    ],
     *                    "visible": [
     *                        "false"
     *                    ],
     *                    "color": [
     *                        {
     *                            "color": [
     *                                {
     *                                    "$": {
     *                                        "name": "Grid",
     *                                        "red": "128",
     *                                        "green": "128",
     *                                        "blue": "128"
     *                                    }
     *                                }
     *                            ]
     *                        }
     *                    ]
     *                }
     *            ]
     *        }
     *    ]
     *
     * to {
     *        title: "abc", // will be removed
     *        valMin: 22.0,
     *        valMax: 33.0,
     *        autoScale: true,
     *        showGrid: true,
     *        displayScale: "Log10",
     *    }
     */
    static convertBobXYPlotYAxes = (
        propertyValue: {
            y_axis: {
                title: string[],
                autoscale: ("true" | "false")[],
                log_scale: ("true" | "false")[],
                minimum: string[],
                maximum: string[],
                show_grid: ("true" | "false")[],
                title_font: any,
                scale_font: any,
                on_right: string[],
                visible: string[],
                color: any,
            }[]
        }[]
    ) => {
        const yAxesData = propertyValue[0]?.["y_axis"] ?? [];
        const result: Record<string, any>[] = [];
        for (const yAxisData of yAxesData) {
            const yAxis: Record<string, any> = {};
            yAxis["title"] = this.convertBobString(yAxisData["title"]);
            yAxis["valMin"] = this.convertBobNum(yAxisData["minimum"]);
            yAxis["valMax"] = this.convertBobNum(yAxisData["maximum"], 100);
            yAxis["autoScale"] = this.convertBobBoolean(yAxisData["autoscale"], false);
            yAxis["showGrid"] = this.convertBobBoolean(yAxisData["show_grid"], false);
            yAxis["displayScale"] = this.convertBobBoolean(yAxisData["log_scale"], false) === true ? "Log10" : "Linear";
            result.push(yAxis);
        }
        return result;
    }

    /**
     * Convert
     *
     *   [
     *        {
     *            "trace": [
     *                {
     *                    "name": [
     *                        "$(traces[0].y_pv)"
     *                    ],
     *                    "x_pv": [
     *                        "ab"
     *                    ],
     *                    "y_pv": [
     *                        "cd"
     *                    ],
     *                    "err_pv": [
     *                        "ef"
     *                    ],
     *                    "axis": [
     *                        "0"
     *                    ],
     *                    "trace_type": [
     *                        "2"
     *                    ],
     *                    "color": [
     *                        {
     *                            "color": [
     *                                {
     *                                    "$": {
     *                                        "name": "INVALID",
     *                                        "red": "255",
     *                                        "green": "0",
     *                                        "blue": "255"
     *                                    }
     *                                }
     *                            ]
     *                        }
     *                    ],
     *                    "line_width": [
     *                        "3"
     *                    ],
     *                    "line_style": [
     *                        "1"
     *                    ],
     *                    "point_type": [
     *                        "1"
     *                    ],
     *                    "point_size": [
     *                        "22"
     *                    ],
     *                    "visible": [
     *                        "false"
     *                    ]
     *                }
     *            ]
     *        }
     *    ]
     *
     * to {
     *       label: "cd",
     *       xPv: "ab", // will be removed
     *       yPv: "cd", // will be removed
     *       axis: 0, // will be removed, the other fields of the trace come from this axis
     *       lineWidth: 3,
     *       lineColor: "rgba(255, 0, 255, 1)",
     *       lineStyle: "dashed",
     *       pointType: "square",
     *       pointSize: 22,
     *       numGrids: 5,
     *       visible: false, // will be removed
     *    }
     */
    static convertBobXYPlotTraces = (
        propertyValue: {
            trace: {
                name: string[],
                x_pv: string[],
                y_pv: string[],
                err_pv: string[],
                axis: string[],
                trace_type: string[],
                color: any,
                line_width: string[],
                line_style: string[],
                point_type: string[],
                point_size: string[],
                visible: ("true" | "false")[],
            }[]
        }[]
    ) => {
        const tracesData = propertyValue[0]?.["trace"] ?? [];
        const result: any[] = [];
        for (const [index, traceData] of tracesData.entries()) {
            const label = this.convertBobTraceName(traceData["name"], tracesData, index);
            const xPv = this.convertBobString(traceData["x_pv"]);
            const yPv = this.convertBobString(traceData["y_pv"]);
            const axis = this.convertBobNum(traceData["axis"]);
            // the thinnest line has the width 0 or 1
            const lineWidth = Math.max(this.convertBobNum(traceData["line_width"], 1), 1);
            const lineColor = this.convertBobTraceColor(traceData["color"], index);
            // the trace type 0 has only points and 3 only error bars, the other types have a line
            const traceType = this.convertBobNum(traceData["trace_type"], 1);
            const lineStyle = traceType === 0 || traceType === 3 ? "none" : this.convertBobLineStyle(traceData["line_style"]);
            let pointType = this.convertBobPointType(traceData["point_type"]);
            if (traceType === 3 && pointType === "none") {
                // there are no error bars in tdm, show at least the values
                pointType = "x";
            }
            const pointSize = this.convertBobNum(traceData["point_size"], 10);
            const visible = this.convertBobBoolean(traceData["visible"], true);
            const numGrids = 5;
            result.push({
                label: label,
                xPv: xPv,  // will be removed
                yPv: yPv,  // will be removed
                axis: axis, // will be removed
                lineWidth: lineWidth,
                lineColor: lineColor,
                lineStyle: lineStyle,
                pointType: pointType,
                pointSize: pointSize,
                numGrids: numGrids,
                visible: visible, // will be removed
            })
        }
        return result;
    }

    /**
     * Convert ["1"] to "square"
     */
    static convertBobPointType = (
        propertyValue: string[],
    ) => {
        const numVal = this.convertBobNum(propertyValue);
        if (numVal === 0) {
            return "none";
        } else if (numVal === 1) {
            return "square";
        } else if (numVal === 2) {
            return "circle";
        } else if (numVal === 3) {
            return "diamond";
        } else if (numVal === 4) {
            return "x";
        } else if (numVal === 5) {
            return "triangle";
        } else {
            return "none";
        }
    }

    /**
     * The title of an axis of an image, nothing if the axis is hidden
     */
    static convertBobImageAxisTitle = (propertyValue: { title?: string[], visible?: string[] }[], defaultTitle: string) => {
        const { title, visible } = propertyValue[0];
        if (!this.convertBobBoolean(visible, true)) {
            return "";
        }
        return title === undefined ? defaultTitle : this.convertBobString(title);
    };

    /**
     * Convert
     *
     *   [
     *        {
     *            "roi": [
     *                {
     *                    "name": [ "ROI 0" ],
     *                    "color": [ { "color": [ { "$": { "red": "255", "green": "0", "blue": "0" } } ] } ],
     *                    "visible": [ "true" ],
     *                    "interactive": [ "true" ],
     *                    "x_pv": [ "a" ],
     *                    "y_pv": [ "b" ],
     *                    "width_pv": [ "c" ],
     *                    "height_pv": [ "d" ]
     *                }
     *            ]
     *        }
     *    ]
     *
     * to [{ xPv: "a", yPv: "b", widthPv: "c", heightPv: "d", color: "rgba(255, 0, 0, 1)" }]
     *
     * A region that the user cannot move in Phoebus is left out, because in TDM moving a region writes its PVs.
     */
    static convertBobImageRois = (propertyValue: { roi?: Record<string, any>[] }[]): type_Image_roi[] => {
        return (propertyValue[0]?.["roi"] ?? [])
            .filter((roi) => this.convertBobBoolean(roi["visible"], true) && this.convertBobBoolean(roi["interactive"], true))
            .map((roi) => ({
                xPv: convertBobPvName(this.convertBobString(roi["x_pv"])),
                yPv: convertBobPvName(this.convertBobString(roi["y_pv"])),
                widthPv: convertBobPvName(this.convertBobString(roi["width_pv"])),
                heightPv: convertBobPvName(this.convertBobString(roi["height_pv"])),
                color: roi["color"] === undefined ? "rgba(255, 0, 0, 1)" : this.convertBobColor(roi["color"]),
            }))
            .filter(({ xPv, yPv, widthPv, heightPv }) => [xPv, yPv, widthPv, heightPv].some((pv) => pv !== ""));
    };

    /**
     * Convert
     *           [
     *               {
     *                   "name": [
     *                       "JET"
     *                   ]
     *               }
     *           ]
     *
     * to "jet"
     */
    static convertBobColorMap = (
        propertyValue: { name?: string[] }[]
    ) => {
        // a color map that is not predefined has sections instead of a name
        const str = this.convertBobString(propertyValue[0]?.["name"]);
        if (str === "JET") {
            return "jet"
        } else if (str === "GRAY") {
            return "gray";
        } else if (str === "SPECTRUM") {
            return "spectral";
        } else if (str === "HOT") {
            return "hot";
        } else if (str === "COOL") {
            return "cool";
        } else if (str === "SHADED") { // not in tdm, this one also goes from black over red to white
            return "hot";
        } else if (str === "MAGMA") {
            return "magma";
        } else {
            return "viridis";
        }
    }
}
