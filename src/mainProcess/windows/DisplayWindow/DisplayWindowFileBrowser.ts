import { IpcDispWinToMainProc, IpcMainProcToDispWin } from "../../../common/types/IpcEventArgType";
import * as fs from "fs";
import * as os from "os";
import path from "path";
import { Log } from "../../../common/Log";
import { DisplayWindowAgent } from "./DisplayWindowAgent";
import { FileReader } from "../../file/FileReader";
import { isFileAllowed } from "../../file/fileAccess";
import { listFolder } from "../../file/listFolder";

type type_fileBrowserCommand = IpcDispWinToMainProc["file-browser-command"];

/** A case-insensitive volume can find the source itself under the requested spelling. */
function isCaseOnlyRename(from: string, to: string, destination: fs.BigIntStats): boolean {
    const oldName = path.basename(from);
    const newName = path.basename(to);
    if (path.dirname(from) !== path.dirname(to) || oldName === newName || oldName.toLowerCase() !== newName.toLowerCase()) {
        return false;
    }
    const source = fs.lstatSync(from, { bigint: true });
    if (source.ino !== destination.ino || source.dev !== destination.dev) {
        return false;
    }
    if (source.ino !== 0n && (source.isDirectory() || source.nlink === 1n)) {
        return true;
    }
    // Hard links share an ID and some network disks have no IDs. Check the actual names in those cases.
    const names = fs.readdirSync(path.dirname(from));
    return names.includes(oldName) && !names.includes(newName);
}

/**
 * Handles the requests of the FileBrowser widgets in a display window.
 */
export class DisplayWindowFileBrowser {
    private readonly _displayWindowAgent: DisplayWindowAgent;
    // the last request of each widget to read a folder
    private readonly _lastFolderReads = new Map<string, symbol>();

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    // ------------------- folder content ------------------

    /** Two folders are read at the same time if the user does not wait. Only the last request of a widget gets a reply. */
    readFolder = async ({ widgetKey, folderPath, isForBookmark }: IpcDispWinToMainProc["fetch-folder-content"]): Promise<void> => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const request = Symbol();
        this._lastFolderReads.set(widgetKey, request);
        const reply = (result: Omit<IpcMainProcToDispWin["fetch-folder-content-reply"], "widgetKey" | "folderPath">) => {
            if (this._lastFolderReads.get(widgetKey) === request) {
                displayWindowAgent.sendFromMainProcess("fetch-folder-content-reply", { widgetKey, folderPath, ...result });
            }
        };
        const showFailure = (message: string) => {
            if (!isForBookmark) displayWindowAgent.showError([message]);
            reply({ folderContent: [], success: false });
        };

        // read what was checked: the system would resolve ".." after a link in another way
        const resolvedFolderPath = folderPath === "$HOME" ? os.homedir() : path.resolve(folderPath);
        if (!isFileAllowed(resolvedFolderPath, "read")) {
            showFailure(`You are not allowed to visit ${folderPath}.`);
            return;
        }

        try {
            const folderContent = await listFolder(resolvedFolderPath);
            reply({ resolvedFolderPath, folderContent });
        } catch (e) {
            if (this._lastFolderReads.get(widgetKey) !== request) {
                return;
            }
            Log.error(`Failed to read folder ${folderPath}`, e);
            showFailure(`Failed to read folder ${folderPath}.`);
        }
    };

    // ----------------------- preview ---------------------

    fetchThumbnail = async (message: IpcDispWinToMainProc["fetch-thumbnail"]) => {
        const mainProcess = this.getMainProcess();
        if (mainProcess.getMainProcessMode() !== "desktop") {
            return;
        }
        if (mainProcess.getProfiles().getSelectedProfile() === undefined) {
            Log.error("Profile not selected!");
            return;
        }
        const { widgetKey, tdlFileName } = message;
        const displayWindowId = this.getDisplayWindowAgent().getId();
        await this.getDisplayWindowAgent().getWindowAgentsManager().getTdlPreviewer().requestPreview({ displayWindowId, widgetKey, tdlFileName });
    };

    // ----------------------- commands --------------------

    executeFileBrowserCommand = (message: type_fileBrowserCommand) => {
        const handlers: Record<type_fileBrowserCommand["command"], (message: type_fileBrowserCommand) => void | Promise<void>> = {
            "change-item-name": this.executeChangeItemNameCommand,
            "create-tdl-file": this.executeCreateTdlFileCommand,
            "create-folder": this.executeCreateFolderCommand,
            "check-bookmark": this.checkBookmark,
        };

        return handlers[message["command"]](message);
    };

    /** A bookmark can be readable even when its parent folder cannot be listed. */
    private checkBookmark = async (message: type_fileBrowserCommand) => {
        const { fullFileName } = message;
        const stats = fullFileName !== undefined && path.isAbsolute(fullFileName) && isFileAllowed(fullFileName, "read")
            ? await fs.promises.stat(fullFileName).catch(() => undefined)
            : undefined;
        if (stats === undefined) {
            this.sendFileBrowserCommandResult(message, false);
            return;
        }
        this.getDisplayWindowAgent().sendFromMainProcess("file-browser-command-reply", {
            ...message, success: true, bookmarkType: stats.isDirectory() ? "folder" : "file",
        });
    };

    /**
     * Create or rename an item, and tell the widget how it went.
     *
     * @param paths absolute and resolved, all that the operation changes
     */
    private changeFileSystem = (message: type_fileBrowserCommand, paths: string[], failureMessage: string, operation: () => void) => {
        try {
            for (const fileOrFolder of paths) {
                if (!path.isAbsolute(fileOrFolder)) {
                    throw new Error(`${fileOrFolder} is not an absolute path`);
                }
                if (!isFileAllowed(fileOrFolder, "write")) {
                    throw new Error(`You are not allowed to ${message["command"].replaceAll("-", " ")} for ${fileOrFolder}.`);
                }
            }
            operation();
            this.sendFileBrowserCommandResult(message, true);
        } catch (error) {
            Log.error(failureMessage, error);
            this.getDisplayWindowAgent().showError([failureMessage, `Reason: ${error}`]);
            this.sendFileBrowserCommandResult(message, false);
        }
    };

    private executeChangeItemNameCommand = (message: type_fileBrowserCommand) => {
        const { folder, oldName, newName } = message;
        if (folder === undefined || oldName === undefined || newName === undefined) {
            return;
        }

        const fullOldFileName = path.join(folder, oldName);
        const fullNewFileName = path.join(folder, newName);
        this.changeFileSystem(message, [fullOldFileName, fullNewFileName], `Failed to change file name from ${oldName} to ${newName}`, () => {
            // a link without a target counts, too
            const destination = fs.lstatSync(fullNewFileName, { bigint: true, throwIfNoEntry: false });
            if (destination !== undefined && !isCaseOnlyRename(fullOldFileName, fullNewFileName, destination)) {
                throw new Error(`File ${fullNewFileName} already exists`);
            }
            fs.renameSync(fullOldFileName, fullNewFileName);
        });
    };

    private executeCreateTdlFileCommand = (message: type_fileBrowserCommand) => {
        if (message["fullFileName"] === undefined) {
            return;
        }

        const fullFileName = path.normalize(message["fullFileName"]);
        this.changeFileSystem(message, [fullFileName], `Failed to create file ${fullFileName}`, () => {
            // the widget chose a free name from its listing, but the file may have been created since
            fs.writeFileSync(fullFileName, JSON.stringify(FileReader.getBlankWhiteTdl(), null, 4), { flag: "wx" });
        });
    };

    private executeCreateFolderCommand = (message: type_fileBrowserCommand) => {
        if (message["fullFolderName"] === undefined) {
            return;
        }

        const fullFolderName = path.normalize(message["fullFolderName"]);
        this.changeFileSystem(message, [fullFolderName], `Failed to create folder ${fullFolderName}`, () => {
            fs.mkdirSync(fullFolderName);
        });
    };

    private sendFileBrowserCommandResult = (message: type_fileBrowserCommand, success: boolean) => {
        this.getDisplayWindowAgent().sendFromMainProcess("file-browser-command-reply", {
            ...message,
            success: success,
        });
    };

    getDisplayWindowAgent = () => {
        return this._displayWindowAgent;
    };

    private getMainProcess = () => {
        return this.getDisplayWindowAgent().getWindowAgentsManager().getMainProcess();
    };
}
