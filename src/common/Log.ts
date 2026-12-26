export enum type_log_levels {
    "trace",
    "debug",
    "info",
    "warn",
    "error",
    "fatal",
};

/**
 * Let the errors forget the objects in their stack traces.
 *
 * An error holds the objects of all functions in its stack trace, for example a whole display, until the trace is read
 * for the first time. The console of a page keeps the last 1000 messages.
 */
const readStackTraces = (args: unknown[]) => args.map(arg => arg instanceof Error ? arg.stack : undefined);

export type type_logLineListener = (type: type_log_levels, timeMsSinceEpoch: number, args: unknown[]) => void;

/**
 * A simple logger for main process and renderer process
 * 
 * All methods are static
 * 
 * 6 log levels:
 *  - trace
 *  - debug
 *  - info
 *  - warn
 *  - error
 *  - fatal
 * 
 * The log level can be set in command line startup option: --log-level ...
 * 
 * We can set to print the stack trace for all logs by presenting the --log-stack-trace option in command line
 * 
 * Format:
 * [2024-07-04 15:23:15.123] [info] Something has happened
 */
export class Log {
    private static _logLevel: type_log_levels = type_log_levels.info;
    private static _useStackTrace: boolean = false;

    private static _inBrowser: boolean = typeof window !== "undefined" && typeof window.document !== "undefined";

    private static t0: number = performance.now();

    // gets each line that is printed, undefined if there is no Log Viewer
    private static _lineListener: type_logLineListener | undefined = undefined;

    static printLog = (type: type_log_levels, ...args: any) => {

        let logMeta = "";

        if (this.isInBrowser()) {
            // in renderer process
            // [time since window created] [log level] [...args]
            const timeSinceStartup = performance.now() - this.t0;
            logMeta = `[${timeSinceStartup}] [${type_log_levels[type]}]`;
            readStackTraces(args);
        } else {
            // in main process
            // [time stamp] [log level] [...args]
            const timeMsSinceEpoch = Date.now();
            const timeStr = new Date(timeMsSinceEpoch).toISOString();
            logMeta = `[${timeStr}] [${type_log_levels[type]}]`;
        }

        if (this.getUseStackTrace()) {
            console.trace(logMeta, ...args);
        } else {
            console.log(logMeta, ...args);
        }
        this._lineListener?.(type, Date.now(), args);
    }

    static fatal = (...args: any[]) => {
        if (type_log_levels.fatal >= this.getLogLevel()) {
            this.printLog(type_log_levels.fatal, ...args)
        }
    };

    static error = (...args: any[]) => {
        if (type_log_levels.error >= this.getLogLevel()) {
            this.printLog(type_log_levels.error, ...args)
        }
    };

    static warn = (...args: any[]) => {
        if (type_log_levels.warn >= this.getLogLevel()) {
            this.printLog(type_log_levels.warn, ...args)
        }
    };

    static info = (...args: any[]) => {
        if (type_log_levels.info >= this.getLogLevel()) {
            this.printLog(type_log_levels.info, ...args)
        }
    };

    static debug = (...args: any[]) => {
        if (type_log_levels.debug >= this.getLogLevel()) {
            this.printLog(type_log_levels.debug, ...args)
        }
    };

    static trace = (...args: any[]) => {
        if (type_log_levels.trace >= this.getLogLevel()) {
            this.printLog(type_log_levels.trace, ...args)
        }
    };

    // ---------------- getters and setters -----------------

    static getLogLevel = () => {
        return this._logLevel;
    }

    static setLogLevel = (newLevel: type_log_levels) => {
        this._logLevel = newLevel;
    }

    static getUseStackTrace = () => {
        return this._useStackTrace;
    }

    static setUseStackTrace = (use: boolean) => {
        this._useStackTrace = use;
    }

    static setLineListener = (listener: type_logLineListener | undefined) => {
        this._lineListener = listener;
    }

    static isInBrowser = () => {
        return this._inBrowser;
    }
}
