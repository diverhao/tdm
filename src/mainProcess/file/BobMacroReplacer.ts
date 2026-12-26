type type_json = Record<string, any>;

/** What is known for a text: the macros around it, the PV of its widget, and the macro of the display whose value it is */
type type_scope = { macros: Map<string, string>; pvName?: string; displayMacro?: string };

/** Parts of a widget that have macros for another display: the action of a button, a navigation tab, a template instance */
const displayOpeners = ["action", "tab", "instance"];

/**
 * Fills in the macros of Phoebus that TDM does not have.
 *
 * In TDM only the display and the windows, buttons and embedded displays that open it have macros. In Phoebus groups and
 * other widgets have them, too. Their values are known, so they are written into the texts of the widgets inside.
 * The macros of the display itself stay in the texts, because they can be changed when it is opened.
 */
export class BobMacroReplacer {
    /** The values for macros that the display does not have, from texts like $(P=IOC1) */
    private readonly defaults = new Map<string, string>();
    private readonly displayMacroNames: Set<string>;

    private constructor(private readonly displayJson: type_json) {
        this.displayMacroNames = new Set(this.getMacros(displayJson).map(([name]) => name));
    }

    /**
     * @param displayJson the content of a .bob file
     *
     * @returns the same display, whose own macros include the default values that were found in the texts
     */
    static replaceIn = (displayJson: type_json): type_json => {
        const replacer = new BobMacroReplacer(displayJson);
        const result = Object.fromEntries(Object.entries(displayJson).map(([name, value]) => [name, replacer.replaceInValue(name, value, { macros: new Map() })]));
        const macros = replacer.getMacros(displayJson).map(([name, value]) => [name, [replacer.replaceInText(value, { macros: new Map(), displayMacro: name })]]);
        const defaults = [...replacer.defaults].map(([name, value]) => [name, [value]]);
        return { ...result, macros: [Object.fromEntries([...macros, ...defaults])] };
    };

    private getMacros = (json: type_json): [string, string][] => {
        const macrosJson = json["macros"]?.[0];
        return Object.entries<any>(typeof macrosJson === "object" ? macrosJson : {})
            // the attributes of the element, and a setting of old files
            .filter(([name]) => name !== "$" && name !== "include_parent_macros")
            .map(([name, values]) => [name, this.textOf(values)]);
    };

    private replaceInValue = (name: string, value: any, scope: type_scope): any => {
        if (typeof value === "string") {
            return this.replaceInText(value, scope);
        } else if (Array.isArray(value)) {
            const replace = name === "widget" ? this.replaceInWidget : displayOpeners.includes(name) ? this.replaceInOpener : undefined;
            return value.map((item) => replace?.(item, scope) ?? this.replaceInValue(name, item, scope));
        } else if (typeof value === "object" && value !== null) {
            return Object.fromEntries(Object.entries(value).map(([itemName, item]) => [itemName, this.replaceInValue(itemName, item, scope)]));
        }
        return value;
    };

    /** The other display also gets the macros of the widget, and of the groups around it. */
    private replaceInOpener = (json: any, scope: type_scope): any => {
        // it is an empty text for an element without content
        const opener = typeof json === "object" ? json : {};
        return this.setMacros(this.replaceInValue("", opener, scope), this.addMacros(opener, scope.macros));
    };

    /** The macros of a widget are valid for itself and all widgets inside, and win over the ones around it. */
    private replaceInWidget = (widgetJson: any, outerScope: type_scope): any => {
        if (typeof widgetJson !== "object" || widgetJson === null) {
            return widgetJson;
        }
        const macros = this.addMacros(widgetJson, outerScope.macros);
        const scope = { macros, pvName: this.replaceInText(this.textOf(widgetJson["pv_name"]), { macros }) };
        const result = Object.fromEntries(Object.entries(widgetJson).map(([name, value]) => [name, this.replaceInValue(name, value, scope)]));
        return this.setMacros(result, macros);
    };

    /** The macros of an element together with the ones around it */
    private addMacros = (json: type_json, outerMacros: Map<string, string>): Map<string, string> => {
        const macros = new Map(outerMacros);
        const names = this.getMacros(json).map(([name, value]) => {
            // it may use the macros around the element and the ones before it, then also the ones after it
            macros.set(name, this.replaceInText(value, { macros }));
            return name;
        });
        for (const name of names) {
            // a macro of the display that is still in the value has the value from outside
            const otherMacros = new Map([...macros].filter(([otherName]) => otherName !== name && !this.displayMacroNames.has(otherName)));
            macros.set(name, this.replaceInText(macros.get(name) ?? "", { macros: otherMacros }));
        }
        return macros;
    };

    private setMacros = (json: type_json, macros: Map<string, string>): type_json => {
        return macros.size === 0 ? json : { ...json, macros: [Object.fromEntries([...macros].map(([name, value]) => [name, [value]]))] };
    };

    /**
     * Replace the macros in a text. A macro can be inside of another one: $(NAME_$(N)) or $(P=$(IOC))
     */
    private replaceInText = (text: string, scope: type_scope): string => {
        if (!text.includes("$")) {
            return text;
        }
        const start = text.search(/\$[({]/);
        const end = start === -1 ? -1 : BobMacroReplacer.findEnd(text, start + 1);
        if (end === -1) {
            return text;
        }
        const [opening, closing] = [text.slice(start, start + 2), text.charAt(end)];
        const macro = this.replaceInText(text.slice(start + 2, end), scope);
        const [, name, defaultValue] = /^([^=]*)(?:=(.*))?$/s.exec(macro) ?? [];
        const value = this.getValue(name, defaultValue, scope) ?? `${opening}${name}${closing}`;
        return text.slice(0, start) + value + this.replaceInText(text.slice(end + 1), scope);
    };

    private getValue = (name: string, defaultValue: string | undefined, { macros, pvName, displayMacro }: type_scope): string | undefined => {
        if (macros.has(name)) {
            return macros.get(name);
        } else if (name === "DID") {
            // the number of the display makes the names of its local PVs unique. In TDM they belong to one window anyway.
            return "DP1";
        } else if (name === "DNAME") {
            return this.textOf(this.displayJson["name"]);
        } else if (name === displayMacro) {
            // the display is opened without this macro, otherwise nobody asks for this value
            return defaultValue;
        } else if (this.displayMacroNames.has(name)) {
            return undefined;
        } else if (name === "pv_name" && pvName) {
            // Phoebus takes a property of the widget if there is no such macro
            return pvName;
        }
        if (defaultValue !== undefined && !this.defaults.has(name)) {
            this.defaults.set(name, defaultValue);
        }
        return undefined;
    };

    private textOf = (property: unknown): string => {
        const element = Array.isArray(property) ? property[0] : undefined;
        const text = typeof element === "object" && element !== null ? element["_"] : element;
        return typeof text === "string" ? text : "";
    };

    /** @returns the index of the closing bracket for the one at `start`, -1 if there is none */
    private static findEnd = (text: string, start: number): number => {
        const closing = text.charAt(start) === "(" ? ")" : "}";
        for (let index = start + 1; index < text.length; index++) {
            const character = text.charAt(index);
            if (character === closing) {
                return index;
            } else if (character === "(" || character === "{") {
                index = this.findEnd(text, index);
                if (index === -1) return -1;
            }
        }
        return -1;
    };
}
