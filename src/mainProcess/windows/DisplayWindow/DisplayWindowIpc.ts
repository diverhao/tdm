import { WebSocket } from "ws";
import { Log } from "../../../common/Log";
import { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { stringifyChannelData } from "../../../common/Epics";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

/** The events that carry PV values, which plain JSON cannot represent: NaN, Infinity and 64-bit integers. */
const channelDataEvents: ReadonlySet<keyof IpcMainProcToDispWin> = new Set([
    "new-channel-data", "ca-get-result", "ca-get-meta-result", "ia-get-result", "ia-get-meta-result",
    "pva-get-result", "pva-get-meta-result",
]);

/** Several large images. More than this means that the window or script does not read its messages. */
const MAX_UNSENT_BYTES = 16 * 1024 * 1024;

export const isReadyForData = (client: WebSocket | undefined): boolean => {
    return client !== undefined && client.readyState === WebSocket.OPEN && client.bufferedAmount < MAX_UNSENT_BYTES;
};

export class DisplayWindowIpc {

    private readonly _displayWindowAgent: DisplayWindowAgent;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    // ------------------------- IPC -------------------------

    sendFromMainProcess = <T extends keyof IpcMainProcToDispWin>(channel: T, arg: IpcMainProcToDispWin[T]): void => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const ipcManager = displayWindowAgent.getWindowAgentsManager().getMainProcess().getIpcManager();

        const wsClient = ipcManager.getClients()[displayWindowAgent.getId()];

        try {
            if (wsClient !== undefined) {
                const message = { processId: "0", windowId: displayWindowAgent.getId(), eventName: channel, data: arg };
                wsClient.send(channelDataEvents.has(channel) ? stringifyChannelData(message) : JSON.stringify(message));
            }
        } catch (e) {
            Log.error(e);
        }
    };

    /**
     * Whether new PV samples can be sent to the window now. They would be lost without a connection, and
     * would pile up in the memory of the main process while a window hangs or is on a slow line.
     */
    isReadyForChannelData = (): boolean => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const ipcManager = displayWindowAgent.getWindowAgentsManager().getMainProcess().getIpcManager();
        return isReadyForData(ipcManager.getClients()[displayWindowAgent.getId()]);
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };
}
