/** One line of the PV table. The name, the saved value and the check mark always stay together. */
export type type_PvTableRow = {
    /** the PV name as typed: with macros, without the record fields of the columns */
    name: string;
    /** the value snapshot, undefined when there is none */
    value: number | undefined;
    /**
     * the PV that the saved value belongs to, with its protocol and with the macros filled in: "ca://x:a". Undefined if
     * there is no value, or if it is not known yet.
     */
    valueName: string | undefined;
    /** if the file or the snapshot tells the PV of the value. If not, it is the PV that the line had first. */
    isValueNameKnown: boolean;
    /** if "Restore value snapshot" writes this row */
    selected: boolean;
};

/** How a PV table finds the PV of a line. */
export type type_PvTableNames = {
    /** fills in the macros */
    expandName: (name: string) => string;
    /** adds the protocol to a name without macros: the default one can be another one when the file is opened again */
    addProtocol: (channelName: string) => string;
};

/**
 * The lines of a PV table.
 *
 * The TDL stores them as parallel lists: channelNames, channelValues, channelValueNames and channelSelects.
 */
export class PvTableRows {
    private rows: type_PvTableRow[];

    /**
     * The lists may be shorter than the names: such lines have no saved value and are not checked.
     *
     * @param valueNames the PVs of the saved values. Files of older versions do not have them. In a file that has them a
     *                   value without a PV belongs to no line.
     */
    constructor(names: string[], values: (number | undefined)[], selects: boolean[], valueNames: string[] = []) {
        this.rows = names.map((name, index) => {
            const value = valueNames.length > 0 && !valueNames[index] ? undefined : values[index];
            const valueName = value === undefined ? undefined : valueNames[index];
            return { name, value, valueName, isValueNameKnown: valueName !== undefined, selected: selects[index] ?? false };
        });
    }

    getAll = (): readonly type_PvTableRow[] => {
        return this.rows;
    };

    /** The name in this line, or an empty text if the line does not exist. */
    getName = (index: number): string => this.rows[index]?.name ?? "";
    getNames = () => this.rows.map(row => row.name);
    getValues = () => this.rows.map(row => row.value);
    getSelects = () => this.rows.map(row => row.selected);

    /** The PVs of the saved values for the file, an empty text where there is none. Undefined if no line has one. */
    getValueNames = (): string[] | undefined => {
        const valueNames = this.rows.map(({ valueName, isValueNameKnown }) => isValueNameKnown ? valueName ?? "" : "");
        return valueNames.some(valueName => valueName !== "") ? valueNames : undefined;
    };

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
            this.setValue(row, undefined);
        }
    };

    /**
     * Replace the list of PVs. A PV that was in the table before keeps its saved value and check mark,
     * also at another position. If it was there more than once, the lines are reused in their old order.
     */
    replaceNames = (names: string[]) => {
        // the last line of a name comes first, so that pop() takes them in their old order
        const oldRows = new Map<string, type_PvTableRow[]>();
        for (const row of this.rows.toReversed()) {
            const rowsOfName = oldRows.get(row.name);
            if (rowsOfName === undefined) {
                oldRows.set(row.name, [row]);
            } else {
                rowsOfName.push(row);
            }
        }
        this.rows = names.map(name => oldRows.get(name)?.pop() ?? this.createRow(name));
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

    /**
     * Save the present value of every PV. Only numbers can be saved.
     */
    takeSnapshot = ({ expandName, addProtocol }: type_PvTableNames, readValue: (channelName: string) => unknown) => {
        for (const row of this.rows) {
            const channelName = expandName(row.name);
            const value = row.name.trim() === "" ? undefined : readValue(channelName);
            this.setValue(row, typeof value === "number" ? value : undefined, addProtocol(channelName));
        }
    };

    /**
     * Forget the saved values of the lines that show another PV now, because a macro was changed. A value whose PV is not
     * known counts for the present one from now on.
     */
    dropValuesOfOtherPvs = ({ expandName, addProtocol }: type_PvTableNames) => {
        for (const row of this.rows) {
            if (row.value === undefined) {
                continue;
            }
            const channelName = addProtocol(expandName(row.name));
            row.valueName ??= channelName;
            if (addProtocol(row.valueName) !== channelName) {
                this.setValue(row, undefined);
            }
        }
    };

    /**
     * Undo and redo replace the lines by new ones. If the file does not tell the PVs of the saved values, only the lines
     * before know them.
     */
    takeOverValueNames = (previous: PvTableRows) => {
        for (const row of this.rows) {
            if (row.value !== undefined) {
                row.valueName ??= previous.rows.find(({ name, value }) => name === row.name && value === row.value)?.valueName;
            }
        }
    };

    /**
     * The saved values to write back, with the PVs that they belong to: the checked lines that have a value. A PV with
     * several lines is there once, with the value of its last line.
     */
    getSnapshot = (names: type_PvTableNames): { channelName: string; value: number }[] => {
        this.dropValuesOfOtherPvs(names);
        const snapshot = new Map<string, { channelName: string; value: number }>();
        for (const { name, value, selected } of this.rows) {
            if (selected && value !== undefined && Number.isFinite(value)) {
                const channelName = names.expandName(name);
                snapshot.set(names.addProtocol(channelName), { channelName, value });
            }
        }
        return [...snapshot.values()];
    };

    private setValue = (row: type_PvTableRow, value: number | undefined, channelName?: string) => {
        row.value = value;
        row.valueName = value === undefined ? undefined : channelName;
        row.isValueNameKnown = row.valueName !== undefined;
    };

    private createRow = (name: string): type_PvTableRow => {
        return { name, value: undefined, valueName: undefined, isValueNameKnown: false, selected: true };
    };
}
