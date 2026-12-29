import { Channel_DBR_TYPE, ChannelProtocol } from "../../../common/Epics";
import { getBit, setBit, type type_bitChange } from "../../../common/bits";
import type { RendererChannel } from "../../channel/ChannelsManager";
import { signedIntegerSize } from "../../channel/signedIntegerSize";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget";
import { calcStateValue, isBitValue, isLongInteger, isPhoebusWidget } from "./phoebusState";

// The writes of the widgets with two states: BooleanButton, CheckBox and SlideButton. Item 0 is off, item 1 is on.
// With a bit number and the item values 0 and 1 such a widget owns one bit of its PV, not the whole value. The widgets
// that offer several items (ChoiceButton, ComboBox and RadioButton) write in the same way.

type type_itemValues = (number | string)[];

/**
 * What a click writes to. A rule can select another bit before the user has confirmed the write, or before the push
 * button is released, but both belong to the bit of the click.
 */
export type type_writeTarget = {
    channelName: string;
    itemValues: type_itemValues;
    /** undefined for the whole value */
    bit: number | undefined;
    /** The server can come back with another type before the write is done. */
    pvType: string;
    stateNames: string[] | undefined;
    /** When this connection to the main process ends, the main process releases the push button. */
    connection: unknown;
};

/** A value to write, or why there is none, as a part of a message to the user. */
type type_itemWrite = { value: number | string, bitChange?: type_bitChange, problem?: undefined } | { value?: undefined, bitChange?: undefined, problem: string };

const twoStateTypes = new Set(["BooleanButton", "CheckBox", "SlideButton"]);

export const isTwoStateWidget = (widget: BaseWidget): boolean => twoStateTypes.has(widget.getType());

/** The bit that a widget with this bit number owns, undefined if it is the whole value. */
export const findOwnedBit = (bit: number, itemValues: type_itemValues): number | undefined => {
    return bit >= 0 && isBitValue(itemValues[0]) && isBitValue(itemValues[1]) ? bit : undefined;
};

/**
 * The item that a value of the PV stands for, undefined if there is none.
 *
 * @param bit see findOwnedBit()
 */
export const findTwoStateItem = (widget: BaseWidget, bit: number | undefined, itemValues: type_itemValues, rawValue: unknown): number | undefined => {
    const values: unknown[] = itemValues;
    let index: number;
    if (bit !== undefined && isPhoebusWidget(widget) && Array.isArray(rawValue) && rawValue.length === 1) {
        rawValue = rawValue[0];
    }
    if (typeof rawValue === "number" && bit !== undefined) {
        index = values.indexOf(getBit(rawValue, bit));
    } else if (typeof rawValue === "string" && bit !== undefined && isPhoebusWidget(widget) && isLongInteger(rawValue)) {
        index = values.indexOf(Number(BigInt.asUintN(1, BigInt(rawValue) >> BigInt(bit))));
    } else if (typeof rawValue === "string" && !isPhoebusWidget(widget)) {
        // a PV with a text gets a number as text. In Phoebus a text is neither on nor off.
        index = itemValues.findIndex((itemValue) => `${itemValue}` === rawValue);
    } else {
        index = values.indexOf(calcStateValue(widget, rawValue, itemValues));
        if (index < 0 && typeof rawValue === "number") {
            // the item values can be the labels of an enum PV
            index = values.indexOf(g_widgets1.getChannelsManager().getEnumChoices(widget.getChannelNames()[0])?.[rawValue]);
        }
    }
    return index < 0 ? undefined : index;
};

/** What a click on the widget writes to now. */
export const findWriteTarget = (widget: BaseWidget): type_writeTarget => {
    const channelName = widget.getChannelNames()[0];
    const channels = g_widgets1.getChannelsManager();
    const channel = channels.findChannel(channelName);
    const itemValues = widget.calcItemValues();
    const pvValue = channels.getWidgetValue(channelName, true);
    // a text has no bits
    const bit = typeof pvValue === "string" && !isLongInteger(pvValue) ? undefined : findOwnedBit(findWrittenBit(widget), itemValues);
    return {
        channelName, itemValues, bit,
        pvType: channel === undefined ? "" : describePvType(channel),
        stateNames: channels.getEnumChoices(channelName),
        connection: channels.getIpc().getWebSocketClient(),
    };
};

/** A Boolean button of Phoebus that shows the whole value still changes only the lowest bit. */
const findWrittenBit = (widget: BaseWidget): number => {
    const bit = widget.getAllText()["bit"];
    return bit < 0 && widget.getType() === "BooleanButton" && isPhoebusWidget(widget) ? 0 : bit;
};

/** The item that a click on the widget selects: on if the PV is off, else off. */
const calcToggledItem = (widget: BaseWidget, { channelName, bit, itemValues }: type_writeTarget): 0 | 1 => {
    // the PV may not have answered to the click before
    const rawValue = g_widgets1.getChannelsManager().getWrittenWord(channelName) ?? widget._getChannelValue(true);
    const index = findTwoStateItem(widget, bit, itemValues, rawValue);
    if (index === undefined) {
        // an unknown number is not off, an unknown text is not on
        return typeof rawValue === "number" ? 0 : 1;
    }
    return index === 0 ? 1 : 0;
};

/** Bring the PV of the widget to its other item. */
export const toggleItem = (widget: BaseWidget) => {
    const target = findWriteTarget(widget);
    writeItem(widget, target, calcToggledItem(widget, target));
};

/** Bring the PV of the widget to an item. If this is not possible, nothing is written and the user is told. */
export const writeItem = (widget: BaseWidget, target: type_writeTarget, item: number) => {
    const { channelName } = target;
    // it is calculated again when the user has confirmed the write
    const calcWrite = () => {
        const write = calcItemWrite(widget, target, item);
        if (write.problem !== undefined) {
            widget.showWriteProblem(channelName, write.problem);
        }
        return write;
    };
    const { value, bitChange } = calcWrite();
    if (value !== undefined) {
        widget.putChannelValue(channelName, value, () => calcWrite().value, describeBitChange(target, item), bitChange);
    }
};

/** Why a push button must not go down: the write for the press or the one for the release is not possible. */
export const findPushProblem = (widget: BaseWidget, target: type_writeTarget, itemAfterPress: 0 | 1): string | undefined => {
    return calcItemWrite(widget, target, 1 - itemAfterPress).problem ?? calcItemWrite(widget, target, itemAfterPress).problem;
};

/** Let the main process bring the PV to an item if this page goes away while its push button is held down. */
export const holdItem = (widget: BaseWidget, { channelName, bit, itemValues }: type_writeTarget, item: 0 | 1) => {
    const channels = g_widgets1.getChannelsManager();
    const channel = channels.findChannel(channelName);
    const isNumber = typeof channels.getWidgetValue(channelName, true) === "number";
    // the other bits can change until then
    const change = channel !== undefined && isNumber && bit !== undefined ? calcBitChange(widget, channel, bit) : undefined;
    channels.holdPushButton(widget.getWidgetKey(), channelName, itemValues[item], change);
};

/**
 * Bring the PV to an item because the push button is up again. This does not ask the user, but tells if the PV may
 * have kept the value of the pressed button.
 */
export const releaseItem = async (widget: BaseWidget, target: type_writeTarget, item: 0 | 1) => {
    const { channelName, connection, stateNames } = target;
    const channels = g_widgets1.getChannelsManager();
    const ipc = channels.getIpc();
    const isReleasedByMainProcess = () => !ipc.isConnected() || ipc.getWebSocketClient() !== connection;
    if (g_widgets1.isEditing() || isReleasedByMainProcess()) {
        return;
    }
    const channel = channels.findChannel(channelName);
    const write = calcItemWrite(widget, target, item);
    let { problem } = write;
    if (write.value !== undefined) {
        const [oldName, newName] = [stateNames, channels.getEnumChoices(channelName)].map((names) => names?.[write.value as number]);
        if (oldName !== newName) {
            problem = `this would now set it to ${newName ?? write.value} instead of ${oldName ?? write.value}`;
        } else if (await channels.put(channelName, write.value, { bitChange: write.bitChange }) || channel !== channels.findChannel(channelName) || isReleasedByMainProcess()) {
            // it is written, or the display was replaced in the meantime
            return;
        } else {
            problem = "the PV did not accept the value or did not answer";
        }
    }
    widget.showWriteProblem(channelName, `${problem}. The push button is released, but the PV may still have the value of the pressed button`);
};

/** The bit that an item changes, undefined if it is the whole value. A list can have other values than 0 and 1, too. */
const findItemBit = ({ bit, itemValues }: type_writeTarget, item: number): number | undefined => {
    return isBitValue(itemValues[item]) ? bit : undefined;
};

/** The other bits can change until the user has confirmed the write, so the question must not tell the whole number. */
const describeBitChange = (target: type_writeTarget, item: number): string | undefined => {
    const { channelName, itemValues } = target;
    const bit = findItemBit(target, item);
    // the states of an enum PV have names
    const hasNames = !!g_widgets1.getChannelsManager().getNumerOfStringsUsed(channelName);
    return bit === undefined || hasNames ? undefined : `set bit ${bit} of ${channelName} to ${itemValues[item]}`;
};

/** The value for an item. If the widget owns one bit, this is the present value of the PV with this bit changed. */
const calcItemWrite = (widget: BaseWidget, target: type_writeTarget, item: number): type_itemWrite => {
    const { channelName, itemValues, pvType } = target;
    const channels = g_widgets1.getChannelsManager();
    const channel = channels.findChannel(channelName);
    if (!channel?.isConnected()) {
        return { problem: "the PV is not connected" };
    }
    if (describePvType(channel) !== pvType) {
        return { problem: "the PV has another type now" };
    }
    const itemValue = itemValues[item];
    if (itemValue === undefined) {
        return { problem: `it has no state ${item}` };
    }
    const bit = findItemBit(target, item);
    const write = bit === undefined ? { value: itemValue } : changeBit(widget, channel, channelName, bit, Number(itemValue));
    const problem = write.value === undefined
        ? write.problem
        : channels.findArrayProblem(channelName, write.value) ?? channels.findInputProblem(channelName, write.value);
    return problem === undefined ? write : { problem };
};

const changeBit = (widget: BaseWidget, channel: RendererChannel, channelName: string, bit: number, bitValue: number): type_itemWrite => {
    const channels = g_widgets1.getChannelsManager();
    // not _getChannelValue(): this is a text if the PV has no value
    const pvValue = channels.getWidgetValue(channelName, true);
    if (channel.protocol === ChannelProtocol.CA && !channel.hasMonitorData()) {
        // The metadata has a value, too, but the other bits may have changed since. The main process does not know it at all.
        return { problem: "it has not sent its value yet" };
    }
    if (typeof pvValue !== "number") {
        return { problem: pvValue === undefined ? "it has no value yet" : `one bit of the value ${pvValue} cannot be changed` };
    }
    if (!Number.isInteger(bit) || bit >= countBits(channel)) {
        return { problem: `it has no bit ${bit}` };
    }
    // another bit that was written just before may not have arrived yet
    const presentWord = Math.trunc(channels.getWrittenWord(channelName) ?? pvValue);
    // NaN and Infinity have no other bits to keep
    const word = Number.isFinite(presentWord) ? presentWord : 0;
    const bitChange = calcBitChange(widget, channel, bit);
    const result = setBit(word, bit, bitValue, bitChange?.signedSize);
    // the other bits of a very large number would not be kept
    if (!Number.isSafeInteger(result) || (isFloat32(channel) && Math.fround(result) !== result)) {
        return { problem: `one bit of the value ${pvValue} cannot be changed` };
    }
    // the changed number of an enum PV may be a state that does not exist
    const numStates = channels.getNumerOfStringsUsed(channelName) ?? 0;
    return numStates > 0 && result >= numStates ? { problem: `it has no state ${result}` } : { value: result, bitChange };
};

/**
 * How the main process changes a bit in the newest number that it knows, undefined for a boolean, which has no other bits.
 *
 * In Phoebus a floating-point or local PV holds a signed 32-bit word.
 */
const calcBitChange = (widget: BaseWidget, channel: RendererChannel, bit: number): type_bitChange | undefined => {
    const isSignedWord = isPhoebusWidget(widget) && unsignedIntegerSize(channel) === undefined;
    return isBoolean(channel) ? undefined : { bit, signedSize: signedIntegerSize(channel) ?? (isSignedWord ? 32 : undefined) };
};

/** The type of the PVA field with the value, NaN if it is not known or for another protocol. */
const pvaTypeIndex = (channel: RendererChannel): number => {
    return channel.protocol === ChannelProtocol.PVA ? Number(channel.getPvaFieldType(channel.getValuePvRequest())?.typeIndex) : NaN;
};

const isBoolean = (channel: RendererChannel): boolean => pvaTypeIndex(channel) === 0;

const isFloat32 = (channel: RendererChannel): boolean => {
    return channel.protocol === ChannelProtocol.CA ? channel.getValueType() === Channel_DBR_TYPE.DBR_FLOAT : pvaTypeIndex(channel) === 0x42;
};

const unsignedIntegerSize = (channel: RendererChannel): number | undefined => {
    const typeIndex = pvaTypeIndex(channel);
    return typeIndex >= 0x24 && typeIndex <= 0x27 ? 8 * 2 ** (typeIndex - 0x24) : undefined;
};

/** The number of single bits in a value. A floating-point or local PV holds each whole number up to 53 bits. */
const countBits = (channel: RendererChannel): number => {
    return isBoolean(channel) ? 1 : signedIntegerSize(channel) ?? unsignedIntegerSize(channel) ?? 53;
};

/** A text that is different for PVs of different types. */
export const describePvType = (channel: RendererChannel): string => {
    if (channel.protocol === ChannelProtocol.CA) {
        return `${channel.getValueType()}`;
    }
    return channel.protocol === ChannelProtocol.PVA ? `${channel.getValuePvRequest()} ${pvaTypeIndex(channel)}` : "";
};
