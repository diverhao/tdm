/**
 * How long a display in web mode is kept after its page has lost the connection.
 *
 * It must be long: a page reconnects by itself after a network failure or after the computer slept.
 */
export const disconnectedDisplayLifetimeMs = 60 * 60 * 1000;

/**
 * How long a display in web mode is kept for a page that has never connected.
 *
 * A page connects as soon as it is loaded. A program that only checks if the server is alive never does, and it may
 * ask every few seconds.
 */
export const unvisitedDisplayLifetimeMs = 10 * 60 * 1000;

/**
 * Releases the displays whose web page has gone.
 *
 * In web mode nobody tells TDM that a browser tab was closed, there is only the closed WebSocket, or a WebSocket
 * that never opens. Without this, each visit would leave a display with all its channels in the main process.
 */
export class DisconnectedDisplays {
    private readonly _timers = new Map<string, NodeJS.Timeout>();
    private readonly _release: (displayWindowId: string) => void;

    constructor(release: (displayWindowId: string) => void) {
        this._release = release;
    }

    /**
     * The page of this display is not connected from now on.
     *
     * @param lifetimeMs the display is released after this time, unless the page connects
     */
    add = (displayWindowId: string, lifetimeMs: number) => {
        this.remove(displayWindowId);
        const timer = setTimeout(() => {
            this._timers.delete(displayWindowId);
            this._release(displayWindowId);
        }, lifetimeMs);
        // it must not keep the process alive when everything else has ended
        timer.unref();
        this._timers.set(displayWindowId, timer);
    };

    /**
     * The page of this display is connected, or the display is closed.
     */
    remove = (displayWindowId: string) => {
        clearTimeout(this._timers.get(displayWindowId));
        this._timers.delete(displayWindowId);
    };
}
