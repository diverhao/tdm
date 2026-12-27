import { type_macro_tdl, type_macros_tdl } from "./types/type_widget_tdl";


/** @returns the index of the closing bracket for the one at `start`, -1 if there is none */
export const findClosingBracket = (text: string, start: number): number => {
    const closing = text.charAt(start) === "(" ? ")" : "}";
    for (let index = start + 1; index < text.length; index++) {
        const character = text.charAt(index);
        if (character === closing) {
            return index;
        } else if (character === "(" || character === "{") {
            index = findClosingBracket(text, index);
            if (index === -1) return -1;
        }
    }
    return -1;
};

export class Macros {
    private arr: type_macros_tdl = [];

    /**
     * @param fromPhoebus whether these are the macros of a display from a .bob file. Its texts can have a value for
     *                    the case that a macro is missing: "$(P=IOC1)" is the value of P, or IOC1
     */
    constructor(arr: type_macros_tdl, private readonly fromPhoebus: boolean = false) {
        for (const macro of arr) {
            let name = macro[0];
            let value = macro[1];
            if (typeof name === "string" && typeof value === "string" && name.length > 0) {
                this.arr.push([name, value]);
            }
        }
    }

    /**
     * Create Macros object from a string like "SYS = RNG, SUBSYS = VAC"
     * 
     * The value starts after the first "=" and may contain more of them. It may also contain commas, as long as no other
     * macro can start there: "NAME = Vacuum, west, PV = loc://a = [1, 2]" are two macros.
     */
    static fromStr = (str: string): Macros => {
        let macrosArr: type_macros_tdl = [];
        for (const macroStr of str.split(",")) {
            const previousMacro = macrosArr[macrosArr.length - 1];
            if (previousMacro !== undefined && previousMacro[1].trim() !== "" && !/^[^=()[\]{}"']+=/.test(macroStr)) {
                previousMacro[1] += macroStr.trim() === "" ? "" : `,${macroStr}`;
                continue;
            }
            const equalsIndex = macroStr.indexOf("=");
            if (equalsIndex > 0) {
                macrosArr.push([macroStr.slice(0, equalsIndex).trim(), macroStr.slice(equalsIndex + 1)]);
            }
        }
        return new Macros(macrosArr.map(([name, value]) => [name, value.trim()]));
    }

    /** One list of all macros. The first ones have the highest priority. */
    static fromMacros = (...macrosArray: Macros[]) => {
        let totalArr: type_macros_tdl = [];
        for (const [index, macros] of macrosArray.entries()) {
            totalArr.push(...macros.fillInHiddenNames(macrosArray.slice(index + 1)));
        }
        return new Macros(totalArr, macrosArray.some((macros) => macros.fromPhoebus));
    }

    /**
     * With "Q = X, P = $(Q)1" from the caller and "Q = Y" in the display, P is X1: the Q of the caller hides the one of
     * the display. In one list the Q behind P would be taken, so it is filled in before.
     */
    private fillInHiddenNames = (lowerMacros: Macros[]): type_macros_tdl => {
        if (this.fromPhoebus || !this.arr.some(([, value]) => value.includes("$"))) {
            return this.arr;
        }
        const lowerNames = new Set(lowerMacros.flatMap((macros) => macros.arr.map(([name]) => name)));
        const hidingMacros = this.arr.map((macro, index) => ({ macro, index })).filter(({ macro: [name] }) => lowerNames.has(name));
        if (hidingMacros.length === 0) {
            return this.arr;
        }
        return this.arr.map(([name, value], index) => {
            const behind = hidingMacros.filter((other) => other.index > index);
            const before = hidingMacros.filter((other) => other.index < index && other.macro[0] !== name);
            return [name, new Macros([...behind, ...before].map(({ macro }) => macro)).apply(value)];
        });
    }

    /**
     * The macros of a display from a .bob file, together with the ones from outside.
     *
     * As in Phoebus, the macros of the display win. Their values can use the macros from outside and the ones before
     * them, also those with the same name: with "P = $(P=IOC1)" the display takes P from outside.
     */
    static forPhoebusDisplay = (ownMacros: Macros, outerMacros: Macros): Macros => {
        const outerArr = outerMacros.getArr();
        const arr: type_macros_tdl = [];
        for (const [name, value] of ownMacros.getArr()) {
            const isPlain = !value.includes("$");
            arr.unshift([name, isPlain ? value : new Macros([...arr, ...outerArr], true).apply(value)]);
        }
        // Only the first one of each name counts. Two displays that open each other all day would collect more and more.
        // A value that is not filled in may mean a macro behind it with the same name, for example "Q = $(P), P = 2".
        const openValues = [...arr, ...outerArr].map(([, value]) => value).filter((value) => value.includes("$"));
        const keys = new Set<string>();
        const isNew = ([name, value]: type_macro_tdl) => {
            const isMeant = openValues.some((openValue) => openValue.includes(`(${name})`) || openValue.includes(`{${name}}`));
            const key = isMeant ? `${name}=${value}` : name;
            return !keys.has(key) && keys.add(key);
        };
        return new Macros([...arr, ...outerArr].filter(isNew), true);
    }

    /**
     * Apply this Macros to the input string, replacing all the macros recursively
     *
     * The macro in the front has higher priority. A macro inside of a value means the next one with this name behind this
     * value, or the first one if there is none: with "P = 1, Q = $(P), P = 2" the display that defined Q has the P = 2.
     * The value of "P = $(P)1" never means itself.
     */
    apply = (input: string): string => {
        if (!input.includes("$")) {
            return input;
        }
        // the budget stops the exponential growth of "A = $(B)$(B), B = $(C)$(C), ..."
        const result = this.replaceInText(input, [], { left: input.length + 65536 });
        // as in Phoebus, "\$(P)" is the text "$(P)" and no macro
        return this.fromPhoebus ? result.replaceAll("\\$", "$") : result;
    }

    /**
     * @param openIndices the macros whose values are being filled in, the text is the value of the last one
     * @param budget the number of characters that may still be added
     */
    private replaceInText = (text: string, openIndices: number[], budget: { left: number }): string => {
        const macroStart = this.fromPhoebus ? /(?<!\\)\$[({]/g : /\$[({]/g;
        let result = "";
        let position = 0;
        const copyUntil = (end: number) => {
            result += text.slice(position, end);
            budget.left -= end - position;
        };
        for (let match = macroStart.exec(text); match !== null && budget.left > 0; match = macroStart.exec(text)) {
            const end = findClosingBracket(text, match.index + 1);
            if (end === -1) {
                continue;
            }
            copyUntil(match.index);
            result += this.replaceMacro(text.slice(match.index, end + 1), openIndices, budget);
            // a macro without a value must not be free, or 40 of them could still take forever
            budget.left--;
            position = end + 1;
            macroStart.lastIndex = position;
        }
        copyUntil(text.length);
        return result;
    }

    /** "$(P)" becomes the value of P. In a display from a .bob file "$(P=IOC1)" becomes "IOC1" if there is no P. */
    private replaceMacro = (macro: string, openIndices: number[], budget: { left: number }): string => {
        const replace = (text: string) => this.replaceInText(text, openIndices, budget);
        const findDefaultValue = (text: string) => (this.fromPhoebus ? /^([A-Za-z][\w.[\]-]*)=(.*)$/s.exec(text) : null) ?? [];

        let content = macro.slice(2, -1);
        if (findDefaultValue(content).length === 0) {
            // there can be a macro in the name: $(NAME_$(N))
            content = replace(content);
        }
        const [, name = content, defaultValue] = findDefaultValue(content);
        const present = openIndices.length === 0 ? -1 : openIndices[openIndices.length - 1];
        const isMeant = ([otherName]: type_macro_tdl, ii: number) => otherName === name && !openIndices.includes(ii);
        const nextIndex = this.arr.findIndex((other, ii) => ii > present && isMeant(other, ii));
        const index = nextIndex !== -1 ? nextIndex : this.arr.findIndex(isMeant);
        if (index !== -1) {
            return this.replaceInText(this.arr[index][1], [...openIndices, index], budget);
        }
        // the default value can have macros, too: $(P=$(IOC=IOC1))
        return defaultValue === undefined ? `${macro.slice(0, 2)}${content}${macro.slice(-1)}` : replace(defaultValue);
    }

    /** Whether these are the macros of a display from a .bob file */
    isFromPhoebus = (): boolean => {
        return this.fromPhoebus;
    }

    /**
     * Fill in the macros inside the values, as it is needed before these macros are passed on to another display.
     *
     * A value may use the other macros of this object, which come first, and the outer ones. A macro never uses
     * itself: "S = $(S)1" adds a character to the outer S.
     *
     * In a display from a .bob file the values only have outer macros, the others are filled in by BobMacroReplacer.
     * With "P = $(P):1, Q = $(P):1" both mean the outer P.
     */
    expandValues = (outerMacros: Macros): Macros => {
        const arr = this.getArr();
        if (outerMacros.fromPhoebus) {
            return new Macros(arr.map(([name, value]) => [name, outerMacros.apply(value)]));
        }
        return new Macros(arr.map(([name, value], index) => {
            const otherMacros = new Macros(arr.filter((_, ii) => ii !== index));
            return [name, Macros.fromMacros(otherMacros, outerMacros).apply(value)];
        }));
    }

    /**
     * Get the string format of the macro, like "SYS = RNG, SUBSYS = DIAG"
     */
    getStr = () => {
        return this.getArr().map(([name, value]) => `${name} = ${value}`).join(", ");
    }

    isEmpty = () => {
        return this.getArr().length === 0;
    }

    getArr = (): type_macros_tdl => {
        return this.arr;
    }
}
