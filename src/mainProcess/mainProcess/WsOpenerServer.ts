import { app } from "electron";
import { IncomingMessage } from "http";
import { WebSocket, WebSocketServer, RawData } from "ws";
import { MainProcess } from "../mainProcess/MainProcess";
import { Log } from "../../common/Log";
import { type_input_args } from "../../common/types/IpcEventArgType";
import { bringUpMainWindowAsRequestedByAnotherInstance, openTdlFilesAsRequestedByAnotherInstance } from "../global/tdmInstances";
import { createOriginVerifier, isLocalProgramOrigin } from "./webSocketOrigin";

const isStringArray = (value: unknown): value is string[] => {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
};

/**
 * Check the fields that are used to open the files. The others are ignored by this TDM.
 */
const isInputArgs = (message: unknown): message is type_input_args => {
    if (typeof message !== "object" || message === null) {
        return false;
    }
    const args = message as Partial<type_input_args>;
    return isStringArray(args["fileNames"])
        && Array.isArray(args["macros"]) && args["macros"].every((macro) => isStringArray(macro) && macro.length === 2)
        && typeof args["cwd"] === "string"
        && typeof args["profile"] === "string"
        && typeof args["alsoOpenDefaults"] === "boolean";
};

// it runs before any profile selection
// it accepts the request from other TDM command line to open tdl files
// in this process.
export class WsOpenerServer {
    server: WebSocketServer | undefined;
    _mainProcess: MainProcess;
    _port: number;
    _flexibleAttach: boolean; // if true, when the port is occupied, try the next port  

    constructor(mainProcess: MainProcess, port: number, flexibleAttach: boolean) {
        this._mainProcess = mainProcess;
        this._port = port;
        this._flexibleAttach = flexibleAttach;

        this.createServer();
    }

    quit = () => {
        Log.info("Close WS Opener Server")
        this.server?.close();
    }

    createServer = () => {
        Log.info(`Creating WebSocket opener server on port ${this.getPort()}`);

        this.server = new WebSocketServer({
            host: "127.0.0.1",
            port: this.getPort(),
            verifyClient: createOriginVerifier("WebSocket opener server", (request) => isLocalProgramOrigin(request.headers["origin"], request.socket.localPort)),
        });

        this.server.on("error", (err: Error) => {
            if (!err["message"].includes("EADDRINUSE")) {
                Log.error("WebSocket opener server error:", err);
            } else if (this._flexibleAttach === true) {
                Log.info(`WebSocket opener port ${this.getPort()} is occupied, try port ${this.getPort() + 1}`);
                this.setPort(this.getPort() + 1);
                this.updatePort();
                this.createServer();
            } else {
                Log.fatal(`WebSocket opener port ${this.getPort()} is occupied, and flexibleAttach is false, quit TDM.`);
                // the port is opened at the very beginning, there is no window and no data yet
                app.exit(1);
            }
        });

        // each client is another TDM instance that was started with the "--attach" option
        this.server.on("connection", (wsClient: WebSocket, request: IncomingMessage) => {
            Log.info(`WebSocket Opener Server got a connection`);
            wsClient.on("message", (messageBuffer: RawData) => {
                try {
                    const message: unknown = JSON.parse(messageBuffer.toString());
                    if (!isInputArgs(message)) {
                        Log.error("WebSocket Opener Server received an invalid message");
                        return;
                    }
                    if (this.getMainProcess().getMainProcessMode() !== "desktop") {
                        // no answer, otherwise the other instance would quit as if its files were open
                        Log.error("Cannot open TDL files for another TDM instance, a web server has no window on this computer.");
                        return;
                    }
                    this.handleMessage(message);
                    // tell the other instance that it has successfully delivered the message, then it can quit
                    wsClient.send(JSON.stringify({ messageDelivered: "success" }));
                } catch (e) {
                    Log.error("WebSocket Opener Server cannot handle the message", e);
                }
            });

            // without this listener, an invalid WebSocket frame is an uncaught exception
            wsClient.on("error", (err: Error) => {
                Log.error("WebSocket Opener Server client error:", err);
            });

            wsClient.on("close", () => {
                Log.info(`WebSocket Opener Server disconnects with client.`);
            });
        });
    };

    // tell the main window the new WS opener port
    updatePort = () => {
        const mainWindowAgent = this.getMainProcess().getWindowAgentsManager().getMainWindowAgent();
        if (mainWindowAgent !== undefined) {
            mainWindowAgent.sendFromMainProcess("update-ws-opener-port",
                {
                    newPort: this.getPort(),
                }
            );
        } else {
            // normal during startup, the main window reads the port after it is created
            Log.debug("Main window agent does not exist");
        }

    };

    // the argv must have contained "--attach" option
    handleMessage = (args: type_input_args) => {
        if (args["fileNames"].length === 0) {
            bringUpMainWindowAsRequestedByAnotherInstance(this.getMainProcess());
            return;
        }
        // file names in args will be used
        openTdlFilesAsRequestedByAnotherInstance([], this.getMainProcess(), args);
    };

    getMainProcess = () => {
        return this._mainProcess;
    };

    getPort = () => {
        return this._port;
    };

    setPort = (newPort: number) => {
        this._port = newPort;
    };
}
