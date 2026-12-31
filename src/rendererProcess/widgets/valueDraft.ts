import * as React from "react";
import { Channel_ACCESS_RIGHTS, ChannelProtocol, isNumericText, type type_IaValue } from "../../common/Epics";
import { g_widgets1 } from "../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget/BaseWidget";
import { describePvType } from "./BaseWidget/twoStateWrite";

/** The text in the input box for the value of a PV, from the moment when it gets the focus until the Enter key. */
export type type_valueDraft = {
    text: string;
    isEdited: boolean;
    /** The PV at the beginning. Its text can be rounded, or be the name of several states. */
    shown: { text: string, value: type_IaValue | undefined };
    /** The PV for which the text was typed, see {@link describeTarget}. It is empty if the PV was not connected yet. */
    target: string;
};

/** Why a text is not written, as a part of a message to the user. */
export const otherPvProblem = "the PV has another type, unit or other states now";

/**
 * What a typed text means and what it replaces: the type, the unit and the states of the PV, and whether it is an array. A
 * server can come back with another PV of the same name. It is empty for a PV that was never connected.
 */
export const describeTarget = (channelName: string): string => {
    const channels = g_widgets1.getChannelsManager();
    const channel = channels.findChannel(channelName);
    const isEpics = channel?.protocol === ChannelProtocol.CA || channel?.protocol === ChannelProtocol.PVA;
    if (!channel || (isEpics && channel.needsMetadata() && !channel.hasOldMetadata())) {
        return "";
    }
    // the type of a PVA channel tells it
    const isCaArray = channel.protocol === ChannelProtocol.CA && channel.getValueCount() > 1;
    return JSON.stringify([describePvType(channel), isCaArray, channels.getUnit(channelName), channels.getEnumChoices(channelName)]);
};

const isConnected = (widget: BaseWidget): boolean => {
    return g_widgets1.getChannelsManager().findChannel(widget.getChannelNames()[0])?.isConnected() === true;
};

/** Whether the operator can type a new value. A CA channel keeps its access right while the PV is away. */
export const canEditDraft = (widget: BaseWidget): boolean => {
    return widget._getChannelAccessRight() >= Channel_ACCESS_RIGHTS.WRITE_ONLY && isConnected(widget);
};

/**
 * The text of an input box. It is undefined while the box shows the present value of the PV, and then the box takes no keys.
 *
 * An untouched box loses the focus when its PV goes away or cannot be written any more: its text would be out of date when
 * the PV is back, and the enter key would write it. It also does when the PV comes, or can be written now: the keys that were
 * pressed before are lost, and the rest of a number is another number. What the operator has begun to type stays.
 */
export const useDraft = <T extends { isEdited: boolean }>(inputRef: React.RefObject<HTMLInputElement | null>, canEdit: boolean) => {
    const [draft, setDraft] = React.useState<T | undefined>(undefined);
    // before the next key can arrive
    React.useLayoutEffect(() => {
        if (!draft?.isEdited) {
            inputRef.current?.blur();
        }
    }, [canEdit]);
    return [draft, setDraft] as const;
};

/**
 * For an input box that selects its text when it gets the focus: call this when it loses the focus.
 *
 * The page keeps the selection in the box, although it does not show it any more. A mouse press on selected text leaves the
 * selection alone, and the release only sets the cursor. So after the next click the first key would be added to the old
 * number instead of replacing it. The selection of the box itself, see setSelectionRange(), has no effect on this.
 */
export const clearSelection = () => {
    window.getSelection()?.removeAllRanges();
};

/**
 * The first click in a box that selects its text when it gets the focus, also when this window comes back.
 *
 * While another window has the focus, the box is still the active one. It gets the focus and selects its text before it gets
 * the click that brings this window back, and that click would only set the cursor in the selected text. So the box gives up
 * its place at the first click after that, and the same click enters it again. This does not happen to a typed text.
 */
export const useFirstClick = (inputRef: React.RefObject<HTMLInputElement | null>, draft: { isEdited: boolean } | undefined) => {
    const wasWindowLeft = React.useRef(false);
    const handleBlur = () => {
        clearSelection();
        wasWindowLeft.current = document.activeElement === inputRef.current;
    };
    const handleMouseDown = (event: React.MouseEvent<HTMLInputElement>) => {
        // the other buttons do not give it the focus
        if (event.button !== 0) {
            return;
        }
        // Without preventDefault(): the browser can remove the selection when the button is released, also after a press that
        // was prevented.
        if (wasWindowLeft.current && !draft?.isEdited) {
            event.currentTarget.blur();
        }
        wasWindowLeft.current = false;
    };
    return [handleBlur, handleMouseDown] as const;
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
 * @param channelName a widget with several boxes tells the PV of this one
 */
export const startDraft = (
    widget: BaseWidget,
    text: string,
    value: type_IaValue | undefined,
    channelName: string = widget.getChannelNames()[0],
): type_valueDraft => {
    return { text, isEdited: false, shown: { text, value }, target: describeTarget(channelName) };
};

export const editDraft = (
    widget: BaseWidget,
    draft: type_valueDraft,
    text: string,
    channelName: string = widget.getChannelNames()[0],
): type_valueDraft => {
    // The whole text belongs to the PV of its first key. One more key does not tell that the operator has noticed another PV.
    const target = (draft.isEdited && draft.target) || describeTarget(channelName);
    // the value at the beginning means nothing for a PV that came back with another type
    const shown = target === draft.target ? draft.shown : { ...draft.shown, value: undefined };
    return { text, isEdited: true, shown, target };
};

/**
 * What the text stands for if it is the same as at the beginning: the value of the PV, not the rounded number or the first
 * state with this name. But a number that the operator has typed counts as it was typed, also if the rounded one looked the
 * same.
 *
 * @returns undefined if the text itself is meant
 */
const findMeantValue = (widget: BaseWidget, { text, isEdited, shown }: type_valueDraft): type_IaValue | undefined => {
    if (text !== shown.text) {
        return undefined;
    }
    const hasStates = Boolean(g_widgets1.getChannelsManager().getEnumChoices(widget.getChannelNames()[0])?.length);
    const isNumber = !hasStates && widget.getAllText()["format"] !== "string" && [shown.value].flat().every(element => isNumericText(`${element}`));
    return isEdited && isNumber ? undefined : shown.value;
};

/**
 * Write what the operator has entered.
 *
 * @param limit keeps a value inside the limits of the widget
 */
export const submitDraft = (
    widget: BaseWidget,
    draft: type_valueDraft,
    limit: (value: string | number) => string | number = value => value,
) => {
    const { text, isEdited, shown, target } = draft;
    const channelName = widget.getChannelNames()[0];
    if (!canEditDraft(widget)) {
        if (isEdited) widget.showWriteProblem(channelName, isConnected(widget) ? "the PV is read-only" : "the PV is not connected");
        return;
    }
    // without a value it shows the name of the PV
    if (!isEdited && shown.value === undefined) {
        return;
    }
    // the server can come back with another PV before the enter key, and again before the user has confirmed the write
    const isSamePv = () => {
        const isSame = target === describeTarget(channelName);
        if (!isSame) widget.showWriteProblem(channelName, otherPvProblem);
        return isSame;
    };
    if (!isSamePv()) {
        return;
    }
    const input = findMeantValue(widget, draft) ?? widget.removeShownUnit(text);
    const value = Array.isArray(input) ? input : limit(input);
    // The question tells what is written. The text of a number can be rounded, and a limit replaces it.
    const isRounded = typeof [value].flat()[0] === "number" && widget.getAllText()["format"] !== "string";
    const change = value !== input || isRounded ? undefined : `change ${channelName} to ${text}`;
    widget.putChannelValue(channelName, value, () => isSamePv() ? value : undefined, change);
};
