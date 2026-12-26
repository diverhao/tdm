type Pending<Result> = {
    promise: Promise<Result>;
    resolveFunc: (result: Result) => void;
    rejectFunc: (reason: string) => void;
    timeoutSeconds: number;
    timerHandle?: ReturnType<typeof setTimeout>;
};

/** An independently owned registry of requests awaiting an IPC reply. */
export class Promises<Metadata extends object, Result = unknown> {
    readonly registry: Record<number, Metadata & Pending<Result>> = {};
    private lastId = 0;

    /** @param onSettled called when a request is no longer pending, also after a timeout */
    constructor(private readonly onSettled?: (id: number, entry: Metadata) => void) {}

    add(timeoutSeconds: number, metadata: Metadata) {
        do {
            this.lastId = (this.lastId + 1) % 0xffffffff;
        } while (this.registry[this.lastId]);

        const { promise, resolve, reject } = Promise.withResolvers<Result>();
        this.registry[this.lastId] = {
            ...metadata, promise, resolveFunc: resolve, rejectFunc: reject, timeoutSeconds,
        };
        // A window can close before the caller begins awaiting the result.
        void promise.catch(() => {});
        return this.lastId;
    }

    getPromise(id: number) {
        const entry = this.registry[id];
        if (!entry) return undefined;
        if (entry.timeoutSeconds > 0 && entry.timerHandle === undefined) {
            entry.timerHandle = setTimeout(() => {
                this.reject(id, `timeout [${entry.timeoutSeconds} s]`);
            }, entry.timeoutSeconds * 1000);
        }
        return entry.promise;
    }

    private take(id: number) {
        const entry = this.registry[id];
        if (!entry) return undefined;
        clearTimeout(entry.timerHandle);
        delete this.registry[id];
        this.onSettled?.(id, entry);
        return entry;
    }

    resolve(id: number, result: Result) {
        const entry = this.take(id);
        entry?.resolveFunc(result);
        return entry;
    }

    reject(id: number, reason: string) {
        this.take(id)?.rejectFunc(`Promise ${id} is rejected. Reason: ${reason}`);
    }

    rejectAll() {
        for (const id of Object.keys(this.registry)) this.reject(Number(id), "all promises are rejected.");
    }
}
