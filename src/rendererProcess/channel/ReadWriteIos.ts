import type { RendererChannel } from "./ChannelsManager";
import { Promises } from "./Promises";

/**
 * Seconds to wait for the answer to a write to an IOC. The main process gives up after 2 s and always answers. If the
 * page gave up first, the value could still be written after the operator was told that it is not.
 */
export const WRITE_ANSWER_TIMEOUT = 3;

type ChannelRequest = { channel: RendererChannel };

/** Keep request IDs unique across channel replacement and TDL reloads. */
export class ReadWriteIos {
    private static readonly instance = new ReadWriteIos();
    private readonly pending = new Promises<ChannelRequest>((id, { channel }) => this.forget(id, channel));
    readonly registry = this.pending.registry;
    // A display is released channel by channel. Searching the registry for each one would take quadratic time.
    private readonly idsByChannel = new Map<RendererChannel, Set<number>>();

    private constructor() {}

    static getInstance() {
        return ReadWriteIos.instance;
    }

    addIo(channel: RendererChannel, timeoutSeconds: number) {
        const id = this.pending.add(timeoutSeconds, { channel });
        const ids = this.idsByChannel.get(channel);
        if (ids) ids.add(id);
        else this.idsByChannel.set(channel, new Set([id]));
        return id;
    }

    private forget(id: number, channel: RendererChannel) {
        const ids = this.idsByChannel.get(channel);
        ids?.delete(id);
        if (ids?.size === 0) this.idsByChannel.delete(channel);
    }

    getIoPromise<T>(id: number) {
        return this.pending.getPromise(id) as Promise<T> | undefined;
    }

    belongsTo(id: number, channel: RendererChannel) {
        return this.registry[id]?.channel === channel;
    }

    resolveIo(id: number, result: unknown) {
        this.pending.resolve(id, result);
    }

    rejectIo(id: number, reason: string) {
        this.pending.reject(id, reason);
    }

    rejectChannelIos(channel: RendererChannel) {
        for (const id of [...this.idsByChannel.get(channel) ?? []]) {
            this.rejectIo(id, "Released channel " + channel.getChannelName());
        }
    }

    rejectAllIos() {
        this.pending.rejectAll();
    }
}
