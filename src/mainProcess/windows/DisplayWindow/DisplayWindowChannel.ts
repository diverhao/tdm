import { getBit } from "../../../common/bits";
import { channelKey, ChannelProtocol, isInternalChannelData, verifyDbrData } from "../../../common/Epics";
import type { type_pva_value, type_pva_value_pv_request } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import type { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

const { CA, PVA, LOC, GLB } = ChannelProtocol;
type type_putOptions = IpcDispWinToMainProc["ca-put" | "pva-put" | "local-channel-put"];
type Register = <K extends keyof IpcDispWinToMainProc>(
    event: K, handler: (target: DisplayWindowChannel, data: IpcDispWinToMainProc[K]) => void | Promise<void>
) => void;

/** The window is selected from the IPC envelope before dispatching these requests. */
export class DisplayWindowChannel {
    constructor(private readonly window: DisplayWindowAgent) {}

    static register(on: Register) {
        on("ca-get-meta", (target, data) => target.getMeta(CA, data));
        on("pva-get-meta", (target, data) => target.getMeta(PVA, data));
        on("local-channel-get-meta", (target, data) => target.getMeta(LOC, data));
        on("global-channel-get-meta", (target, data) => target.getMeta(GLB, data));

        on("ca-get", (target, data) => target.get(CA, data));
        on("pva-get", (target, data) => target.get(PVA, data));
        on("local-channel-get", (target, data) => target.get(LOC, data));
        on("global-channel-get", (target, data) => target.get(GLB, data));

        on("ca-put", (target, data) => target.put(CA, data));
        on("pva-put", (target, data) => target.put(PVA, data));
        on("local-channel-put", (target, data) => target.put(LOC, data));
        on("global-channel-put", (target, data) => target.put(GLB, data));
        on("push-button-held", (target, data) => target.channels.getHeldPushButtons().hold(data));
        on("push-button-released", (target, data) => target.channels.getHeldPushButtons().release(data.widgetKey));

        on("ca-monitor", (target, data) => target.monitor(CA, data.channelName));
        on("pva-monitor", (target, data) => target.monitor(PVA, data.channelName));
        on("local-channel-monitor", (target, data) => target.monitor(LOC, data.channelName));
        on("global-channel-monitor", (target, data) => target.monitor(GLB, data.channelName));

        on("destroy-ca-channel", (target, data) => target.destroy(CA, data.channelName));
        on("destroy-pva-channel", (target, data) => target.destroy(PVA, data.channelName));
        on("destroy-local-channel", (target, data) => target.destroy(LOC, data.channelName));
        on("destroy-global-channel", (target, data) => target.destroy(GLB, data.channelName));
    }

    private get channels() {
        return this.window.getDisplayWindowChannelsManager();
    }

    private finish(channelName: string, ioId: number | undefined, success: boolean) {
        if (ioId !== undefined) {
            this.window.sendFromMainProcess("channel-io-result", { channelName, ioId, success });
        }
    }

    private async getMeta(protocol: ChannelProtocol, options: IpcDispWinToMainProc["ca-get-meta"] & IpcDispWinToMainProc["local-channel-get-meta"]) {
        const channelName = channelKey(protocol, options.channelName);
        if (!channelName) return;
        const { ioId, ioTimeout, initialValue, enumChoices } = options;
        const meta = await this.channels.getMeta(channelName, ioTimeout ?? 0, initialValue, enumChoices);
        if (meta === undefined) {
            this.finish(channelName, ioId, false);
        } else if ("newDbrGrData" in meta) {
            this.window.sendFromMainProcess("ca-get-meta-result", { channelName, ioId, ...meta });
        } else if ("pvaType" in meta) {
            this.window.sendFromMainProcess("pva-get-meta-result", { channelName, ioId, ...meta });
        } else {
            this.window.sendFromMainProcess("ia-get-meta-result", { channelName, ioId, ...meta });
        }
    }

    private async get(protocol: ChannelProtocol, options: IpcDispWinToMainProc["ca-get"] | IpcDispWinToMainProc["local-channel-get"]) {
        const channelName = channelKey(protocol, options.channelName);
        if (!channelName) return;
        const { ioId } = options;
        const data = await this.channels.get(channelName, "ioTimeout" in options ? options.ioTimeout : 0);
        if (protocol === CA && verifyDbrData(data)) {
            this.window.sendFromMainProcess("ca-get-result", { channelName, ioId, newDbrData: data });
        } else if ((protocol === LOC || protocol === GLB) && isInternalChannelData(data)) {
            this.window.sendFromMainProcess("ia-get-result", { channelName, ioId, ...data });
        } else if (protocol === PVA && data !== undefined) {
            this.window.sendFromMainProcess("pva-get-result", { channelName, ioId, pvaData: data });
        } else {
            this.finish(channelName, ioId, false);
        }
    }

    /** The page sends a whole number also if it changes only one bit. The other bits may be different by now. */
    private calcWrittenValue(channelName: string, valueField: type_pva_value_pv_request | undefined, options: type_putOptions): type_pva_value | undefined {
        const value = "dbrData" in options ? options.dbrData.value : options.value;
        if (!("bit" in options) || options.bit === undefined || typeof value !== "number") return value;
        const { bit, signedSize } = options;
        return this.channels.calcWord(channelName, valueField, getBit(value, bit) ?? 0, { bit, signedSize });
    }

    private async put(protocol: ChannelProtocol, options: type_putOptions) {
        const channelName = channelKey(protocol, options.channelName);
        if (!channelName) return;
        const valueField = "valuePvRequest" in options ? options.valuePvRequest : undefined;
        const process = "process" in options && options.process;
        const stateName = "stateName" in options ? options.stateName : undefined;
        const value = this.calcWrittenValue(channelName, valueField, options);
        // The page may not have been told yet that the PV is lost, or that this number is another state now.
        const isOutdated = value === undefined || this.channels.isLost(channelName, stateName) || this.channels.isOutdated(channelName, value, valueField, stateName);
        if (isOutdated) Log.warn("Nothing was written to", channelName, "It is away, has sent no number yet, or has other states than the page has shown.");
        const success = !isOutdated && await this.channels.put(channelName, value, valueField, process);
        this.finish(channelName, options.ioId, success);
    }

    private async monitor(protocol: ChannelProtocol, bare: string) {
        const key = channelKey(protocol, bare);
        if (key) await this.channels.monitor(key);
    }

    private destroy(protocol: ChannelProtocol, bare: string) {
        const key = channelKey(protocol, bare);
        if (key) this.channels.removeChannel(key);
    }
}
