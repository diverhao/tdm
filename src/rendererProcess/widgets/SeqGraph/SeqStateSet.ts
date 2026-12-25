import type { Condition } from "./Condition";
import { SeqProgram } from "./SeqProgram";
import type { SeqState } from "./SeqState";

export class SeqStateSet {
    _id: number = SeqProgram.nextId();
    _program: SeqProgram;
    _name: string;
    _states: SeqState[] = [];
    _currentState: SeqState | undefined = undefined;
    _previousCondition: Condition | undefined = undefined;
    _busyCheckingConditions: boolean = false;

    constructor(program: SeqProgram, name: string) {
        this._program = program;
        this._name = name;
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

    getBusyCheckingConditions = () => {
        return this._busyCheckingConditions;
    }

    setBusyCheckingConditions = (busy: boolean) => {
        this._busyCheckingConditions = busy;
    }

    addState = (newState: SeqState) => {
        this.getStates().push(newState);
    }

    getState = (stateName: string) => {
        for (const state of this.getStates()) {
            if (state.getName() === stateName) {
                return state;
            }
        }
        return undefined;
    }

    getCurrentState = () => {
        return this._currentState;
    }

    setCurrentState = (newState: SeqState | undefined) => {
        this._currentState = newState;
    }

    getPreviousCondition = () => {
        return this._previousCondition;
    }

    setPreviousCondition = (cond: Condition | undefined) => {
        this._previousCondition = cond;
    }

    setCurrentStateByName = (newStateName: string) => {
        const newState = this.getState(newStateName);
        if (newState !== undefined) {
            this._currentState = newState;
        } else {
            // todo ...
        }
    }

    clear = () => {
        this.setCurrentState(undefined);
        this.setPreviousCondition(undefined);
        for (const state of this.getStates()) {
            state.clear();
        }
        this.getStates().length = 0;

    }

    /**
     * Invoked on any Channel monitor update
     */
    checkCurrentState = async (newEntrance: boolean) => {
        if (this.getBusyCheckingConditions() === false) {
            const currentState = this.getCurrentState();
            if (currentState !== undefined) {
                await currentState.checkConditions(newEntrance);
            }
        }
    }

    start = async () => {
        // set the starting state
        const firstState = this.getStates()[0];
        if (firstState !== undefined) {
            // execute the entry function
            this.setCurrentState(firstState);
            await this.checkCurrentState(true);
        } else {
            throw new Error(`No Seq State defined in state set ${this.getName}`);
        }
    }

    pause = () => {
        this.setCurrentState(undefined);
        this.setPreviousCondition(undefined);
    }

    getId = () => {
        return this._id;
    }

}
