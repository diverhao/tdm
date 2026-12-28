import { Log } from "../../common/Log";
import { BobFormulaParser } from "./BobFormulaParser";

/** The parts of "loc://name<type>(initial value)", also with macros in the name */
const localPvPattern = /^loc:\/\/((?:\$\((?:[^()]|\([^()]*\))*\)|\$\{[^{}]*\}|[^<($])+)(?:<([^>]*)>)?(?:\((.*)\))?$/s;

/** Split `1, "a, b", c` at the commas. Those in quotes, and those in the default value of a macro, do not count. */
const splitInitialItems = (text: string): string[] => {
    const items = text.match(/\s*("(\\.|[^"\\])*"|\$\((?:[^()]|\([^()]*\))*\)|\$\{[^{}]*\}|[^,"])+/g) ?? [];
    return items.map((item) => item.trim());
};

const readText = (item: string) => (/^".*"$/s.test(item) ? item.slice(1, -1).replaceAll('\\"', '"') : item);

/** A number, or a macro whose value is not known here. A local PV of TDM cannot be NaN. */
const convertNumber = (item: string) => (Number.isFinite(Number(item)) ? `${Number(item)}` : item.includes("$") ? item : "0");

/**
 * The initial value of a local PV as TDM writes it: ` = 3`, ` = "abc"`, ` = [1, 2]` or `:["Off", "On"] = 1`.
 */
const convertInitialValue = (type: string, items: string[]): string => {
    const texts = () => items.map((item) => JSON.stringify(readText(item)));
    const [firstItem = ""] = items;
    // its value is not known here, TDM fills it in when the display is open
    const isMacro = firstItem.includes("$");
    // the same tolerant comparison of the types as in Phoebus
    if (type.includes("table")) {
        return "";
    } else if (type.includes("enum")) {
        const [, ...labels] = texts();
        const index = isMacro ? firstItem : Math.min(Number(readText(firstItem)) || 0, labels.length - 1);
        return labels.length === 0 ? "" : `:[${labels.join(", ")}] = ${index}`;
    } else if (type.includes("string") || (type === "" && items.some((item) => item.startsWith('"')))) {
        const isArray = type.includes("array") || (type === "" && items.length > 1);
        return isArray ? ` = [${texts().join(", ")}]` : ` = ${texts()[0] ?? '""'}`;
    } else if (type.includes("boolean")) {
        return ` = ${isMacro ? firstItem : firstItem.toLowerCase() === "true" ? 1 : 0}`;
    } else if (type.includes("array") || (type === "" && items.length > 1)) {
        return ` = [${items.map(convertNumber).join(", ")}]`;
    } else {
        const number = convertNumber(firstItem);
        // Phoebus cuts off the fraction of an integer
        return items[0] === undefined ? "" : ` = ${/int|long/.test(type) && !isMacro ? Math.trunc(Number(number)) : number}`;
    }
};

/**
 * The name of a PV in TDM.
 *
 *     loc://abc("DEF")                    loc://abc = "DEF"
 *     loc://abc<VLong>(3)                 loc://abc = 3
 *     loc://abc<VEnum>(1, "Off", "On")    loc://abc:["Off", "On"] = 1
 *     pva://abc/value/index               pva://abc/value.index
 *     =`abc` * 10                         [abc] * 10
 *
 * Other names stay as they are, also those of the types that TDM does not have, for example sim://sine.
 */
export const convertBobPvName = (bobPvName: string): string => {
    const pvName = bobPvName.trim();
    const [, formula] = /^(?:=|eq:\/\/)(.*)$/s.exec(pvName) ?? [];
    if (formula !== undefined) {
        try {
            return BobFormulaParser.convert(formula);
        } catch (e) {
            Log.warn("Skip converting the formula of a Phoebus PV:", pvName, e instanceof Error ? e.message : e);
            return pvName;
        }
    }
    if (pvName.startsWith("pva://")) {
        const [name, field, ...subfields] = pvName.slice("pva://".length).split("/");
        return `pva://${name}${field === undefined ? "" : `/${[field, ...subfields].join(".")}`}`;
    }
    const [, name, type = "", initialValue] = localPvPattern.exec(pvName) ?? [];
    if (name === undefined || (type === "" && initialValue === undefined)) {
        return pvName;
    }
    return `loc://${name.trim()}${convertInitialValue(type.toLowerCase(), splitInitialItems(initialValue ?? ""))}`;
};
