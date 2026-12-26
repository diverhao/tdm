/** Move one entry of a list to another place in the same list. */
export function moveEntry<T>(list: T[], oldIndex: number, newIndex: number) {
    list.splice(newIndex, 0, list.splice(oldIndex, 1)[0]);
}
