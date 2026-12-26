import type { IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import { Promises } from "../../channel/Promises";

type CommandRequest = { command: string; callback?: () => void };
type CommandResult = IpcMainProcToDispWin["terminal-command-result"]["result"];

/** Terminal replies are routed by widget key, so each terminal owns its requests. */
export class TerminalIos {
    private readonly pending = new Promises<CommandRequest, CommandResult>();

    addIo(command: string, timeoutSeconds = 0, callback?: () => void) {
        return this.pending.add(timeoutSeconds, { command, callback });
    }

    getIo(id: number) { return this.pending.registry[id]; }
    getAllIos() { return this.pending.registry; }
    getIoPromise(id: number) { return this.pending.getPromise(id); }

    resolveIo(id: number, result: CommandResult) {
        this.pending.resolve(id, result)?.callback?.();
    }

    rejectAllIos() { this.pending.rejectAll(); }
}
