import { PVA_STATUS_TYPE } from "../epics-tca";
import type { ChannelMonitor, type_pva_value as LibraryPvaValue } from "../epics-tca";
import { Log } from "../../common/Log";
import { mergePvaData } from "../../common/mergePvaData";
import { canPutPvaField, pvaFieldType, pvaValueRequest } from "../../common/Epics";
import type { type_pva_value, type_pva_value_pv_request } from "../../common/Epics";
import type { ChannelAgentsManager, ChannelListener } from "./ChannelAgentsManager";
import { ANSWER_TIMEOUT, type EpicsConnection } from "./EpicsConnection";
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

    attach(listener: ChannelListener) {
        this.windows.add(listener);
    }

    detach(listener: ChannelListener) {
        this.monitor.unsubscribe(listener);
        if (!this.windows.delete(listener)) return;
        this.connection.cancelRequests(listener);
        if (this.windows.size) return;
        this.manager.removeChannelAgent(this);
        this.monitor.close();
        this.connection.release(this);
    }

    /** End what this listener has requested without a time limit and what still waits for the PV. */
    cancelUnlimitedRequests(listener: ChannelListener) {
        this.connection.cancelUnlimitedRequests(listener);
    }

    disconnected() {
        this.monitor.disconnected();
        for (const listener of this.windows) listener.onDisconnect();
    }

    getPresentSample = () => this.monitor.getPresentSample();

    /** @param listener the request ends when this listener is detached */
    async getMeta(timeout: number, listener: ChannelListener) {
        const channel = await this.connection.connect(this, timeout, false, listener);
        if (!channel) return undefined;
        // The renderer walks the full type tree relative to its field request.
        const pvaType = await this.connection.read(() => channel.fetchPvaType("", timeout || ANSWER_TIMEOUT));
        if (!pvaFieldType(pvaType, this.pvRequest)) return undefined;
        return { ...this.connection.getProperties(channel), pvaType };
    }

    /** @param listener the request ends when this listener is detached */
    async get(timeout: number, listener: ChannelListener) {
        const channel = await this.connection.connect(this, timeout, false, listener);
        return channel && this.connection.read(() => channel.getPva(timeout || ANSWER_TIMEOUT, this.pvRequest));
    }

    /** @param timeout in second. The value is not sent after this time. */
    async put(value: type_pva_value, timeout: number, valueField?: type_pva_value_pv_request, log: Pick<typeof Log, "warn"> = Log) {
        const endTime = performance.now() + timeout * 1000;
        const remainingTime = () => Math.max(endTime - performance.now(), 0) / 1000;
        const channel = await this.connection.connect(this, timeout);
        if (!channel) return false;
        // Script clients may issue a PUT without first requesting metadata.
        // epics-tca caches the full introspection type on the connection.
        const type = await channel.fetchPvaType("", remainingTime());
        const field = pvaFieldType(type, this.pvRequest);
        const relative = valueField ?? pvaValueRequest(field);
        const target = pvaFieldType(field, relative);
        const request = [this.pvRequest, relative].filter(Boolean).join(".");
        if (!target?.typeIndex || !canPutPvaField(type, request)) return false;
        // Values arrive through JSON, where a number above 2^53 is already rounded.
        // Reject lossy 64-bit integer writes, including scripts and arrays.
        if (["0x23", "0x27", "0x2b", "0x2f", "0x33", "0x37", "0x3b", "0x3f"].includes(target.typeIndex)) {
            if (Array.isArray(value) ? !value.every(Number.isSafeInteger) : !Number.isSafeInteger(value)) return false;
        }
        // epics-tca's declarations omit boolean values supported by its encoder.
        const { type: status, message } = await channel.putPva(request, [value as LibraryPvaValue], timeout, remainingTime());
        if (status === PVA_STATUS_TYPE.OK || status === PVA_STATUS_TYPE.OKOK) return true;
        log.warn("PVA PUT", this.name, PVA_STATUS_TYPE[status], message);
        // the server has written the value in spite of the warning
        return status === PVA_STATUS_TYPE.WARNING;
    }

    /** Whether the server has left out values before this update. Another field alone, for example the time stamp, does not count. */
    private hasLostValues(monitor: ChannelMonitor): boolean {
        const overrunType = monitor.getOverrunType();
        if (overrunType === undefined) return false;
        const field = pvaFieldType(monitor.getPvaType(), this.pvRequest);
        return pvaFieldType(overrunType, [this.pvRequest, pvaValueRequest(field)].filter(Boolean).join(".")) !== undefined;
    }

    async createMonitor(listener: ChannelListener) {
        const channel = await this.connection.connect(this, 0, false, listener);
        if (!channel || !this.windows.has(listener)) return false;
        return this.monitor.subscribe(
            listener,
            async onCreated => (await this.connection.connect(this, 0))?.createMonitorPva(undefined, this.pvRequest, monitor => {
                const data = monitor.getPvaData();
                if (data === undefined) {
                    // the subscription has to start again, the other fields of the PV may go on
                    this.disconnected();
                    return;
                }
                // After the first update the server sends only the changed fields.
                const present = mergePvaData(monitor.getPvaType(), this.monitor.getPresentSample(), data);
                this.monitor.publish(data, present as type_pva_value, this.hasLostValues(monitor));
            }, onCreated),
        );
    }
}
