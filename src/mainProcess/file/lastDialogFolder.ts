import { app } from "electron";
import * as fs from "fs";
import path from "path";
import { Log } from "../../common/Log";
import { withTimeLimit } from "../global/withTimeLimit";

/**
 * @packageDocumentation
 *
 * A native file dialog begins in the folder where the user has chosen a file last, in any window of TDM.
 *
 * Electron begins in the Downloads folder if it gets no folder, so the operating system cannot do this any more. It also
 * knew the folder after TDM was started again. That is why the folder is stored, in the folder for the user data of TDM.
 */

const TIME_LIMIT_MS = 2000;

let lastFolder: string | undefined = undefined;

// The folders that are being looked up. Each lookup on a disk that does not answer keeps one of the few threads that read all
// files, so there is never a second one.
const lookups: Map<string, Promise<boolean>> = new Map();

const getStorageFile = () => path.join(app.getPath("userData"), "last-dialog-folder.txt");

/**
 * @param fileName the file or the folder that the user has chosen
 */
export const rememberDialogFolder = (fileName: string): void => {
    lastFolder = path.dirname(fileName);
    try {
        fs.writeFileSync(getStorageFile(), lastFolder);
    } catch (e) {
        // only the next TDM does not know it
        Log.info("Cannot store the folder of the last file dialog", e);
    }
};

const isFolder = (folder: string): Promise<boolean> => {
    const lookup = lookups.get(folder)
        ?? fs.promises.stat(folder).then((stats) => stats.isDirectory()).finally(() => lookups.delete(folder));
    lookups.set(folder, lookup);
    return lookup;
};

/**
 * @param suggestedName a full name, only the name of a file, or "" if the dialog suggests nothing
 *
 * @returns the `defaultPath` of the dialog. Without a usable last folder it is the suggested name.
 */
export const getDialogPath = async (suggestedName: string): Promise<string> => {
    if (path.isAbsolute(suggestedName)) {
        return suggestedName;
    }
    try {
        const folder = lastFolder ?? await withTimeLimit(fs.promises.readFile(getStorageFile(), "utf-8"), TIME_LIMIT_MS, "Reading the last folder");
        // Electron looks for the folder, too, and all displays would stand still if its disk does not answer
        const canBeUsed = await withTimeLimit(isFolder(folder), TIME_LIMIT_MS, `Looking for ${folder}`);
        return canBeUsed ? path.join(folder, suggestedName) : suggestedName;
    } catch (e) {
        Log.debug("The file dialog does not begin in the last folder", e);
        return suggestedName;
    }
};
