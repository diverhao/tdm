import { channelKey, ChannelProtocol, isInternalChannelData, verifyDbrData } from "../../../common/Epics";
import type { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";

const { CA, PVA, LOC, GLB } = ChannelProtocol;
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

    private async put(protocol: ChannelProtocol, options: IpcDispWinToMainProc["ca-put" | "pva-put" | "local-channel-put"]) {
        const channelName = channelKey(protocol, options.channelName);
        if (!channelName) return;
        const value = "dbrData" in options ? options.dbrData.value : options.value;
        const valueField = "valuePvRequest" in options ? options.valuePvRequest : undefined;
        const process = "process" in options && options.process;
        const success = await this.channels.put(channelName, value, valueField, process);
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
