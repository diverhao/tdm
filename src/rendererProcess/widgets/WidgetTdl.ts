import { deepMerge } from "../../common/GlobalMethods";
import * as definitions from "../../common/types/type_widget_tdl";
import type { type_base_widget_tdl, type_macros_tdl } from "../../common/types/type_widget_tdl";

// Older displays stored tabs, group pages and discrete choices as parallel arrays.
interface LegacyFields {
    tdlFileNames?: string[];
    itemNames?: string[];
    itemLabels?: string[];
    itemBackgroundColors?: string[];
    itemMacros?: type_macros_tdl[];
    itemIsWebpage?: boolean[];
    widgetKeys?: string[][] | string[];
    text?: Record<string, unknown>;
}

/** Supply missing defaults before BaseWidget validates the result. Never modify the source TDL. */
export function normalizeWidgetTdl(input: type_base_widget_tdl): type_base_widget_tdl {
    const defaults = definitions[`default${input.type}Tdl`];
    const legacy: LegacyFields = input;
    const overrides: Record<string, unknown> = {};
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
    }
    return deepMerge(defaults, { ...input, ...overrides });
}
