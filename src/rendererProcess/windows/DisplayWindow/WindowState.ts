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

    isEditing = () => {
        return this.getState() === rendererWindowState.editing;
    }

    getState = () => {
        return this._state;
    }

    getStateStr = (): string => {
        return rendererWindowState[this._state];
    }

    setState = (newState: rendererWindowState) => {
        this._state = newState;
    }
    getRoot = () => {
        return this._root;
    }

}
