import type { BaseWidget } from "./BaseWidget";

// Widgets that were converted from a .bob file choose their state as in Phoebus.

/** These widgets are either on or off. Without a bit number they are on for every number but 0. */
const onOffTypes = new Set(["LED", "BooleanButton", "CheckBox", "SlideButton"]);

export const isPhoebusWidget = (widget: BaseWidget): boolean => widget.getText()["phoebus"] === true;

export const isPhoebusOnOffWidget = (widget: BaseWidget): boolean => isPhoebusWidget(widget) && onOffTypes.has(widget.getType());

/** With these values an item is the state of a bit, 0 for off and 1 for on. */
export const isBitValue = (itemValue: number | string) => itemValue === 0 || itemValue === 1;

/**
 * What a widget without a bit number looks for among the values of its items. This is the value of the PV, but
 * Phoebus cuts off the decimals before it chooses a state.
 */
export const calcStateValue = (widget: BaseWidget, pvValue: unknown, itemValues: (number | string)[]): unknown => {
    if (typeof pvValue !== "number" || !Number.isFinite(pvValue)) {
        return pvValue;
    }
    if (isPhoebusOnOffWidget(widget)) {
        const integer = Math.trunc(pvValue);
        return itemValues.every(isBitValue) && integer !== 0 ? 1 : integer;
    }
    return isPhoebusWidget(widget) && widget.getType() === "LEDMultiState" ? Math.trunc(pvValue) : pvValue;
};
