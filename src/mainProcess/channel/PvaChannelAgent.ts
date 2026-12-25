import { PVA_STATUS_TYPE } from "epics-tca";
import type { type_pva_value as LibraryPvaValue } from "epics-tca";
import { pvaFieldType, pvaValueRequest } from "../../common/Epics";
import type { type_pva_value, type_pva_value_pv_request } from "../../common/Epics";
import type { ChannelAgentsManager, ChannelListener } from "./ChannelAgentsManager";
import type { EpicsConnection } from "./EpicsConnection";
import { EpicsMonitor } from "./EpicsMonitor";

export class PvaChannelAgent {
    private readonly windows = new Set<ChannelListener>();
    private readonly connection: EpicsConnection;
    private readonly monitor = new EpicsMonitor();
    private readonly pvRequest: string;

    constructor(private readonly manager: ChannelAgentsManager, private readonly name: string) {
        const [pv, ...fields] = name.slice("pva://".length).split("/");
        this.connection = manager.getConnection("pva", pv);
        this.pvRequest = fields.join(".");
        this.connection.retain(this);
    }

    getChannelName = () => this.name;
    getBareChannelName = () => this.connection.name;

    attach(listener: ChannelListener) {
        this.windows.add(listener);
    }

    detach(listener: ChannelListener) {
        this.monitor.unsubscribe(listener);
        if (!this.windows.delete(listener) || this.windows.size) return;
        this.manager.removeChannelAgent(this);
        this.monitor.close();
        this.connection.release(this);
    }

    disconnected() {
        for (const listener of this.windows) listener.onDisconnect();
    }

    getPvRequest = () => this.pvRequest;

    async getMeta(timeout: number) {
        const channel = await this.connection.connect(this, timeout);
        if (!channel) return undefined;
        // The renderer walks the full type tree relative to its field request.
        const pvaType = await channel.fetchPvaType("", timeout || undefined);
        if (!pvaFieldType(pvaType, this.pvRequest)) return undefined;
        return { ...this.connection.getProperties(channel), pvaType };
    }

    async get(timeout: number) {
        const channel = await this.connection.connect(this, timeout);
        return channel?.getPva(timeout || undefined, this.pvRequest);
    }

    async put(value: type_pva_value, timeout: number, valueField?: type_pva_value_pv_request) {
        const channel = await this.connection.connect(this, timeout);
        if (!channel) return false;
        // Script clients may issue a PUT without first requesting metadata.
        // epics-tca caches the full introspection type on the connection.
        const field = pvaFieldType(await channel.fetchPvaType("", timeout || undefined), this.pvRequest);
        const relative = valueField ?? pvaValueRequest(field);
        const target = pvaFieldType(field, relative);
        if (!target?.typeIndex) return false;
        // The epics-tca encoder clones through JSON and rounds bigint values.
        // Reject lossy 64-bit integer writes, including scripts and arrays.
        if (["0x23", "0x27", "0x2b", "0x2f", "0x33", "0x37", "0x3b", "0x3f"].includes(target.typeIndex)) {
            if (Array.isArray(value) ? !value.every(Number.isSafeInteger) : !Number.isSafeInteger(value)) return false;
        }
        const request = [this.pvRequest, relative].filter(Boolean).join(".");
        // epics-tca's declarations omit boolean values supported by its encoder.
        const status = await channel.putPva(request, [value as LibraryPvaValue], timeout || undefined);
        return status.type === PVA_STATUS_TYPE.OK || status.type === PVA_STATUS_TYPE.OKOK;
    }

    async createMonitor(listener: ChannelListener) {
        const channel = await this.connection.connect(this, 0);
        if (!channel || !this.windows.has(listener)) return false;
        return this.monitor.subscribe(
            listener,
            () => channel.createMonitorPva(undefined, this.pvRequest, monitor => {
                const data = monitor.getPvaData();
                if (data !== undefined) this.monitor.publish(data);
            }),
            () => channel.getPva(1, this.pvRequest),
        );
    }
}
