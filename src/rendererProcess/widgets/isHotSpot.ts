import type { BaseWidget } from "./BaseWidget/BaseWidget";

/**
 * A button that is always invisible is a hidden place to click on. EDM displays have such buttons on top of pictures.
 * A button that its rules show and hide is none, it does not react while it is hidden. Neither does one from a .bob
 * file, because Phoebus does not find invisible buttons.
 */
export const isHotSpot = (widget: BaseWidget): boolean => {
    if (widget.getText()["phoebus"] === true) return false;
    const rules = widget.getRulesTdl().filter(({ propertyName }) => propertyName === "Invisible in Operation");
    const isInvisible = widget.getText()["invisibleInOperation"] === true
        || rules.some(({ boolExpression }) => `${boolExpression}`.trim() === "true");
    return isInvisible && rules.every(({ propertyValue }) => `${propertyValue}`.trim() === "true");
};
