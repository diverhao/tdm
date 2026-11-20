import { Root } from "../../helperWidgets/Root/Root";

export class WindowModeController {
    private readonly _root: Root;

    constructor(root: Root) {
        this._root = root;
    }

    getRoot = (): Root => {
        return this._root;
    }
}
