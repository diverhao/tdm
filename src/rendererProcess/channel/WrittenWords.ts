import type { RendererChannel } from "./ChannelsManager";

/** An object, so that two writes of the same number can be told apart. */
type type_written_word = { readonly value: number };

type type_written_words = {
    // In the order of the writes. All but the last one were replaced before the PV answered.
    words: type_written_word[];
    // by performance.now(), which does not follow the clock of the computer
    endTime: number;
};

// longer than most devices need to answer, but not so long that a write which the PV did not take matters later
const maxWaitTime = 2000; // ms
// a program can write for days to a PV that never answers
const maxWords = 20;

/**
 * The numbers that this window has written, as long as the PVs did not answer.
 *
 * A button that changes one bit writes the whole number. If it took the last value that arrived, it would undo the
 * change of another button that was clicked just before.
 */
export class WrittenWords {
    private readonly _writtenWords = new WeakMap<RendererChannel, type_written_words>();

    /**
     * Call this for each write. Undefined, for anything else than a number, ends the waiting.
     *
     * @returns what to give to removeWord() if the write fails
     */
    add(channel: RendererChannel, value: number | undefined): type_written_word | undefined {
        if (value === undefined) {
            this.remove(channel);
            return undefined;
        }
        const word = { value };
        const earlierWords = this.get(channel) === undefined ? [] : this._writtenWords.get(channel)?.words ?? [];
        this._writtenWords.set(channel, {
            words: [...earlierWords, word].slice(-maxWords),
            endTime: performance.now() + maxWaitTime,
        });
        return word;
    }

    /** The PV did not take this word. Others that were written before or after it may still be on their way. */
    removeWord(channel: RendererChannel, word: type_written_word | undefined) {
        const writtenWords = this._writtenWords.get(channel);
        if (writtenWords === undefined) {
            return;
        }
        writtenWords.words = writtenWords.words.filter((other) => other !== word);
        if (writtenWords.words.length === 0) {
            this.remove(channel);
        }
    }

    private remove(channel: RendererChannel) {
        this._writtenWords.delete(channel);
    }

    /**
     * Call this for each new value of a PV. An earlier one of our numbers tells that the last one is still on its way.
     * Any other value is the answer, also if something else has changed the PV.
     */
    handleNewValue(channel: RendererChannel) {
        const words = this._writtenWords.get(channel)?.words;
        if (words === undefined) {
            return;
        }
        const rawValue = channel.getValueForDisplay(true);
        const value = typeof rawValue === "boolean" ? Number(rawValue) : rawValue;
        const index = words.findIndex((word) => word.value === value);
        if (index < 0 || index === words.length - 1) {
            this.remove(channel);
        } else {
            words.splice(0, index + 1);
        }
    }

    /** The number that the PV will have soon, or undefined if its present value is all that is known. */
    get(channel: RendererChannel): number | undefined {
        const writtenWords = this._writtenWords.get(channel);
        if (writtenWords === undefined || performance.now() > writtenWords.endTime) {
            this.remove(channel);
            return undefined;
        }
        return writtenWords.words.at(-1)?.value;
    }
}
