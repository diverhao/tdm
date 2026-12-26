import { g_widgets1 } from "../global/GlobalVariables";

/**
 * Hide or show widgets without a flush. A key without a widget is skipped: a member may have been
 * deleted, and a Repeater takes its template widgets out of the display in operating mode.
 */
export const setWidgetsHidden = (widgetKeys: Iterable<string>, hidden: boolean): void => {
    for (const widgetKey of widgetKeys) {
        const widget = g_widgets1.getBaseWidget(widgetKey);
        if (hidden) {
            widget?.hide(false);
        } else {
            widget?.unhide(false);
        }
    }
};
