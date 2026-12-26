import * as child_process from "child_process";
import * as fs from "fs";
import { Worker } from "worker_threads";
import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { splitCommand } from "../../mainProcess/splitCommand";
import { DisplayWindowAgent } from "./DisplayWindowAgent";

type type_scriptThread = Worker | child_process.ChildProcess;

/**
 * The Python process or JavaScript worker that runs together with a display. It reads and writes
 * PVs through the WebSocket PV server.
 */
export class DisplayWindowAttachedScript {

    private readonly _displayWindowAgent: DisplayWindowAgent;
    private _webSocketClientThread: type_scriptThread | undefined;
    private _windowAttachedScriptName = "";
    private _windowAttachedScriptPid: number | undefined = undefined;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    handleWindowAttachedScript = (data: IpcDispWinToMainProc["window-attached-script"]) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        if (data["action"] === "terminate") {
            Log.debug("Terminate script", data["script"], "for window", data["displayWindowId"]);
            this.terminateWebSocketClientThread();
            displayWindowAgent.getDisplayWindowChannelsManager().getScriptMonitors().removeAll();
        } else if (data["action"] === "run") {
            Log.debug("Run script", data["script"], "for window", data["displayWindowId"]);
            const port = displayWindowAgent.getWindowAgentsManager().getMainProcess().getWsPvServer().getPort();
            this.createWebSocketClientThread(port, data["script"]);
        } else {
            Log.error("window-attached-script event error: action must be either run or terminate");
        }
    };

    createWebSocketClientThread = (port: number, script: string) => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        if (!(script.endsWith(".py") || script.endsWith(".js"))) {
            Log.debug(`Script ${script} won't run for window ${displayWindowAgent.getId()}.`);
            displayWindowAgent.showError([`Failed to execute command "${script}" from this window.`, `We can only run python or node.js scripts.`]);
            return;
        }
        this.terminateWebSocketClientThread();

        if (displayWindowAgent.getWindowAgentsManager().preloadedDisplayWindowAgent === displayWindowAgent) {
            Log.debug("This is a preloaded display window, skip creating websocket client thread");
            return;
        }

        try {
            const thread = script.endsWith(".py") ? this.startPython(port, script) : this.startJavaScript(port, script);
            this._webSocketClientThread = thread;
            this._windowAttachedScriptName = script;
            this._windowAttachedScriptPid = thread instanceof Worker ? process.pid : thread.pid;
            thread.on("error", (err: Error) => {
                this.showScriptError(script, err);
                if (thread instanceof child_process.ChildProcess && thread.pid === undefined) {
                    // it was never started, so there is no exit event
                    this.forgetThread(thread);
                }
            });
            thread.on("exit", (code: number | null) => {
                Log.info(`Script ${script} of display window ${displayWindowAgent.getId()} ended with exit code ${code}`);
                this.forgetThread(thread);
            });
        } catch (e) {
            this.showScriptError(script, e);
        }
    };

    private startPython = (port: number, script: string): child_process.ChildProcess => {
        const displayWindowId = this.getDisplayWindowAgent().getId();
        Log.info(`Create new Python thread for display window ${displayWindowId}`);
        const selectedProfile = this.getDisplayWindowAgent().getWindowAgentsManager().getMainProcess().getProfiles().getSelectedProfile();
        const pythonCommand = selectedProfile?.getEntry("EPICS Custom Environment", "Python Command");
        // the entry is the path of the program, which may contain spaces, or a program with options
        const [program, ...options] = typeof pythonCommand !== "string" ? []
            : fs.existsSync(pythonCommand) ? [pythonCommand] : splitCommand(pythonCommand);
        if (program === undefined) {
            throw new Error("The Python Command is not defined in the selected profile.");
        }
        // the output of the script appears in the terminal of TDM
        return child_process.spawn(program, [...options, script, `${port}`, displayWindowId], { stdio: "inherit" });
    };

    private startJavaScript = (port: number, script: string): Worker => {
        const displayWindowId = this.getDisplayWindowAgent().getId();
        Log.debug(`Create new Javascript thread on display window ${displayWindowId}`);
        return new Worker(script, {
            workerData: {
                mainProcessId: "0",
                displayWindowId: displayWindowId,
                port: port,
                script: script,
            },
        });
    };

    private showScriptError = (script: string, error: unknown) => {
        Log.error(error);
        this.getDisplayWindowAgent().showError([`Failed to execute command "${script}"`], [`${error}`]);
    };

    /** Only if it is still the present one: a stopped script may end after the next one was started. */
    private forgetThread = (thread: type_scriptThread) => {
        if (this._webSocketClientThread === thread) {
            this._webSocketClientThread = undefined;
            this._windowAttachedScriptName = "";
            this._windowAttachedScriptPid = undefined;
        }
    };

    terminateWebSocketClientThread = () => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        // the next script is not connected yet, it is started afterwards
        displayWindowAgent.getWindowAgentsManager().getMainProcess().getWsPvServer().closeConnections(displayWindowAgent.getId());
        const thread = this._webSocketClientThread;
        if (thread === undefined) {
            Log.debug("There was no worker thread for WebSocket client");
            return;
        }
        Log.debug(`Terminate websocket client thread for display window ${displayWindowAgent.getId()}`);
        if (thread instanceof Worker) {
            thread.terminate();
        } else {
            thread.kill();
        }
        this.forgetThread(thread);
    };

    getWindowAttachedScriptName = () => {
        return this._windowAttachedScriptName;
    };

    getWindowAttachedScriptPid = () => {
        return this._windowAttachedScriptPid;
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };

}
