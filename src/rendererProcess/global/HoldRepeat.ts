/**
 * Runs an action when a button or key goes down, and again and again while it is held.
 *
 * The release can be missed: the element disappears, or another window takes the focus. The owner
 * must call {@link stop} on every such occasion that it can see, and `mayContinue` is asked before each repeat.
 */
export class HoldRepeat {
    private _timer: ReturnType<typeof setTimeout> | undefined = undefined;
    private readonly _delay: number;
    private readonly _mayContinue: () => boolean;

    /**
     * @param delay time in ms until the first repeat, the following ones come 4 times as fast
     * @param mayContinue the repeat ends as soon as this returns false
     */
    constructor(delay: number, mayContinue: () => boolean) {
        this._delay = delay;
        this._mayContinue = mayContinue;
    }

    /**
     * Run the action now, and then repeatedly until {@link stop}. A repeat that is already running ends.
     *
     * @param action `isRepeat` is false only the first time
     */
    start = (action: (isRepeat: boolean) => void) => {
        this.stop();
        window.addEventListener("blur", this.stop);
        const repeat = () => {
            if (!this._mayContinue()) {
                this.stop();
                return;
            }
            // the timer is set before the action, so that an action that leads to stop() really ends the repeat
            this._timer = setTimeout(repeat, this._delay / 4);
            action(true);
        };
        this._timer = setTimeout(repeat, this._delay);
        action(false);
    };

    stop = () => {
        clearTimeout(this._timer);
        this._timer = undefined;
        window.removeEventListener("blur", this.stop);
    };
}
