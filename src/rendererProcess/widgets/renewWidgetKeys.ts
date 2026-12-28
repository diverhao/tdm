import { generateWidgetKey } from "../../common/GlobalMethods";
import type { type_tdl } from "../../common/GlobalVariables";
import { v4 as uuidv4 } from "uuid";

/**
 * Give the groups that the user made with the copied widgets new names, in place, so that the copies are groups of their
 * own.
 *
 * A group from which only one widget was copied is left out, and so are the names that Groups and Repeaters give to
 * their widgets: they give new ones.
 */
export const renewGroupNames = (widgetTdls: Record<string, any>[]): void => {
    const namesOf = ({ groupNames }: Record<string, any>): string[] => Array.isArray(groupNames)
        ? groupNames.filter(name => typeof name === "string" && !/^(group_widget|repeater)_group_/.test(name)) : [];
    const firstWidgets = new Map<string, Record<string, any>>();
    const newNames = new Map<string, string>();
    for (const widgetTdl of widgetTdls) {
        for (const name of namesOf(widgetTdl)) {
            if (!firstWidgets.has(name)) {
                firstWidgets.set(name, widgetTdl);
            } else if (firstWidgets.get(name) !== widgetTdl && !newNames.has(name)) {
                newNames.set(name, `group-${uuidv4()}`);
            }
        }
    }
    for (const widgetTdl of widgetTdls) {
        widgetTdl.groupNames = namesOf(widgetTdl).flatMap(name => newNames.get(name) ?? []);
    }
};

/**
 * Give every widget of a copied set a new key, in place.
 *
 * Groups and Repeaters store the keys of their members. They point at the copies afterwards; keys of
 * widgets that are not part of the set are dropped, so that a copy never touches the original widgets.
 */
export const renewWidgetKeys = (widgetTdls: Record<string, any>[]): void => {
    const newKeys = new Map<string, string>();
    for (const widgetTdl of widgetTdls) {
        const newKey = generateWidgetKey(widgetTdl.type);
        newKeys.set(widgetTdl.widgetKey, newKey);
        widgetTdl.widgetKey = newKey;
        widgetTdl.key = newKey;
    }

    widgetTdls.forEach(widgetTdl => replaceMembers(widgetTdl, key => newKeys.get(`${key}`)));
};

/** Replace the keys of the members of a Group or Repeater, in place. A member without a new key is dropped. */
const replaceMembers = (widgetTdl: Record<string, any>, newKeyOf: (key: unknown) => unknown): void => {
    // older Groups have one list of keys for each tab
    const replace = (keys: unknown[]): unknown[] =>
        keys.flatMap((key): unknown[] => {
            if (Array.isArray(key)) return [replace(key)];
            const newKey = newKeyOf(key);
            return newKey === undefined ? [] : [newKey];
        });

    if (Array.isArray(widgetTdl.widgetKeys)) {
        widgetTdl.widgetKeys = replace(widgetTdl.widgetKeys);
    }
    if (widgetTdl.type === "Group" && Array.isArray(widgetTdl.items)) {
        for (const item of widgetTdl.items) {
            if (Array.isArray(item?.widgetKeys)) item.widgetKeys = replace(item.widgetKeys);
        }
    }
};

/**
 * The order of the widgets in a file is their stacking order. But JavaScript puts the entries "0", "1", "2", ... of an
 * object always first, in the order of the numbers: a widget with such a key could not be brought to the front.
 */
const isNumber = (key: unknown): boolean => /^(0|[1-9]\d*)$/.test(`${key}`);

/**
 * Replace all keys that are numbers. TDM does not make them, but a file can be written by hand or by a script.
 *
 * @param entries the names and the definitions of the widgets in a file, they stay as they are
 */
export const renameNumberedWidgets = (entries: [string, type_tdl[string]][]): [string, type_tdl[string]][] => {
    // usually the entry has the same name as its widget, and it stands in for a missing key
    const numbered = [...entries, ...entries.map(([, widget]) => [widget?.widgetKey, widget] as const)].filter(([key]) => isNumber(key));
    if (numbered.length === 0) return entries;
    const newKeys = new Map(numbered.map(([key, widget]) => [`${key}`, generateWidgetKey(`${widget?.type ?? "Widget"}`)]));
    return structuredClone(entries).map(([name, widget]) => {
        const newName = newKeys.get(name) ?? name;
        if (typeof widget !== "object" || widget === null) return [newName, widget];
        replaceMembers(widget, key => newKeys.get(`${key}`) ?? key);
        const widgetKey = newKeys.get(`${widget.widgetKey}`);
        return [newName, widgetKey === undefined ? widget : { ...widget, widgetKey, key: widgetKey }];
    });
};
