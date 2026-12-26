import { spawn } from "child_process";
import { IpcDispWinToMainProc } from "../../common/types/IpcEventArgType";
import { Log } from "../../common/Log";
import { DisplayWindowAgent } from "../windows/DisplayWindow/DisplayWindowAgent";
import type { MainProcess } from "./MainProcess";
import { splitCommand } from "./splitCommand";

export class Rpc {
    private readonly _mainProcess: MainProcess;

    constructor(mainProcess: MainProcess) {
        this._mainProcess = mainProcess;
    }

    executeCommand = (data: IpcDispWinToMainProc["execute-command"]) => {
        try {
            const [program, ...programArgs] = splitCommand(data["command"]);
            if (program === undefined) {
                throw new Error("The command is empty");
            }

            // TDM never writes to the program, without stdin a program that reads it ends instead of waiting forever
            const childProcess = spawn(program, programArgs, { stdio: ["ignore", "pipe", "pipe"] });

            childProcess.stdout.on("data", (stdout) => {
                Log.info(`stdout: ${stdout}`);
            });

            childProcess.stderr.on("data", (stderr) => {
                Log.info(`stderr: ${stderr}`);
            });

            childProcess.on("close", (code) => {
                Log.info(`child process exited with code ${code}`);
            });

            childProcess.on("error", (error) => {
                this.showExecuteCommandError(data, error);
            });
        } catch (error) {
            this.showExecuteCommandError(data, error);
        }
    };

    private showExecuteCommandError = (data: IpcDispWinToMainProc["execute-command"], error: unknown) => {
        const displayWindowAgent = this.getMainProcess().getWindowAgentsManager().getAgent(data["displayWindowId"]);
        if (displayWindowAgent instanceof DisplayWindowAgent) {
            displayWindowAgent.showError([`Failed to execute command "${data["command"]}"`], [`${error}`]);
        }
    };

    getMainProcess = () => {
        return this._mainProcess;
    };
}
