import type { type_IaValue } from "../../../common/Epics";

/** How long the new value of a PV may take after the program has written it. The main process sends new values every 0.1 s. */
export const maxTimeForNewValue = 1000; // ms

/** The value that was written last, how many updates the writes can cause, and the time after which none is expected any more. */
type type_awaitedValue = { value: type_IaValue; numUpdates: number; until: number };

/**
 * The PVs that a state set has written, until their new value has come back. A PV that does not send its new value,
 * for example because it does not accept it, is forgotten after a short time.
 */
export class SeqAwaitedValues {
    private readonly _values = new Map<string, type_awaitedValue>();
    private readonly _hasValue: (channelName: string, value: type_IaValue) => boolean;

    /** @param hasValue Tells whether a PV has this value now */
    constructor(hasValue: (channelName: string, value: type_IaValue) => boolean) {
        this._hasValue = hasValue;
    }

    /**
     * The program writes a PV that sends its new values to the program.
     *
     * @returns a function to call if the write was refused, then the next update has another reason
     */
    add = (channelName: string, value: type_IaValue): (() => void) => {
        let awaited = this.get(channelName);
        if (awaited === undefined) {
            // there is no update if the value stays the same
            if (this._hasValue(channelName, value)) {
                return () => { };
            }
            awaited = { value, numUpdates: 0, until: 0 };
            this._values.set(channelName, awaited);
        }
        const present = awaited;
        present.value = value;
        present.numUpdates++;
        present.until = performance.now() + maxTimeForNewValue;
        return () => { present.numUpdates--; };
    }

    /**
     * A PV has been updated.
     *
     * @returns whether the update comes from what the program has written
     */
    handleUpdate = (channelName: string, hasNewValue: boolean): boolean => {
        const awaited = this.get(channelName);
        if (awaited === undefined) {
            return false;
        }
        // an alarm that comes without a new value has another reason
        const isOwn = hasNewValue && awaited.numUpdates > 0;
        if (isOwn) {
            awaited.numUpdates--;
        }
        // several writes can come back as one update, and a PV can change the value that is written to it
        if (awaited.numUpdates <= 0 || this._hasValue(channelName, awaited.value)) {
            this._values.delete(channelName);
        }
        return isOwn;
    }

    /** The time when all values have come back at the latest, 0 if none is awaited. */
    getEnd = (): number => {
        return Math.max(0, ...[...this._values.values()].map(({ until }) => until));
    }

    clear = () => {
        this._values.clear();
    }

    private get = (channelName: string) => {
        const awaited = this._values.get(channelName);
        return awaited !== undefined && awaited.until > performance.now() ? awaited : undefined;
    }
}
