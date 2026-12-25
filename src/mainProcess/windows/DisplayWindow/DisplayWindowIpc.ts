import { WebSocket } from "ws";
import { Log } from "../../../common/Log";
import { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { stringifyChannelData } from "../../../common/Epics";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

export class DisplayWindowIpc {

    private readonly _displayWindowAgent: DisplayWindowAgent;
    private _webSocketMonitorClient: WebSocket | undefined;
    private _webSocketMonitorChannelNames: string[] = [];

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    // ------------------------- IPC -------------------------

    sendFromMainProcess = <T extends keyof IpcMainProcToDispWin>(channel: T, arg: IpcMainProcToDispWin[T]): void => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const ipcManager = displayWindowAgent.getWindowAgentsManager().getMainProcess().getIpcManager();

        const wsClient = ipcManager.getClients()[displayWindowAgent.getId()];

        try {
            if (wsClient !== undefined && typeof wsClient !== "string") {
                const message = { processId: "0", windowId: displayWindowAgent.getId(), eventName: channel, data: arg };
                // Only PVA samples need the 64-bit integer replacer.
                wsClient.send(channel === "new-channel-data" || channel === "pva-get-result"
                    ? stringifyChannelData(message) : JSON.stringify(message));
            }

            const script = this.getWebSocketMonitorClient();
            if (channel === "new-channel-data" && script?.readyState === WebSocket.OPEN) {
                const { newDbrData } = arg as IpcMainProcToDispWin["new-channel-data"];
                const agents = displayWindowAgent.getWindowAgentsManager().getMainProcess().getChannelAgentsManager();
                // Preserve the script's requested names and deliver every sample in order.
                for (const channelName of this.getWebSocketMonitorChannelNames()) {
                    const key = agents.normalizeName(channelName);
                    if (!key) continue;
                    for (const sample of newDbrData[key] ?? []) {
                        const fields = typeof sample === "object" && !Array.isArray(sample) ? sample : { value: sample };
                        const dbrDataObj = { [channelName]: { ...fields, channelName } };
                        script.send(stringifyChannelData({ command: "MONITOR", dbrDataObj }));
                    }
                }
            }
        } catch (e) {
            Log.error(e);
        }
    };

    // ------------------- web socket monitor ------------------

    addWebSocketMonitorChannelName = (newName: string) => {
        this.setWebSocketMonitorChannelNames([...new Set([...this._webSocketMonitorChannelNames, newName])]);
    };

    removeWebSocketMonitorChannels = () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        for (const channelName of this.getWebSocketMonitorChannelNames()) {
            const agents = displayWindowAgent.getWindowAgentsManager().getMainProcess().getChannelAgentsManager();
            const key = agents.normalizeName(channelName);
            if (key) displayWindowAgent.getDisplayWindowChannelsManager().removeChannel(key, "script");
        }
        this.setWebSocketMonitorChannelNames([]);
    };

    // ------------------- setters and getters ------------------

    setWebSocketMonitorClient = (webSocketMonitorClient: WebSocket | undefined) => {
        this._webSocketMonitorClient = webSocketMonitorClient;
    };

    getWebSocketMonitorClient = () => {
        return this._webSocketMonitorClient;
    };

    setWebSocketMonitorChannelNames = (newNames: string[]) => {
        this._webSocketMonitorChannelNames = newNames;
    };

    getWebSocketMonitorChannelNames = () => {
        return this._webSocketMonitorChannelNames;
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };
}
