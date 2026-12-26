import type { TCPTransport } from "../epics-tca";
import { Log } from "../../common/Log";
import type { PropertyMonitor } from "./PropertyMonitor";

/** How many subscriptions are sent at a time, and ms until the next ones */
const GROUP_SIZE = 50;
const GROUP_PERIOD = 20;

/** How many connections in a row may end before the server has answered these subscriptions */
const MAX_FAILURES = 2;

/** Starts the property monitors of all CA PVs in small groups, so that a large display does not wait for them. */
export class PropertyMonitorQueue {
    private readonly waiting = new Set<PropertyMonitor>();
    private timer?: ReturnType<typeof setTimeout>;

    /** The number of subscriptions that each connection to a server has not answered yet */
    private readonly unanswered = new WeakMap<TCPTransport, number>();
    /** The number of failed connections for each server address, only of servers whose last connection has failed */
    private readonly failures = new Map<string, number>();

    add(monitor: PropertyMonitor) {
        this.waiting.add(monitor);
        this.timer ??= setTimeout(this.startGroup, 0);
    }

    remove(monitor: PropertyMonitor) {
        this.waiting.delete(monitor);
    }

    private startGroup = () => {
        this.timer = undefined;
        let count = 0;
        for (const monitor of this.waiting) {
            if (count++ === GROUP_SIZE) break;
            this.waiting.delete(monitor);
            monitor.start().catch(error => Log.error("Cannot subscribe to the properties of a channel", error));
        }
        if (this.waiting.size) this.timer = setTimeout(this.startGroup, GROUP_PERIOD);
    };

    // A server that does not know these subscriptions answers with an error, which does no harm. But if it closes the
    // connection instead, all its PVs would come and go for ever.

    /** @returns false if this server must not be asked */
    beginRequest(connection: TCPTransport) {
        if ((this.failures.get(this.addressOf(connection)) ?? 0) >= MAX_FAILURES) return false;
        this.unanswered.set(connection, (this.unanswered.get(connection) ?? 0) + 1);
        return true;
    }

    /** The server has answered, or nobody waits for its answer any more. */
    endRequest(connection: TCPTransport) {
        const count = this.unanswered.get(connection);
        if (count !== undefined) this.unanswered.set(connection, count - 1);
    }

    /** A connection is lost. Each of its PVs reports this, only the first one counts. */
    connectionLost(connection: TCPTransport) {
        const count = this.unanswered.get(connection);
        if (count === undefined) return;
        this.unanswered.delete(connection);
        const address = this.addressOf(connection);
        if (count === 0) {
            this.failures.delete(address);
            return;
        }
        const failures = (this.failures.get(address) ?? 0) + 1;
        this.failures.set(address, failures);
        if (failures === MAX_FAILURES) Log.warn("CA server", address, "is not asked for changed units, limits and state names any more");
    }

    private addressOf(connection: TCPTransport) {
        return `${connection.getServerAddress()}:${connection.getServerPort()}`;
    }
}
