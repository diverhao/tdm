import * as fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";

/** The new file cannot take the place of the old one, but the old one can still be written: missing rights, or a disk without this function. */
const writeInPlaceErrors = ["EPERM", "EACCES", "EBUSY", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EINVAL", "EXDEV"];

/** Whether a file can be written, or created if it does not exist. */
export function canWriteFile(fileName: string): boolean {
    try {
        fs.accessSync(fs.existsSync(fileName) ? fileName : path.dirname(fileName), fs.constants.W_OK);
        return true;
    } catch {
        return false;
    }
}

/** The real path of a file that may be replaced by a new one, or `undefined` if it must be written in place. */
function findReplaceableFile(fileName: string): { realFileName: string, stats: fs.Stats } | undefined {
    if (!fs.existsSync(fileName)) return undefined;
    // follow a link, otherwise the link itself would be replaced. Only the native function treats ".." after a link as
    // the system does when it opens the file.
    const realFileName = fs.realpathSync.native(fileName);
    const stats = fs.statSync(realFileName);
    // a new file would lose the other names or the owner of the old one
    if (!stats.isFile() || stats.nlink > 1 || (process.getuid !== undefined && stats.uid !== process.getuid())) return undefined;
    try {
        fs.accessSync(path.dirname(realFileName), fs.constants.W_OK);
    } catch {
        return undefined;
    }
    return { realFileName, stats };
}

/**
 * Remember a file before its contents are compared, for writeFileSafely().
 *
 * @returns a function that throws if somebody has written to the file since then
 */
export function rememberFile(fileName: string): () => void {
    const getState = () => {
        const stats = fs.statSync(fileName, { throwIfNoEntry: false });
        return `${stats?.mtimeMs} ${stats?.size}`;
    };
    const state = getState();
    return () => {
        if (getState() !== state) throw new Error(`File ${fileName} was changed by another program at the same moment.`);
    };
}

/**
 * Write a file without losing its old contents if the write fails midway, e.g. because the disk is full
 * or TDM is killed: the new contents go to a temporary file beside it, which then takes over the name.
 *
 * Files that cannot be replaced without a side effect are written in place.
 *
 * @param requireUnchanged see rememberFile(). It takes some time to write a large file to the disk, so this is checked last.
 *
 * @throws when the file cannot be written. The old contents are then still there, unless the file was written in place.
 */
export function writeFileSafely(fileName: string, contents: string, encoding: BufferEncoding = "utf-8", requireUnchanged?: () => void): void {
    const target = findReplaceableFile(fileName);
    if (target === undefined) {
        requireUnchanged?.();
        fs.writeFileSync(fileName, contents, encoding);
        return;
    }
    const { realFileName, stats } = target;
    // replacing needs no write permission on the file itself, so ask for it
    fs.accessSync(realFileName, fs.constants.W_OK);

    const temporaryFileName = path.join(path.dirname(realFileName), `.tdm-${uuidv4()}.tmp`);
    let isReplaced = false;
    try {
        const file = fs.openSync(temporaryFileName, "wx", stats.mode & 0o7777);
        try {
            fs.writeFileSync(file, contents, encoding);
            fs.fsyncSync(file);
        } finally {
            fs.closeSync(file);
        }
        requireUnchanged?.();
        isReplaced = takeOver(temporaryFileName, realFileName, stats);
    } finally {
        if (!isReplaced) fs.rmSync(temporaryFileName, { force: true });
    }

    if (!isReplaced) fs.writeFileSync(realFileName, contents, encoding);
}

/** Give the new file the group and mode of the old one, and its name. */
function takeOver(newFileName: string, oldFileName: string, { uid, gid, mode }: fs.Stats): boolean {
    try {
        if (fs.statSync(newFileName).gid !== gid) fs.chownSync(newFileName, uid, gid);
        fs.chmodSync(newFileName, mode & 0o7777);
        fs.renameSync(newFileName, oldFileName);
        return true;
    } catch (e) {
        // for example a group that the user has left, or a file that another Windows program holds open
        if (writeInPlaceErrors.includes((e as NodeJS.ErrnoException).code ?? "")) return false;
        // the disk may be broken or full, then writing in place would only destroy the old contents
        throw e;
    }
}
