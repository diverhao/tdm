import { isNumericText } from "../../../common/Epics";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget";
import { expandCaption, isPhoebusWidget } from "./phoebusState";

const listTypes = ["ChoiceButton", "ComboBox", "RadioButton"];

/**
 * The names of the items that a Choice Button, Combo Box or Radio Button from a .bob file has of its own. As in Phoebus,
 * they can have macros.
 *
 * @returns undefined for another widget
 */
export const findListedNames = (widget: BaseWidget): string[] | undefined => {
    if (!isPhoebusWidget(widget) || !listTypes.includes(widget.getType()) || g_widgets1.isEditing()) {
        return undefined;
    }
    const names = widget.getItemNames();
    return names.some((name) => name.includes("$")) ? names.map((name) => expandCaption(widget, name)) : names;
};

/**
 * What the items of such a widget write, if this follows from their names as in Phoebus. A PV with a text gets the name.
 * For an enum PV a Choice Button or Combo Box can leave out states or have them in another order, there each item is the
 * state of the PV with the same name.
 *
 * @returns the values of the items, NaN for a state that the PV does not have. Undefined if this is another widget, or the
 *          PV chooses its items.
 */
export const findListedStates = (widget: BaseWidget): (number | string)[] | undefined => {
    const names = findListedNames(widget);
    if (names === undefined) {
        return undefined;
    }
    const channelsManager = g_widgets1.getChannelsManager();
    const channelName = widget.getChannelNames()[0];
    const channel = channelsManager.findChannel(channelName);
    if (channel?.isConnected() && typeof channel.getValueForDisplay(true) === "string") {
        return names;
    }
    if (widget.getAllText()["useChannelItems"] === true || widget.getType() === "RadioButton") {
        return undefined;
    }
    const states = channelsManager.getEnumChoices(channelName)?.slice(0, channelsManager.getNumerOfStringsUsed(channelName) ?? 0) ?? [];
    if (states.length === 0) {
        // an item of a Combo Box that is not a number in the file can be one with the macros of this display
        const readName = (name: string) => isNumericText(name) ? Number(name) : name;
        return widget.getItemValues().map((value, index) => typeof value === "string" ? readName(names[index]) : value);
    }
    // nobody sees a blank at the end of a name
    const stateNames = states.map((state) => state.trim());
    return names.map((name) => {
        const index = stateNames.indexOf(name.trim());
        return index === -1 ? NaN : index;
    });
};
