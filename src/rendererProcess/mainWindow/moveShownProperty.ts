import { insertToObjectAtIndex } from "../../common/GlobalMethods";

/**
 * Move a property of an object before the previous (-1) or after the next (1) property that the user can see.
 * The properties that are not shown keep their order.
 *
 * @returns false if there is no visible property in this direction, the object is not changed then
 */
export const moveShownProperty = (
    obj: Record<string, unknown>,
    name: string,
    direction: -1 | 1,
    isShown: (name: string) => boolean,
): boolean => {
    const names = Object.keys(obj);
    const index = names.indexOf(name);
    if (index === -1) {
        return false;
    }
    let newIndex = index + direction;
    while (newIndex >= 0 && newIndex < names.length && !isShown(names[newIndex])) {
        newIndex += direction;
    }
    if (newIndex < 0 || newIndex >= names.length) {
        return false;
    }
    const value = obj[name];
    delete obj[name];
    insertToObjectAtIndex(obj, newIndex, name, value);
    return true;
};
