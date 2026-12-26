import { Channel_ACCESS_RIGHTS, type Channel } from "../epics-tca";
import type { type_dbrData } from "../../common/Epics";
import type { ChannelAgentsManager, ChannelListener } from "./ChannelAgentsManager";
import type { EpicsConnection } from "./EpicsConnection";
import { EpicsMonitor } from "./EpicsMonitor";

/** Channel Access uses CTRL for metadata and TIME for monitor samples. */
export class CaChannelAgent {
    private readonly windows = new Set<ChannelListener>();
    private readonly connection: EpicsConnection;
    private readonly monitor = new EpicsMonitor();

    constructor(private readonly manager: ChannelAgentsManager, private readonly name: string) {
        this.connection = manager.getConnection("ca", name.slice("ca://".length));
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

    accessRightChanged(accessRight: Channel_ACCESS_RIGHTS) {
        for (const listener of this.windows) listener.onAccessRight(accessRight);
    }

    getPresentSample = () => this.monitor.getPresentSample();

    private requestedCount(channel: Channel) {
        // CA 4.13+ accepts zero to request the current element count (NORD).
        // A request for the native capacity (NELM) pads short waveforms.
        const capacity = channel.getValueCount();
        return capacity > 1 && channel.getServerCaMinorVersion() >= 13 ? 0 : capacity;
    }

    private sample(channel: Channel, data: type_dbrData): type_dbrData {
        // epics-tca decodes a one-element response as a scalar.
        if (channel.getValueCount() > 1 && !Array.isArray(data.value)) {
            return { ...data, value: [data.value] as number[] | string[] };
        }
        return data;
    }

    /**
     * A PV that must not be read is like a PV that is not found: the request waits until the permission is given.
     *
     * @param listener the request ends when this listener is detached
     */
    async getMeta(timeout: number, listener: ChannelListener) {
        const channel = await this.connection.connect(this, timeout, true, listener);
        if (!channel) return undefined;
        const data = await channel.get(timeout || undefined, channel.getDbrType_CTRL(), this.requestedCount(channel));
        if (!data) return undefined;
        return {
            ...this.connection.getProperties(channel),
            dataType: channel.getDbrType(),
            dataCount: channel.getValueCount(),
            newDbrGrData: this.sample(channel, data),
        };
    }

    /** @param listener the request ends when this listener is detached */
    async get(timeout: number, listener: ChannelListener) {
        const channel = await this.connection.connect(this, timeout, false, listener);
        return channel && this.readSnapshot(channel, timeout);
    }

    /** @returns whether the write was sent */
    async put(data: type_dbrData, timeout: number) {
        const channel = await this.connection.connect(this, timeout);
        // The IOC does not answer a plain write, also when it refuses it.
        if (!channel || (channel.getAccessRight() & Channel_ACCESS_RIGHTS.WRITE_ONLY) === 0) return false;
        // An acknowledged write would wait until the record has finished, and the IOC would not even read a later
        // request of any window, such as a STOP, before a second write to the same busy record can start.
        return await channel.put(data.value) !== undefined;
    }

    private async readSnapshot(channel: Channel, timeout = 1) {
        // One-shot reads also serve .SEVR, which needs the alarm fields.
        const data = await channel.get(timeout || undefined, channel.getDbrType_TIME(), this.requestedCount(channel));
        return data && this.sample(channel, data);
    }

    async createMonitor(listener: ChannelListener) {
        const channel = await this.connection.connect(this, 0, false, listener);
        if (!channel || !this.windows.has(listener)) return false;
        return this.monitor.subscribe(
            listener,
            () => channel.createMonitor(undefined, monitor => {
                this.monitor.publish(this.sample(channel, monitor.getChannel().getDbrData()));
            }, channel.getDbrType_TIME(), this.requestedCount(channel)),
            () => this.readSnapshot(channel),
        );
    }
}
