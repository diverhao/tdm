import { type_log_levels } from "./Log";
import type { ChannelProtocol, type_IaValue } from "./Epics";

export type { type_tdl } from "./types/type_widget_tdl";

// --------------------- Log ----------------------

export let logLevel: type_log_levels = type_log_levels.debug;

export const setLogLevel = (newLogLevel: type_log_levels) => {
    logLevel = newLogLevel;
}

// --------------- font and color -----------------------

// font, should sync with main window one in mainWindow/
export const defaultFontSize: number = 14;
export const defaultFontFamily: string = "TDM Default";
export const defaultFontStyle: string = "normal";
export const defaultFontWeight: string = "normal";
export const defaultMonoFontFamily: string = "Courier Prime";

export const presetColors: Record<string, [number, number, number, number]> = {};
export const colorSumChange: number = 690;

// --------------- channel -----------------------

/**
 * An internal-access (IA) channel expression, split into its parts.
 *
 * E.g. `glb://ABC = 3.2` is
 * `{ channelProtocol: ChannelProtocol.GLB, channelName: "ABC", enumChoices: [], value: 3.2 }`.
 *
 * Produced by `parseIaChannelName()`; used to create a `LocChannel` or `GlbChannel`.
 */
export type type_iaChannelInfo = {
    /** `ChannelProtocol.LOC` for `loc://`, `ChannelProtocol.GLB` for `glb://` */
    channelProtocol: ChannelProtocol;
    /** bare name, without `loc://` or `glb://`, e.g. `ABC` */
    channelName: string;
    /** enum choices, e.g. `["OFF", "ON"]`; empty if the channel is not an enum */
    enumChoices: string[];
    /** initial value; `0` if the expression has none. For an enum, the choice index. */
    value: type_IaValue;
};
