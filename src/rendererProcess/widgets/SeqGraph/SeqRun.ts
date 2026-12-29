import type { Condition } from "./Condition";

const maxTimeout = 2 ** 31 - 1; // ms. A longer setTimeout() would fire at once.

/**
 * A piece of the user's code. The run that it belongs to decides whether it may go on.
 */
export type type_seqCode = (run: SeqRun, condition?: Condition) => unknown;

/**
 * One run of the sequence program, it ends with Stop. <br>
 *
 * User code can wait at any place, so it can still be busy when the program is stopped and even when it is
 * started again. Everything that such code can do goes through its own run: after stop() it cannot
 * write a PV, print, or wait any more. <br>
 *
 * Code of a stopped run gets promises that never settle, so it is not continued after its next "await". An
 * exception would not be safe: a loop in the user's code that catches all errors would run for ever and
 * block the page.
 */
export class SeqRun {
    private _stopped = false;
    private readonly _timers = new Set<ReturnType<typeof setTimeout>>();

    isStopped = () => {
        return this._stopped;
    }

    /** For the code around the user's code: leave by an exception when this run has ended. */
    check = () => {
        if (this._stopped) {
            throw new Error("The sequence program has been stopped");
        }
    }

    /** Do something for the user's code, but not when this run has ended. */
    perform = <T>(action: () => T): T | Promise<never> => {
        return this._stopped ? new Promise<never>(() => { }) : action();
    }

    /** The same promise for this run only: when the run has ended it does not settle any more. */
    whileRunning = <T>(promise: Promise<T>): Promise<T> => {
        return new Promise<T>((resolve, reject) => {
            promise.then(
                value => { if (!this._stopped) resolve(value); },
                error => { if (!this._stopped) reject(error); },
            );
        });
    }

    delay = (seconds: number): Promise<boolean> => {
        return this.perform(() => new Promise<boolean>(resolve => {
            this.callLater(() => resolve(true), seconds * 1000);
        }));
    }

    /**
     * Call a function once after this time, but not when this run has ended by then.
     *
     * @returns a function that cancels the call
     */
    callLater = (action: () => void, milliseconds: number): () => void => {
        if (this._stopped) {
            return () => { };
        }
        let timer: ReturnType<typeof setTimeout>;
        const wait = (time: number) => {
            timer = setTimeout(() => {
                this._timers.delete(timer);
                if (time > maxTimeout) {
                    wait(time - maxTimeout);
                } else {
                    action();
                }
            }, Math.min(time, maxTimeout));
            this._timers.add(timer);
        };
        wait(milliseconds);
        return () => {
            clearTimeout(timer);
            this._timers.delete(timer);
        };
    }

    /** End this run. Code that waits in delay() does not reach its next statement. */
    stop = () => {
        this._stopped = true;
        this._timers.forEach(timer => clearTimeout(timer));
        this._timers.clear();
    }
}
