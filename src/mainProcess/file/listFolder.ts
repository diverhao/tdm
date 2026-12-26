import * as fs from "fs";
import path from "path";
import { Log } from "../../common/Log";

interface FolderItem {
    /** only the name, without the folder */
    name: string;
    type: "file" | "folder";
    /** in bytes */
    size: number;
    /** in milliseconds since 1970 */
    timeModified: number;
}

/** Few enough to leave room for other file requests, and still fast on a network disk. */
const ITEMS_AT_A_TIME = 32;

async function describeItem(folderPath: string, name: string): Promise<FolderItem | undefined> {
    const fullPath = path.join(folderPath, name);
    try {
        // a link without a target is described by the link itself
        const stats = await fs.promises.stat(fullPath).catch(() => fs.promises.lstat(fullPath));
        return {
            name,
            type: stats.isDirectory() ? "folder" : "file",
            size: stats.size,
            timeModified: stats.mtime.getTime(),
        };
    } catch (e) {
        // removed since the folder was read, or not readable
        Log.warn(`Skip ${fullPath} in the folder listing`, e);
        return undefined;
    }
}

/**
 * The files and folders in a folder, in the order of the file system.
 *
 * @throws when the folder itself cannot be read. An item that cannot be read is left out.
 */
export async function listFolder(folderPath: string): Promise<FolderItem[]> {
    const names = await fs.promises.readdir(folderPath);
    const result: FolderItem[] = [];
    for (let start = 0; start < names.length; start += ITEMS_AT_A_TIME) {
        const items = await Promise.all(names.slice(start, start + ITEMS_AT_A_TIME).map(name => describeItem(folderPath, name)));
        result.push(...items.filter(item => item !== undefined));
    }
    return result;
}
