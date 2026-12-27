import { Channel_ACCESS_RIGHTS, type type_IaValue } from "../../common/Epics";
import { g_widgets1 } from "../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget/BaseWidget";
import { describePvType } from "./BaseWidget/twoStateWrite";

/** The text in the input box of a TextEntry or Spinner, from the moment when it gets the focus until the Enter key. */
export type type_valueDraft = {
    text: string;
    isEdited: boolean;
    /** The PV at the beginning. Its text can be rounded, or be the name of several states. */
    shown: { text: string, unit: string, value: type_IaValue | undefined };
    /** The type and the states of the PV when the text was typed, they tell what it means. */
    target: string;
};

const describeTarget = (widget: BaseWidget): string => {
    const channels = g_widgets1.getChannelsManager();
    const channelName = widget.getChannelNames()[0];
    const channel = channels.findChannel(channelName);
    return channel ? `${describePvType(channel)} ${JSON.stringify(channels.getEnumChoices(channelName) ?? [])}` : "";
};

const isConnected = (widget: BaseWidget): boolean => {
    return g_widgets1.getChannelsManager().findChannel(widget.getChannelNames()[0])?.isConnected() === true;
};

/** Whether the operator can type a new value. A CA channel keeps its access right while the PV is away. */
export const canEditDraft = (widget: BaseWidget): boolean => {
    return widget._getChannelAccessRight() >= Channel_ACCESS_RIGHTS.WRITE_ONLY && isConnected(widget);
};

/** The value behind the text that a widget shows, taken when it is drawn. */
export const findShownValue = (widget: BaseWidget): type_IaValue | undefined => {
    return g_widgets1.getChannelsManager().getWidgetValue(widget.getChannelNames()[0], true);
};

/**
 * The PV can have a newer value that is not drawn yet. The text in the box must not change when it gets the focus: it would
 * lose its selection, and the first key would be added to it instead of replacing it.
 *
 * @param text on the screen
 * @param value see {@link findShownValue}
 */
export const startDraft = (widget: BaseWidget, text: string, value: type_IaValue | undefined): type_valueDraft => {
    return { text, isEdited: false, shown: { text, unit: widget._getChannelUnit(), value }, target: describeTarget(widget) };
};

export const editDraft = (widget: BaseWidget, draft: type_valueDraft, text: string): type_valueDraft => {
    const target = describeTarget(widget);
    // the value at the beginning means nothing for a PV that came back with another type
    const shown = target === draft.target ? draft.shown : { ...draft.shown, value: undefined };
    return { text, isEdited: true, shown, target };
};

/**
 * Write what the operator has entered. A text that is the same as at the beginning stands for the value of the PV, not for
 * the rounded number or the first state with this name.
 *
 * @param limit keeps a value inside the limits of the widget
 */
export const submitDraft = (
    widget: BaseWidget,
    { text, isEdited, shown, target }: type_valueDraft,
    limit: (value: string | number) => string | number = value => value,
) => {
    const channelName = widget.getChannelNames()[0];
    if (!isConnected(widget)) {
        if (isEdited) widget.showWriteProblem(channelName, "the PV is not connected");
        return;
    }
    // without a value it shows the name of the PV
    if (!canEditDraft(widget) || (!isEdited && shown.value === undefined)) {
        return;
    }
    if (target !== describeTarget(widget)) {
        widget.showWriteProblem(channelName, "the PV has another type or other states now");
        return;
    }
    const isShownValue = text === shown.text && shown.unit === widget._getChannelUnit();
    const input = (isShownValue ? shown.value : undefined) ?? widget.removeShownUnit(text);
    const value = Array.isArray(input) ? input : limit(input);
    widget.putChannelValue(channelName, value, undefined, `change ${channelName} to ${value === input ? text : value}`);
};
