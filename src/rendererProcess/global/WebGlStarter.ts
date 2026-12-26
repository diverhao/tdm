import type { WebGLRenderer } from "three";
import { Log } from "../../common/Log";
import { lazyThree } from "../lazy/lazyLibraries";

// After a crash of the graphics process the browser has no WebGL for some seconds.
const retryPeriod = 1000; // ms
const maxRetries = 30;

/**
 * Creates the WebGL renderer of one plot.
 *
 * The browser gives a lost context back by itself, but a new plot that gets none would stay broken. So it is drawn
 * again a second later.
 */
export class WebGlStarter {
    private _numFailures = 0;
    private _retryTimer: ReturnType<typeof setTimeout> | undefined = undefined;

    /** @param redraw draw the plot again, which calls create() */
    constructor(private readonly _redraw: () => void) { }

    /**
     * @returns undefined if there is no WebGL now
     * @throws when it does not come back, for example on a computer without it
     */
    create = (): WebGLRenderer | undefined => {
        if (this._retryTimer !== undefined) {
            return undefined;
        }
        try {
            const renderer = new (lazyThree().WebGLRenderer)({ alpha: true });
            this._numFailures = 0;
            return renderer;
        } catch (error) {
            if (this._numFailures >= maxRetries) {
                throw error;
            }
            if (this._numFailures === 0) {
                Log.warn("There is no WebGL for a plot, try again each second:", error);
            }
            this._numFailures++;
            this._retryTimer = setTimeout(() => {
                this._retryTimer = undefined;
                this._redraw();
            }, retryPeriod);
            return undefined;
        }
    };

    /** The plot goes away. */
    stop = () => {
        clearTimeout(this._retryTimer);
        this._retryTimer = undefined;
        this._numFailures = 0;
    };
}
