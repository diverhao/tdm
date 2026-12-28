import { ChannelSeverity, isNumericText, type type_IaValue } from "../../common/Epics";
import { hasLongIntegers } from "../channel/hasLongIntegers";
import { g_widgets1 } from "../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget/BaseWidget";

/**
 * The number that a pointer or a level shows, the same as in the text of the value: a waveform with one element counts
 * as this element, and a 64-bit integer may arrive as text.
 *
 * @param channelName the PV that has the value
 * @returns undefined if the value is not one number
 */
export const calcGaugeNumber = (value: type_IaValue | undefined, channelName: string): number | undefined => {
    const element = Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (typeof element === "number") {
        return element;
    }
    // a text PV can also have digits, and a PV without a value shows its name
    const isLongInteger = typeof element === "string" && isNumericText(element)
        && hasLongIntegers(g_widgets1.getChannelsManager().findChannel(channelName));
    return isLongInteger ? Number(element) : undefined;
};

/**
 * The severity for the outline of a gauge or a slider. NaN is drawn at the lower limit, so without a mark it looks like a real value. An
 * IOC reports it as INVALID, but a formula or a PVA server may have no alarm for it.
 */
export const calcGaugeSeverity = (widget: BaseWidget): ChannelSeverity => {
    const severity = widget._getChannelSeverity();
    const value = calcGaugeNumber(widget._getChannelValue(true), widget.getChannelNames()[0]);
    return severity !== ChannelSeverity.NOT_CONNECTED && Number.isNaN(value) ? ChannelSeverity.INVALID : severity;
};
