import { Log } from "../../../common/Log";
import { Condition } from "./Condition";
import type { type_seqStateSetData } from "./SeqParser";
import type { SeqProgram } from "./SeqProgram";
import type { type_seqCode } from "./SeqRun";
import { SeqState } from "./SeqState";
import { SeqStateSet } from "./SeqStateSet";

/**
 * Create the state sets of a program from the parsed source code. They are not added to the program yet,
 * so that a syntax error in the last state set does not leave a program with the first ones.
 *
 * @param compile Turns a piece of the user's code, which belongs to this state set, into a function. In a condition
 * delay() does not wait.
 */
export const buildStateSets = (
    stateSetsData: type_seqStateSetData[],
    program: SeqProgram,
    compile: (code: string, stateSet: SeqStateSet, isCondition?: boolean) => type_seqCode,
): SeqStateSet[] => {
    const report = (message: string) => {
        Log.error(message);
        program.prependLog(message);
    };
    return stateSetsData.map(stateSetData => {
        const stateSet = new SeqStateSet(program, stateSetData.name);
        // where the transitions with "exit" instead of a next state lead to
        const end = new SeqState(stateSet, "exit", () => undefined, () => undefined, "", "", true);

        const statesByName = new Map<string, SeqState>();
        for (const { name, entryBlocks, exitBlocks } of stateSetData.states) {
            for (const [type, blocks] of Object.entries({ entry: entryBlocks, exit: exitBlocks })) {
                if (blocks.length > 1) {
                    report(`State set ${stateSet.getName()}, state ${name}: only the first ${type} block is used`);
                }
            }
            const entryStr = entryBlocks[0]?.action ?? "";
            const exitStr = exitBlocks[0]?.action ?? "";
            const state = new SeqState(stateSet, name, compile(entryStr, stateSet), compile(exitStr, stateSet), entryStr, exitStr);
            stateSet.addState(state);
            if (statesByName.has(name)) {
                report(`State set ${stateSet.getName()}: there is more than one state "${name}", the first one gets the transitions of all of them`);
            } else {
                statesByName.set(name, state);
            }
        }

        // a condition needs the state that it leads to, so all states must exist
        for (const { name, conditions } of stateSetData.states) {
            const state = statesByName.get(name);
            let conditionIndex = 1;
            for (const { booleanCondition, action, nextState: nextStateName } of conditions) {
                // "when ()" is always true
                const isEmpty = booleanCondition.slice(1, -1).trim() === "";
                const booleanFunc = compile("return " + (isEmpty ? "true" : booleanCondition), stateSet, true);
                const actionFunc = compile(action, stateSet);
                const nextState = nextStateName === null ? end : statesByName.get(nextStateName);
                if (nextState === undefined) {
                    report(`State set ${stateSet.getName()}, state ${name}: the next state "${nextStateName}" does not exist, this transition is ignored`);
                    continue;
                }
                state?.addCondition(new Condition(nextState, booleanFunc, actionFunc, `[${conditionIndex}] ` + booleanCondition, action));
                conditionIndex++;
            }
        }
        if (stateSetData.states.some(({ conditions }) => conditions.some(({ nextState }) => nextState === null))) {
            stateSet.addState(end);
        }
        return stateSet;
    });
};
