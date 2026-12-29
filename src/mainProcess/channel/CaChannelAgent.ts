import { isDeepStrictEqual } from "util";
import { Channel_ACCESS_RIGHTS, Channel_DBR_TYPES, type Channel } from "epics-tca";
import { CA_STRING_BYTES, type type_dbrData, verifyDbrData } from "../../common/Epics";
import type { ChannelAgentsManager, ChannelListener } from "./ChannelAgentsManager";
import { ANSWER_TIMEOUT, type EpicsConnection } from "./EpicsConnection";
import { EpicsMonitor } from "./EpicsMonitor";
import { PropertyMonitor } from "./PropertyMonitor";

/** What a window must know about a CA channel besides its samples */
export interface CaMetadata {
    serverAddr: string;
    accessRight: Channel_ACCESS_RIGHTS;
    dataType: number;
    dataCount: number;
    newDbrGrData: type_dbrData;
}

/** Unit, precision, limits and state names, as far as the type of the PV has them */
const propertiesOf = ({ value, status, severity, padding, ...properties }: type_dbrData) => properties;

/** Channel Access uses CTRL for metadata and TIME for monitor samples. */
export class CaChannelAgent {
    private readonly windows = new Set<ChannelListener>();
    /** The monitoring listeners that want to know about changed properties, scripts do not */
    private readonly viewers = new Set<ChannelListener>();
    private readonly connection: EpicsConnection;
    private readonly monitor = new EpicsMonitor();
    private readonly propertyMonitor: PropertyMonitor;
    /** What the windows know, undefined while the PV is disconnected */
    private properties?: ReturnType<typeof propertiesOf>;
    /** goes up with each property event */
    private propertyEvents = 0;

    constructor(private readonly manager: ChannelAgentsManager, private readonly name: string) {
        this.connection = manager.getConnection("ca", name.slice("ca://".length));
        this.connection.retain(this);
        this.propertyMonitor = new PropertyMonitor(manager.getPropertyMonitorQueue(), (channel, data) => {
            this.propertyEvents++;
            this.updateProperties(channel, data);
        });
    }

    getChannelName = () => this.name;

    attach(listener: ChannelListener) {
        this.windows.add(listener);
    }

    detach(listener: ChannelListener) {
        this.monitor.unsubscribe(listener);
        this.viewers.delete(listener);
        if (!this.viewers.size) this.propertyMonitor.stop();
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
        this.propertyMonitor.disconnected();
        this.properties = undefined;
        for (const listener of this.windows) listener.onDisconnect();
    }

    accessRightChanged(accessRight: Channel_ACCESS_RIGHTS) {
        for (const listener of this.windows) listener.onAccessRight(accessRight);
    }

    getPresentSample = () => this.monitor.getPresentSample();

    isConnected = () => this.connection.isConnected();

    /** The names of the states, undefined if they are not known at the moment. */
    getStateNames = (): string[] | undefined => this.properties && (this.properties.strings ?? []);

    getWrittenWords = () => this.connection.getWrittenWords();

    /** What was just written, as long as the PV has not answered, else its present value. Undefined if this is not known. */
    getNewestValue = () => {
        const present = this.getPresentSample();
        return this.connection.findWrittenWords()?.get() ?? (verifyDbrData(present) ? present.value : undefined);
    };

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
    async getMeta(timeout: number, listener: ChannelListener): Promise<CaMetadata | undefined> {
        const channel = await this.connection.connect(this, timeout, true, listener);
        if (!channel) return undefined;
        const { propertyEvents } = this;
        const data = await this.connection.read(
            () => channel.get(timeout || ANSWER_TIMEOUT, channel.getDbrType_CTRL(), this.requestedCount(channel)));
        if (!data) return undefined;
        // An event that came after the request is newer than the reply, or another one follows.
        if (propertyEvents === this.propertyEvents) this.updateProperties(channel, data);
        return this.metadata(channel, { ...this.sample(channel, data), ...this.properties });
    }

    private metadata(channel: Channel, newDbrGrData: type_dbrData): CaMetadata {
        return {
            ...this.connection.getProperties(channel),
            dataType: channel.getDbrType(),
            dataCount: channel.getValueCount(),
            newDbrGrData,
        };
    }

    /** Tell the windows about changed properties. After a new connection each window reads them by itself. */
    private updateProperties(channel: Channel, data: type_dbrData) {
        const previous = this.properties;
        this.properties = propertiesOf(data);
        if (previous === undefined || isDeepStrictEqual(previous, this.properties)) return;
        const present = this.monitor.getPresentSample();
        const metadata = this.metadata(channel, { ...(verifyDbrData(present) ? present : this.sample(channel, data)), ...this.properties });
        for (const listener of this.windows) listener.onMetadata?.(metadata);
    }

    private followProperties(channel: Channel) {
        if (this.viewers.size && this.monitor.getPresentSample() !== undefined) this.propertyMonitor.request(channel);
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

    /** Whether the end of this text is not written. */
    cutsText = (value: type_dbrData["value"]): boolean =>
        this.connection.getDbrType() === Channel_DBR_TYPES.DBR_STRING && [value].flat().some(text => Buffer.byteLength(`${text}`) > CA_STRING_BYTES);

    private async readSnapshot(channel: Channel, timeout = 1) {
        // One-shot reads also serve .SEVR, which needs the alarm fields.
        const data = await this.connection.read(
            () => channel.get(timeout || ANSWER_TIMEOUT, channel.getDbrType_TIME(), this.requestedCount(channel)));
        return data && this.sample(channel, data);
    }

    async createMonitor(listener: ChannelListener) {
        const channel = await this.connection.connect(this, 0, false, listener);
        if (!channel || !this.windows.has(listener)) return false;
        if (listener.onMetadata) this.viewers.add(listener);
        // the PV may have been monitored for a script only
        this.followProperties(channel);
        return this.monitor.subscribe(
            listener,
            async () => (await this.connection.connect(this, 0))?.createMonitor(undefined, monitor => {
                const sample = this.sample(channel, monitor.getChannel().getDbrData());
                this.connection.findWrittenWords()?.handleNewValue(sample.value);
                this.monitor.publish(sample);
                this.followProperties(channel);
            }, channel.getDbrType_TIME(), this.requestedCount(channel)),
            () => this.readSnapshot(channel),
        );
    }
}
