import { g_widgets1 } from "../global/GlobalVariables";

/**
 * The number from which the next step of a Spinner or ScaledSlider starts.
 *
 * Quick steps add up, although the PV has not answered to the first one. A held key or button waits for the answer:
 * it would run ahead of a slow device, and go on there after the release.
 *
 * @param value present value of the PV
 * @param isRepeat the key or button is held, this is not its first step
 * @returns undefined if the step has to wait
 */
export const findStepStart = (channelName: string, value: number, isRepeat: boolean): number | undefined => {
    const channels = g_widgets1.getChannelsManager();
    const writtenValue = channels.getWrittenWord(channelName);
    if (writtenValue === undefined) {
        return value;
    }
    if (isRepeat) {
        return undefined;
    }
    const channel = channels.findChannel(channelName);
    const low = channel?.getLowerCtrlLimit();
    const high = channel?.getUpperCtrlLimit();
    if (low === undefined || high === undefined || low >= high) {
        return writtenValue;
    }
    // A record at its limit does not answer, because its value stays the same. The number that it has there is the limit,
    // not the last answer. Another PV may not keep to its limits, and its value can be outside of them.
    return Math.min(Math.max(writtenValue, Math.min(low, value)), Math.max(high, value));
};
