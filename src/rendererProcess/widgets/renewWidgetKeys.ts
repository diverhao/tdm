import { generateWidgetKey } from "../../common/GlobalMethods";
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

    // older Groups have one list of keys for each tab
    const renew = (keys: unknown[]): unknown[] =>
        keys.flatMap((key): unknown[] => {
            if (Array.isArray(key)) return [renew(key)];
            const newKey = newKeys.get(`${key}`);
            return newKey === undefined ? [] : [newKey];
        });

    for (const widgetTdl of widgetTdls) {
        if (Array.isArray(widgetTdl.widgetKeys)) {
            widgetTdl.widgetKeys = renew(widgetTdl.widgetKeys);
        }
        if (widgetTdl.type === "Group" && Array.isArray(widgetTdl.items)) {
            for (const item of widgetTdl.items) {
                if (Array.isArray(item?.widgetKeys)) item.widgetKeys = renew(item.widgetKeys);
            }
        }
    }
};
