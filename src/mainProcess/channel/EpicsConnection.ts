import { Channel_ACCESS_RIGHTS, Channel_STATES, type Channel } from "epics-tca";
import { Log } from "../../common/Log";
import { WrittenWords } from "../../common/WrittenWords";
import type { ChannelAgentsManager, ChannelListener } from "./ChannelAgentsManager";
import type { CaChannelAgent } from "./CaChannelAgent";
import type { PvaChannelAgent } from "./PvaChannelAgent";

type NetworkAgent = CaChannelAgent | PvaChannelAgent;

/** Seconds that a server has for its answer to a read without a time limit. The windows ask again after that. */
export const ANSWER_TIMEOUT = 30;

interface ConnectionRequest {
    agent: NetworkAgent;
    /** The window or script that waits. */
    listener?: ChannelListener;
    /** The PV must also be readable. */
    toRead: boolean;
    hasTimeLimit: boolean;
    finish: (channel?: Channel) => void;
}

/**
 * A network PV, which may have several independent PVA field subscriptions.
 *
 * There is one search per PV. It goes on as long as an agent needs the PV, while each request has its own time limit.
 */
export class EpicsConnection {
    private readonly agents = new Set<NetworkAgent>();
    private readonly requests = new Set<ConnectionRequest>();
    /**
     * What all windows and scripts have written, by the path of the PVA field, or "" for a CA PV. The agents of PV and
     * PV/value write the same field.
     */
    private readonly writtenWords = new Map<string, WrittenWords>();
    /**
     * The writes to a PVA PV that still wait for the PV or its type, for all agents of the PV. Each one is done when the type
     * is known, or could not be read.
     */
    readonly unpreparedWrites = new Set<Promise<void>>();
    private isConnecting = false;
    private channel?: Channel;
    /** goes up each time the PV is lost */
    private losses = 0;

    constructor(
        private readonly manager: ChannelAgentsManager,
        readonly protocol: "ca" | "pva",
        readonly name: string,
    ) {}

    /** Undefined if nobody has written this field, most PVs are only read. */
    findWrittenWords = (path = "") => this.writtenWords.get(path);

    getWrittenWords(path = "") {
        const writtenWords = this.findWrittenWords(path) ?? new WrittenWords();
        this.writtenWords.set(path, writtenWords);
        return writtenWords;
    }

    retain(agent: NetworkAgent) {
        this.agents.add(agent);
    }

    release(agent: NetworkAgent) {
        if (!this.agents.delete(agent)) return;
        for (const request of this.requests) {
            if (request.agent === agent) request.finish();
        }
        if (this.agents.size > 0) return;
        this.manager.removeConnection(this);
        // Also cancel a pending search when the last agent goes away.
        const channel = this.channel ?? this.manager.getContext()?.getChannel(this.name, this.protocol);
        this.channel = undefined;
        if (channel) void channel.destroyHard().catch(error => Log.error(error));
    }

    /**
     * Wait until the PV is connected. It may have been connected before and be away at the moment.
     *
     * @param timeout in second, 0 means no limit
     * @param toRead also wait for the permission to read the PV
     * @param listener who waits. A request that may take long needs it, see cancelRequests().
     * @returns undefined if this takes too long or the agent does not need the PV any more
     */
    async connect(agent: NetworkAgent, timeout: number, toRead = false, listener?: ChannelListener): Promise<Channel | undefined> {
        if (!this.agents.has(agent)) return undefined;
        if (this.isReady(toRead)) return this.channel;
        const { promise, resolve } = Promise.withResolvers<Channel | undefined>();
        const request: ConnectionRequest = {
            agent,
            listener,
            toRead,
            hasTimeLimit: timeout > 0,
            finish: channel => {
                clearTimeout(timer);
                this.requests.delete(request);
                resolve(channel);
            },
        };
        const timer = timeout ? setTimeout(() => request.finish(), timeout * 1000) : undefined;
        this.requests.add(request);
        void this.search();
        return promise;
    }

    /**
     * This window or script does not need the PV any more, but others do. Without this, a PV that is never found would
     * keep all closed windows and connections that have used it.
     */
    cancelRequests(listener: ChannelListener) {
        for (const request of this.requests) {
            if (request.listener === listener) request.finish();
        }
    }

    /**
     * This window asks for its PVs again, its earlier requests would wait as long as the PV is not found. The others end
     * by themselves. Those of the scripts are still waited for: a script has its own connection.
     */
    cancelUnlimitedRequests(listener: ChannelListener) {
        for (const request of this.requests) {
            if (request.listener === listener && !request.hasTimeLimit) request.finish();
        }
    }

    /** Undefined if the type is not known */
    getPvaType = () => this.channel?.getPvaType();

    getDbrType = () => this.channel?.getDbrType();

    isConnected = () => this.isReady(false);

    private isReady(toRead: boolean) {
        return this.channel?.getState() === Channel_STATES.CREATED
            && (!toRead || (this.channel.getAccessRight() & Channel_ACCESS_RIGHTS.READ_ONLY) !== 0);
    }

    /** If the library already searches for the PV after its IOC went away, this waits for the end of that search. */
    private async search() {
        if (this.isConnecting || this.isReady(false)) return;
        this.isConnecting = true;
        try {
            const channel = await this.manager.getContext()?.createChannel(this.name, this.protocol);
            if (channel && this.agents.size) this.useChannel(channel);
        } catch (error) {
            Log.error("Cannot connect", this.name, error);
        }
        this.isConnecting = false;
        if (this.isReady(false)) {
            this.answerRequests();
        } else {
            for (const request of this.requests) request.finish();
        }
    }

    private useChannel(channel: Channel) {
        this.channel = channel;
        channel.destroySoftCallback = () => {
            this.notifyDisconnected();
            // these wait for the permission to read
            if (this.requests.size) void this.search();
        };
        channel.accessRightCallback = () => {
            for (const agent of this.agents) {
                // PV Access does not tell the client what it may do
                if ("accessRightChanged" in agent) agent.accessRightChanged(channel.getAccessRight());
            }
            this.answerRequests();
        };
        // The library only does this when it ends as a whole.
        channel.destroyHardCallback = () => {
            if (this.channel !== channel) return;
            this.channel = undefined;
            this.notifyDisconnected();
        };
    }

    /**
     * Read something from the connected PV.
     *
     * @param request sends the request and waits for its answer
     * @returns undefined also when the PV is lost right after the answer. The windows know this already, and the answer
     * would make the PV look connected again.
     */
    async read<T>(request: () => Promise<T | undefined>): Promise<T | undefined> {
        const { losses } = this;
        const answer = await request();
        return losses === this.losses ? answer : undefined;
    }

    private notifyDisconnected() {
        this.losses++;
        // the PV can come back with any value
        this.writtenWords.clear();
        for (const agent of this.agents) agent.disconnected();
    }

    private answerRequests() {
        for (const request of this.requests) {
            if (this.isReady(request.toRead)) request.finish(this.channel);
        }
    }

    getProperties(channel: Channel) {
        const transport = channel.getTcpTransport();
        return {
            serverAddr: transport ? `${transport.getServerAddress()}:${transport.getServerPort()}` : "",
            accessRight: channel.getAccessRight(),
        };
    }
}
