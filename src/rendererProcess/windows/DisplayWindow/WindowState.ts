import { Root } from "../../helperWidgets/Root/Root";


export enum rendererWindowState {
    creatingWidget,
    selectingWidget,
    movingWidget,
    resizingWidget,
    editing,
    operating,
    resizingWidgetA,
    resizingWidgetB,
    resizingWidgetC,
    resizingWidgetD,
    resizingWidgetE,
    resizingWidgetF,
    resizingWidgetG,
    resizingWidgetH,
}

export class WindowState {

    private readonly _root: Root;

    private _state: rendererWindowState = rendererWindowState.editing;

    constructor(root: Root) {
        this._root = root;
    }

    getState = () => {
        return this._state;
    }

    setState = (newState: rendererWindowState) => {
        this._state = newState;
    }


}