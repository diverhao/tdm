import { deepMerge } from "../../common/GlobalMethods";
import * as definitions from "../../common/types/type_widget_tdl";
import type { type_base_widget_tdl, type_macros_tdl, type_Repeater_tdl } from "../../common/types/type_widget_tdl";

// Older displays stored tabs, group pages and discrete choices as parallel arrays.
interface LegacyFields {
    tdlFileNames?: string[];
    itemNames?: string[];
    itemLabels?: string[];
    itemBackgroundColors?: string[];
    itemMacros?: type_macros_tdl[];
    itemIsWebpage?: boolean[];
    widgetKeys?: string[][] | string[];
    macros?: unknown[];
    text?: Record<string, unknown>;
}

/** Older versions saved these actions without their confirmation fields. */
const actionDefaults: Record<string, object | undefined> = {
    WritePV: { confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" },
    ExecuteCommand: { confirmOnWrite: false, confirmOnWriteUsePassword: false, confirmOnWritePassword: "" },
};

/** The first versions kept the macros of this action in "macros", and it had no options. */
function completeOpenDisplayAction({ macros, ...action }: Record<string, unknown>): Record<string, unknown> {
    return { externalMacros: macros ?? [], useParentMacros: false, openInSameWindow: false, ...action };
}

/** The defaults of a widget do not reach inside its lists, so complete the list items one by one. */
function normalizeListItems(input: type_base_widget_tdl): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    // the schema wants text, but older versions stored the plain number or boolean of the widget property
    const isPlainValue = (value: unknown) => typeof value === "number" || typeof value === "boolean";
    if (Array.isArray(input.rules) && input.rules.some(rule => isPlainValue(rule?.propertyValue))) {
        result.rules = input.rules.map(rule => isPlainValue(rule?.propertyValue)
            ? { ...rule, propertyValue: `${rule.propertyValue}` } : rule);
    }
    if (input.type === "ActionButton" && Array.isArray(input.actions)) {
        result.actions = input.actions.map(action => action?.type === "OpenDisplay"
            ? completeOpenDisplayAction(action) : { ...actionDefaults[action?.type], ...action });
    } else if (input.type === "XYPlot" && Array.isArray(input.yAxes)) {
        // the file has no runtime data; every axis needs its own data arrays
        result.yAxes = input.yAxes.map(yAxis => deepMerge(definitions.defaultXYPlotYAxis, yAxis));
        // a trace without an x channel used to get null in some files
        if (Array.isArray(input.channelNames)) result.channelNames = input.channelNames.map(name => name ?? "");
    } else if (input.type === "DataViewer" && Array.isArray(input.yAxes)) {
        result.yAxes = input.yAxes.map(yAxis => deepMerge(definitions.defaultDataViewerYAxis, yAxis));
    } else if (input.type === "Rectangle") {
        // the sidebar used to store the text that was typed for this check box
        const fill: unknown = input.text?.fill;
        if (typeof fill === "string") {
            result.text = { ...input.text, fill: !["", "false"].includes(fill.trim().toLowerCase()) };
        }
    } else if (input.type === "PvTable") {
        // a row without a saved value is undefined, which JSON turns into null
        if (Array.isArray(input.channelValues)) result.channelValues = input.channelValues.map(value => value ?? undefined);
        // a saved value is written back only if the file says so
        const hasValue = (index: number) => typeof input.channelValues?.[index] === "number";
        if (Array.isArray(input.channelSelects)) result.channelSelects = input.channelSelects.map((select, index) => select ?? !hasValue(index));
    } else if ((input.type === "PvMonitor" || input.type === "LogViewer") && input.text?.maxLineNum === null) {
        // an empty limit field used to be saved as null
        const { maxLineNum, ...text } = input.text;
        result.text = text;
    }
    return result;
}

/** A number that was not valid (NaN) is null in the file and undefined in the window. It gets its default again. */
function dropMissingNumbers(widgetTdl: Record<string, unknown>): Record<string, unknown> {
    const result = { ...widgetTdl };
    for (const name of ["style", "text"]) {
        const fields = result[name];
        if (typeof fields === "object" && fields !== null && !Array.isArray(fields)) {
            result[name] = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null));
        }
    }
    return result;
}

/**
 * The Repeater had the name Table before today's Table widget existed, and it kept the macros of its rows in "macros".
 * Without them the rows would be gone, also from the file when it is saved.
 */
function restoreRepeater(input: type_base_widget_tdl): type_base_widget_tdl {
    const { macros, ...repeater }: LegacyFields = input;
    const isOldTable = input.type === "Table" && Array.isArray(repeater.widgetKeys);
    if (!isOldTable && (input.type !== "Repeater" || "widgetsMacros" in input)) {
        return input;
    }
    return { ...repeater, type: "Repeater", widgetsMacros: macros ?? [] } as type_Repeater_tdl;
}

/** Supply missing defaults before BaseWidget validates the result. Never modify the source TDL. */
export function normalizeWidgetTdl(source: type_base_widget_tdl): type_base_widget_tdl {
    const input = restoreRepeater(source);
    const defaults = definitions[`default${input.type}Tdl`];
    if (defaults === undefined) {
        throw new Error(`Unrecognized widget type ${input.type}`);
    }
    const legacy: LegacyFields = input;
    const overrides = normalizeListItems(input);
    if (input.type === "EmbeddedDisplay" && input.displays === undefined) {
        const { tdlFileNames = [], itemNames = [], itemMacros = [], itemIsWebpage = [] } = legacy;
        const length = Math.max(tdlFileNames.length, itemNames.length, itemMacros.length, itemIsWebpage.length);
        overrides.displays = Array.from({ length }, (_, i) => ({
            tdlFileName: tdlFileNames[i] ?? "", name: itemNames[i] ?? "",
            macros: itemMacros[i] ?? [], isWebpage: itemIsWebpage[i] ?? false,
        }));
    } else if (input.type === "Group" && input.items === undefined && legacy.itemNames) {
        overrides.items = legacy.itemNames.map((name, i) => ({
            name, backgroundColor: legacy.itemBackgroundColors?.[i] ?? "rgba(255,255,255,1)",
            widgetKeys: legacy.widgetKeys?.[i] ?? [],
        }));
    } else if ("itemNames" in defaults && legacy.itemNames === undefined) {
        if (legacy.itemLabels) overrides.itemNames = legacy.itemLabels;
        const text = legacy.text;
        if (text && !legacy.itemLabels && text.offLabel !== undefined && text.onLabel !== undefined) {
            overrides.itemNames = [text.offLabel, text.onLabel];
        }
        if (text && !("itemValues" in input) && text.offValue !== undefined && text.onValue !== undefined) {
            overrides.itemValues = [text.offValue, text.onValue];
        }
        if (text && !("itemColors" in input) && text.offColor !== undefined && text.onColor !== undefined) {
            overrides.itemColors = [text.offColor, text.onColor];
        }
        // a TextSymbol had no colors, and it only shows the states that have one
        if (input.type === "TextSymbol" && input.itemColors === undefined && legacy.itemLabels) {
            const { itemColors } = definitions.defaultTextSymbolTdl;
            overrides.itemColors = legacy.itemLabels.map((_, i) => itemColors[i] ?? itemColors[0]);
        }
    }
    return deepMerge(defaults, dropMissingNumbers({ ...input, ...overrides }));
}
