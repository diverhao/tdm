import * as fs from "fs";
import * as os from "os";
import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { isFileAllowed } from "../../file/fileAccess";
import { DisplayWindowAgent } from "./DisplayWindowAgent";

export class DisplayWindowTerminal {
    private readonly _displayWindowAgent: DisplayWindowAgent;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    executeTerminalCommand = (data: IpcDispWinToMainProc["terminal-command"]) => {
        // the functions of node also take objects as file names, these cannot be checked
        const fileName: unknown = data["args"][0];
        if (data["command"].startsWith("fs.") && (typeof fileName !== "string" || !isFileAllowed(fileName, "read"))) {
            Log.error(`Refused ${data["command"]} for`, fileName);
            this.sendTerminalCommandResult(data, []);
            return;
        }

        if (data["command"] === "fs.readdir") {
            this.executeReadDirCommand(data);
            return;
        }

        if (data["command"] === "fs.stat") {
            this.executeStatCommand(data);
            return;
        }

        if (data["command"] === "fs.isDirectory") {
            this.executeIsDirectoryCommand(data);
            return;
        }

        this.sendTerminalCommandResult(data, this.getSynchronousCommandResult(data));
    };

    private executeReadDirCommand = (data: IpcDispWinToMainProc["terminal-command"]) => {
        const dirName = data["args"][0];
        fs.readdir(dirName, {}, (error, result) => {
            this.sendTerminalCommandResult(data, error ? [] : [result]);
        });
    };

    private executeStatCommand = (data: IpcDispWinToMainProc["terminal-command"]) => {
        const dirOrFileName = data["args"][0];
        fs.stat(dirOrFileName, {}, (error, result) => {
            this.sendTerminalCommandResult(data, error ? [] : [result]);
        });
    };

    private executeIsDirectoryCommand = (data: IpcDispWinToMainProc["terminal-command"]) => {
        const dirOrFileName = data["args"][0];
        fs.stat(dirOrFileName, (error, stats) => {
            this.sendTerminalCommandResult(data, error ? [] : [stats.isDirectory()]);
        });
    };

    private getSynchronousCommandResult = (data: IpcDispWinToMainProc["terminal-command"]): any[] => {
        if (data["command"] === "os.homedir") {
            return [os.homedir()];
        }
        if (data["command"] === "os.userInfo") {
            return [os.userInfo()];
        }
        return [];
    };

    /** An empty result means that the command failed. */
    private sendTerminalCommandResult = (data: IpcDispWinToMainProc["terminal-command"], result: any[]) => {
        this.getDisplayWindowAgent().sendFromMainProcess("terminal-command-result", {
            widgetKey: data["widgetKey"],
            ioId: data["ioId"],
            command: data["command"],
            result: result,
        });
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };
}
