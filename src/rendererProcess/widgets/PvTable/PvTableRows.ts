import { splitChannelNames } from "../../channel/splitChannelNames";

/** Settings splits the entire list again, including the declarations of PVs that were not edited. */
const rowKey = (name: string): string => {
    if (!/\s/.test(name)) return name;
    const parts = splitChannelNames(name);
    return parts.length === 1 ? parts[0] : name.trim();
};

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
    /** Type, unit and states of the PV when the value was saved. Older snapshots lack this information. */
    valueTarget?: string;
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
 * The TDL stores them as parallel lists: channelNames, channelValues, channelValueNames, channelValueTargets and channelSelects.
 */
export class PvTableRows {
    private rows: type_PvTableRow[];

    /**
     * The lists may be shorter than the names: such lines have no saved value and are not checked.
     *
     * @param valueNames the PVs of the saved values. Files of older versions do not have them. In a file that has them a
     *                   value without a PV belongs to no line.
     */
    constructor(names: string[], values: (number | undefined)[], selects: boolean[], valueNames: string[] = [], valueTargets?: string[]) {
        this.rows = names.map((name, index) => {
            const value = valueNames.length > 0 && !valueNames[index] ? undefined : values[index];
            const valueName = value === undefined ? undefined : valueNames[index];
            // A missing entry in a file with signatures cannot establish that a number still fits.
            const valueTarget = value === undefined || valueTargets === undefined ? undefined : valueTargets?.[index] ?? "";
            return { name, value, valueName, isValueNameKnown: valueName !== undefined, valueTarget, selected: selects[index] ?? false };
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

    /**
     * Leave an old file alone as long as every value still belongs to its original PV. A macro change can be
     * saved or enter the undo history before OK updates the channels. Include all original PVs in that case.
     */
    getValueNames = (createNames: () => type_PvTableNames): string[] | undefined => {
        // A table can be serialized before it is part of a display. Only an inferred PV needs the display macros.
        let names: type_PvTableNames | undefined;
        const saveNames = this.rows.some(({ name, valueName, isValueNameKnown }) => {
            if (valueName === undefined) return false;
            if (isValueNameKnown) return true;
            names ??= createNames();
            return names.addProtocol(names.expandName(name)) !== valueName;
        });
        return saveNames ? this.rows.map(row => row.valueName ?? "") : undefined;
    };

    getValueTargets = (): string[] | undefined => {
        return this.rows.some(row => row.valueTarget !== undefined) ? this.rows.map(row => row.valueTarget ?? "") : undefined;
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
            if (rowKey(row.name) !== rowKey(name)) this.setValue(row, undefined);
            row.name = name;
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
            const key = rowKey(row.name);
            const rowsOfName = oldRows.get(key);
            if (rowsOfName === undefined) {
                oldRows.set(key, [row]);
            } else {
                rowsOfName.push(row);
            }
        }
        this.rows = names.map(name => {
            const row = oldRows.get(rowKey(name))?.pop() ?? this.createRow(name);
            row.name = name;
            return row;
        });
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
    takeSnapshot = ({ expandName, addProtocol }: type_PvTableNames, readValue: (channelName: string) => unknown,
        describeTarget?: (channelName: string) => string) => {
        for (const row of this.rows) {
            const channelName = expandName(row.name);
            const value = row.name.trim() === "" ? undefined : readValue(channelName);
            if (typeof value === "number") {
                this.setValue(row, value, addProtocol(channelName), describeTarget?.(channelName));
            } else {
                this.setValue(row, undefined);
            }
        }
    };

    /**
     * Bind a legacy value to the first expansion even when the display opens for editing.
     * Only discard a value whose PV changed when the display runs.
     */
    updateValueNames = ({ expandName, addProtocol }: type_PvTableNames, editing: boolean) => {
        for (const row of this.rows) {
            if (row.value === undefined) {
                continue;
            }
            const channelName = addProtocol(expandName(row.name));
            if (editing && channelName.includes("$")) {
                // the macro may only be known in the display that embeds this one, this is no PV yet
                continue;
            }
            row.valueName ??= channelName;
            if (!editing && addProtocol(row.valueName) !== channelName) {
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
    getSnapshot = (names: type_PvTableNames, writeKey: (channelName: string) => string) => {
        this.updateValueNames(names, false);
        const snapshot = new Map<string, { channelName: string; value: number; valueTarget?: string }>();
        for (const { name, value, valueTarget, selected } of this.rows) {
            if (selected && value !== undefined && Number.isFinite(value)) {
                const channelName = names.expandName(name);
                const key = writeKey(names.addProtocol(channelName));
                // the last line also has the last place
                snapshot.delete(key);
                snapshot.set(key, { channelName, value, valueTarget });
            }
        }
        return [...snapshot.values()];
    };

    private setValue = (row: type_PvTableRow, value: number | undefined, channelName?: string, valueTarget?: string) => {
        row.value = value;
        row.valueName = value === undefined ? undefined : channelName;
        row.valueTarget = value === undefined ? undefined : valueTarget;
        row.isValueNameKnown = row.valueName !== undefined;
    };

    private createRow = (name: string): type_PvTableRow => {
        return { name, value: undefined, valueName: undefined, isValueNameKnown: false, selected: true };
    };
}
