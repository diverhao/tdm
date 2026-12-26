import type { RendererChannel } from "./ChannelsManager";

type MetadataRead = {
    startMonitor: boolean;
    failures: number;
    timer?: ReturnType<typeof setTimeout>;
};

/** Seconds to wait after the first, second ... failed read of the metadata. The last one is used from then on. */
const RETRY_DELAYS = [1, 2, 5, 10];

/** Read the metadata of the channels in one display and start their monitors. Repeat what failed. */
export class ChannelConnector {
    /** A channel stays here from the request for its monitor until its release. */
    private readonly monitored = new Set<RendererChannel>();
    /** Reads that wait for a reply, or for their next attempt. */
    private readonly reads = new Map<RendererChannel, MetadataRead>();

    /** The monitor starts after this particular channel has received its metadata. */
    start(channel: RendererChannel) {
        if (this.monitored.has(channel)) return;
        this.monitored.add(channel);
        this.readMetadata(channel, true);
    }

    /**
     * Read the metadata again. The monitor of a channel survives a restart of the server, its metadata may change.
     *
     * @param isServerBack a read that failed while the server was away does not wait for its next attempt
     */
    refresh(channel: RendererChannel, isServerBack: boolean) {
        const read = this.reads.get(channel);
        if (!read) {
            this.readMetadata(channel, false);
        } else if (isServerBack && read.timer !== undefined) {
            clearTimeout(read.timer);
            read.failures = 0;
            void this.attempt(channel, read);
        }
    }

    stop(channel: RendererChannel) {
        clearTimeout(this.reads.get(channel)?.timer);
        this.reads.delete(channel);
        this.monitored.delete(channel);
    }

    /** All requests sent so far may be lost: start again for every channel that should have a monitor. */
    restart() {
        for (const channel of [...this.monitored]) {
            this.stop(channel);
            this.start(channel);
        }
    }

    private readMetadata(channel: RendererChannel, startMonitor: boolean) {
        const read: MetadataRead = { startMonitor, failures: 0 };
        this.reads.set(channel, read);
        void this.attempt(channel, read);
    }

    private async attempt(channel: RendererChannel, read: MetadataRead) {
        read.timer = undefined;
        const success = await channel.getMeta();
        if (this.reads.get(channel) !== read) return; // released or restarted meanwhile
        if (success) {
            this.reads.delete(channel);
            if (read.startMonitor) channel.monitor();
            return;
        }
        const delay = RETRY_DELAYS[Math.min(read.failures++, RETRY_DELAYS.length - 1)];
        read.timer = setTimeout(() => void this.attempt(channel, read), delay * 1000);
    }
}
