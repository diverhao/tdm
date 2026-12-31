type type_bobJson = Record<string, any>;

const oldTypePrefix = "org.csstudio.opibuilder.widgets.";

/** The widgets of BOY, the predecessor of the display builder in Phoebus, and the ones that Phoebus reads them as */
const newTypes: Record<string, string | undefined> = {
    Label: "label",
    TextUpdate: "textupdate",
    TextInput: "textentry",
    NativeText: "textentry",
    Rectangle: "rectangle",
    RoundedRectangle: "rectangle",
    Ellipse: "ellipse",
    arc: "arc",
    polyline: "polyline",
    polygon: "polygon",
    Image: "picture",
    ImageBoolIndicator: "symbol",
    LED: "led",
    bytemonitor: "byte_monitor",
    groupingContainer: "group",
    tab: "tabs",
    linkingContainer: "embedded",
    webbrowser: "webbrowser",
    ActionButton: "action_button",
    NativeButton: "action_button",
    MenuButton: "action_button",
    BoolButton: "bool_button",
    ImageBoolButton: "bool_button",
    BoolSwitch: "slide_button",
    checkbox: "checkbox",
    choiceButton: "choice",
    radioBox: "radio",
    combo: "combo",
    spinner: "spinner",
    scaledslider: "scaledslider",
    knob: "scaledslider",
    scrollbar: "scrollbar",
    tank: "tank",
    progressbar: "progressbar",
    thermometer: "thermometer",
    gauge: "meter",
    meter: "meter",
    xyGraph: "xyplot",
    intensityGraph: "image",
};

/** Properties that only have another name now, by the new type of the widget */
const newPropertyNames: Record<string, Record<string, string> | undefined> = {
    spinner: { step_increment: "increment" },
    scrollbar: { step_increment: "increment" },
    scaledslider: { step_increment: "increment", transparent_background: "transparent", scale_font: "font" },
    tank: { color_fillbackground: "empty_color", scale_font: "font", show_scale: "scale_visible" },
    progressbar: { color_fillbackground: "background_color" },
    meter: { show_value_label: "show_value", scale_font: "font" },
};

/** What <format_type> is in <format> */
const newFormats: Record<string, number | undefined> = { "1": 1, "2": 2, "3": 4, "4": 6, "5": 4, "6": 5, "7": 3, "8": 7, "9": 8, "10": 9 };

/** What the old trace types and point styles are now. The others are lines and crosses. */
const newTraceTypes: Record<string, string | undefined> = { "2": "0", "3": "5", "6": "2" };
const newPointTypes: Record<string, string | undefined> = { "0": "0", "1": "2", "2": "2", "3": "5", "4": "5", "5": "1", "6": "1", "7": "3", "8": "3" };

const textOf = (bobJson: type_bobJson, name: string): string | undefined => {
    const element = bobJson[name]?.[0];
    const text = typeof element === "object" ? element?.["_"] : element;
    return typeof text === "string" ? text.trim() : undefined;
};

const numberOf = (bobJson: type_bobJson, name: string, defaultValue: number = 0) => {
    const value = parseFloat(textOf(bobJson, name) ?? "");
    return isNaN(value) ? defaultValue : value;
};

/** The size was in points in the first versions. */
const upgradeFont = (font: type_bobJson): type_bobJson => {
    const oldFont = font["opifont.name"]?.[0]?.["$"] ?? font["fontdata"]?.[0]?.["$"];
    if (oldFont === undefined) {
        return font;
    }
    const pointsPerPixel = oldFont["pixels"] === "true" ? 1 : 1.01;
    const style = ["REGULAR", "BOLD", "ITALIC", "BOLD_ITALIC"][Number(oldFont["style"] ?? 0)];
    return { font: [{ $: { family: oldFont["fontName"], style, size: `${Number(oldFont["height"]) / pointsPerPixel}` } }] };
};

/** The border was inside the place of a widget, now it is around it. Most of the 16 styles do not exist anymore. */
const upgradeBorder = (bobJson: type_bobJson) => {
    const borderStyle = textOf(bobJson, "border_style") ?? "";
    if (["", "None", "0", "3", "15"].includes(borderStyle)) {
        bobJson["border_width"] = ["0"];
        return;
    }
    if (["2", "4", "5", "6", "7"].includes(borderStyle)) {
        delete bobJson["border_color"];
    } else if (borderStyle === "14") {
        bobJson["transparent"] = ["false"];
    }
    const width = numberOf(bobJson, "border_width");
    bobJson["x"] = [`${numberOf(bobJson, "x") + width}`];
    bobJson["y"] = [`${numberOf(bobJson, "y") + width}`];
    bobJson["width"] = [`${numberOf(bobJson, "width") - 2 * width}`];
    bobJson["height"] = [`${numberOf(bobJson, "height") - 2 * width}`];
};

/** A shape has its border as its line, if this one is not thinner. */
const upgradeOutline = (bobJson: type_bobJson) => {
    const borderStyle = textOf(bobJson, "border_style") ?? "None";
    if (borderStyle === "None" || numberOf(bobJson, "line_width", -1) > numberOf(bobJson, "border_width", -1)) {
        return;
    }
    bobJson["line_color"] = bobJson["border_color"] ?? bobJson["line_color"];
    bobJson["line_width"] = ["0", "3", "15"].includes(borderStyle) ? ["0"] : bobJson["border_width"] ?? bobJson["line_width"];
    const lineStyle: Record<string, string | undefined> = { "8": "2", "9": "1", "10": "3", "11": "4" };
    bobJson["line_style"] = lineStyle[borderStyle] === undefined ? bobJson["line_style"] : [lineStyle[borderStyle]];
};

/** The angle was clockwise and could have any value. */
const upgradeRotation = (bobJson: type_bobJson) => {
    const quarterTurns = Math.round(-numberOf(bobJson, "rotation_angle") / 90);
    bobJson["rotation_step"] = [`${((quarterTurns % 4) + 4) % 4}`];
};

const upgradeFormat = (bobJson: type_bobJson) => {
    const format = newFormats[textOf(bobJson, "format_type") ?? ""] ?? 0;
    bobJson["format"] = [`${format}`];
    if (textOf(bobJson, "precision_from_pv") === "true") {
        bobJson["precision"] = ["-1"];
    }
};

/** The points were relative to the display or group. */
const upgradePoints = (bobJson: type_bobJson) => {
    const [left, top] = [numberOf(bobJson, "x"), numberOf(bobJson, "y")];
    const points: type_bobJson[] = bobJson["points"]?.[0]?.["point"] ?? [];
    bobJson["points"] = [{ point: points.map(({ $ }) => ({ $: { x: `${Number($["x"]) - left}`, y: `${Number($["y"]) - top}` } })) }];
};

const upgradeGroup = (bobJson: type_bobJson) => {
    const borderStyle = textOf(bobJson, "border_style");
    if (borderStyle !== undefined) {
        // none, title bar, group box, and a line for all others
        const styles: Record<string, string | undefined> = { "0": "3", "15": "3", "12": "1", "13": "0" };
        bobJson["style"] = [styles[borderStyle] ?? "2"];
    }
    if (bobJson["border_color"] !== undefined) {
        bobJson["line_color"] = bobJson["border_color"];
        bobJson["foreground_color"] = bobJson["border_color"];
    }
    if (textOf(bobJson, "style") === "1") {
        bobJson["foreground_color"] = bobJson["background_color"];
    }
};

/** The contents of the tabs were groups inside of the widget. */
const upgradeTabs = (bobJson: type_bobJson) => {
    const contents: type_bobJson[] = bobJson["widget"] ?? [];
    const tab = Array.from({ length: numberOf(bobJson, "tab_count") }, (_, index) => ({
        name: [textOf(bobJson, `tab_${index}_title`) ?? `Tab ${index + 1}`],
        children: [{ widget: contents[index]?.["widget"] ?? [] }],
    }));
    bobJson["tabs"] = [{ tab }];
    bobJson["tab_height"] = bobJson["minimum_tab_height"] ?? bobJson["tab_height"];
    bobJson["direction"] = [textOf(bobJson, "horizontal_tabs") === "false" ? "1" : "0"];
};

const upgradeLed = (bobJson: type_bobJson) => {
    const numStates = numberOf(bobJson, "state_count");
    if (numStates > 0) {
        bobJson["$"]["type"] = "multi_state_led";
        const state = Array.from({ length: numStates }, (_, index) => ({
            value: bobJson[`state_value_${index}`], label: bobJson[`state_label_${index}`], color: bobJson[`state_color_${index}`],
        }));
        bobJson["states"] = [{ state }];
        bobJson["fallback_label"] = bobJson["state_label_fallback"];
        bobJson["fallback_color"] = bobJson["state_color_fallback"];
    }
};

/** Without the light, the button had its background color, and a darker one while it was pressed. */
const upgradeBoolButton = (bobJson: type_bobJson) => {
    bobJson["mode"] = [textOf(bobJson, "toggle_button") === "false" ? "1" : "0"];
    const color = bobJson["background_color"]?.[0]?.["color"]?.[0]?.["$"];
    if (textOf(bobJson, "show_led") === "false" && color?.["red"] !== undefined) {
        const [red, green, blue] = [color["red"], color["green"], color["blue"]].map((part) => `${Math.floor(Number(part) * 0.8)}`);
        bobJson["off_color"] = bobJson["background_color"];
        bobJson["on_color"] = [{ color: [{ $: { red, green, blue } }] }];
    }
};

/** The axes and the traces had numbers in the names of their properties. The first axis was for X, the others for Y. */
const upgradePlot = (bobJson: type_bobJson) => {
    const upgradeAxis = (axis: number): type_bobJson => {
        const property = (name: string) => bobJson[`axis_${axis}_${name}`];
        return {
            title: property("axis_title"), minimum: property("minimum"), maximum: property("maximum"),
            autoscale: property("auto_scale"), show_grid: property("show_grid"), scale_font: property("scale_font")?.map(upgradeFont),
        };
    };
    const upgradeTrace = (trace: number): type_bobJson => {
        const property = (name: string) => bobJson[`trace_${trace}_${name}`];
        const text = (name: string) => textOf(bobJson, `trace_${trace}_${name}`) ?? "";
        const name = text("name").replace(`$(trace_${trace}_y_pv)`, `$(traces[${trace}].y_pv)`);
        return {
            // without a legend the names would be shown at the axis
            name: [textOf(bobJson, "show_legend") === "false" ? "" : name], x_pv: [text("x_pv")], y_pv: [text("y_pv")],
            axis: [`${Math.max(numberOf(bobJson, `trace_${trace}_y_axis_index`) - 1, 0)}`], color: property("trace_color"),
            trace_type: [newTraceTypes[text("trace_type")] ?? "1"], line_width: property("line_width"),
            point_type: [newPointTypes[text("point_style") || "0"] ?? "4"], point_size: property("point_size"), visible: property("visible"),
        };
    };
    const yAxes = Array.from({ length: Math.max(numberOf(bobJson, "axis_count") - 1, 0) }, (_, index) => index + 1)
        .filter((axis) => textOf(bobJson, `axis_${axis}_y_axis`) !== "false");
    const traces = Array.from({ length: numberOf(bobJson, "trace_count") }, (_, trace) => upgradeTrace(trace));

    bobJson["x_axis"] = [upgradeAxis(0)];
    bobJson["y_axes"] = [{ y_axis: yAxes.map(upgradeAxis) }];
    bobJson["traces"] = [{ trace: traces }];
    bobJson["foreground_color"] = bobJson["axis_0_axis_color"];
    bobJson["background_color"] = textOf(bobJson, "transparent") === "true"
        ? [{ color: [{ $: { red: "255", green: "255", blue: "255", alpha: "0" } }] }]
        : bobJson["plot_area_background_color"];
    // a graph over the time
    if (textOf(bobJson, "axis_0_time_format") !== "0" && traces.every((trace) => trace["x_pv"][0] === "")) {
        bobJson["$"]["type"] = "stripchart";
    }
};

/** The rules in the first version of the displays have the old numbers for the severities. */
export const upgradeBobSeverities = (displayJson: type_bobJson): type_bobJson => {
    if (parseInt(displayJson["$"]?.["version"] ?? "2") >= 2) {
        return displayJson;
    }
    return JSON.parse(JSON.stringify(displayJson), (name, value) => name === "bool_exp" ? value.replace(/\bpvSev(?=\d)/g, "pvLegacySev") : value);
};

/**
 * Convert a widget of BOY to one of Phoebus. BOY wrote the first .opi files, and some .bob files are only renamed ones.
 * Its widgets have a "typeId" instead of a "type", and other names for some of their properties.
 *
 * All other widgets are returned as they are.
 */
export const upgradeBobWidget = (bobWidgetJson: type_bobJson): type_bobJson => {
    const { type, typeId } = bobWidgetJson["$"] ?? {};
    if (type !== undefined || typeof typeId !== "string" || !typeId.startsWith(oldTypePrefix)) {
        return bobWidgetJson;
    }
    const oldType = typeId.slice(oldTypePrefix.length);
    const bobJson: type_bobJson = { ...bobWidgetJson, $: { type: newTypes[oldType] ?? typeId, version: "3.0.0" } };
    if (bobJson["font"]?.[0] !== undefined) {
        bobJson["font"] = [upgradeFont(bobJson["font"][0])];
    }
    for (const [oldName, newName] of Object.entries(newPropertyNames[bobJson["$"]["type"]] ?? {})) {
        if (bobJson[oldName] !== undefined) {
            bobJson[newName] = newName === "font" ? bobJson[oldName].map(upgradeFont) : bobJson[oldName];
        }
    }
    if (bobJson["items"]?.[0]?.["s"] !== undefined) {
        bobJson["items"] = [{ item: bobJson["items"][0]["s"] }];
    }

    // a text without a PV was used as a label
    if (["TextUpdate", "TextInput", "NativeText"].includes(oldType) && textOf(bobJson, "text") && !textOf(bobJson, "pv_name")) {
        bobJson["$"]["type"] = "label";
    }
    const newType = bobJson["$"]["type"];
    if (newType === "label") {
        // the default was in the middle
        bobJson["vertical_alignment"] ??= ["1"];
        upgradeRotation(bobJson);
        upgradeBorder(bobJson);
    } else if (newType === "textupdate" || newType === "textentry") {
        upgradeFormat(bobJson);
        upgradeRotation(bobJson);
        upgradeBorder(bobJson);
        if (newType === "textentry" && textOf(bobJson, "border_width") === "0") {
            // without a border, Phoebus still draws the frame of the input box, see TextEntryHelper
            delete bobJson["border_width"];
        }
        if (newType === "textentry" && textOf(bobJson, "transparent") === "true") {
            bobJson["background_color"] = [{ color: [{ $: { red: "0", green: "0", blue: "0", alpha: "0" } }] }];
        }
    } else if (newType === "rectangle") {
        upgradeOutline(bobJson);
    } else if (newType === "arc") {
        bobJson["line_color"] = bobJson["foreground_color"] ?? bobJson["line_color"];
        bobJson["transparent"] = [textOf(bobJson, "fill") === "false" ? "true" : "false"];
    } else if (newType === "polyline" || newType === "polygon") {
        upgradePoints(bobJson);
        if (newType === "polyline") {
            bobJson["line_color"] = bobJson["background_color"] ?? bobJson["line_color"];
        }
    } else if (newType === "picture") {
        bobJson["file"] = bobJson["image_file"];
        bobJson["stretch_image"] = bobJson["stretch_to_fit"];
    } else if (newType === "symbol") {
        bobJson["symbols"] = [{ symbol: [...(bobJson["off_image"] ?? []), ...(bobJson["on_image"] ?? [])] }];
    } else if (newType === "led") {
        bobJson["square"] = bobJson["square_led"];
        upgradeLed(bobJson);
    } else if (newType === "byte_monitor") {
        bobJson["square"] = bobJson["square_led"];
        bobJson["labels"] = [{ text: bobJson["label"]?.[0]?.["s"] ?? [] }];
    } else if (newType === "group") {
        upgradeGroup(bobJson);
    } else if (newType === "tabs") {
        upgradeTabs(bobJson);
    } else if (newType === "embedded") {
        bobJson["file"] = bobJson["opi_file"];
        // content, widget, crop, scroll bars
        bobJson["resize"] = [["1", "2", "4"][numberOf(bobJson, "resize_behaviour")] ?? "0"];
        bobJson["transparent"] = ["true"];
        upgradeBorder(bobJson);
    } else if (newType === "xyplot") {
        upgradePlot(bobJson);
    } else if (newType === "bool_button") {
        upgradeBoolButton(bobJson);
    } else if (oldType === "MenuButton") {
        // a menu of actions, or of the states of a PV
        if (textOf(bobJson, "actions_from_pv") === "false" && bobJson["actions"]?.[0]?.["action"] !== undefined) {
            bobJson["text"] = bobJson["label"];
        } else {
            bobJson["$"]["type"] = "combo";
        }
    }
    if (textOf(bobJson, "show_boolean_label") === "false") {
        bobJson["on_label"] = [""];
        bobJson["off_label"] = [""];
    }
    return bobJson;
};
