import { Channel_ACCESS_RIGHTS } from "../../common/Epics";
import { g_widgets1 } from "../global/GlobalVariables";
import type { BaseWidget } from "./BaseWidget/BaseWidget";

/**
 * The display is in operation, this widget belongs to it and is shown, and its PV can be written.
 * A Group hides the widgets of the tabs that are not selected, and a rule can hide a slider while it is dragged. No
 * mouse event tells it.
 *
 * @param neededRight a step or a drag starts from the present value, so the PV must also be readable
 */
export const canWriteNow = (widget: BaseWidget, neededRight: Channel_ACCESS_RIGHTS = Channel_ACCESS_RIGHTS.READ_WRITE): boolean => {
    return !g_widgets1.isEditing()
        && g_widgets1.getWidget(widget.getWidgetKey()) === widget
        && !widget.isHidden()
        && !widget.isInvisible()
        && widget._getChannelAccessRight() >= neededRight;
};
