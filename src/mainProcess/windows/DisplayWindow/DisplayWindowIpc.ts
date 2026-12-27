import { WebSocket } from "ws";
import { Log } from "../../../common/Log";
import { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { stringifyChannelData } from "../../../common/Epics";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

/** The events that carry PV values, which plain JSON cannot represent: NaN, Infinity and 64-bit integers. */
const channelDataEvents: ReadonlySet<keyof IpcMainProcToDispWin> = new Set([
    "new-channel-data", "ca-get-result", "ca-get-meta-result", "ia-get-result", "ia-get-meta-result",
    "pva-get-result", "pva-get-meta-result", "new-archive-data",
]);

/** Several large images. More than this means that the window or script does not read its messages. */
const MAX_UNSENT_BYTES = 16 * 1024 * 1024;

/**
 * The line to a web browser can be slow, and everything arrives in its order. Behind some images a number would be many
 * seconds old when it arrives, and look like a present one.
 */
const MAX_UNSENT_BYTES_TO_BROWSER = 256 * 1024;

export const isReadyForData = (client: WebSocket | undefined, maxUnsentBytes = MAX_UNSENT_BYTES): boolean => {
    return client !== undefined && client.readyState === WebSocket.OPEN && client.bufferedAmount < maxUnsentBytes;
};

export class DisplayWindowIpc {

    private readonly _displayWindowAgent: DisplayWindowAgent;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    // ------------------------- IPC -------------------------

    sendFromMainProcess = <T extends keyof IpcMainProcToDispWin>(channel: T, arg: IpcMainProcToDispWin[T]): void => {
        const wsClient = this.getClient();

        try {
            if (wsClient !== undefined) {
                const message = { processId: "0", windowId: this.getDisplayWindowAgent().getId(), eventName: channel, data: arg };
                wsClient.send(channelDataEvents.has(channel) ? stringifyChannelData(message) : JSON.stringify(message));
            }
        } catch (e) {
            Log.error(e);
        }
    };

    /** The connection of the page, `undefined` if there is none. */
    getClient = (): WebSocket | undefined => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        return displayWindowAgent.getWindowAgentsManager().getMainProcess().getIpcManager().getClients()[displayWindowAgent.getId()];
    };

    /**
     * Whether new PV samples can be sent to the window now. They would be lost without a connection, and
     * would pile up in the memory of the main process while a window hangs or is on a slow line.
     */
    isReadyForChannelData = (): boolean => {
        return isReadyForData(this.getClient());
    };

    /** The same for the samples of the PVs, of which only the present one counts when the line is slow. */
    isReadyForSamples = (): boolean => {
        return isReadyForData(this.getClient(), this.isInBrowser() ? MAX_UNSENT_BYTES_TO_BROWSER : MAX_UNSENT_BYTES);
    };

    /** Whether the page is in a web browser, perhaps on another computer. */
    isInBrowser = (): boolean => {
        return this.getDisplayWindowAgent().getWindowAgentsManager().getMainProcess().getMainProcessMode() === "web";
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };
}
