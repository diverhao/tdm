import { IncomingMessage } from "http";
import { WebSocket, WebSocketServer, RawData } from "ws";
import { MainProcess } from "../mainProcess/MainProcess";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import { Log } from "../../common/Log";
import { stringifyChannelData } from "../../common/Epics";

export class WsPvServer {
    server: WebSocketServer | undefined;
    _mainProcess: MainProcess;
    port: number;

    constructor(mainProcess: MainProcess, port: number) {
        this._mainProcess = mainProcess;
        this.port = port;
        this.createServer();
    }

    quit = () => {
        Log.info("Close WebSocket PV Server");
        this.server?.close();
    };

    createServer = () => {
        Log.info(`Creating WebSocket PV server on port ${this.getPort()}`);
        this.server = new WebSocket.Server({
            host: "127.0.0.1",
            port: this.getPort(),
        });

        this.server.on("error", (err: Error) => {
            if (err["message"].includes("EADDRINUSE")) {
                Log.debug(`Port ${this.port} is occupied aaa, try port ${this.port + 1}`);
                this.port = this.port + 1;
                this.createServer();
            }
        });

        // when the display window becomes operating mode
        this.server.on("connection", (wsClient: WebSocket, request: IncomingMessage) => {
            wsClient.on("message", async (messageBuffer: RawData) => {
                let message;
                try {
                    message = JSON.parse(messageBuffer.toString());
                } catch {
                    Log.warn("Invalid WebSocket PV message");
                    return;
                }
                if (!message || typeof message !== "object") return;
                if (message["command"] === "LOG") {
                    const type = message["type"];
                    const args = message["args"];
                    if (type === "fatal") {
                        Log.fatal(args);
                    } else if (type === "error") {
                        Log.error(args);
                    } else if (type === "warn") {
                        Log.warn(args);
                    } else if (type === "info") {
                        Log.info(args);
                    } else if (type === "debug") {
                        Log.debug(args);
                    } else if (type === "trace") {
                        Log.trace(args);
                    } else {
                        Log.error("Received the following WS PV log message, but it is in wrong format");
                    }
                    return;
                }

                const { channelName, command, displayWindowId } = message;
                if (typeof channelName !== "string" || typeof displayWindowId !== "string") return;
                const window = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
                if (!(window instanceof DisplayWindowAgent)) return;

                // Both bundled script clients may append @window_... to local names.
                // Always derive the actual scope from the selected display.
                const name = channelName.startsWith("loc://") ? channelName.split("@")[0] : channelName;
                const key = this.getMainProcess().getChannelAgentsManager().normalizeName(name);
                if (!key) return;
                const channels = window.getDisplayWindowChannelsManager();
                if (command === "GET") {
                    const timeout = Number.isFinite(message.timeout) && message.timeout >= 0 ? message.timeout : 1;
                    const data = await channels.get(key, timeout);
                    if (wsClient.readyState === WebSocket.OPEN) {
                        const sample = data && typeof data === "object" && !Array.isArray(data) ? data : { value: data };
                        wsClient.send(stringifyChannelData({ ...sample, command, id: message.id, displayWindowId, channelName }));
                    }
                } else if (command === "MONITOR") {
                    window.setWebSocketMonitorClient(wsClient);
                    window.addWebSocketMonitorChannelName(name);
                    await channels.monitor(key, "script");
                } else if (command === "PUT" && message.value !== undefined) {
                    await channels.put(key, message.value);
                }
            });

            // when the websocket client quits, un-MONITOR
            wsClient.on("close", () => {
                const windowAgentsManager = this.getMainProcess().getWindowAgentsManager();
                const displayWindowAgents = windowAgentsManager.getAgents();
                for (const displayWindowAgent of Object.values(displayWindowAgents)) {
                    if (displayWindowAgent instanceof DisplayWindowAgent) {
                        if (wsClient === displayWindowAgent.getWebSocketMonitorClient()) {
                            Log.debug(`Remove WebSocket PV for display window ${displayWindowAgent.getId()}`);
                            displayWindowAgent.setWebSocketMonitorClient(undefined);
                            displayWindowAgent.removeWebSocketMonitorChannels();
                        }
                    }
                }
            });
        });
    };

    getMainProcess = () => {
        return this._mainProcess;
    };

    getIpcManager = () => {
        return this._mainProcess.getIpcManager();
    };
    getPort = () => {
        return this.port;
    };
    // getMainProcessId = () => {
    //     return this.getMainProcess().getProcessId();
    // };
}
