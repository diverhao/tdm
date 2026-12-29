import { MainProcess } from "./MainProcess";
import dgram from "dgram";
import { Log } from "../../common/Log";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import { CA_PROTO_SEARCH, decodeCaMessages } from "./caMessages";

type type_CaProtoSearchData = {
    msSinceEpoch: number,
    channelName: string,
    ip: string, // source IP address
    port: number, // source port
}

/** Milliseconds. There may be thousands of packets per second. */
const SEND_PERIOD = 100;

/**
 * Listens to the CA search requests in the network for all CA Snooper windows.
 */
export class CaSnooperServer {
    epicsCaServerPort: number = 5064;
    udpServer: dgram.Socket | undefined = undefined;
    _displayWindowIds: string[] = [];
    _mainProcess: MainProcess;
    // received since the last message to the windows
    private _newData: type_CaProtoSearchData[] = [];
    private _sendTimer: NodeJS.Timeout | undefined = undefined;

    constructor(mainProcess: MainProcess, displayWindowId: string) {
        this._mainProcess = mainProcess;
        const selectedProfile = mainProcess.getProfiles().getSelectedProfile();
        let errMsg = "";
        if (selectedProfile !== undefined) {
            const context = this.getMainProcess().getChannelAgentsManager().getContext();
            if (context !== undefined) {
                this.epicsCaServerPort = context.getEnv("EPICS_CA_SERVER_PORT");
                this.addDisplayWindowId(displayWindowId);
                return;
            } else {
                errMsg = "EPICS Context not created."
            }
        } else {
            errMsg = "Profile not selected."
        }
        // failed to start the CA snooper server
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);

        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.showError([`Failed to start CA snooper service`], [errMsg]);
        }
    }

    // ------------------------- windows --------------------------

    addDisplayWindowId = (displayWindowId: string) => {
        if (!this.getDisplayWindowIds().includes(displayWindowId)) {
            this.getDisplayWindowIds().push(displayWindowId);
        }
    }

    stopCaSnooperServer = (displayWindowId: string, forceClose: boolean = false) => {
        const index = this.getDisplayWindowIds().indexOf(displayWindowId);
        if (index !== -1) {
            this.getDisplayWindowIds().splice(index, 1);
        } else if (forceClose === false) {
            // it is called for every window that is closed
            return;
        }
        if (this.getDisplayWindowIds().length === 0 || forceClose === true) {
            Log.info("close snooper server ---------------------------- ")
            this.closeServer();
        } else {
            Log.debug("not close snooper server ---------------------------- ")
        }
    }

    // -------------------------- socket --------------------------

    createServer = () => {
        // the IOCs on this computer use the same port
        this.udpServer = dgram.createSocket({ type: 'udp4', reuseAddr: true });

        this.udpServer.on('error', (err) => {
            Log.error(`Server error:\n${err.stack}`);
            this.closeServer();
            for (const displayWindowId of this.getDisplayWindowIds()) {
                const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
                if (displayWindowAgent instanceof DisplayWindowAgent) {
                    displayWindowAgent.showError([`CA snooper service has stopped`], [err.message]);
                }
            }
        });

        this.udpServer.on("close", () => {
            Log.info("udp server closed");
        })

        this.udpServer.on('message', (msg: Buffer, rinfo: dgram.RemoteInfo) => {
            this._newData.push(...this.decodeCaUdpMessage(msg, rinfo));
            if (this._newData.length > 0) {
                this._sendTimer ??= setTimeout(this.sendNewData, SEND_PERIOD);
            }
        });

        this.udpServer.on('listening', () => {
            const address = this.udpServer?.address();
            if (address !== undefined) {
                Log.info(`Server listening ${address.address}:${address.port}`);
            }
        });
        this.udpServer.bind(this.epicsCaServerPort);
    }

    /**
     * MainProcess creates a new server when there is no socket and a window asks for the data again.
     */
    closeServer = () => {
        clearTimeout(this._sendTimer);
        this._sendTimer = undefined;
        this._newData = [];
        const udpServer = this.udpServer;
        this.udpServer = undefined;
        try {
            udpServer?.close();
        } catch (e) {
            Log.error(e);
        }
    }

    // ------------------------- messages -------------------------

    /**
     * We should see one or more CA_PROTO_SEARCH messages. They may be packaged in one UDP frame.
     */
    decodeCaUdpMessage = (message: Buffer, rinfo: dgram.RemoteInfo): type_CaProtoSearchData[] => {
        const searches: type_CaProtoSearchData[] = [];
        for (const { command, parameter1, parameter2, payload } of decodeCaMessages(message)) {
            // Requests repeat the search ID. Replies put the server address or SID in its first slot.
            if (command !== CA_PROTO_SEARCH || parameter1 !== parameter2) {
                continue;
            }
            // A channel name ends at the first NUL. The remaining padding need not be zero.
            const end = payload.indexOf(0);
            if (payload.length === 0 || end === 0) {
                continue;
            }
            searches.push({
                msSinceEpoch: Date.now(),
                ip: rinfo.address,
                port: rinfo.port,
                channelName: payload.toString("utf-8", 0, end === -1 ? payload.length : end),
            });
        }
        return searches;
    }

    private sendNewData = () => {
        this._sendTimer = undefined;
        const data = this._newData;
        this._newData = [];
        // a copy, because a window may be removed in the loop
        for (const displayWindowId of [...this.getDisplayWindowIds()]) {
            const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
            if (displayWindowAgent instanceof DisplayWindowAgent) {
                // the data would pile up while the page does not read them
                if (displayWindowAgent.getDisplayWindowIpc().isReadyForChannelData()) {
                    displayWindowAgent.sendFromMainProcess("ca-snooper-data", { data });
                }
            } else {
                // there is no display window agent, the window may have been closed!
                this.stopCaSnooperServer(displayWindowId);
            }
        }
    }

    // ------------------------- getters --------------------------

    getMainProcess = () => {
        return this._mainProcess;
    }

    getDisplayWindowIds = () => {
        return this._displayWindowIds;
    }
}
