import { inspect } from "util";
import { Log, type_log_levels } from "../../common/Log";
import type { type_logData } from "../../common/types/IpcEventArgType";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import type { MainProcess } from "./MainProcess";

/** Time between two messages to a Log Viewer, in ms */
const sendInterval = 200;
/** More lines than this in one interval cannot be read while they are running through, they are only counted. */
const maxLineCount = 500;
/** The Log Viewer shows a line in one row. */
const maxLineLength = 2000;

/**
 * Sends the new lines of the log to the Log Viewer widgets.
 *
 * The lines are collected only while there is a Log Viewer, and are sent in batches. What is logged while a batch
 * is being sent is left out, otherwise a problem with a Log Viewer would create a new line for each line.
 */
export class LogViewers {
    private readonly _mainProcess: MainProcess;
    // by window and widget, so that a page that is loaded again is still the same Log Viewer
    private readonly _viewers: Map<string, { displayWindowId: string, widgetKey: string }> = new Map();
    // the lines for the next batch, its timer is running if there are any
    private _lines: type_logData[] = [];
    private _sendTimer: NodeJS.Timeout | undefined = undefined;
    private _skippedLineCount: number = 0;
    private _isSending: boolean = false;

    constructor(mainProcess: MainProcess) {
        this._mainProcess = mainProcess;
    }

    add = (displayWindowId: string, widgetKey: string) => {
        const key = `${displayWindowId}/${widgetKey}`;
        if (!this._viewers.has(key) && this._lines.length > 0) {
            // these lines are older than the new viewer, they belong to the others
            this.send();
        }
        this._viewers.set(key, { displayWindowId, widgetKey });
        Log.setLineListener(this.collectLine);
    };

    remove = (displayWindowId: string, widgetKey: string) => {
        this._viewers.delete(`${displayWindowId}/${widgetKey}`);
        if (this._viewers.size === 0) {
            Log.setLineListener(undefined);
        }
    };

    private collectLine = (type: type_log_levels, timeMsSinceEpoch: number, args: unknown[]) => {
        if (this._isSending) {
            return;
        }
        if (this._lines.length >= maxLineCount) {
            this._skippedLineCount++;
            return;
        }
        if (this._lines.length === 0) {
            // the log does not keep TDM running
            this._sendTimer = setTimeout(this.send, sendInterval).unref();
        }
        this.addLine(type, timeMsSinceEpoch, args);
    };

    /**
     * The values are written as text at once, like in the terminal: they may change later, and not all of them
     * can be sent to a window.
     */
    private addLine = (type: type_log_levels, timeMsSinceEpoch: number, args: unknown[]) => {
        const text = args.map((arg) => typeof arg === "string" ? arg : inspect(arg, { breakLength: Infinity })).join(" ");
        this._lines.push({
            timeMsSinceEpoch: timeMsSinceEpoch,
            profileName: this._mainProcess.getProfiles().getSelectedProfileName(),
            type: type_log_levels[type] as keyof typeof type_log_levels,
            args: [text.length > maxLineLength ? text.slice(0, maxLineLength) + " ..." : text],
        });
    };

    private send = () => {
        clearTimeout(this._sendTimer);
        if (this._skippedLineCount > 0) {
            this.addLine(type_log_levels.warn, Date.now(), [`${this._skippedLineCount} more lines are not shown here, there are too many at once.`]);
        }
        const lines = this._lines;
        this._lines = [];
        this._skippedLineCount = 0;

        this._isSending = true;
        try {
            for (const { displayWindowId, widgetKey } of this._viewers.values()) {
                const displayWindowAgent = this._mainProcess.getWindowAgentsManager().getAgent(displayWindowId);
                if (!(displayWindowAgent instanceof DisplayWindowAgent)) {
                    // the window was closed
                    this.remove(displayWindowId, widgetKey);
                } else if (displayWindowAgent.getDisplayWindowIpc().isReadyForChannelData()) {
                    displayWindowAgent.sendFromMainProcess("new-log", { widgetKey: widgetKey, data: lines });
                }
            }
        } finally {
            this._isSending = false;
        }
    };
}
