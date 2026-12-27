import { WebSocket, WebSocketServer, RawData } from "ws";
import { MainProcess } from "../mainProcess/MainProcess";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import { Log } from "../../common/Log";
import { stringifyChannelData } from "../../common/Epics";
import { createOriginVerifier, isLocalProgramOrigin } from "./webSocketOrigin";

const MAX_PORT_TRIES = 100;

/**
 * Time limit in second for a read of a script. There is one also if the script asks for none with 0: a script that polls
 * a PV which is away would otherwise collect requests as long as its display is open.
 */
function getReadTimeout(timeout: unknown): number {
    if (typeof timeout !== "number" || !Number.isFinite(timeout) || timeout < 0) return 1;
    return timeout === 0 ? 60 : Math.min(timeout, 3600);
}

/**
 * The scripts that are attached to the displays read, write and monitor PVs through this server, see WsPvClient.ts
 * and WsPvClient.py.
 */
export class WsPvServer {
    server: WebSocketServer | undefined;
    _mainProcess: MainProcess;
    port: number;
    private readonly _firstPort: number;
    /** The display window that each script belongs to. */
    private readonly _displayWindowIds = new WeakMap<WebSocket, string>();

    constructor(mainProcess: MainProcess, port: number) {
        this._mainProcess = mainProcess;
        this.port = port;
        this._firstPort = port;
        this.createServer();
    }

    quit = () => {
        Log.info("Close WebSocket PV Server");
        this.server?.close();
    };

    createServer = () => {
        Log.info(`Creating WebSocket PV server on port ${this.getPort()}`);
        this.server = new WebSocketServer({
            host: "127.0.0.1",
            port: this.getPort(),
            verifyClient: createOriginVerifier("WebSocket PV server", (request) => isLocalProgramOrigin(request.headers["origin"], request.socket.localPort)),
        });

        this.server.on("error", (err: NodeJS.ErrnoException) => {
            if (err.code !== "EADDRINUSE") {
                Log.error("WebSocket PV server error, the scripts of the displays cannot access PVs:", err);
            } else if (this.port + 1 < this._firstPort + MAX_PORT_TRIES) {
                Log.debug(`Port ${this.port} is occupied, try port ${this.port + 1}`);
                this.port = this.port + 1;
                this.createServer();
            } else {
                Log.error(`The ports ${this._firstPort} to ${this.port} are occupied, the scripts of the displays cannot access PVs.`);
            }
        });

        // when the display window becomes operating mode
        this.server.on("connection", (wsClient: WebSocket) => {
            // without this listener, an invalid WebSocket frame is an uncaught exception
            wsClient.on("error", (err: Error) => {
                Log.warn("WebSocket PV client error:", err);
            });

            wsClient.on("message", async (messageBuffer: RawData) => {
                let message;
                try {
                    message = JSON.parse(messageBuffer.toString());
                } catch {
                    Log.warn("Invalid WebSocket PV message");
                    return;
                }
                if (!message || typeof message !== "object") return;
                if (typeof message["displayWindowId"] === "string" && !this._displayWindowIds.has(wsClient)) {
                    this._displayWindowIds.set(wsClient, message["displayWindowId"]);
                }
                try {
                    if (message["command"] === "LOG") {
                        this.handleLog(message["type"], message["args"]);
                    } else {
                        await this.handleRequest(wsClient, message);
                    }
                } catch (err) {
                    Log.error("WebSocket PV server cannot handle the message", err);
                }
            });

            // when the websocket client quits, un-MONITOR
            wsClient.on("close", () => {
                for (const displayWindowAgent of Object.values(this.getMainProcess().getWindowAgentsManager().getAgents())) {
                    if (displayWindowAgent instanceof DisplayWindowAgent) {
                        displayWindowAgent.getDisplayWindowChannelsManager().getScriptMonitors().remove(wsClient);
                    }
                }
            });
        });
    };

    private handleLog = (type: unknown, args: unknown) => {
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
            Log.error("Received the following WS PV log message, but it is in wrong format:", args);
        }
    };

    private handleRequest = async (wsClient: WebSocket, message: Record<string, any>) => {
        const { channelName, command, displayWindowId } = message;
        const requestedName = typeof channelName === "string" ? channelName : "";
        // Both bundled script clients may append @window_... to local names.
        // Always derive the actual scope from the selected display.
        const name = requestedName.startsWith("loc://") ? requestedName.split("@")[0] : requestedName;
        const key = this.getMainProcess().getChannelAgentsManager().normalizeName(name);
        const window = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
        const channels = key !== undefined && window instanceof DisplayWindowAgent ? window.getDisplayWindowChannelsManager() : undefined;

        if (command === "GET") {
            // the script waits for a reply, also if there is nothing to read
            const data = key !== undefined ? await channels?.getScriptMonitors().get(wsClient, key, getReadTimeout(message.timeout)) : undefined;
            if (wsClient.readyState === WebSocket.OPEN) {
                const sample = data && typeof data === "object" && !Array.isArray(data) ? data : { value: data };
                wsClient.send(stringifyChannelData({ ...sample, command, id: message.id, displayWindowId, channelName }, { nonFinite: "null" }));
            }
        } else if (key === undefined || channels === undefined) {
            Log.warn(`Ignore ${command} of a script: there is no PV "${channelName}" or no display window "${displayWindowId}"`);
        } else if (command === "MONITOR") {
            await channels.getScriptMonitors().monitor(wsClient, key, name);
        } else if (command === "PUT" && message.value !== undefined) {
            await channels.putFromScript(key, message.value);
        }
    };

    /**
     * Close the connections of the scripts that run for this display window at the moment.
     *
     * The end of the program that TDM has started is not always the end of the script: a wrapper may have started
     * Python as its child, which then goes on writing. Without its parent it does not connect again, see WsPvClient.py.
     */
    closeConnections = (displayWindowId: string) => {
        for (const wsClient of this.server?.clients ?? []) {
            if (this._displayWindowIds.get(wsClient) === displayWindowId) {
                wsClient.terminate();
            }
        }
    };

    getMainProcess = () => {
        return this._mainProcess;
    };

    getPort = () => {
        return this.port;
    };
}
