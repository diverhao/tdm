import { g_widgets1 } from "../../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget";

/**
 * The names of the items that a Choice Button or Combo Box from a .bob file has of its own. As in Phoebus, they can have
 * macros.
 *
 * @returns undefined for another widget
 */
export const findListedNames = (widget: BaseWidget): string[] | undefined => {
    if (widget.getText()["phoebus"] !== true || !["ChoiceButton", "ComboBox"].includes(widget.getType()) || g_widgets1.isEditing()) {
        return undefined;
    }
    const names = widget.getItemNames();
    if (!names.some((name) => name.includes("$"))) {
        return names;
    }
    const macros = widget.getAllMacros();
    return names.map((name) => macros.apply(name));
};

/**
 * A Choice Button or Combo Box from a .bob file can have its own list of items, which leaves out states of the PV or has
 * them in another order. As in Phoebus, each item is the state of the PV with the same name.
 *
 * @returns the values of the items, NaN for one that the PV does not have. Undefined if this is another widget, or the
 *          PV has no states.
 */
export const findListedStates = (widget: BaseWidget): number[] | undefined => {
    const names = findListedNames(widget);
    if (names === undefined || widget.getAllText()["useChannelItems"] === true) {
        return undefined;
    }
    const channelsManager = g_widgets1.getChannelsManager();
    const channelName = widget.getChannelNames()[0];
    const states = channelsManager.getEnumChoices(channelName)?.slice(0, channelsManager.getNumerOfStringsUsed(channelName) ?? 0) ?? [];
    if (states.length === 0) {
        return undefined;
    }
    // nobody sees a blank at the end of a name
    const stateNames = states.map((state) => state.trim());
    return names.map((name) => {
        const index = stateNames.indexOf(name.trim());
        return index === -1 ? NaN : index;
    });
};
