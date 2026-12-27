import path from "path";
import { MainProcess } from "../mainProcess/MainProcess";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import { Worker } from 'worker_threads';
import { Log } from "../../common/Log";
import type { type_conversionReport } from "./FileReader";

type type_conversion = {
    src: string,
    dest: string,
    depth: number,
    /** the File Converter that gets the results */
    displayWindowId: string,
    widgetKey: string,
};

// a message box has no room for more
const maxShownProblems = 10;

/**
 * Runs the program of the File Converter in a thread, one at a time, and passes its reports on to the window that has
 * started it.
 */
export class EdlFileConverterThread {
    private readonly _mainProcess: MainProcess;
    private _thread: Worker | undefined = undefined;
    // the window that has started the thread
    private _displayWindowId: string = "";

    constructor(mainProcess: MainProcess) {
        this._mainProcess = mainProcess;
    }

    startThread = (options: type_conversion) => {
        if (this.getThread() !== undefined) {
            this.sendFinished(options, "failed");
            this.getDisplayWindowAgent(options)?.showError([`There is already a file converter session running.`, "TDM can only run one file converter at a time"]);
            return;
        }

        const worker = new Worker(path.join(__dirname, '../helpers/EdlFileConverterThread.js'), {
            workerData: options,
            stdout: true, // Ignore stdout
            stderr: true, // Ignore stderr
        });
        this._thread = worker;
        this._displayWindowId = options["displayWindowId"];

        let numFiles = 0;
        const problems: string[] = [];
        // these are converted, but TDM does not have everything in them
        const incompleteFiles: string[] = [];

        worker.on('message', (message: type_conversionReport | { type: "all-files-conversion-finished" }) => {
            if (this.getThread() !== worker) {
                // it was stopped
                return;
            }
            const displayWindowAgent = this.getDisplayWindowAgent(options);
            if (displayWindowAgent === undefined) {
                this.stopThread("File converter window closed");
                return;
            }
            if (message["type"] === "all-files-conversion-finished") {
                this.stopThread("All files converted, quit file converter thread");
                this.sendFinished(options, problems.length === 0 ? "success" : "failed");
                this.showResult(displayWindowAgent, numFiles, problems, incompleteFiles);
                return;
            }
            const { reason, missingParts = [], ...result } = message;
            if (result["type"] === "one-file-conversion-finished") {
                numFiles++;
                if (reason !== undefined) {
                    problems.push(`${result["srcFileName"]}: ${reason}`);
                } else if (missingParts.length > 0) {
                    incompleteFiles.push(`${result["srcFileName"]}: ${missingParts.slice(0, maxShownProblems).join("; ")}`);
                }
            }
            displayWindowAgent.sendFromMainProcess("file-converter-command-reply", { ...result, widgetKey: options["widgetKey"] });
        });

        worker.on('error', (error) => {
            Log.error('File converter thread error:', error);
            if (this.getThread() !== worker) {
                return;
            }
            this.stopThread("Error in file converter thread");
            this.sendFinished(options, "failed");
            this.getDisplayWindowAgent(options)?.showError([`File converter tool quits unexpectedly.`], [`${error}`]);
        });
    }

    stopThread = (reason: string = "") => {
        Log.debug("File converter thread stopped:", reason);
        this.getThread()?.terminate();
        this._thread = undefined;
    }

    /** The user has clicked the Stop button in this window. Another window may have started the thread meanwhile. */
    stopThreadOfWindow = (displayWindowId: string) => {
        if (this._displayWindowId === displayWindowId) {
            this.stopThread("User request to quit file converter thread");
        }
    }

    private showResult = (displayWindowAgent: DisplayWindowAgent, numFiles: number, problems: string[], incompleteFiles: string[]) => {
        if (problems.length > 0) {
            displayWindowAgent.showError([`${problems.length} of ${numFiles} files failed.`], problems.slice(0, maxShownProblems));
        } else if (numFiles === 0) {
            displayWindowAgent.showInfo([`There is no .edl, .bob, .plt or .stp file to convert.`]);
        } else if (incompleteFiles.length > 0) {
            displayWindowAgent.showInfo([
                `All files converted, but TDM does not have everything in ${incompleteFiles.length} of ${numFiles} files:`,
                ...incompleteFiles.slice(0, maxShownProblems),
            ]);
        } else {
            displayWindowAgent.showInfo([`All files successfully converted.`]);
        }
    }

    private sendFinished = (options: type_conversion, status: "success" | "failed") => {
        this.getDisplayWindowAgent(options)?.sendFromMainProcess("file-converter-command-reply", {
            type: "all-file-conversion-finished",
            status: status,
            widgetKey: options["widgetKey"],
        });
    }

    /** undefined if the window is closed */
    private getDisplayWindowAgent = (options: type_conversion): DisplayWindowAgent | undefined => {
        const agent = this.getMainProcess().getWindowAgentsManager().getAgent(options["displayWindowId"]);
        return agent instanceof DisplayWindowAgent ? agent : undefined;
    }

    getMainProcess = () => {
        return this._mainProcess;
    }

    getThread = () => {
        return this._thread;
    }
}
