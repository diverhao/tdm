import WebSocket from "ws";
import { v4 as uuidv4 } from "uuid";

type type_workerData = {
    displayWindowId: string,
    port: number, // wsPv server port
    script: string,
};

export class WsPvClient {
    ws: WebSocket;
    workerData: type_workerData;
    // commands buffer
    dataTmp: any[] = [];
    displayWindowId: string;
    dataTmpMax: number = 10000;
    monitorChannels: Record<
        string, // channel name
        {
            callback: ((dbrData: Record<string, any>) => void) | undefined;
            /** whether the monitor has sent something */
            hasData: boolean;
        }
    > = {};
    /**
    {val1: Map {
        aaa-1111-22222 => {
            callback: ...,
        },
        112-bbb-fff-ggg => {
            callback: ...,
        },

    }}
     */
    getChannels: Record<
        string, // channel name
        Map<
            string, // id
            {
                callback: ((dbrData: Record<string, any>) => void) | undefined;
            }
        >
    > = {};

    constructor(workerData: type_workerData) {
        this.workerData = workerData;
        this.displayWindowId = workerData["displayWindowId"];

        // create WebSocket client object, it causes "connection" event on server
        this.ws = new WebSocket(`ws://127.0.0.1:${workerData["port"]}`);
        this.ws.on("close", () => {
            this.log("info", "Closing WebSocket PV server socket");
            for (const [channelName, requests] of Object.entries(this.getChannels)) {
                for (const id of [...requests.keys()]) this.endWithoutValue(channelName, id);
            }
        });

        this.ws.on("error", (err: Error) => {
            this.log("error", err);
        });

        // received on connection established with server
        // all monitor/get/put must start from here
        this.ws.on("open", () => {
            for (const data of this.dataTmp.splice(0)) {
                // it goes back to the buffer if the connection is interrupted during this for loop
                this.sendData(data);
            }
        });

        this.ws.on("message", (rawData: WebSocket.RawData) => {
            const data = JSON.parse(rawData.toString());
            const command = data["command"];

            if (command === "MONITOR") {
                const dbrDataObj = data["dbrDataObj"];
                if (dbrDataObj === undefined) {
                    this.log("error", "No data from MONITOR");
                    return;
                }
                for (let channelNameRaw of Object.keys(dbrDataObj)) {
                    const monitor = this.monitorChannels[this.stripChannelName(channelNameRaw)];
                    if (!monitor) continue;
                    monitor.hasData = true;
                    monitor.callback?.(dbrDataObj[channelNameRaw]);
                }
            } else if (command === "GET") {
                this.takeRequest(data)?.callback?.({ ...data, channelName: this.stripChannelName(data["channelName"]) });
            }
        });
    }

    /** The read that this GET message belongs to. It is not waited for any more. */
    private takeRequest = (data: Record<string, any>) => {
        const channelName = this.stripChannelName(data["channelName"]);
        const getChannel = this.getChannels[channelName];
        const request = getChannel?.get(data["id"]);
        if (!request) return undefined;
        getChannel.delete(data["id"]);
        if (getChannel.size === 0) delete this.getChannels[channelName];
        return request;
    };

    /** Without a connection there is no answer any more: the script gets the same as after the timeout. */
    private endWithoutValue = (channelName: string, id: string) => {
        this.takeRequest({ channelName, id })?.callback?.({
            command: "GET", id, displayWindowId: this.workerData.displayWindowId, channelName, value: undefined,
        });
    };

    // PUT
    put = (channelName: string, value: any) => {
        const data: Record<string, any> = {
            channelName: this.parseChannelName(channelName),
            command: "PUT",
            displayWindowId: this.workerData["displayWindowId"],
            value: value,
        };
        this.sendData(data);
    };

    // LOG
    log = (type: "fatal" | "error" | "warn" | "info" | "debug" | "trace", ...args: any) => {
        const data: Record<string, any> = {
            command: "LOG",
            type: type,
            args: `${args}`,
        };
        this.sendData(data);
    };

    sendData = (data: Record<string, any>) => {
        const message = JSON.stringify(data);
        if (this.ws.readyState === 1) {
            this.ws.send(message);
        } else {
            // a copy, the script may fill the same array with its next values
            this.dataTmp.push(JSON.parse(message));
            if (this.dataTmp.length > this.dataTmpMax) {
                const dropped = this.dataTmp.shift();
                // there will be no answer
                if (dropped["command"] === "GET") this.takeRequest(dropped);
            }
        }
    };

    // send out GET
    // after timeout we obtain a {value: undefined}, which must be handled by callback
    // if the channel name is not valid or the display window is closed, the main process returns immediately
    get = (channelName: string, timeout: number = 1, callback: ((dbrData: Record<string, any>) => void) | undefined) => {
        const id = uuidv4();
        if (this.getChannels[channelName] === undefined) {
            this.getChannels[channelName] = new Map();
        }

        this.getChannels[channelName].set(id, {
            callback: callback,
        });

        const data: Record<string, any> = {
            channelName: this.parseChannelName(channelName),
            command: "GET",
            displayWindowId: this.workerData.displayWindowId,
            id: id,
            timeout: timeout,
        };
        this.sendData(data);
        if (this.ws.readyState === WebSocket.CLOSED) {
            // It does not keep the script running. Without the delay, a script that reads again and again would not do anything else.
            setTimeout(() => this.endWithoutValue(channelName, id), timeout * 1000).unref();
        }
    };

    // register MONITOR
    // A value has the field "incomplete": true if some values before it are missing, because the script, TDM or the
    // network was too slow.
    monitor = (channelName: string, callback: (dbrData: Record<string, any>) => void | undefined) => {
        // only the first monitor request is honored
        if (this.monitorChannels[channelName] !== undefined) {
            this.log("error", "Monitor", channelName, "already exists, ignore this monitor request");
            return;
        }
        const monitor = { callback: callback, hasData: false };
        this.monitorChannels[channelName] = monitor;
        // when the monitor was faster, this value is an older one, or there is none
        this.get(channelName, 1, (dbrData) => {
            if (!monitor.hasData) callback?.(dbrData);
        });
        let data: Record<string, any> = {
            channelName: this.parseChannelName(channelName),
            command: "MONITOR",
            displayWindowId: this.workerData["displayWindowId"],
        };
        this.sendData(data);
    };
    stripChannelName = (channelName: string) => {
        if (channelName.startsWith("loc://")) {
            return channelName.split("@")[0];
        } else {
            return channelName;
        }
    }
    parseChannelName = (channelName: string) => {
        if (channelName.startsWith("loc://")) {
            return `${channelName}@window_${this.displayWindowId}`;
        } else {
            return channelName;
        }
    }
}
