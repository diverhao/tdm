import type { type_IaValue } from "../../common/Epics";
import { parseEnumInput } from "./parseEnumInput";
import { parseNumberText } from "./parseNumberText";

/** Read the elements one by one, for example of "[1, 2]" or "1, 2". JSON.parse() would round them, and it knows only decimal numbers. */
function parseNumbers(text: string, isHexadecimal?: boolean): number[] {
    const elements = (/^\s*\[(.*)\]\s*$/s.exec(text)?.[1] ?? text).trim();
    // a number may be in quotes
    return elements === "" ? [] : elements.split(",").map(element => parseNumberText(element.trim().replace(/^"(.*)"$/, "$1"), isHexadecimal));
}

function parseTexts(text: string): string[] {
    const input = text.trim();
    if (!input) return [];
    if (!input.startsWith("[") && !input.endsWith("]")) {
        return input.split(",").map(item => item.trim());
    }
    let value: unknown;
    try {
        value = JSON.parse(input);
    } catch {
        // its message would not help the user
    }
    if (!Array.isArray(value) || !value.every((item): item is string => typeof item === "string")) {
        throw new Error('the text is not an array of texts, such as ["a", "b"]');
    }
    return value;
}

type type_internalOptions = {
    /** The present value is an empty array, but its elements were texts before. */
    isEmptyTextArray?: boolean;
    /** The widget shows hexadecimal numbers, so the text "10" is sixteen. */
    isHexadecimal?: boolean;
};

/** Interpret text according to the current local or global value and its enum choices. */
export function parseInternalInput(
    text: string, current: type_IaValue, choices: string[], { isEmptyTextArray, isHexadecimal }: type_internalOptions = {},
): type_IaValue {
    if (choices.length) return parseEnumInput(text, choices, choices.length, isHexadecimal);
    if (typeof current === "number") return parseNumberText(text, isHexadecimal);
    if (typeof current === "string") return text;
    if (!isEmptyTextArray && current.every(item => typeof item === "number")) return parseNumbers(text, isHexadecimal);
    return parseTexts(text);
}
