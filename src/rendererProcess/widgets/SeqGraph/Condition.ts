import { SeqProgram } from "./SeqProgram";
import type { SeqState } from "./SeqState";

export class Condition {
    _id: number = SeqProgram.nextId();
    _nextState: SeqState;
    // _booleanFunc: () => Promise<boolean> = async () => { return new Promise((resolve) => { resolve(false) }) };
    _booleanFunc: () => boolean = () => { return false };
    _booleanFuncText: string = "";
    _execFunc: () => void = () => { };
    _execFuncText: string = "";
    constructor(nextState: SeqState, booleanFunc: () => boolean, execFunc: () => void, booleanFuncText: string, execFuncText: string) {
        this._nextState = nextState;
        this._booleanFunc = booleanFunc;
        this._execFunc = execFunc;
        this._booleanFuncText = booleanFuncText;
        this._execFuncText = execFuncText;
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
        this.getExecFuncText().split("\n").forEach((line) => {
            if (line.trim() !== "") {
                result = result + "    " + line.trim() + "\n";
            }
        });
        // result = result + this.getExecFuncText() + "\n";
        result = result + "}";
        result = result + " state " + this.getNextState().getName() + "\n\n";
        return result;
    }

    getNextState = () => {
        return this._nextState;
    }

    getBooleanFunc = () => {
        return this._booleanFunc;
    }

    getExecFunc = () => {
        return this._execFunc;
    }

    getBooleanFuncText = () => {
        return this._booleanFuncText;
    }

    getExecFuncText = () => {
        const execFuncTextArray = this._execFuncText.split("\n");
        const resultArray: string[] = [];
        for (const text of execFuncTextArray) {
            if (text.trim() === "") {
                continue;
            }
            if (text.trim().startsWith("//")) {
                continue;
            }
            resultArray.push(text.trim());
        }
        return resultArray.join("\n");
    }

    getId = () => {
        return this._id;
    }

    clear = () => {
        // nothing to do
    }
}
