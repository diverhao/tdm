import type { type_IaValue } from "../../common/Epics";

function parseNumber(text: string) {
    const value = Number(text);
    if (!text.trim() || !Number.isFinite(value)) throw new Error(`Invalid numeric value: ${text}`);
    return value;
}

function parseArray(text: string): Array<string | number> {
    const input = text.trim();
    if (!input) return [];
    if (!input.startsWith("[") && !input.endsWith("]")) {
        return input.split(",").map(item => item.trim());
    }
    const value: unknown = JSON.parse(input);
    if (!Array.isArray(value) || !value.every(item => typeof item === "number" || typeof item === "string")) {
        throw new Error("Expected an array of strings or numbers");
    }
    return value;
}

/** Interpret text according to the current local or global value and its enum choices. */
export function parseInternalInput(text: string, current: type_IaValue, choices: string[]): type_IaValue {
    if (choices.length) {
        const label = choices.indexOf(text.trim());
        if (label !== -1) return label;
        const index = parseNumber(text);
        if (!Number.isInteger(index) || index < 0 || index >= choices.length) {
            throw new Error(`Invalid enum value: ${text}`);
        }
        return index;
    }
    if (typeof current === "number") return parseNumber(text);
    if (typeof current === "string") return text;
    const elements = parseArray(text);
    if (current.every(item => typeof item === "number")) {
        return elements.map(item => parseNumber(String(item)));
    }
    if (current.every(item => typeof item === "string") && elements.every(item => typeof item === "string")) {
        return elements;
    }
    throw new Error("String-array input must contain only strings");
}
