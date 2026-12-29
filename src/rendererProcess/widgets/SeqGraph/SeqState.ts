import type { Condition } from "./Condition";
import { SeqProgram } from "./SeqProgram";
import type { SeqRun, type_seqCode } from "./SeqRun";
import type { SeqStateSet } from "./SeqStateSet";

/**
 * Whether the result of a condition counts as true: as in SNL also a number other than 0. A text never does,
 * because value_of() returns the text of an enum PV, and "OFF" must not start anything. NaN does not count
 * either, it is what a calculation gives when a PV has no value.
 */
const isTrue = (result: unknown): boolean => {
    return result === true || (typeof result === "number" && result !== 0 && !Number.isNaN(result));
};

export class SeqState {
    _id: number = SeqProgram.nextId();
    _stateSet: SeqStateSet;
    _name: string;
    _conditions: Condition[] = [];
    _entryFunc: type_seqCode;
    _exitFunc: type_seqCode;
    _entryFuncStr: string = "";
    _exitFuncStr: string = "";
    /** Whether this is not a state of the program but its end, where the transitions with "exit" lead to */
    readonly isEnd: boolean;

    constructor(stateSet: SeqStateSet, name: string, entryFunc: type_seqCode, exitFunc: type_seqCode, entryFuncStr: string, exitFuncStr: string, isEnd: boolean = false) {
        this.isEnd = isEnd;
        this._stateSet = stateSet;
        this._name = name;
        this._entryFunc = entryFunc;
        this._exitFunc = exitFunc;
        this._entryFuncStr = entryFuncStr;
        this._exitFuncStr = exitFuncStr;
    }

    // ---------------------- run ------------------------

    /**
     * Take the first transition whose condition is true. In a state that was just entered from another one, the entry
     * code runs first, and then the time of delay() in the conditions begins. <br>
     *
     * The user can stop the program while any part of the user's code waits, so every part is followed by run.check().
     *
     * @param mayHaveOldValues After a transition to the same state there was no PV update, see mustWaitForNewValues()
     * @returns the condition of the transition, or undefined if no condition is true
     */
    checkConditions = async (run: SeqRun, newEntrance: boolean, mayHaveOldValues: boolean): Promise<Condition | undefined> => {
        if (newEntrance) {
            await this.getEntryFunc()(run);
            run.check();
            this.getStateSet().restartDelays();
        }

        for (const condition of this.getConditions()) {
            if (this.getStateSet().skipOwnTrigger(condition)) {
                continue;
            }
            const isMet = await this.evaluate(condition, run);
            if (isMet === undefined) {
                return undefined;
            }
            if (!isMet) {
                continue;
            }
            if (mayHaveOldValues && this.getStateSet().mustWaitForNewValues(condition)) {
                return undefined;
            }

            await condition.getExecFunc()(run, condition);
            run.check();

            if (condition.getNextState() !== this) {
                await this.getExitFunc()(run);
                run.check();
            }
            // Until exit succeeds, errors and the green node still belong to the source.
            this.getStateSet().takeTransition(condition);
            run.check(); // too many state switches stop the program
            return condition;
        }
        return undefined;
    }

    /**
     * After a transition to the same state: run the conditions that contain a delay(), so that the state set learns their times.
     *
     * @returns whether the condition of the transition has waited for a delay(), so that it is not true any more
     */
    findDelays = async (lastCondition: Condition, run: SeqRun): Promise<boolean> => {
        let hasWaited = false;
        for (const condition of this.getConditions()) {
            if (condition.usesDelay()) {
                const isMet = await this.evaluate(condition, run);
                hasWaited ||= condition === lastCondition && isMet === false;
            }
        }
        return hasWaited;
    }

    /** @returns whether the condition is true, or undefined if its code has an error */
    private evaluate = async (condition: Condition, run: SeqRun): Promise<boolean | undefined> => {
        let result: unknown;
        try {
            result = await condition.getBooleanFunc()(run, condition);
        } catch (error) {
            run.check();
            this.getStateSet().reportConditionError(error);
            return undefined;
        }
        run.check();
        return isTrue(result);
    }

    // ---------------- code for the graph ----------------

    getContentStr = () => {
        let result = "";

        // entry function
        if (this.getEntryFuncStr() !== "") {
            result = result + "entry {\n";
            this.getEntryFuncStr().split("\n").forEach((line) => {
                if (line.trim() !== "") {
                    result = result + "    " + line.trim() + "\n";
                }
            });
            result = result + "}\n\n";
        }

        // conditions
        for (const condition of this.getConditions()) {
            result = result + condition.getContentStr();
        }

        // exit function
        if (this.getExitFuncStr() !== "") {
            result = result + "exit {\n";
            this.getExitFuncStr().split("\n").forEach((line) => {
                if (line.trim() !== "") {
                    result = result + "    " + line.trim() + "\n";
                }
            });
            result = result + "}\n\n";
        }
        return result;
    }

    getConditionsContentLeadingToThisState = () => {
        let resultStr: string = "";
        for (const state of this.getStateSet().getStates()) {
            let tmpStr = "";
            for (const condition of state.getConditions()) {
                if (condition.getNextState() === this) {
                    const conditionStr = condition.getContentStr();
                    tmpStr = tmpStr + conditionStr;
                }
            }
            if (tmpStr !== "") {
                resultStr = resultStr + "// ----- state " + state.getName() + " -----\n\n" + tmpStr;
            }
        }

        return resultStr;
    }

    // -------------------- getters ----------------------

    getEntryFuncStr = () => {
        return this._entryFuncStr;
    }

    getExitFuncStr = () => {
        return this._exitFuncStr;
    }

    getStateSet = () => {
        return this._stateSet;
    }

    getEntryFunc = () => {
        return this._entryFunc;
    }

    getExitFunc = () => {
        return this._exitFunc;
    }

    getName = () => {
        return this._name;
    }

    getConditions = () => {
        return this._conditions;
    }

    addCondition = (newCondition: Condition) => {
        this.getConditions().push(newCondition);
    }

    getId = () => {
        return this._id;
    }
}
