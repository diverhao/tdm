/** What the update of a PV has brought to the program. The name is the one in connect(). */
export type type_seqUpdate = { channelName: string; hasNewValue: boolean; hasNewAlarm: boolean };

/** The changes of the PVs that a state set has not used in its conditions yet. */
export class SeqChanges {
    /** The PVs with a new value */
    private readonly _values = new Set<string>();
    /** The ones of them that only have the value that the state set has written */
    private readonly _ownValues = new Set<string>();
    private _hasNewAlarm = false;

    add = ({ channelName, hasNewValue, hasNewAlarm }: type_seqUpdate, isOwn: boolean) => {
        if (hasNewValue && isOwn && !this._values.has(channelName)) {
            this._ownValues.add(channelName);
        } else if (hasNewValue && !isOwn) {
            this._ownValues.delete(channelName);
        }
        if (hasNewValue) {
            this._values.add(channelName);
        }
        this._hasNewAlarm ||= hasNewAlarm && !isOwn;
    }

    /** Put back changes that were taken for a check of the conditions. */
    putBack = (changes: SeqChanges) => {
        for (const channelName of changes._values) {
            this.add({ channelName, hasNewValue: true, hasNewAlarm: false }, changes._ownValues.has(channelName));
        }
        this._hasNewAlarm ||= changes._hasNewAlarm;
    }

    /** @returns whether there were any */
    removeOwnValues = (): boolean => {
        const hasOwnValues = this._ownValues.size > 0;
        this._ownValues.forEach(channelName => this._values.delete(channelName));
        this._ownValues.clear();
        return hasOwnValues;
    }

    hasNewValue = (channelName: string) => {
        return this._values.has(channelName);
    }

    isEmpty = () => {
        return this._values.size === 0 && !this._hasNewAlarm;
    }
}
