import type { Condition } from "./Condition";

/** What the update of a PV has brought to the program. The name is the resolved value key. */
export type type_seqUpdate = { channelName: string; hasNewValue: boolean; hasNewAlarm: boolean };

/** The changes of the PVs that a state set has not used in its conditions yet. */
export class SeqChanges {
    /** The PVs with a new value */
    private readonly _values = new Set<string>();
    /** Echoes received during an action. Only the originating condition must ignore them. */
    private readonly _ownValues = new Map<string, Condition | undefined>();
    private _hasNewAlarm = false;

    add = ({ channelName, hasNewValue, hasNewAlarm }: type_seqUpdate, isOwn: boolean, writer?: Condition) => {
        if (hasNewValue && isOwn && !this._values.has(channelName)) {
            this._ownValues.set(channelName, writer);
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
            this.add({ channelName, hasNewValue: true, hasNewAlarm: false }, changes._ownValues.has(channelName), changes._ownValues.get(channelName));
        }
        this._hasNewAlarm ||= changes._hasNewAlarm;
    }

    markOwnValues = (writer: Condition) => {
        for (const [name, origin] of this._ownValues) {
            if (origin === undefined) this._ownValues.set(name, writer);
        }
    }

    hasOtherChanges = () => this._hasNewAlarm || this._values.size > this._ownValues.size;

    hasNewValue = (channelName: string, condition?: Condition) => {
        return this._values.has(channelName) && (condition === undefined || this._ownValues.get(channelName) !== condition);
    }

    isEmpty = () => {
        return this._values.size === 0 && !this._hasNewAlarm;
    }
}
