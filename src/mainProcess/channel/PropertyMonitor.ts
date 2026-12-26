import { type Channel, Channel_DBR_TYPES, type ChannelMonitor, ChannelMonitor_MASKS, type TCPTransport, TCPTransport_STATES } from "../epics-tca";
import type { type_dbrData } from "../../common/Epics";
import type { PropertyMonitorQueue } from "./PropertyMonitorQueue";

/** ms from the first value of a PV to this subscription. When a display is opened, the values of all PVs come first. */
const START_DELAY = 1000;
/** Seconds to wait for the answer of the server. It also counts when it comes later. */
const ANSWER_TIMEOUT = 10;

interface Subscription {
    channel: Channel;
    timer: ReturnType<typeof setTimeout>;
    /** The connection on which it was requested, undefined before */
    connection?: TCPTransport;
    isAnswered: boolean;
    monitor?: ChannelMonitor;
}

/**
 * Tells when the unit, the limits, the precision or the state names of a CA PV are changed in the IOC. The samples of its
 * value do not have them.
 *
 * It ends when the PV is disconnected.
 */
export class PropertyMonitor {
    private subscription?: Subscription;

    /** @param onProperties gets all properties after each change, and once at the beginning */
    constructor(
        private readonly queue: PropertyMonitorQueue,
        private readonly onProperties: (channel: Channel, data: type_dbrData) => void,
    ) {}

    /** The PV is connected and has a value. */
    request(channel: Channel) {
        // a text has no properties
        if (this.subscription || channel.getDbrType() === Channel_DBR_TYPES.DBR_STRING) return;
        const timer = setTimeout(() => this.queue.add(this), START_DELAY);
        this.subscription = { channel, timer, isAnswered: false };
    }

    /** Called by the queue. */
    async start() {
        const { subscription } = this;
        const connection = subscription?.channel.getTcpTransport();
        if (!subscription || !connection || !this.queue.beginRequest(connection)) return;
        subscription.connection = connection;
        const { channel } = subscription;
        // The value is not used, so one element of an array is enough.
        const monitor = await channel.createMonitor(ANSWER_TIMEOUT, source => {
            if (this.subscription === subscription) this.onProperties(channel, source.getChannel().getDbrData());
        }, channel.getDbrType_CTRL(), 1, ChannelMonitor_MASKS.DBE_PROPERTY);
        if (this.subscription !== subscription) {
            monitor?.destroyHard();
            return;
        }
        // It may also be refused or not answered yet. The PV works without this subscription.
        subscription.isAnswered = true;
        subscription.monitor = monitor;
        this.queue.endRequest(connection);
    }

    disconnected() {
        // The connection stays when a gateway loses only this PV, or when the PV must not be read any more.
        const connection = this.subscription?.connection;
        if (connection?.getState() === TCPTransport_STATES.DESTROYED) this.queue.connectionLost(connection);
        this.stop();
    }

    stop() {
        const { subscription } = this;
        if (!subscription) return;
        this.subscription = undefined;
        clearTimeout(subscription.timer);
        this.queue.remove(this);
        subscription.monitor?.destroyHard();
        if (subscription.connection && !subscription.isAnswered) this.queue.endRequest(subscription.connection);
    }
}
