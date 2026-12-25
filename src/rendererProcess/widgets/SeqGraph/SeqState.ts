import { g_widgets1 } from "../../global/GlobalVariables";
import type { Condition } from "./Condition";
import { SeqProgram } from "./SeqProgram";
import type { SeqStateSet } from "./SeqStateSet";

export class SeqState {
    _id: number = SeqProgram.nextId();
    _stateSet: SeqStateSet
    _name: string;
    _conditions: Condition[] = [];
    _entryFunc: () => void;
    _exitFunc: () => void;
    _entryFuncStr: string = "";
    _exitFuncStr: string = "";
    constructor(stateSet: SeqStateSet, name: string, entryFunc: () => void, exitFunc: () => void, entryFuncStr: string, exitFuncStr: string) {
        this._stateSet = stateSet;
        this._name = name;
        this._entryFunc = entryFunc;
        this._exitFunc = exitFunc;
        this._entryFuncStr = entryFuncStr;
        this._exitFuncStr = exitFuncStr;
    }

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
        // result = result + "}\n";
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

        return resultStr
    }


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

    clear = () => {
        for (const condition of this.getConditions()) {
            condition.clear();
        }
        this.getConditions().length = 0;
    }

    /**
     * if the user stops the program, this function throws an exception
     */
    checkConditions = async (newEntrance: boolean) => {
        this.getStateSet().setBusyCheckingConditions(true);

        let nextState: undefined | SeqState = undefined;

        if (newEntrance) {
            // execute entry function if this is a new state
            const entryFunc = this.getEntryFunc();
            await entryFunc();
        }

        for (const condition of this.getConditions()) {
            const booleanFunc = condition.getBooleanFunc();
            const booleanResult = await booleanFunc();
            // transition to next state
            if (booleanResult === true) {
                // execute exec/action function of this condition
                const execFunc = condition.getExecFunc();
                await execFunc();

                // go to next state
                nextState = condition.getNextState();
                this.getStateSet().setCurrentState(nextState);
                this.getStateSet().setPreviousCondition(condition);

                // check if there are too many state switches, 300 switches within 10 seconds
                this.getStateSet().getProgram().increaseStateSwitchCount();
                if (this.getStateSet().getProgram().getStateSwitchCount() > 300) {
                    // pause the program
                    this.getStateSet().getProgram().getMainWidget().stopSeqProgram();
                    const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
                    displayWindowClient.getIpcManager().handleDialogShowMessageBox({
                        info: {
                            messageType: "error",
                            humanReadableMessages: ["There are more than 300 state switches in last 10 seconds. The program is stopped. Please check your program."],
                            rawMessages: [],
                        }
                    })
                    // return immediately
                    return;
                }


                // stops at the first true condition
                break;
            }
        }

        // execute exit function if there is a next state, and the next state is different from current state
        if (nextState !== undefined && nextState !== this) {
            const exitFunc = this.getExitFunc();
            await exitFunc();
        }

        this.getStateSet().setBusyCheckingConditions(false);

        // check condition if there is a next state, and the next state is different from current state
        if (nextState !== undefined && nextState !== this) {
            await nextState.checkConditions(true);
        }

    }


    getId = () => {
        return this._id;
    }

}
