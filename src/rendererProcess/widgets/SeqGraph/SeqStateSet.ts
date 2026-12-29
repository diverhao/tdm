import type { type_IaValue } from "../../../common/Epics";
import { Log } from "../../../common/Log";
import type { Condition } from "./Condition";
import { maxTimeForNewValue, SeqAwaitedValues } from "./SeqAwaitedValues";
import { SeqChanges, type type_seqUpdate } from "./SeqChanges";
import type { SeqProgram } from "./SeqProgram";
import type { SeqRun } from "./SeqRun";
import type { SeqState } from "./SeqState";

export class SeqStateSet {
    _program: SeqProgram;
    _name: string;
    _states: SeqState[] = [];
    _currentState: SeqState | undefined = undefined;
    _previousCondition: Condition | undefined = undefined;

    /** The run for which this state set is working right now. The work of a stopped run does not count. */
    private _busyRun: SeqRun | undefined = undefined;
    /** A PV has changed while this state set was busy. */
    private _checkAgain = false;
    /** An entry, action or exit code has failed. This state set waits until the program is started again. */
    private _failed = false;
    private _lastConditionError = "";

    /** What has changed since the last check of the conditions has started, and what had changed before it. */
    private _newChanges = new SeqChanges();
    private _presentChanges = new SeqChanges();
    /** What this state set has written, for the transitions to the same state */
    private readonly _awaitedValues: SeqAwaitedValues;

    /** When the present state was entered. The times are those of performance.now(), the clock of the computer can be changed. */
    private _enteredAt = 0;
    /** When the conditions must be checked again without a PV update: the end of the shortest open delay() if nothing else. Infinity if never. */
    private _nextCheckAt = Infinity;
    private _cancelNextCheck = () => { };
    /** The conditions are not checked, their code only runs to find the times of their delay(), see enterSameState(). */
    private _isFindingDelays = false;

    /** The last transition has led to the same state. */
    private _isSameState = false;
    /** After a transition to the same state: how long the conditions without delay() can be true because of old values. */
    private _oldValuesUntil = 0;
    /**
     * If the next check is only due because of what the last action has written: the conditions whose actions have led to
     * it. These actions must not run again until the shortest open delay() ends.
     */
    private _doneConditions: Condition[] = [];
    private _doneUntil = 0;

    constructor(program: SeqProgram, name: string) {
        this._program = program;
        this._name = name;
        this._awaitedValues = new SeqAwaitedValues((channelName, value) => program.getMainWidget().hasValue(channelName, value));
    }

    getProgram = () => {
        return this._program;
    }

    getName = () => {
        return this._name;
    }

    getStates = () => {
        return this._states;
    }

    addState = (newState: SeqState) => {
        this.getStates().push(newState);
    }

    getCurrentState = () => {
        return this._currentState;
    }

    getPreviousCondition = () => {
        return this._previousCondition;
    }

    /** For value_is_changed() in the code of this state set. */
    isChanged = (channelName: string, condition?: Condition) => {
        return this._presentChanges.hasNewValue(channelName, condition);
    }

    /**
     * Invoked when the code of this state set writes a PV that sends its new values to the program.
     *
     * @returns a function to call if the write was refused
     */
    expectNewValue = (channelName: string, value: type_IaValue): (() => void) => {
        return this._awaitedValues.add(channelName, value);
    }

    /** The time of delay() in the conditions starts now, because a transition has led to the present state. */
    restartDelays = () => {
        this._enteredAt = performance.now();
        this._nextCheckAt = Infinity;
    }

    /**
     * For delay() in the conditions of this state set: whether this time has passed since the state was entered. <br>
     *
     * As in SNL it does not wait. If no condition is true, they are checked again when the shortest open delay ends.
     */
    isDelayOver = (seconds: number): boolean => {
        const end = this._enteredAt + seconds * 1000;
        // the first true condition wins, so a delay that was open for an earlier condition does not end for a later one of the same check
        const isOver = end <= performance.now() && end < this._nextCheckAt;
        // a delay that ends while the conditions are searched for delays needs a check, too
        if (isOver && !(this._isFindingDelays && seconds > 0)) {
            return true;
        }
        if (end < this._nextCheckAt) {
            this._nextCheckAt = end;
        }
        return false;
    }

    isBusy = () => {
        return this._busyRun !== undefined && !this._busyRun.isStopped();
    }

    /** Go to the next state of this condition. */
    takeTransition = (condition: Condition) => {
        this._isSameState = condition.getNextState() === this._currentState;
        this._currentState = condition.getNextState();
        this._previousCondition = condition;
        this.getProgram().getMainWidget().showCurrentStates();
        this.getProgram().increaseStateSwitchCount();
    }

    /**
     * Invoked on any channel monitor update. A busy state set checks its conditions when it is done.
     */
    checkCurrentState = async (run: SeqRun, updates: type_seqUpdate[]) => {
        if (this._currentState === undefined || this._failed) {
            return;
        }
        for (const update of updates) {
            const isOwn = this._awaitedValues.handleUpdate(update.channelName, update.hasNewValue);
            this._newChanges.add(update, isOwn);
        }
        if (this.isBusy()) {
            this._checkAgain = true;
            return;
        }
        await this.work(run, "update");
    }

    start = async (run: SeqRun) => {
        this._failed = false;
        this._lastConditionError = "";
        this._newChanges = new SeqChanges();
        this._awaitedValues.clear();
        this._isSameState = false;
        this._oldValuesUntil = 0;
        this._previousCondition = undefined;
        this._currentState = this.getStates()[0];
        this.getProgram().getMainWidget().showCurrentStates();
        if (this._currentState === undefined) {
            this.report(`No Seq State defined in state set ${this.getName()}`);
            return;
        }
        await this.work(run, "start");
    }

    pause = () => {
        this._currentState = undefined;
        this._previousCondition = undefined;
    }

    /**
     * An error in a condition means that this check has no result, the next PV event checks again.
     */
    reportConditionError = (error: unknown) => {
        const message = this.describeError(error);
        // a condition that fails for every PV update must not flood the log
        if (message !== this._lastConditionError) {
            this._lastConditionError = message;
            this.report(message);
        }
    }

    /**
     * Follow the states until no condition is true, or until a transition leads to the same state. The whole life of a
     * state set can be one call of this function, so it is a loop: nested calls would never be released.
     *
     * @param reason "time" if the next check was due without a PV update
     */
    private work = async (run: SeqRun, reason: "start" | "update" | "time") => {
        this._busyRun = run;
        this._cancelNextCheck();
        if (reason !== "time") {
            // this check has another reason
            this._doneConditions = [];
        }
        let newEntrance = reason === "start";
        let mayHaveOldValues = reason === "time" && this._isSameState;
        try {
            do {
                this._checkAgain = false;
                this._presentChanges = this._newChanges;
                this._newChanges = new SeqChanges();
                this._nextCheckAt = Infinity;
                this._isFindingDelays = false;
                const state = this._currentState;
                const condition = await state?.checkConditions(run, newEntrance, mayHaveOldValues);
                newEntrance = condition !== undefined && !this._isSameState;
                mayHaveOldValues = condition !== undefined && this._isSameState;
                if (condition !== undefined && this._isSameState) {
                    await this.enterSameState(condition, run);
                } else {
                    this._doneConditions = [];
                }
            } while (newEntrance || this._checkAgain);
            if (this._nextCheckAt < Infinity) {
                const waitTime = Math.ceil(this._nextCheckAt - performance.now());
                this._cancelNextCheck = run.callLater(() => void this.work(run, "time"), Math.max(0, waitTime));
            }
        } catch (error) {
            // whatever a stopped run throws is of no interest any more
            if (!run.isStopped()) {
                // Do not repeat the code for the next PV event: what it did before the error would be done twice.
                this._failed = true;
                this.report(`${this.describeError(error)}. The state set waits until the program is started again.`);
            }
        }
        if (this._busyRun === run) {
            this._busyRun = undefined;
        }
    }

    /**
     * A transition has led to the same state. The time of delay() starts again, the entry and exit code are not run. <br>
     *
     * The conditions are not checked at once, but at the next PV update or when the shortest delay() in them ends. In SNL
     * the variable of a PV has its new value as soon as the program writes it. Here the new value comes back from the PV,
     * so a condition would still be true with the old one, and its action would be repeated at full speed.
     */
    private enterSameState = async (condition: Condition, run: SeqRun) => {
        this._checkAgain = false;
        this.restartDelays();
        const newValuesAt = this._enteredAt + maxTimeForNewValue;
        const doneConditions = [...this._doneConditions, condition];
        this._doneConditions = [];
        this._isFindingDelays = true;
        const hasWaited = await this._currentState?.findDelays(condition, run);
        if (hasWaited) {
            // The condition was true because its delay() was over, now it is not. The conditions after it have not seen the
            // changes, and the next time its delay() comes first again.
            this._newChanges.putBack(this._presentChanges);
            this._checkAgain ||= !this._newChanges.isEmpty();
        } else {
            this._oldValuesUntil = newValuesAt;
            // the action must not be started again by what it has written, but the other conditions have not seen it yet
            this._newChanges.markOwnValues(condition);
            if (!this._newChanges.isEmpty() && newValuesAt < this._nextCheckAt) {
                if (!this._newChanges.hasOtherChanges()) {
                    this._doneConditions = doneConditions;
                    this._doneUntil = this._nextCheckAt;
                }
                this._nextCheckAt = newValuesAt;
            }
        }
        this._presentChanges = new SeqChanges();
    }

    /** A completed action must not block later conditions that are waiting for its write. */
    skipOwnTrigger = (condition: Condition) => {
        if (!this._doneConditions.includes(condition) || this._doneUntil <= performance.now()) {
            return false;
        }
        this._nextCheckAt = Math.min(this._nextCheckAt, this._doneUntil);
        return true;
    }

    /**
     * For a condition that is true without a PV update after a transition to the same state: whether this can be due to a
     * value from before the last action, because the new one has not come back yet. If so, the conditions are checked again
     * a little later. <br>
     *
     * A condition without delay() waits for a PV, and the IOC can change this PV because the action has written another one. <br>
     *
     * After an action whose own values are the only news, its condition waits for the next PV update or the end of a delay().
     */
    mustWaitForNewValues = (condition: Condition): boolean => {
        const until = condition.usesDelay() ? this._awaitedValues.getEnd() : this._oldValuesUntil;
        if (until <= performance.now()) {
            return false;
        }
        this._nextCheckAt = Math.min(this._nextCheckAt, until);
        this._newChanges.putBack(this._presentChanges);
        return true;
    }

    private describeError(error: unknown) {
        return `Error in state set ${this.getName()}, state ${this._currentState?.getName()}: ${error}`;
    }

    private report(message: string) {
        Log.error(message);
        this.getProgram().prependLog(message);
    }
}
