import { PVA_STATUS_TYPE } from "epics-tca";
import type { ChannelMonitor, type_pva_value as LibraryPvaValue } from "epics-tca";
import { Log } from "../../common/Log";
import { mergePvaData } from "../../common/mergePvaData";
import { canPutPvaField, pvaFieldType, pvaValueRequest } from "../../common/Epics";
import type { PvaFieldType, type_pva_value, type_pva_value_pv_request } from "../../common/Epics";
import type { ChannelAgentsManager, ChannelListener } from "./ChannelAgentsManager";
import { ANSWER_TIMEOUT, type EpicsConnection } from "./EpicsConnection";
import { EpicsMonitor } from "./EpicsMonitor";

/** The part of a sample with this path, undefined if the sample does not have it. All samples start at the PV. */
const findField = (sample: unknown, path: string): unknown =>
    path === "" ? sample : path.split(".").reduce((value: any, field) => value?.[field], sample);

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

    /** Path of the field with the value. A script does not tell this field. */
    private getValuePath(valueField?: type_pva_value_pv_request, type: PvaFieldType | undefined = this.connection.getPvaType()) {
        return [this.pvRequest, valueField ?? pvaValueRequest(pvaFieldType(type, this.pvRequest))].filter(Boolean).join(".");
    }

    getWrittenWords = (valueField?: type_pva_value_pv_request) => this.connection.getWrittenWords(this.getValuePath(valueField));

    /** What was just written, as long as the PV has not answered, else its present value. Undefined if this is not known. */
    getNewestValue = (valueField?: type_pva_value_pv_request) => {
        const path = this.getValuePath(valueField);
        return this.connection.findWrittenWords(path)?.get() ?? findField(this.getPresentSample(), path);
    };

    isConnected = () => this.connection.isConnected();

    /** The names of the states, undefined if they are not known at the moment. */
    getStateNames = (valueField?: type_pva_value_pv_request): string[] | undefined => {
        const present = this.getPresentSample();
        // an enum has the fields index and choices
        const choices = findField(present, this.getValuePath(valueField).replace(/index$/, "choices"));
        return present === undefined ? undefined : Array.isArray(choices) ? choices : [];
    };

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
        const { unpreparedWrites } = this.connection;
        const earlierWrites = [...unpreparedWrites];
        const { promise: prepared, resolve } = Promise.withResolvers<void>();
        unpreparedWrites.add(prepared);
        const channel = await this.connection.connect(this, timeout);
        // Script clients may issue a PUT without first requesting metadata.
        // epics-tca caches the full introspection type on the connection.
        const type = await channel?.fetchPvaType("", remainingTime());
        // Without the type each write asks for it. A later one may know it first, or find the PV connected before those that
        // wait for it are told, but the PV would then keep an older value.
        // Any other wait would let a write to another PV, which was requested after this one, go first.
        for (const write of earlierWrites) {
            if (unpreparedWrites.has(write)) await write;
        }
        unpreparedWrites.delete(prepared);
        resolve();
        if (!channel) return false;
        const request = this.getValuePath(valueField, type);
        const target = pvaFieldType(type, request);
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
        return pvaFieldType(overrunType, this.getValuePath(undefined, monitor.getPvaType())) !== undefined;
    }

    /** An update without the value, for example with a new alarm, is no answer to a write. */
    private handleNewValue(monitor: ChannelMonitor, data: unknown) {
        const path = this.getValuePath(undefined, monitor.getPvaType());
        const value = findField(data, path);
        if (value !== undefined) this.connection.findWrittenWords(path)?.handleNewValue(value);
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
                this.handleNewValue(monitor, data);
                // After the first update the server sends only the changed fields.
                const present = mergePvaData(monitor.getPvaType(), this.monitor.getPresentSample(), data);
                this.monitor.publish(data, present as type_pva_value, this.hasLostValues(monitor));
            }, onCreated),
        );
    }
}
