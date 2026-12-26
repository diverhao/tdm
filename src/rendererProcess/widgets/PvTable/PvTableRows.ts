/** One line of the PV table. The name, the saved value and the check mark always stay together. */
export type type_PvTableRow = {
    /** the PV name as typed: with macros, without the record fields of the columns */
    name: string;
    /** the value snapshot, undefined when there is none */
    value: number | undefined;
    /** if "Restore value snapshot" writes this row */
    selected: boolean;
};

/**
 * The lines of a PV table.
 *
 * The TDL stores them as three parallel lists: channelNames, channelValues and channelSelects.
 */
export class PvTableRows {
    private rows: type_PvTableRow[];

    /** The lists may be shorter than the names: such lines have no saved value and are not checked. */
    constructor(names: string[], values: (number | undefined)[], selects: boolean[]) {
        this.rows = names.map((name, index) => ({ name, value: values[index], selected: selects[index] ?? false }));
    }

    getAll = (): readonly type_PvTableRow[] => {
        return this.rows;
    };

    /** The name in this line, or an empty text if the line does not exist. */
    getName = (index: number): string => this.rows[index]?.name ?? "";
    getNames = () => this.rows.map(row => row.name);
    getValues = () => this.rows.map(row => row.value);
    getSelects = () => this.rows.map(row => row.selected);

    /** Insert an empty line, whose name is typed afterwards. */
    insert = (index: number) => {
        this.rows.splice(index, 0, this.createRow(""));
    };

    remove = (index: number) => {
        this.rows.splice(index, 1);
    };

    /** Exchange two lines. Does nothing if one of them does not exist. */
    swap = (index1: number, index2: number) => {
        const row1 = this.rows[index1];
        const row2 = this.rows[index2];
        if (row1 !== undefined && row2 !== undefined) {
            this.rows[index1] = row2;
            this.rows[index2] = row1;
        }
    };

    /** The saved value belongs to the old PV, so a new name starts without one. */
    rename = (index: number, name: string) => {
        const row = this.rows[index];
        if (row !== undefined && row.name !== name) {
            row.name = name;
            row.value = undefined;
        }
    };

    /**
     * Replace the list of PVs. A PV that was in the table before keeps its saved value and check mark,
     * also at another position. If it was there more than once, the lines are reused in their old order.
     */
    replaceNames = (names: string[]) => {
        const oldRows = new Map<string, type_PvTableRow[]>();
        for (const row of this.rows) {
            oldRows.set(row.name, [...(oldRows.get(row.name) ?? []), row]);
        }
        this.rows = names.map(name => oldRows.get(name)?.shift() ?? this.createRow(name));
    };

    /**
     * Find the lines whose PV name contains at least one of the words, in upper or lower case.
     *
     * @param editedIndex This line is always found, because its name is not complete yet.
     * @returns the indices of the lines, all of them if there is no word
     */
    filter = (words: string[], editedIndex: number = -1): number[] => {
        const indices = this.rows.map((_, index) => index);
        if (words.length === 0) {
            return indices;
        }
        const lowerCaseWords = words.map(word => word.toLocaleLowerCase());
        return indices.filter(index => {
            const name = this.rows[index].name.toLocaleLowerCase();
            return index === editedIndex || lowerCaseWords.some(word => name.includes(word));
        });
    };

    toggleSelected = (index: number) => {
        const row = this.rows[index];
        if (row !== undefined) {
            row.selected = !row.selected;
        }
    };

    /** Save the present value of every PV. Only numbers can be saved. */
    takeSnapshot = (readValue: (name: string) => unknown) => {
        for (const row of this.rows) {
            const value = row.name.trim() === "" ? undefined : readValue(row.name);
            row.value = typeof value === "number" ? value : undefined;
        }
    };

    /** The names and saved values to write back: the checked lines that have a value. */
    getSnapshot = (): { name: string; value: number }[] => {
        const snapshot: { name: string; value: number }[] = [];
        for (const { name, value, selected } of this.rows) {
            if (selected && value !== undefined && Number.isFinite(value)) {
                snapshot.push({ name, value });
            }
        }
        return snapshot;
    };

    private createRow = (name: string): type_PvTableRow => {
        return { name, value: undefined, selected: true };
    };
}
