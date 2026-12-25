import path from "path";
import { Log } from "../../../common/Log";
import { Root } from "../../helperWidgets/Root/Root";

export class WindowAttachedScript {
    private readonly _root: Root;
    private activeScript?: string;

    constructor(root: Root) {
        this._root = root;
    }

    getRoot = (): Root => {
        return this._root;
    };

    runScript = () => {
        const canvas = this.getRoot().getWidgetsManager().getCanvasWidget();
        let script = canvas.getScript();

        if (!script) {
            return;
        }
        if (!(script.endsWith(".py") || script.endsWith(".js"))) {
            Log.error("Window attached script", script, "must be a .js or .py file.");
            return;
        }
        if (!path.isAbsolute(script)) {
            const tdlFileName = this.getRoot().getDisplayWindowClient().getTdlFileName();
            const dirName = path.dirname(tdlFileName);
            script = path.join(dirName, script);
        }
        if (this.activeScript === script) return;
        this.terminateScript();
        this.activeScript = script;
        this._scriptAction("run", script);
    };

    terminateScript = () => {
        if (!this.activeScript) return;
        this._scriptAction("terminate", this.activeScript);
        this.activeScript = undefined;
    };

    private _scriptAction = (action: "run" | "terminate", script: string) => {
        this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("window-attached-script", {
            displayWindowId: this.getRoot().getDisplayWindowClient().getWindowId(),
            action: action,
            script: script,
        });
    };
}
