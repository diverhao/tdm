import { ChannelProtocol } from "../../../common/Epics";
import { getBit, setBit } from "../../../common/bits";
import { Log } from "../../../common/Log";
import type { RendererChannel } from "../../channel/ChannelsManager";
import { signedIntegerSize } from "../../channel/signedIntegerSize";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget";
import { calcStateValue, isBitValue, isPhoebusWidget } from "./phoebusState";

// The writes of the widgets with two states: BooleanButton, CheckBox and SlideButton. Item 0 is off, item 1 is on.
// With a bit number and the item values 0 and 1 such a widget owns one bit of its PV, not the whole value.

const ownsOneBit = (bit: number, itemValues: (number | string)[]) => {
    return bit >= 0 && isBitValue(itemValues[0]) && isBitValue(itemValues[1]);
};

/**
 * The number of the bit that the widget writes, negative for the whole value. A Boolean button of Phoebus that shows
 * the whole value still changes only the lowest bit.
 */
const calcWrittenBit = (widget: BaseWidget): number => {
    const bit = widget.getAllText()["bit"];
    return bit < 0 && widget.getType() === "BooleanButton" && isPhoebusWidget(widget) ? 0 : bit;
};

/** The item that a click on the widget selects: on if the PV is off, else off. */
export const calcToggledItem = (widget: BaseWidget): 0 | 1 => {
    const rawValue = widget._getChannelValue(true);
    const bit = calcWrittenBit(widget);
    const itemValues = widget.calcItemValues();

    let index: number;
    if (typeof rawValue === "number" && ownsOneBit(bit, itemValues)) {
        index = itemValues.findIndex((itemValue) => itemValue === getBit(rawValue, bit));
    } else {
        const stateValue = calcStateValue(widget, rawValue, itemValues);
        index = itemValues.findIndex((itemValue) => itemValue === stateValue);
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
    widget.putChannelValue(channelName, value, calcValue, describeBitChange(widget, item));
};

/** Let the main process bring the PV to an item if this page goes away while its push button is held down. */
export const holdItem = (widget: BaseWidget, releaseItem: 0 | 1) => {
    const releaseValue = calcItemWriteValue(widget, releaseItem);
    if (releaseValue === undefined) {
        return;
    }
    const channelName = widget.getChannelNames()[0];
    const channelsManager = g_widgets1.getChannelsManager();
    const channel = channelsManager.findChannel(channelName);
    const word = channelsManager.getWidgetValue(channelName, true);
    const bit = calcWrittenBit(widget);
    const itemValues = widget.calcItemValues();
    if (channel !== undefined && typeof word === "number" && ownsOneBit(bit, itemValues)) {
        // the other bits can change until then
        channelsManager.holdPushButton(widget.getWidgetKey(), channelName, itemValues[releaseItem], { bit, signedSize: calcWordSize(widget, channel, word, bit) });
    } else {
        channelsManager.holdPushButton(widget.getWidgetKey(), channelName, releaseValue);
    }
};

/** The other bits can change until the user has confirmed the write, so the question must not tell the whole number. */
const describeBitChange = (widget: BaseWidget, item: 0 | 1): string | undefined => {
    const channelName = widget.getChannelNames()[0];
    const bit = calcWrittenBit(widget);
    const itemValues = widget.calcItemValues();
    const channelsManager = g_widgets1.getChannelsManager();
    const isBitOfNumber = ownsOneBit(bit, itemValues)
        && typeof channelsManager.getWidgetValue(channelName, true) === "number"
        // the states of an enum PV have names
        && !channelsManager.getNumerOfStringsUsed(channelName);
    return isBitOfNumber ? `set bit ${bit} of ${channelName} to ${itemValues[item]}` : undefined;
};

/**
 * The value for an item. If the widget owns one bit, this is the present value of the PV with this bit changed.
 *
 * @returns undefined if there is nothing correct to write
 */
const calcItemWriteValue = (widget: BaseWidget, item: 0 | 1): number | string | undefined => {
    const bit = calcWrittenBit(widget);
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
        // another bit that was written just before may not have arrived yet
        const word = Math.trunc(channelsManager.getWrittenWord(channelName) ?? pvValue);
        if (!Number.isFinite(word)) {
            return itemValue;
        }
        const result = setBit(word, bit, itemValue, channel && calcWordSize(widget, channel, word, bit));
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

/**
 * Size in bits of a word whose top bit makes it negative, undefined if there is no such bit.
 *
 * A floating-point or local PV can also hold a signed 32-bit word. It is one if it is negative, and in Phoebus always.
 */
const calcWordSize = (widget: BaseWidget, channel: RendererChannel, word: number, bit: number): number | undefined => {
    const size = signedIntegerSize(channel);
    if (size !== undefined || bit > 31 || word < -(2 ** 31) || word >= 2 ** 31) {
        return size;
    }
    return word < 0 || (isPhoebusWidget(widget) && !isUnsignedInteger(channel)) ? 32 : undefined;
};

const isUnsignedInteger = (channel: RendererChannel): boolean => {
    if (channel.protocol !== ChannelProtocol.PVA) {
        return false;
    }
    const typeIndex = Number(channel.getPvaFieldType(channel.getValuePvRequest())?.typeIndex);
    return typeIndex >= 0x24 && typeIndex <= 0x27;
};
