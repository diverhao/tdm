import * as os from "os";
import { setBit, type type_bitChange } from "../../../common/bits";
import { CA_STRING_BYTES, ChannelSample, isIaValue, type_IaValue, type_pva_value, type_pva_value_pv_request } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import type { ChannelListener, DisplayChannelAgent } from "../../channel/ChannelAgentsManager";
import { CaChannelAgent, type CaMetadata } from "../../channel/CaChannelAgent";
import { PvaChannelAgent } from "../../channel/PvaChannelAgent";
import type { DisplayWindowAgent } from "./DisplayWindowAgent";
import { HeldPushButtons } from "./HeldPushButtons";
import { SampleQueue, splitBySize } from "./SampleQueue";
import { ScriptMonitors } from "./ScriptMonitors";

interface Binding {
    agent: DisplayChannelAgent;
    listener: ChannelListener;
    /** The widgets have the metadata or a monitor of this PV, and keep it until they release it. */
    isKept: boolean;
    /** Requests in progress. */
    pending: number;
    /** Writes in progress. */
    writes: Set<Promise<unknown>>;
    /** The window has lost its connection since its last request for the metadata, so nobody gets the answer to that one. */
    hasLostRequests: boolean;
}

/** Writes the lines about a write to a PV. */
type WriteLog = Pick<typeof Log, "info" | "warn">;

/** The time stamp of a CA or PVA sample in seconds, NaN if it has none. Only for samples of the same PV. */
const calcTime = (sample: unknown): number => {
    const { secondsSinceEpoch, nanoSeconds, timeStamp } = Object(sample);
    return Number(timeStamp?.secondsPastEpoch ?? secondsSinceEpoch) + Number(timeStamp?.nanoseconds ?? nanoSeconds) * 1e-9;
};

/** The PVs of the widgets in one window, and the requests of its attached scripts. */
export class DisplayWindowChannelsManager {
    private readonly bindings = new Map<string, Binding>();
    private readonly queue: SampleQueue;
    /** The last changed metadata of the CA PVs, while the window is not ready for it. It goes with the next samples. */
    private readonly unsentMetadata = new Map<string, CaMetadata>();
    private readonly scriptMonitors: ScriptMonitors;
    private readonly heldPushButtons: HeldPushButtons;
    /** The string PVs with a warning in the log, one is enough for a script that writes all the time. */
    private readonly pvsWithCutText = new Set<string>();
    private closed = false;

    constructor(private readonly window: DisplayWindowAgent) {
        this.queue = new SampleQueue({
            isReady: () => window.getDisplayWindowIpc().isReadyForSamples(),
            isAway: () => window.getDisplayWindowIpc().getClient() === undefined,
            send: (newDbrData, incomplete) => {
                for (const [channelName, metadata] of this.unsentMetadata) {
                    window.sendFromMainProcess("ca-get-meta-result", { channelName, ...metadata });
                }
                this.unsentMetadata.clear();
                const gaps = Object.keys(incomplete).length === 0 ? {} : { incomplete };
                // On a slow line to a browser the numbers must not wait for the images of the same moment.
                const batches = window.getDisplayWindowIpc().isInBrowser() ? splitBySize(newDbrData) : [newDbrData];
                for (const batch of batches) {
                    window.sendFromMainProcess("new-channel-data", { newDbrData: batch, ...gaps });
                }
            },
            getPresentSample: key => this.bindings.get(key)?.agent.getPresentSample(),
        });
        this.scriptMonitors = new ScriptMonitors(window);
        this.heldPushButtons = new HeldPushButtons(window);
    }

    private get agents() {
        return this.window.getWindowAgentsManager().getMainProcess().getChannelAgentsManager();
    }

    flushNewChannelData = () => this.queue.flush();

    /** Nothing that was sent while the window had no connection has arrived, so tell it the present state of its PVs. */
    resendAfterReconnect() {
        for (const [key, binding] of this.bindings) {
            binding.hasLostRequests = true;
            if (binding.agent.getPresentSample() === undefined) {
                this.window.sendFromMainProcess("channel-disconnected", { channelName: key });
            } else {
                this.queue.repeat(key);
            }
        }
        this.queue.flush();
    }

    private bind(key: string): Binding | undefined {
        if (this.closed) return undefined;
        const existing = this.bindings.get(key);
        if (existing) return existing;
        const agent = this.agents.createChannelAgent(key, this.window.getId());
        if (!agent) return undefined;
        // A PVA widget has nothing to show before its first sample, a CA widget has the value of the metadata reply.
        let isFirstValueAwaited = agent instanceof PvaChannelAgent;
        const listener: ChannelListener = {
            onData: (sample, isAfterGap) => {
                if (this.bindings.get(key) !== binding) return;
                this.queue.add(key, sample, isAfterGap);
                if (isFirstValueAwaited) this.queue.flushSoon();
                isFirstValueAwaited = false;
            },
            onDisconnect: () => {
                if (this.bindings.get(key) !== binding) return;
                this.unsentMetadata.delete(key);
                this.queue.finish(key);
                this.window.sendFromMainProcess("channel-disconnected", { channelName: key });
            },
            onAccessRight: accessRight => {
                if (this.bindings.get(key) !== binding) return;
                this.window.sendFromMainProcess("channel-access-right", { channelName: key, accessRight });
            },
            onMetadata: metadata => {
                if (this.bindings.get(key) !== binding) return;
                if (this.window.getDisplayWindowIpc().isReadyForChannelData()) {
                    // the older samples have the state names and units of before
                    this.queue.flushBefore(key);
                    this.unsentMetadata.delete(key);
                    this.window.sendFromMainProcess("ca-get-meta-result", { channelName: key, ...metadata });
                } else {
                    this.unsentMetadata.set(key, metadata);
                    this.queue.repeat(key);
                }
            },
        };
        const binding: Binding = { agent, listener, isKept: false, pending: 0, writes: new Set(), hasLostRequests: false };
        this.bindings.set(key, binding);
        agent.attach(listener);
        return binding;
    }

    /**
     * Keep the binding until its last request settles.
     *
     * @param keep the widgets need the binding after this request has succeeded, until they release it
     */
    private async use<T>(key: string, operation: (binding: Binding) => Promise<T | undefined>, keep = false) {
        const binding = this.bind(key);
        if (!binding) return undefined;
        binding.pending++;
        try {
            const result = await operation(binding);
            if (this.bindings.get(key) !== binding) return undefined;
            if (keep && result !== undefined) binding.isKept = true;
            return result;
        } catch (error) {
            Log.error("Channel operation failed", key, error);
            return undefined;
        } finally {
            binding.pending--;
            if (!binding.pending && !binding.isKept && this.bindings.get(key) === binding) {
                this.release(key, binding);
            }
        }
    }

    getMeta(key: string, timeout: number, value?: type_IaValue, choices?: string[]) {
        return this.use(key, async binding => {
            const { agent, listener } = binding;
            if (!(agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent)) return agent.get(value, choices);
            // The window asks for everything again. Its earlier requests would wait as long as the PV is not found.
            if (binding.hasLostRequests) agent.cancelUnlimitedRequests(listener);
            binding.hasLostRequests = false;
            return agent.getMeta(timeout, listener);
        }, true);
    }

    get(key: string, timeout: number): Promise<ChannelSample | undefined> {
        return this.use<ChannelSample>(key, async ({ agent, listener }) => {
            if (!(agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent)) return agent.get();
            const before = agent.getPresentSample();
            const sample = await agent.get(timeout, listener);
            const present = agent.getPresentSample();
            const [presentTime, time] = [calcTime(present), calcTime(sample)];
            // A sample that came meanwhile, for example in the same packet right after the answer, may have the same time stamp or none.
            const isNewest = present === before ? !(presentTime > time) : time > presentTime;
            // The older samples that still wait go first. After this one they would replace it in the window.
            if (isNewest) this.queue.flushBefore(key);
            return sample;
        });
    }

    /**
     * The server of the PV is away, or was away after the page has read this state name. It can come back with another record.
     */
    isLost(key: string, stateName?: string) {
        const agent = this.getChannelAgent(key);
        if (!(agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent)) return false;
        // a CA agent forgets the names when the PV is lost, and gets them again together with the page
        const hasForgottenNames = agent instanceof CaChannelAgent && stateName !== undefined && agent.getStateNames() === undefined;
        return hasForgottenNames || !agent.isConnected();
    }

    /** The states of the PV are not the ones any more from which the page has chosen this value. */
    isOutdated(key: string, value: type_pva_value, valueField?: type_pva_value_pv_request, stateName?: string) {
        const agent = this.getChannelAgent(key);
        if (!(agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent)) return false;
        const names = agent.getStateNames(valueField);
        return stateName !== undefined && names !== undefined && names[value as number] !== stateName;
    }

    /** A script may write many times per second for weeks, a line for each write would fill the disk with the log file. */
    putFromScript(key: string, value: type_pva_value) {
        return this.put(key, value, undefined, false, { info: Log.debug, warn: Log.debug });
    }

    async put(key: string, value: type_pva_value, valueField?: type_pva_value_pv_request, process = false, log: WriteLog = Log) {
        const profile = this.window.getWindowAgentsManager().getMainProcess().getProfiles().getSelectedProfile();
        if (!profile || String(profile.getDisablePut()).toLowerCase() === "yes") {
            log.warn("PUT disabled by profile for", key);
            return false;
        }
        return await this.use(key, async ({ agent, writes }) => {
            const write = this.write(key, agent, value, valueField, process, log);
            writes.add(write);
            try {
                const isWritten = await write;
                // a script gets no answer, and most widgets do not show it
                if (!isWritten) log.warn("Nothing was written to", key, "It is away, read-only or does not take this value.");
                return isWritten;
            } finally {
                writes.delete(write);
            }
        }) ?? false;
    }

    private async write(key: string, agent: DisplayChannelAgent, value: type_pva_value, valueField: type_pva_value_pv_request | undefined, process: boolean, log: WriteLog) {
        const writtenWords = agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent ? agent.getWrittenWords(valueField) : undefined;
        const word = writtenWords?.add(typeof value === "number" ? value : undefined);
        const isWritten = await this.send(key, agent, value, valueField, process, log);
        if (!isWritten) writtenWords?.removeWord(word);
        return isWritten;
    }

    private async send(key: string, agent: DisplayChannelAgent, value: type_pva_value, valueField: type_pva_value_pv_request | undefined, process: boolean, log: WriteLog) {
        if (agent instanceof PvaChannelAgent) {
            return agent.put(value, 1, valueField, log);
        }
        if (!isIaValue(value)) return false;
        if (agent instanceof CaChannelAgent) {
            log.info("CA PUT", key, os.hostname());
            const isWritten = await agent.put({ value }, 1);
            // only a script can write such a text, the widgets do not send it
            if (isWritten && !this.pvsWithCutText.has(key) && agent.cutsText(value)) {
                this.pvsWithCutText.add(key);
                Log.warn("A script has written a text to", key, `that is too long. Only its first ${CA_STRING_BYTES} bytes were written.`);
            }
            return isWritten;
        }
        return agent.put(value, process);
    }

    /**
     * The number of a PV with one bit changed. A page can only calculate it from its last sample and its own writes. Here
     * the writes of all windows and scripts are known, also those that the PV has not answered.
     *
     * @returns undefined if there is nothing correct to write: the number is not known, or other bits would be lost
     */
    calcWord(key: string, valueField: type_pva_value_pv_request | undefined, bitValue: number, { bit, signedSize }: type_bitChange): number | undefined {
        const agent = this.getChannelAgent(key);
        const value = agent instanceof CaChannelAgent || agent instanceof PvaChannelAgent ? agent.getNewestValue(valueField) : agent?.getPresentSample()?.value;
        if (typeof value !== "number" && typeof value !== "bigint") return undefined;
        const number = Math.trunc(Number(value));
        // NaN and Infinity have no other bits to keep
        const word = Number.isFinite(number) ? number : 0;
        const result = setBit(word, bit, bitValue, signedSize);
        return Number.isSafeInteger(word) && Number.isSafeInteger(result) ? result : undefined;
    }

    monitor(key: string) {
        return this.use(key, async ({ agent, listener }) => {
            return await agent.createMonitor(listener) || undefined;
        }, true);
    }

    /** The widgets do not use this PV any more, not even the reply to a pending request. */
    removeChannel(key: string) {
        const binding = this.bindings.get(key);
        if (binding) this.release(key, binding);
    }

    private release(key: string, binding: Binding) {
        this.bindings.delete(key);
        this.unsentMetadata.delete(key);
        this.queue.remove(key);
        const detach = () => binding.agent.detach(binding.listener);
        if (binding.writes.size) {
            // A write that was requested just before the release must still reach the PV.
            this.agents.addLastWrites(Promise.allSettled(binding.writes).then(detach));
        } else {
            detach();
        }
    }

    handleWindowClosed() {
        this.heldPushButtons.releaseAll();
        this.closed = true;
        this.queue.stop();
        for (const [key, binding] of this.bindings) this.release(key, binding);
        this.scriptMonitors.removeAll();
    }

    getChannelAgent = (key: string) => this.bindings.get(key)?.agent;
    getScriptMonitors = () => this.scriptMonitors;
    getHeldPushButtons = () => this.heldPushButtons;
}
