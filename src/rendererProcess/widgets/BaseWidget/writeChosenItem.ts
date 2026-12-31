import { g_widgets1 } from "../../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget";
import { findWriteTarget, writeItem } from "./twoStateWrite";

/**
 * Write the value of the item that the operator chose in a ChoiceButton, ComboBox or RadioButton.
 *
 * @param name the item as it was on the screen. If the items come from the PV this is the name of a state, and the PV can
 * have sent other states since then, they are drawn a moment later. The name of an own item is only a label, it does not matter.
 */
export const writeChosenItem = (widget: BaseWidget, index: number, name: string) => {
    if (g_widgets1.isEditing()) {
        return;
    }
    const newName = widget.calcItemTexts()[index];
    if (widget.getAllText()["useChannelItems"] === true && newName !== name) {
        widget.showWriteProblem(widget.getChannelNames()[0], newName === undefined
            ? `it has no state "${name}" any more`
            : `this would now set it to ${newName} instead of ${name}`);
    } else if (widget.calcItemValues()[index] !== undefined) {
        writeItem(widget, findWriteTarget(widget), index);
    }
};
