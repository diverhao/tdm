import { parseNumberText } from "./parseNumberText";
import type { type_numberBase } from "./type_inputOptions";

/**
 * Index of the state with this label, or -1.
 *
 * The exact label wins. Otherwise spaces around the label do not matter, because an input box may add or lose them.
 */
function findEnumLabel(labels: string[], text: string): number {
    const exact = labels.indexOf(text);
    return exact !== -1 ? exact : labels.findIndex(label => label.trim() === text.trim());
}

function parseIndex(text: string, numberBase?: type_numberBase): number {
    try {
        return parseNumberText(text, numberBase);
    } catch {
        return -1;
    }
}

/**
 * The index of the enum state that an operator chose.
 *
 * A number is the index itself, this is what buttons and menus pass. A text was typed or configured by a
 * person: it is a label first, and an index only if there is no such label. With the labels "1", "2", "5" the
 * number 1 is the state "2", but the text "1" is the state "1".
 *
 * @param size number of states that can be written
 * @param numberBase base of an index that is typed
 * @throws when there is no such state
 */
export function parseEnumInput(input: string | number, labels: string[], size: number, numberBase?: type_numberBase): number {
    let index: number;
    if (typeof input === "number") {
        index = input;
    } else {
        // A state without a name has an empty label. Clearing an input box must not select it.
        index = input.trim() === "" ? -1 : findEnumLabel(labels, input);
        if (index === -1) index = parseIndex(input, numberBase);
    }
    if (!Number.isInteger(index) || index < 0 || index >= size) {
        throw new Error(`the PV has no state "${input}"`);
    }
    return index;
}
