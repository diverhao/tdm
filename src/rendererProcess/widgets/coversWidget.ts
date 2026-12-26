import type { BaseWidget } from "./BaseWidget/BaseWidget";

/** Whether a widget lies completely inside another one, its edges can be on the edges of the other one. */
export const coversWidget = (outer: BaseWidget, inner: BaseWidget): boolean => {
    const { left, top, width, height } = outer.getStyle();
    const style = inner.getStyle();
    return left <= style.left && top <= style.top
        && left + width >= style.left + style.width && top + height >= style.top + style.height;
};
