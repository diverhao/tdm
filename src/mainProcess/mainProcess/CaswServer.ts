import { MainProcess } from "./MainProcess";
import dgram from "dgram";
import { Log } from "../../common/Log";
import { ipInt2String } from "../epics-tca";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import { CA_PROTO_REPEATER_CONFIRM, CA_PROTO_REPEATER_REGISTER, CA_PROTO_RSRV_IS_UP, decodeCaMessages } from "./caMessages";

type type_CaBeaconData = {
    msSinceEpoch: number,
    channelName: string, // always empty
    ip: string, // IP address of the CA server
    port: number, // TCP port of the CA server
}

/** Milliseconds. There may be many beacons per second after the network was interrupted. */
const SEND_PERIOD = 100;

/** Milliseconds between two registrations at the CA repeater, until it confirms one and afterwards. */
const REGISTER_PERIOD = 1000;
const REGISTER_AGAIN_PERIOD = 20000;

/**
 * Receives the beacons of the CA servers from the CA repeater for all Casw windows.
 */
export class CaswServer {
    epicsCaRepeaterPort: number = 5065;
    epicsCaServerPort: number = 5064;
    udpServer: dgram.Socket | undefined = undefined;
    _displayWindowIds: string[] = [];
    _mainProcess: MainProcess;
    // received since the last message to the windows
    private _newData: type_CaBeaconData[] = [];
    private _sendTimer: NodeJS.Timeout | undefined = undefined;
    private _registerTimer: NodeJS.Timeout | undefined = undefined;

    constructor(mainProcess: MainProcess, displayWindowId: string) {
        this._mainProcess = mainProcess;
        const selectedProfile = mainProcess.getProfiles().getSelectedProfile();
        let errMsg = "";
        if (selectedProfile !== undefined) {
            const context = this.getMainProcess().getChannelAgentsManager().getContext();
            if (context !== undefined) {
                this.epicsCaRepeaterPort = context.getEnv("EPICS_CA_REPEATER_PORT");
                this.epicsCaServerPort = context.getEnv("EPICS_CA_SERVER_PORT");
                this.addDisplayWindowId(displayWindowId);
                return;
            } else {
                errMsg = "EPICS Context not created."
            }
        } else {
            errMsg = "Profile not selected."
        }
        // failed to start the casw server
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);

        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.showError([`Failed to start casw service`], [errMsg]);
        }
    }

    // ------------------------- windows --------------------------

    addDisplayWindowId = (displayWindowId: string) => {
        if (!this.getDisplayWindowIds().includes(displayWindowId)) {
            this.getDisplayWindowIds().push(displayWindowId);
        }
    }

    stopCaswServer = (displayWindowId: string, forceClose: boolean = false) => {
        const index = this.getDisplayWindowIds().indexOf(displayWindowId);
        if (index !== -1) {
            this.getDisplayWindowIds().splice(index, 1);
        } else if (forceClose === false) {
            // it is called for every window that is closed
            return;
        }
        if (this.getDisplayWindowIds().length === 0 || forceClose === true) {
            Log.info("------------------- close CASW server ---------------------------- ")
            this.closeServer();
        } else {
            Log.info("-------------------- not close CASW server ---------------------------- ")
        }
    }

    // -------------------------- socket --------------------------

    createServer = () => {
        this.udpServer = dgram.createSocket({ type: 'udp4', reuseAddr: true });

        this.udpServer.on('error', (err) => {
            Log.error(`Server error for casw:\n${err}`);
            this.closeServer();
            for (const displayWindowId of this.getDisplayWindowIds()) {
                const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(displayWindowId);
                if (displayWindowAgent instanceof DisplayWindowAgent) {
                    displayWindowAgent.showError([`casw service has stopped`], [err.message]);
                }
            }
        });

        this.udpServer.on("close", () => {
            Log.info("udp server closed");
        })

        this.udpServer.on('message', (msg: Buffer) => {
            if (decodeCaMessages(msg).some(({ command }) => command === CA_PROTO_REPEATER_CONFIRM)) {
                this.registerLater(REGISTER_AGAIN_PERIOD);
            }
            this._newData.push(...this.decodeCaUdpMessage(msg));
            if (this._newData.length > 0) {
                this._sendTimer ??= setTimeout(this.sendNewData, SEND_PERIOD);
            }
        });

        this.udpServer.on('listening', () => {
            const address = this.udpServer?.address();
            if (address !== undefined) {
                Log.info(`Server listening ${address.address}:${address.port}`);
            }
            this.registerToCaRepeater();
        });
        // bind to any port
        this.udpServer.bind();
    }

    /**
     * MainProcess creates a new server when there is no socket and a window asks for the data again.
     */
    closeServer = () => {
        clearTimeout(this._sendTimer);
        clearTimeout(this._registerTimer);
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

    // ----------------------- CA repeater ------------------------

    /**
     * The repeater may not be running yet, or another program provides it and ends later. So repeat the registration
     * until it is confirmed, and check from time to time that there is still a repeater that knows us.
     */
    private registerToCaRepeater = () => {
        const message = Buffer.alloc(16);
        message.writeUInt16BE(CA_PROTO_REPEATER_REGISTER, 0);
        message.set([127, 0, 0, 1], 12);
        this.udpServer?.send(message as Uint8Array, this.epicsCaRepeaterPort, "127.0.0.1");
        this.registerLater(REGISTER_PERIOD);
    }

    private registerLater = (delay: number) => {
        clearTimeout(this._registerTimer);
        this._registerTimer = setTimeout(this.registerToCaRepeater, delay);
    }

    // ------------------------- messages -------------------------

    /**
     * We should see one or more CA_PROTO_RSRV_IS_UP messages. They may be packaged in one UDP frame.
     */
    decodeCaUdpMessage = (message: Buffer): type_CaBeaconData[] => {
        return decodeCaMessages(message)
            .filter(({ command }) => command === CA_PROTO_RSRV_IS_UP)
            .map(({ dataCount, parameter2 }) => ({
                msSinceEpoch: Date.now(),
                ip: ipInt2String(parameter2),
                // old servers do not tell their port, the default port must be assumed as in casw of EPICS base
                port: dataCount || this.epicsCaServerPort,
                channelName: "",
            }));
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
                    displayWindowAgent.sendFromMainProcess("ca-sw-data", { data });
                }
            } else {
                // there is no display window agent, the window may have been closed!
                this.stopCaswServer(displayWindowId);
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
