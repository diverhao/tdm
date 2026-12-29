import type { Condition } from "./Condition";
import type { SeqRun } from "./SeqRun";
import type { SeqStateSet } from "./SeqStateSet";

export type type_seqCaller = { run: SeqRun, stateSet?: SeqStateSet, condition?: Condition };

type type_seqView = { global: Record<string, unknown>, bind: (value: unknown) => unknown };

/** A build keeps its preamble and global values across Stop and Run, but every invocation belongs to one run. */
export class SeqExecution {
    private readonly global: Record<string, unknown> = {};
    private caller?: type_seqCaller;
    private readonly views = new WeakMap<type_seqCaller, type_seqView>();

    /** The caller exists on this stack only while a preamble helper captures its own bindings. */
    current = (preamble: type_seqCaller) => this.caller ?? preamble;

    /** A state's global shares data across runs. A function has the same identity as a callback or a global. */
    view = (caller: type_seqCaller) => {
        const existing = this.views.get(caller);
        if (existing) return existing;
        const helpers = new WeakMap<Function, Function>();
        const originals = new WeakMap<Function, Function>();
        const bind = (value: unknown) => {
            if (typeof value !== "function" || originals.has(value)) return value;
            const cached = helpers.get(value);
            if (cached) return cached;
            const wrapped = new Proxy(value, {
                apply: (helper, self, args) => caller.run.perform(() => {
                    const previous = this.caller;
                    this.caller = caller;
                    try {
                        return Reflect.apply(helper, self, args);
                    } finally {
                        this.caller = previous;
                    }
                }),
            });
            helpers.set(value, wrapped);
            originals.set(wrapped, value);
            return wrapped;
        };
        const global = !caller.stateSet ? this.global : new Proxy(this.global, {
            get: (target, key, receiver) => bind(Reflect.get(target, key, receiver)),
            // An alias such as global.save = global.send must outlive the invocation that assigned it.
            set: (target, key, value, receiver) => Reflect.set(target, key, originals.get(value) ?? value, receiver),
        });
        const view = { global, bind };
        this.views.set(caller, view);
        return view;
    }
}
