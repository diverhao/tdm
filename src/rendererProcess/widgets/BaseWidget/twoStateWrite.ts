import { getBit, setBit } from "../../../common/bits";
import { Log } from "../../../common/Log";
import { signedIntegerSize } from "../../channel/signedIntegerSize";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget";

// The writes of the widgets with two states: BooleanButton, CheckBox and SlideButton. Item 0 is off, item 1 is on.
// With a bit number and the item values 0 and 1 such a widget owns one bit of its PV, not the whole value.

const isBitValue = (itemValue: number | string) => itemValue === 0 || itemValue === 1;

const ownsOneBit = (bit: number, itemValues: (number | string)[]) => {
    return bit >= 0 && isBitValue(itemValues[0]) && isBitValue(itemValues[1]);
};

/** The item that a click on the widget selects: on if the PV is off, else off. */
export const calcToggledItem = (widget: BaseWidget): 0 | 1 => {
    const rawValue = widget._getChannelValue(true);
    const bit = widget.getAllText()["bit"];
    const itemValues = widget.calcItemValues();

    let index: number;
    if (typeof rawValue === "number" && ownsOneBit(bit, itemValues)) {
        index = itemValues.findIndex((itemValue) => itemValue === getBit(rawValue, bit));
    } else {
        index = itemValues.findIndex((itemValue) => itemValue === rawValue);
        if (index < 0) {
            // the item values can be the labels of an enum PV
            const label = widget._getChannelValue(false);
            index = itemValues.findIndex((itemValue) => itemValue === label);
        }
    }

    if (index < 0) {
        // an unknown number is not off, an unknown text is not on
        return typeof rawValue === "number" ? 0 : 1;
    }
    return index === 0 ? 1 : 0;
};

/** Bring the PV of the widget to an item. */
export const writeItem = (widget: BaseWidget, item: 0 | 1) => {
    const channelName = widget.getChannelNames()[0];
    const calcValue = () => calcItemWriteValue(widget, item);
    const value = calcValue();
    if (value === undefined) {
        Log.error("Cannot switch", channelName, "to", item === 1 ? "on" : "off");
        return;
    }
    widget.putChannelValue(channelName, value, calcValue);
};

/**
 * The value for an item. If the widget owns one bit, this is the present value of the PV with this bit changed.
 *
 * @returns undefined if there is nothing correct to write
 */
const calcItemWriteValue = (widget: BaseWidget, item: 0 | 1): number | string | undefined => {
    const bit = widget.getAllText()["bit"];
    const itemValues = widget.calcItemValues();
    const itemValue = itemValues[item];
    if (typeof itemValue !== "number" || !ownsOneBit(bit, itemValues)) {
        return itemValue;
    }

    const channelName = widget.getChannelNames()[0];
    const channelsManager = g_widgets1.getChannelsManager();
    const channel = channelsManager.findChannel(channelName);
    // not _getChannelValue(): this is a text if the PV has no value
    const pvValue = channelsManager.getWidgetValue(channelName, true);
    if (typeof pvValue === "number") {
        if (!Number.isFinite(pvValue)) {
            return itemValue;
        }
        const result = setBit(pvValue, bit, itemValue, channel && signedIntegerSize(channel));
        // a larger number no longer has single bits
        if (!Number.isSafeInteger(result)) {
            return undefined;
        }
        // the changed number of an enum PV may be a state that does not exist
        const numStates = channelsManager.getNumerOfStringsUsed(channelName) ?? 0;
        return numStates > 0 && result >= numStates ? undefined : result;
    }
    if (typeof pvValue === "string") {
        // a 64-bit integer that does not fit in a number also arrives as text, its other bits would be lost
        const isLongInteger = /^-?\d+$/.test(pvValue) && !Number.isSafeInteger(Number(pvValue));
        return isLongInteger ? undefined : itemValue;
    }
    return undefined;
};
