import { generateWidgetKey } from "../../common/GlobalMethods";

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
