import { getParentFolder, isAbsoluteFilePath, joinFilePath } from "../../../common/filePath";
import type { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import { Log } from "../../../common/Log";
import { g_widgets1 } from "../../global/GlobalVariables";
import type { Terminal } from "./Terminal";
import type { type_Terminal_job } from "./TerminalCommands";

type type_fileRequest = IpcDispWinToMainProc["terminal-command"]["command"];

/** What is used of the fs.Stats of a file. Its dates are not in the reply, only their numbers. */
type type_fileStats = { mode: number, uid: number, gid: number, size: number, mtimeMs?: number };

type type_userInfo = { uid?: number, username?: string };

/** The answer to each request comes after one round trip, so many are sent together. */
const REQUESTS_AT_A_TIME = 32;

/** Long enough for a slow network disk, on which the requests that are sent together wait for each other. */
const REQUEST_TIMEOUT_SECONDS = 5;

const colorName = (name: string, isFolder: boolean) => {
    if (isFolder) {
        return `\x1b[1;32m${name}\x1b[0;37m`;
    } else if (name.endsWith(".tdl") || name.endsWith(".edl")) {
        return `\x1b[1;31m${name}\x1b[0;37m`;
    } else {
        return name;
    }
};

/** Text with an OSC 8 hyperlink. */
const linkText = (target: string, text: string) => `\x1b]8;;${target}\x07${text}\x1b]8;;\x07`;

const isFolder = (stats: type_fileStats) => (stats.mode & 0o170000) === 0o040000;

/** The name of a file in a listing. Folders and displays can be clicked. */
const linkFile = (name: string, fullName: string, stats: type_fileStats) => {
    const coloredName = colorName(name, isFolder(stats));
    if (isFolder(stats)) {
        return linkText(`[dir]${fullName}`, coloredName);
    }
    return coloredName === name ? name : linkText(`[tdl]${fullName}`, coloredName);
};

const formatSize = (size: number) => {
    if (size < 1024) {
        return `${size}B`;
    } else if (size < 1024 ** 2) {
        return `${Math.round(size / 1024)}K`;
    } else if (size < 1024 ** 3) {
        return `${Math.round(size / 1024 ** 2)}M`;
    } else {
        return `${Math.round(size / 1024 ** 3)}G`;
    }
};

/** For example "rw-r--r--  1h7  20    67K  Oct 26 2026 12:55:10" */
const formatStats = ({ mode, uid, gid, size, mtimeMs }: type_fileStats, user: type_userInfo) => {
    const permissions = [..."rwxrwxrwx"].map((letter, ii) => ((mode >> (8 - ii)) & 1) === 1 ? letter : "-").join("");
    const userName = uid === user.uid ? user.username : uid;
    const time = mtimeMs === undefined ? "" : new Date(mtimeMs).toString().split(/\s+/).slice(1, 5).join(" ");
    return `${permissions}  ${userName}  ${gid}  ${formatSize(size).padStart(5)}  ${time}`;
};

/**
 * The files that a Terminal works with: the current folder, the file requests to the main process
 * and the listings that are made of the answers.
 */
export class TerminalFiles {
    private readonly _terminal: Terminal;
    /** Empty until the folder of the display or the home folder is known. */
    private _currentDir: string = "";
    private _isWaitingForHomeDir: boolean = false;

    constructor(terminal: Terminal) {
        this._terminal = terminal;
    }

    // ---------------------- requests to the main process ----------------------

    /** The answer of the main process, `undefined` if the request failed. */
    private request = async (command: type_fileRequest, args: string[] = []): Promise<any> => {
        const ios = this._terminal.getIos();
        const ioId = ios.addIo(command, REQUEST_TIMEOUT_SECONDS);
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        displayWindowClient.getIpcManager().sendFromRendererProcess("terminal-command", {
            displayWindowId: displayWindowClient.getWindowId(),
            // bounce back
            widgetKey: this._terminal.getWidgetKey(),
            ioId: ioId,
            // command
            command: command,
            args: args,
        });
        try {
            const result = await ios.getIoPromise(ioId);
            if (result === undefined || result.length < 1) {
                Log.error("Terminal command", command, ...args, "failed");
                return undefined;
            }
            return result[0];
        } catch {
            // no answer in time, or the terminal was removed
            return undefined;
        }
    };

    getHomeDir = async (): Promise<string> => {
        return await this.request("os.homedir") ?? "";
    };

    isDirectory = async (fullName: string): Promise<boolean | undefined> => {
        return this.request("fs.isDirectory", [fullName]);
    };

    readDir = async (fullName: string): Promise<string[] | undefined> => {
        return this.request("fs.readdir", [fullName]);
    };

    private getStats = async (fullName: string): Promise<type_fileStats | undefined> => {
        return this.request("fs.stat", [fullName]);
    };

    private getUserInfo = async (): Promise<type_userInfo> => {
        return await this.request("os.userInfo") ?? {};
    };

    // ------------------------------ current folder -----------------------------

    getCurrentDir = () => {
        return this._currentDir;
    };

    setCurrentDir = (newDir: string) => {
        this._currentDir = newDir;
    };

    /** Start in the folder of the display, or in the home folder if the display has no file. Invoked at each render. */
    initCurrentDir = async () => {
        const displayWindowClient = g_widgets1.getRoot().getDisplayWindowClient();
        if (this._currentDir !== "" || this._isWaitingForHomeDir) {
            return;
        }
        const tdlFileName = displayWindowClient.getTdlFileName();
        if (isAbsoluteFilePath(tdlFileName)) {
            this._currentDir = getParentFolder(tdlFileName);
            return;
        }
        if (displayWindowClient.getMainProcessMode() !== "desktop") {
            return;
        }
        this._isWaitingForHomeDir = true;
        const homeDir = await this.getHomeDir();
        this._isWaitingForHomeDir = false;
        // the user may have chosen a folder in the meantime
        if (this._currentDir === "") {
            this._currentDir = homeDir;
        }
    };

    /** The full name of a file that was typed in the terminal. */
    resolve = (fileName: string) => {
        return isAbsoluteFilePath(fileName) ? fileName : joinFilePath(this._currentDir, fileName);
    };

    /** Split a file name into its folder, including the last "/", and the rest. On Windows "\" is the same as "/". */
    splitName = (fileName: string) => {
        const isWindows = isAbsoluteFilePath(this._currentDir) && !this._currentDir.startsWith("/");
        const name = fileName.split(isWindows ? /[\\/]/ : "/").pop() ?? "";
        return { folder: fileName.slice(0, fileName.length - name.length), name };
    };

    // ------------------------------- listings ------------------------------------

    /**
     * Print one line for each of the names, in their order. Names that cannot be described are left out.
     */
    private printLines = async (
        names: string[],
        describe: (name: string) => Promise<string | undefined>,
        job: type_Terminal_job
    ) => {
        for (let start = 0; start < names.length && !job.cancelled; start += REQUESTS_AT_A_TIME) {
            const lines = await Promise.all(names.slice(start, start + REQUESTS_AT_A_TIME).map(describe));
            job.print(lines.filter((line) => line !== undefined).map((line) => `${line}\r\n`).join(""));
        }
    };

    /** Print the names that fit to the beginning that the user has typed. */
    printMatches = (folder: string, names: string[], job: type_Terminal_job) => {
        return this.printLines(names, async (name) => {
            const isDirectory = await this.isDirectory(joinFilePath(folder, name));
            return isDirectory === undefined ? undefined : colorName(name, isDirectory);
        }, job);
    };

    /**
     * Print the content of a folder, or one file.
     *
     * @param fullName folder or file
     * @param isLong with permissions, owner, group, size and time of the last change
     */
    list = async (fullName: string, isLong: boolean, job: type_Terminal_job) => {
        const stats = await this.getStats(fullName);
        if (stats === undefined) {
            job.print(isLong ? "File or folder read error: cannot read file stats" : "File or folder read error.");
            return;
        }

        const user = isLong && !job.cancelled ? await this.getUserInfo() : {};
        if (job.cancelled) {
            return;
        }
        const describe = (name: string, fullFileName: string, fileStats: type_fileStats) => {
            const link = linkFile(name, fullFileName, fileStats);
            return isLong ? `${formatStats(fileStats, user)}  ${link}` : link;
        };

        if (!isFolder(stats)) {
            job.print(`${describe(this.splitName(fullName).name, fullName, stats)}\r\n`);
            return;
        }

        const names = await this.readDir(fullName);
        if (names === undefined) {
            job.print("File or folder read error.");
            return;
        }
        job.print(`${linkText(`[dir]${fullName}`, "[.]")}\r\n`);
        job.print(`${linkText(`[dir]${joinFilePath(fullName, "..")}`, "[..]")}\r\n`);
        await this.printLines(names, async (name) => {
            const fullFileName = joinFilePath(fullName, name);
            const fileStats = await this.getStats(fullFileName);
            return fileStats && describe(name, fullFileName, fileStats);
        }, job);
    };
}
