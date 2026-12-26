import { IpcDispWinToMainProc } from "../../../common/types/IpcEventArgType";
import * as fs from "fs";
import * as os from "os";
import path from "path";
import { Log } from "../../../common/Log";
import { DisplayWindowAgent } from "./DisplayWindowAgent";
import { FileReader } from "../../file/FileReader";
import { isFileAllowed } from "../../file/fileAccess";
import { listFolder } from "../../file/listFolder";

type type_fileBrowserCommand = IpcDispWinToMainProc["file-browser-command"];

/**
 * Handles the requests of the FileBrowser widgets in a display window.
 */
export class DisplayWindowFileBrowser {
    private readonly _displayWindowAgent: DisplayWindowAgent;

    constructor(displayWindowAgent: DisplayWindowAgent) {
        this._displayWindowAgent = displayWindowAgent;
    }

    // ------------------- folder content ------------------

    readFolder = async ({ widgetKey, folderPath }: IpcDispWinToMainProc["fetch-folder-content"]): Promise<void> => {
        const displayWindowAgent = this.getDisplayWindowAgent();
        const showFailure = (message: string) => {
            displayWindowAgent.showError([message]);
            displayWindowAgent.sendFromMainProcess("fetch-folder-content-reply", { widgetKey, folderPath, folderContent: [], success: false });
        };

        // read what was checked: the system would resolve ".." after a link in another way
        const resolvedFolderPath = folderPath === "$HOME" ? os.homedir() : path.resolve(folderPath);
        if (!isFileAllowed(resolvedFolderPath, "read")) {
            showFailure(`You are not allowed to visit ${folderPath}.`);
            return;
        }

        try {
            const folderContent = await listFolder(resolvedFolderPath);
            displayWindowAgent.sendFromMainProcess("fetch-folder-content-reply", { widgetKey, folderPath, resolvedFolderPath, folderContent });
        } catch (e) {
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
        const handlers: Record<type_fileBrowserCommand["command"], (message: type_fileBrowserCommand) => void> = {
            "change-item-name": this.executeChangeItemNameCommand,
            "create-tdl-file": this.executeCreateTdlFileCommand,
            "create-folder": this.executeCreateFolderCommand,
        };

        handlers[message["command"]](message);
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
            if (fs.existsSync(fullNewFileName)) {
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
