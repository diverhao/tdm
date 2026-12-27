import { takeOutLiterals } from "./SeqParser";
import { SeqProgram } from "./SeqProgram";
import type { type_seqCode } from "./SeqRun";
import type { SeqState } from "./SeqState";

export class Condition {
    _id: number = SeqProgram.nextId();
    _nextState: SeqState;
    _booleanFunc: type_seqCode;
    _booleanFuncText: string;
    _execFunc: type_seqCode;
    _execFuncText: string;
    private readonly _usesDelay: boolean;

    constructor(nextState: SeqState, booleanFunc: type_seqCode, execFunc: type_seqCode, booleanFuncText: string, execFuncText: string) {
        this._nextState = nextState;
        this._booleanFunc = booleanFunc;
        this._execFunc = execFunc;
        this._booleanFuncText = booleanFuncText;
        this._execFuncText = execFuncText;
        // the name of a PV can contain this word, too
        this._usesDelay = /\bdelay\b/.test(takeOutLiterals(booleanFuncText).structure);
    }

    getContentStr = () => {
        let result = "";
        result = result + "when ";

        // remove the [1] index
        this.getBooleanFuncText().trim().split(" ").forEach((token, index) => {
            if (index === 0) {
                // skip the first line
                return;
            }
            result = result + token + " ";
        });

        result = result + "{\n";
        for (const line of this.getExecFuncLines()) {
            result = result + "    " + line + "\n";
        }
        result = result + "}";
        result = result + (this.getNextState().isEnd ? " exit" : " state " + this.getNextState().getName()) + "\n\n";
        return result;
    }

    getNextState = () => {
        return this._nextState;
    }

    getBooleanFunc = () => {
        return this._booleanFunc;
    }

    /** Whether the code of the condition can call delay(). */
    usesDelay = () => {
        return this._usesDelay;
    }

    getExecFunc = () => {
        return this._execFunc;
    }

    getBooleanFuncText = () => {
        return this._booleanFuncText;
    }

    /** The code without blank lines and without indentation. */
    private getExecFuncLines = () => {
        return this._execFuncText.split("\n").map(line => line.trim()).filter(line => line !== "");
    }

    getId = () => {
        return this._id;
    }
}
