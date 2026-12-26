import { undoRotation } from "../global/PlotHelpers";
import type { BaseWidget } from "./BaseWidget/BaseWidget";

/**
 * Whether a widget is shown at this place of the display. While the display runs, its rules can move, turn and hide it,
 * and a Group hides the widgets of the tabs that are not selected.
 */
export const isWidgetAt = (widget: BaseWidget, x: number, y: number): boolean => {
    if (widget.isHidden() || widget.isInvisible()) {
        return false;
    }
    const { left, top, width, height, borderWidth = 0, transform } = { ...widget.getStyle(), ...widget.getRulesStyle() };
    const [pointX, pointY] = undoRotation(x, y, { left, top, width, height }, transform);
    return pointX >= left - borderWidth && pointX <= left + width + borderWidth
        && pointY >= top - borderWidth && pointY <= top + height + borderWidth;
};
