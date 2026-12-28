/** An object, so that two writes of the same number can be told apart. */
type type_written_word = { readonly value: number };

// longer than most devices need to answer, but not so long that a write which the PV did not take matters later
const maxWaitTime = 2000; // ms
// A program can write for days to a PV that never answers. An answer to a forgotten word would end the waiting for the
// later ones, so there must be space for all writes that are on their way.
const maxWords = 1000;

/**
 * The numbers that were written to a PV, as long as it did not answer. A window knows its own ones, the main process those
 * of all windows and scripts.
 *
 * A button that changes one bit writes the whole number. If it took the last value that arrived, it would undo the
 * change of another button that was clicked just before.
 */
export class WrittenWords {
    // In the order of the writes. All but the last one were replaced before the PV answered.
    private _words: type_written_word[] = [];
    // by performance.now(), which does not follow the clock of the computer
    private _endTime = 0;

    /**
     * Call this for each write. Undefined, for anything else than a number, ends the waiting.
     *
     * @returns what to give to removeWord() if the write fails
     */
    add(value: number | undefined): type_written_word | undefined {
        if (value === undefined) {
            this._words = [];
            return undefined;
        }
        const word = { value };
        const earlierWords = this.get() === undefined ? [] : this._words;
        this._words = [...earlierWords, word].slice(-maxWords);
        this._endTime = performance.now() + maxWaitTime;
        return word;
    }

    /** The PV did not take this word. Others that were written before or after it may still be on their way. */
    removeWord(word: type_written_word | undefined) {
        this._words = this._words.filter((other) => other !== word);
    }

    /**
     * Call this for each new value of the PV. An earlier one of our numbers tells that the last one is still on its way.
     * Any other value is the answer, also if something else has changed the PV.
     */
    handleNewValue(newValue: unknown) {
        const value = typeof newValue === "boolean" || typeof newValue === "bigint" ? Number(newValue) : newValue;
        const index = this._words.findIndex((word) => word.value === value);
        // the earlier number stays, the PV may send it again, for example with another alarm
        this._words = index < 0 || index === this._words.length - 1 ? [] : this._words.slice(index);
    }

    /** The number that the PV will have soon, or undefined if its present value is all that is known. */
    get(): number | undefined {
        return performance.now() > this._endTime ? undefined : this._words.at(-1)?.value;
    }
}
