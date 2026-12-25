import { EpicsDate } from "../../../common/EpicsDate";
import type { SeqGraph } from "./SeqGraph";
import type { SeqStateSet } from "./SeqStateSet";

export class SeqProgram {
    // State sets, states and conditions share one graph ID space.
    private static id = 0;

    static nextId() {
        return SeqProgram.id++;
    }

    _magicNumber: number = Math.round(Math.random() * 1000000);
    _name: string;
    _status: "running" | "stopped" = "stopped";
    _mainWidget: SeqGraph;
    _stateSets: SeqStateSet[] = [];
    _channelNames: string[] = [];
    _log: string[] = [];
    _stateSwitchCount: number[] = [];


    constructor(name: string, mainWidget: SeqGraph) {
        this._name = name;
        this._mainWidget = mainWidget;
    }

    getMainWidget = () => {
        return this._mainWidget;
    }

    getMagicNumber = () => {
        return this._magicNumber;
    }
    getName = () => {
        return this._name;
    }

    getStatus = () => {
        return this._status;
    }

    setStatus = (newStatus: "running" | "stopped") => {
        this._status = newStatus;
    }

    setName = (newName: string) => {
        this._name = newName;
    }

    getStateSets = () => {
        return this._stateSets;
    }

    getStateSet = (stateSetName: string) => {
        for (const stateSet of this.getStateSets()) {
            if (stateSet.getName() === stateSetName) {
                return stateSet;
            }
        }
        return undefined;
    }

    addStateSet = (newStateSet: SeqStateSet) => {
        this.getStateSets().push(newStateSet);
    }

    start = async () => {
        this.resetStateSwitchCount();
        this.setStatus("running");
        for (const stateSet of this.getStateSets()) {
            await stateSet.start();
        }
    }

    pause = () => {
        for (const stateSet of this.getStateSets()) {
            stateSet.pause();
        }
        this.setStatus("stopped");
    }

    checkCurrentStates = async () => {
        // skip if we are in the middle of checking conditions
        for (const stateSet of this.getStateSets()) {
            await stateSet.checkCurrentState(false);
        }
    }

    /**
     * Clear the all the data in this program, including all state sets
     */
    clear = () => {
        for (const stateSet of this.getStateSets()) {
            stateSet.clear();
        }
        this.clearLog();
        this.getStateSets().length = 0;
    }


    getChannelNames = () => {
        return this._channelNames;
    }

    getLog = () => {
        return this._log;
    }

    prependLog = (newLog: string) => {
        const timeStr = EpicsDate.fromNow().toString();
        this.getLog().unshift("[" + timeStr + "] " + newLog);
        this.getMainWidget().updateLogElement({});
    }

    clearLog = () => {
        this.getLog().length = 0;
        this.getMainWidget().updateLogElement({});
    }

    getStateSwitchCount = () => {
        return this._stateSwitchCount.length;
    }
    increaseStateSwitchCount = () => {
        const timeNow = Date.now();
        let numExpire = 0;
        for (const time of this._stateSwitchCount) {
            if (timeNow - time > 10 * 1000) {
                numExpire++;
            } else {
                break;
            }
        }
        this._stateSwitchCount.splice(0, numExpire);
        this._stateSwitchCount.push(Date.now());
    }
    resetStateSwitchCount = () => {
        this._stateSwitchCount.length = 0;
    }
}
