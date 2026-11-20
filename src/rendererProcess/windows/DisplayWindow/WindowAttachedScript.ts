import path from "path";
import { Log } from "../../../common/Log";
import { Root } from "../../helperWidgets/Root/Root";

export class WindowAttachedScript {
    private readonly _root: Root;

    constructor(root: Root) {
        this._root = root;
    }

    getRoot = (): Root => {
        return this._root;
    };

    runScript = () => {
        this._scriptAction("run");
    };
    terminateScript = () => {
        this._scriptAction("terminate");
    };

    private _scriptAction = (action: "run" | "terminate") => {
        const canvas = this.getRoot().getWidgetsManager().getCanvasWidget();
        let script = canvas.getScript();

        if (script === undefined || !(script.endsWith(".py") || script.endsWith(".js"))) {
            Log.error("Window attached script", script, "must be a .js or .py file.");
            return;
        }
        if (!path.isAbsolute(script)) {
            const tdlFileName = this.getRoot().getDisplayWindowClient().getTdlFileName();
            const dirName = path.dirname(tdlFileName);
            script = path.join(dirName, script);
        }
        this.getRoot().getDisplayWindowClient().getIpcManager().sendFromRendererProcess("window-attached-script", {
            displayWindowId: this.getRoot().getDisplayWindowClient().getWindowId(),
            action: action,
            script: script,
        });
    };
}
