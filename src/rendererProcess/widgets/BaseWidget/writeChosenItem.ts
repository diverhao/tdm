import { g_widgets1 } from "../../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget";
import { findWriteTarget, writeItem } from "./twoStateWrite";

/**
 * Write the item that the operator chose in a ChoiceButton, ComboBox or RadioButton.
 *
 * @param name the item as it was on the screen. The PV can have sent other names since then, they are drawn a moment later.
 */
export const writeChosenItem = (widget: BaseWidget, index: number, name: string) => {
    if (g_widgets1.isEditing()) {
        return;
    }
    const itemValue = widget.calcItemValues()[index];
    const newName = widget.calcItemTexts()[index];
    if (newName !== name) {
        widget.showWriteProblem(widget.getChannelNames()[0], newName === undefined
            ? `it has no state "${name}" any more`
            : `this would now set it to ${newName} instead of ${name}`);
    } else if (Number.isNaN(itemValue)) {
        // see findListedStates()
        widget.showWriteProblem(widget.getChannelNames()[0], `it has no state "${name}"`);
    } else if (itemValue !== undefined) {
        writeItem(widget, findWriteTarget(widget), index);
    }
};
