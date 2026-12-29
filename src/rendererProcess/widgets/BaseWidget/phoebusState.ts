import type { BaseWidget } from "./BaseWidget";

// Widgets that were converted from a .bob file choose their state as in Phoebus.

/** These widgets are either on or off. Without a bit number they are on for every number but 0. */
const onOffTypes = new Set(["LED", "BooleanButton", "CheckBox", "SlideButton"]);

export const isPhoebusWidget = (widget: BaseWidget): boolean => widget.getText()["phoebus"] === true;

export const isPhoebusOnOffWidget = (widget: BaseWidget): boolean => isPhoebusWidget(widget) && onOffTypes.has(widget.getType());

/** A text of the widget itself, which can have macros in Phoebus. In a TDL it is shown as it is. */
export const expandCaption = (widget: BaseWidget, text: string): string => {
    return isPhoebusWidget(widget) && `${text}`.includes("$") ? widget.getAllMacros().apply(text) : text;
};

/** With these values an item is the state of a bit, 0 for off and 1 for on. */
export const isBitValue = (itemValue: number | string) => itemValue === 0 || itemValue === 1;

/** Which one of its symbols a Symbol or TextSymbol shows: a number without its decimals, or a text that is an integer */
export const calcSymbolIndex = (pvValue: unknown): number | undefined => {
    const number = typeof pvValue === "string" && /^[+-]?\d+$/.test(pvValue) ? Number(pvValue) : pvValue;
    return typeof number === "number" && Number.isFinite(number) ? Math.trunc(number) : undefined;
};

/**
 * What a widget without a bit number looks for among the values of its items. This is the value of the PV, but
 * Phoebus cuts off the decimals before it chooses a state.
 */
export const calcStateValue = (widget: BaseWidget, pvValue: unknown, itemValues: (number | string)[]): unknown => {
    if (isPhoebusWidget(widget) && widget.getType() === "TextSymbol") {
        const index = calcSymbolIndex(pvValue);
        const isNumbered = itemValues.every((itemValue, position) => itemValue === position);
        // the first and the last text also stand for the numbers beyond them
        return index !== undefined && isNumbered ? Math.min(Math.max(index, 0), itemValues.length - 1) : index;
    }
    // The former LED fallback rule accepted numeric text (including 64-bit integers) and
    // single-element waveforms. Convert the sample here, where the PV name is never an operand.
    if (isPhoebusWidget(widget) && widget.getType() === "LED" && itemValues.every(isBitValue)) {
        if (Array.isArray(pvValue) && pvValue.length === 1) {
            pvValue = pvValue[0];
        }
        if (typeof pvValue === "string" && pvValue.trim() !== "" && Number.isFinite(Number(pvValue))) {
            pvValue = Number(pvValue);
        }
    }
    if (typeof pvValue !== "number" || !Number.isFinite(pvValue)) {
        return pvValue;
    }
    if (isPhoebusOnOffWidget(widget)) {
        const integer = Math.trunc(pvValue);
        return itemValues.every(isBitValue) && integer !== 0 ? 1 : integer;
    }
    return isPhoebusWidget(widget) && widget.getType() === "LEDMultiState" ? Math.trunc(pvValue) : pvValue;
};
