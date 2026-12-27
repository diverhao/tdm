import { isNumericText } from "../../common/Epics";
import { g_widgets1 } from "../global/GlobalVariables";

/**
 * The first name of a real channel, "" if there is none. An XY Plot without a PV for x has an empty name in front of
 * the others. A name that is a number is a constant, unless there is such a PV.
 */
export const findFirstChannelName = (channelNames: string[]): string => {
    const isPv = (channelName: string) => g_widgets1.getChannelsManager().findChannel(channelName)?.isConnected() === true;
    return channelNames.find(channelName => channelName.trim() !== "" && (!isNumericText(channelName) || isPv(channelName))) ?? "";
};
