import { isNumericText } from "../../../common/Epics";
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

/**
 * The value of an item as it is compared with the PV and written. In a Combo Box from a .bob file it can be a macro, which
 * can stand for a number.
 */
export const expandItemValue = (widget: BaseWidget, itemValue: number | string): number | string => {
    if (typeof itemValue === "number" || !`${itemValue}`.includes("$")) {
        return itemValue;
    }
    const text = expandCaption(widget, itemValue);
    return isNumericText(text) ? Number(text) : text;
};

/** With these values an item is the state of a bit, 0 for off and 1 for on. */
export const isBitValue = (itemValue: number | string) => itemValue === 0 || itemValue === 1;

/** A 64-bit integer that does not fit in a number arrives as text, too. Its other bits would be lost. */
export const isLongInteger = (text: string): boolean => /^-?\d+$/.test(text) && !Number.isSafeInteger(Number(text));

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
    // a waveform with one element, and the text of a number. For a control only a 64-bit integer is a number, see findTwoStateItem()
    if (isPhoebusOnOffWidget(widget) && itemValues.every(isBitValue)) {
        if (Array.isArray(pvValue) && pvValue.length === 1) {
            pvValue = pvValue[0];
        }
        const isNumber = (text: string) => widget.getType() === "LED" ? text.trim() !== "" && Number.isFinite(Number(text)) : isLongInteger(text);
        if (typeof pvValue === "string" && isNumber(pvValue)) {
            pvValue = Number(pvValue);
        }
    }
    if (typeof pvValue !== "number" || Number.isNaN(pvValue)) {
        return pvValue;
    }
    if (isPhoebusOnOffWidget(widget)) {
        // also Infinity is on
        const integer = Math.trunc(pvValue);
        return itemValues.every(isBitValue) && integer !== 0 ? 1 : integer;
    }
    return isPhoebusWidget(widget) && widget.getType() === "LEDMultiState" ? Math.trunc(pvValue) : pvValue;
};
