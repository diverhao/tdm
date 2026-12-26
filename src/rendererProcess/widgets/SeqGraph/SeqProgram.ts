import { EpicsDate } from "../../../common/EpicsDate";
import type { type_seqUpdate } from "./SeqChanges";
import type { SeqGraph } from "./SeqGraph";
import { SeqRun } from "./SeqRun";
import type { SeqStateSet } from "./SeqStateSet";

const maxStateSwitches = 300; // within 10 seconds
const maxLogLines = 5000;

export class SeqProgram {
    // States and conditions share one graph ID space.
    private static id = 0;

    static nextId() {
        return SeqProgram.id++;
    }

    _status: "running" | "stopped" = "stopped";
    _mainWidget: SeqGraph;
    _stateSets: SeqStateSet[] = [];
    _channelNames: string[] = [];
    _log: string[] = [];
    _logLineCount: number = 0;
    _stateSwitchCount: number[] = [];

    /**
     * The present run, or the last one if the program is stopped. A new program gets it already when it
     * is built, because the preamble can wait and write, too.
     */
    private _run: SeqRun = new SeqRun();

    constructor(mainWidget: SeqGraph) {
        this._mainWidget = mainWidget;
    }

    getMainWidget = () => {
        return this._mainWidget;
    }

    getRun = () => {
        return this._run;
    }

    getStatus = () => {
        return this._status;
    }

    private setStatus = (newStatus: "running" | "stopped") => {
        this._status = newStatus;
        this.getMainWidget().showProgramStatus();
    }

    getStateSets = () => {
        return this._stateSets;
    }

    addStateSet = (newStateSet: SeqStateSet) => {
        this.getStateSets().push(newStateSet);
    }

    /** Resolves when all state sets have come to rest, or never if Stop comes first. The state sets run side by side. */
    start = async () => {
        if (this.getStatus() === "running") {
            return;
        }
        if (this._run.isStopped()) {
            this._run = new SeqRun();
        }
        const run = this._run;
        this.resetStateSwitchCount();
        this.setStatus("running");
        await Promise.all(this.getStateSets().map(stateSet => stateSet.start(run)));
    }

    /** Stop at once: no code of the user is continued. */
    pause = () => {
        this._run.stop();
        for (const stateSet of this.getStateSets()) {
            stateSet.pause();
        }
        this.setStatus("stopped");
        this.getMainWidget().showCurrentStates();
    }

    /**
     * Check the conditions of all state sets, because PVs have been updated.
     */
    checkCurrentStates = async (updates: type_seqUpdate[] = []) => {
        if (this.getStatus() !== "running") {
            return;
        }
        const run = this._run;
        await Promise.all(this.getStateSets().map(stateSet => stateSet.checkCurrentState(run, updates)));
    }

    /**
     * Stop the program and remove everything but the log. The program is ready for new state sets.
     */
    clear = () => {
        this.pause();
        this._stateSets = [];
        this._channelNames = [];
        this._run = new SeqRun();
    }

    getChannelNames = () => {
        return this._channelNames;
    }

    // --------------------- log -------------------------

    /** The newest line is the first one. */
    getLog = () => {
        return this._log;
    }

    /** Number of all lines since the log was cleared, including the ones that have been dropped. */
    getLogLineCount = () => {
        return this._logLineCount;
    }

    prependLog = (newLog: string) => {
        const timeStr = EpicsDate.fromNow().toString();
        this._log.unshift("[" + timeStr + "] " + newLog);
        this._log.length = Math.min(this._log.length, maxLogLines);
        this._logLineCount++;
        this.getMainWidget().updateLogElement();
    }

    clearLog = () => {
        this._log.length = 0;
        this._logLineCount = 0;
        this.getMainWidget().updateLogElement();
    }

    // ------------------ state switches ------------------

    getStateSwitchCount = () => {
        return this._stateSwitchCount.length;
    }

    /** Stops the program when there are too many switches within 10 seconds. */
    increaseStateSwitchCount = () => {
        // the clock of the computer can be set back
        const timeNow = performance.now();
        let numExpire = 0;
        for (const time of this._stateSwitchCount) {
            if (timeNow - time > 10 * 1000) {
                numExpire++;
            } else {
                break;
            }
        }
        this._stateSwitchCount.splice(0, numExpire);
        this._stateSwitchCount.push(timeNow);
        if (this.getStateSwitchCount() > maxStateSwitches) {
            this.pause();
            this.getMainWidget().showErrorMessage([
                `There are more than ${maxStateSwitches} state switches in last 10 seconds. The program is stopped. Please check your program.`,
            ]);
        }
    }

    resetStateSwitchCount = () => {
        this._stateSwitchCount.length = 0;
    }
}
