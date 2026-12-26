/**
 * Decides whether the connection to the main process is alive. <br>
 *
 * It counts checks instead of reading the clock: the checks come late after the computer slept or in a
 * hidden browser tab, and then a healthy connection must get a ping and the time to answer it.
 */
export class IpcHeartbeat {
    // checks since the socket was created or something was received
    private _silentChecks = 0;

    /** A new socket was created or opened, or a message was received. */
    reset = () => {
        this._silentChecks = 0;
    };

    /**
     * Call it every 10 seconds.
     *
     * @param isOpen false while the socket is connecting or closing
     * @returns "ping": send a ping, "wait": do nothing, "reconnect": the connection has been silent for
     * 30 seconds, since the first ping without an answer or since the socket was created
     */
    check = (isOpen: boolean): "ping" | "wait" | "reconnect" => {
        if (this._silentChecks >= (isOpen ? 3 : 2)) {
            return "reconnect";
        }
        this._silentChecks++;
        return isOpen ? "ping" : "wait";
    };
}
