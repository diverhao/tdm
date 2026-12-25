import { Log } from "../../common/Log";
import type { RendererChannel } from "./ChannelsManager";
import { Promises } from "./Promises";

export enum IO_TYPE {
    READ = 0,
    WRITE = 1,
}

type ChannelRequest = {
    channel: RendererChannel;
    type: IO_TYPE;
    callback?: () => void;
};

/** Keep request IDs unique across channel replacement and TDL reloads. */
export class ReadWriteIos {
    private static readonly instance = new ReadWriteIos();
    private readonly pending = new Promises<ChannelRequest>();
    readonly registry = this.pending.registry;

    private constructor() {}

    static getInstance() {
        return ReadWriteIos.instance;
    }

    addIo(channel: RendererChannel, type: IO_TYPE, timeoutSeconds: number, callback?: () => void) {
        return this.pending.add(timeoutSeconds, { channel, type, callback });
    }

    getIoPromise<T>(id: number) {
        return this.pending.getPromise(id) as Promise<T> | undefined;
    }

    belongsTo(id: number, channel: RendererChannel) {
        return this.registry[id]?.channel === channel;
    }

    resolveIo(id: number, result: unknown) {
        const entry = this.pending.resolve(id, result);
        try {
            entry?.callback?.();
        } catch (error) {
            Log.error("Callback error for channel I/O", id, error);
        }
    }

    rejectChannelIos(channel: RendererChannel) {
        for (const [id, entry] of Object.entries(this.registry)) {
            if (entry.channel === channel) this.rejectIo(Number(id), "Released channel " + channel.getChannelName());
        }
    }

    rejectIo(id: number, reason: string) {
        this.pending.reject(id, reason);
    }
}
