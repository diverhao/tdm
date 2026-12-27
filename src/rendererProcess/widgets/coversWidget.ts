import type { BaseWidget } from "./BaseWidget/BaseWidget";
import { parseCSSAngle } from "../../common/GlobalMethods";
import { calcRotatedSize } from "../global/PlotHelpers";

/** Whether a widget lies completely inside another one, its edges can be on the edges of the other one. */
export const coversWidget = (outer: BaseWidget, inner: BaseWidget): boolean => {
    const { left, top, width, height } = outer.getStyle();
    const style = inner.getStyle();
    return left <= style.left && top <= style.top
        && left + width >= style.left + style.width && top + height >= style.top + style.height;
};

/** Almost all widgets have this angle, and this is called for each widget of a display. */
const angleOf = (transform: string): number => transform === "rotate(0deg)" ? 0 : parseCSSAngle(transform);

/** The same for the widgets as they are seen: a rotated widget turns around its center. */
export const coversRotatedWidget = (outer: BaseWidget, inner: BaseWidget): boolean => {
    const frame = outer.getStyle();
    const style = inner.getStyle();
    const frameAngle = angleOf(frame.transform);
    const angle = angleOf(style.transform);
    if (frameAngle === 0 && angle === 0) {
        return coversWidget(outer, inner);
    }
    // the position from center to center, and the size of the inner widget, along the sides of the frame
    const dx = style.left + style.width / 2 - frame.left - frame.width / 2;
    const dy = style.top + style.height / 2 - frame.top - frame.height / 2;
    const cos = Math.cos(frameAngle * Math.PI / 180);
    const sin = Math.sin(frameAngle * Math.PI / 180);
    const [width, height] = calcRotatedSize(style.width, style.height, `rotate(${angle - frameAngle}deg)`);
    const roundingError = 1e-6;
    return Math.abs(dx * cos + dy * sin) + width / 2 <= frame.width / 2 + roundingError
        && Math.abs(dy * cos - dx * sin) + height / 2 <= frame.height / 2 + roundingError;
};
