import type { type_widget } from "../../widgets/WidgetCreator";

const CHUNK_SIZE = 50;

type type_widget_chunk = {
    id: number;
    widgets: type_widget[];
};

/**
 * Divides the widgets of a display into small groups. Each group gets an element of its own in the page.
 *
 * When the text of an input box or a menu changes, the browser checks the places of all widgets that have the same
 * parent. This took 15 ms with 2500 widgets, and 85 ms with 5000. The parents of the groups have no size and no
 * position, so the widgets look and overlap as if they were not there.
 *
 * A widget stays in its group as long as possible: when it moves to another parent it is created again in the page.
 */
export class WidgetChunks {
    private _chunkIds = new Map<string, number>();

    /**
     * @param widgets all widgets in display order. A selected widget is undefined, it is drawn by GroupSelection2 but
     *                keeps its place.
     */
    arrange = (widgets: ReadonlyMap<string, type_widget | undefined>): type_widget_chunk[] => {
        const previousIds = this.findPreviousIds([...widgets.keys()]);
        const chunkIds = new Map<string, number>();
        const chunks: type_widget_chunk[] = [];
        let id = 0;
        let count = 0;
        let lastId = previousIds.findLast((previousId) => previousId !== undefined) ?? 0;
        let index = 0;
        for (const [key, widget] of widgets) {
            const previousId = previousIds[index];
            if (previousId !== undefined && previousId > id) {
                id = previousId;
                count = 0;
            } else if (previousId !== id && count >= CHUNK_SIZE) {
                const newId = id === lastId ? ++lastId : this.findIdBetween(previousIds, index, id, count);
                if (newId !== undefined) {
                    id = newId;
                    count = 0;
                }
            }
            index++;
            chunkIds.set(key, id);
            count++;
            if (chunks.at(-1)?.id !== id) {
                chunks.push({ id, widgets: [] });
            }
            if (widget !== undefined) {
                chunks[chunks.length - 1].widgets.push(widget);
            }
        }
        this._chunkIds = chunkIds;
        return chunks;
    };

    /**
     * The id of a new group for widgets that come between the others, for example many that were sent to the back.
     *
     * @param index the first widget of the new group
     * @param id the group before it, with `count` widgets
     * @returns undefined if this widget joins the group before it: a few widgets in the middle of a group are not worth
     *          to create the rest of this group again, and after very many of such changes there is no free number.
     */
    private findIdBetween = (previousIds: (number | undefined)[], index: number, id: number, count: number): number | undefined => {
        let end = index;
        let isInsideGroup = false;
        while (end < previousIds.length && !(previousIds[end]! > id)) {
            isInsideGroup ||= previousIds[end] === id;
            end++;
        }
        if (isInsideGroup && count < 2 * CHUNK_SIZE) {
            return undefined;
        }
        const nextId = previousIds[end] ?? id + 1;
        const numGroups = Math.ceil((end - index) / CHUNK_SIZE);
        const newId = id + (nextId - id) / (numGroups + 1);
        return newId > id && newId < nextId ? newId : undefined;
    };

    /**
     * The group of each widget until now, undefined for a new widget and for one that was moved to the front or to the
     * back.
     *
     * The groups must stay in the order of the widgets, so this is the longest series of ids that never goes down.
     */
    private findPreviousIds = (keys: string[]): (number | undefined)[] => {
        const ids = keys.map((key) => this._chunkIds.get(key));
        const known = ids.flatMap((id, index) => id === undefined ? [] : [{ id, index }]);
        if (known.every(({ id }, i) => i === 0 || known[i - 1].id <= id)) {
            return ids;
        }
        // ends[n] is the smallest end of a series of n + 1 widgets
        const ends: number[] = [];
        const before: number[] = [];
        known.forEach(({ id }, i) => {
            // binary search for the first end that is larger
            let position = 0;
            for (let high = ends.length; position < high;) {
                const middle = (position + high) >> 1;
                if (known[ends[middle]].id > id) {
                    high = middle;
                } else {
                    position = middle + 1;
                }
            }
            before[i] = position === 0 ? -1 : ends[position - 1];
            ends[position] = i;
        });
        const result: (number | undefined)[] = ids.map(() => undefined);
        for (let i = ends[ends.length - 1]; i !== -1; i = before[i]) {
            result[known[i].index] = known[i].id;
        }
        return result;
    };
}
