import { type_macros_tdl } from "./types/type_widget_tdl";


export class Macros {
    private arr: type_macros_tdl = [];

    constructor(arr: type_macros_tdl) {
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
     * The value starts after the first "=" and may contain more of them.
     */
    static fromStr = (str: string): Macros => {
        const macroStrs = str.split(",");
        let macrosArr: type_macros_tdl = [];
        for (const macroStr of macroStrs) {
            const equalsIndex = macroStr.indexOf("=");
            if (equalsIndex > 0) {
                macrosArr.push([macroStr.slice(0, equalsIndex).trim(), macroStr.slice(equalsIndex + 1).trim()]);
            }
        }
        return new Macros(macrosArr);
    }

    static fromMacros = (...macrosArray: Macros[]) => {
        let totalArr: type_macros_tdl = [];
        for (const macros of macrosArray) {
            totalArr.push(...macros.getArr());
        }
        return new Macros(totalArr);
    }

    /**
     * Apply this Macros to the input string, replacing all the macros recursively
     * 
     * The macro in the front has higher priority
     */
    apply = (input: string): string => {
        if (!input.includes("$")) {
            return input;
        }
        // a macro value may contain other macros, so repeat until nothing changes
        const MAX_COUNT = 10;
        // stops the exponential growth of "A = ${A}${A}"
        const maxLength = input.length + 65536;

        let result = input;
        for (let count = 0; count < MAX_COUNT; count++) {
            const before = result;
            for (const [name, value] of this.getArr()) {
                // a function, because "$$" and "$&" have a special meaning in a replacement string
                result = result.replaceAll("${" + name + "}", () => value).replaceAll("$(" + name + ")", () => value);
                if (result.length > maxLength) {
                    return result;
                }
            }
            // converge
            if (result === before) {
                break;
            }
        }
        return result;
    }

    /**
     * Fill in the macros inside the values, as it is needed before these macros are passed on to another display.
     *
     * A value may use the other macros of this object, which come first, and the outer ones. A macro never uses
     * itself: "S = $(S)1" adds a character to the outer S.
     */
    expandValues = (outerMacros: Macros): Macros => {
        const arr = this.getArr();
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
