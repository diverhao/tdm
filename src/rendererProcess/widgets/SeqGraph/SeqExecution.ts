import type { Condition } from "./Condition";
import type { SeqRun } from "./SeqRun";
import type { SeqStateSet } from "./SeqStateSet";

/** The code that something is done for: of a state set, or of the preamble without a state set */
export type type_seqCaller = { run: SeqRun, stateSet?: SeqStateSet, condition?: Condition };

/**
 * Finds out for which state set a function of the preamble is working. All state sets can call the same function, and they
 * take turns whenever one of them waits.
 *
 * What the preamble has started itself, for example a timer, works for the present run, also after Stop and Run.
 */
export class SeqExecution {
    /** The code that is running at this moment, undefined for a timer or an event */
    private _active: type_seqCaller | undefined = undefined;
    /** The code that was running last */
    private _last: type_seqCaller | undefined = undefined;

    /** @param getRun the present run of the program, for the code that no state set has called */
    constructor(private readonly getRun: () => SeqRun) { }

    getActive = () => this._active;

    getCurrent = (): type_seqCaller => {
        if (this._active !== undefined) {
            return this._active;
        }
        const run = this.getRun();
        return this._last?.run === run ? this._last : { run };
    };

    /** Code starts or goes on. It is active until it ends or waits, then the page carries out its microtasks. */
    enter = (caller: type_seqCaller | undefined) => {
        this._active = caller;
        if (caller === undefined) {
            return;
        }
        this._last = caller;
        queueMicrotask(() => {
            if (this._active === caller) {
                this._active = undefined;
            }
        });
    };

    /** A function in the code of a state set is called. If other code has called it, it works for that one. */
    enterFunction = (caller: type_seqCaller) => {
        if (this._active === undefined) {
            this.enter(caller);
        }
    };

    /**
     * The code that waits for this promise goes on for the same caller.
     *
     * @param caller undefined for code that no state set has called
     */
    follow = <T>(promise: Promise<T>, caller: type_seqCaller | undefined): Promise<T> => {
        const goOn = () => this.enter(caller);
        // it is registered before the "await" or "then" in the user's code, so this code goes on right after it
        promise.then(goOn, goOn);
        return promise;
    };
}
