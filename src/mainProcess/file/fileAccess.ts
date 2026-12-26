import * as fs from "fs";
import * as os from "os";
import path from "path";
import { isRemotePath } from "../../common/GlobalMethods";
import { isPathInside } from "../../common/isPathInside";
import type { Profile } from "../profile/Profile";

/**
 * Decides which files TDM reads and writes for a window.
 *
 * In desktop mode there is no limit, the operating system knows the user. In web mode every visitor can ask for any
 * file name, so only the files in these folders and their subfolders can be used:
 *
 *  - the File Browser bookmarks of the profile, for writing only those with write permission
 *  - the folders of the default displays, and the search paths for displays. A display can so refer to others.
 *    The home folder does not count, although each new profile has it as a search path: it is full of other files
 *
 * Whoever opens a file for a window must ask here, with the complete name that is going to be opened. The answer
 * depends on where the file really is: links are followed, and "..", upper and lower case do not matter.
 */

type type_fileAccess = "read" | "write";

type type_fileAccessLimit = {
    getProfile: () => Profile | undefined,
    /** This file has the password of the archive database, nobody can read or change it from a web page. */
    getProfilesFileName: () => string,
};

let fileAccessLimit: type_fileAccessLimit | undefined = undefined;

/**
 * @param limit undefined if all files can be used
 */
export const setFileAccessLimit = (limit: type_fileAccessLimit | undefined) => {
    fileAccessLimit = limit;
};

// -------------------------- profile --------------------------

/** $HOME and ${HOME} are the only macros in a search path. */
export const expandSearchPath = (searchPath: string): string => {
    return path.resolve(searchPath.replace("$HOME", os.homedir()).replace("${HOME}", os.homedir()));
};

const getEntry = (profile: Profile, entryName: string): unknown[] => {
    const entry: unknown = profile.getEntry("EPICS Custom Environment", entryName);
    return Array.isArray(entry) ? entry : [];
};

const getTexts = (profile: Profile, entryName: string): string[] => {
    return getEntry(profile, entryName).filter((item): item is string => typeof item === "string" && item.trim() !== "");
};

const getBookmarks = (profile: Profile): { name: string, isWritable: boolean }[] => {
    return getEntry(profile, "File Browser Bookmarks").flatMap((bookmark) => {
        const [name, permissionToWrite] = Array.isArray(bookmark) ? bookmark : [];
        const isWritable = typeof permissionToWrite === "string" && permissionToWrite.toLowerCase() === "yes";
        return typeof name === "string" && (path.isAbsolute(name) || isRemotePath(name)) ? [{ name, isWritable }] : [];
    });
};

/**
 * Where the default displays are, and the folders of the default displays and the search paths. All are real paths.
 */
const getDisplayPlaces = (profile: Profile): { files: string[], folders: string[] } => {
    const searchFolders = getTexts(profile, "Default Search Paths").filter((name) => !isRemotePath(name)).map(expandSearchPath);
    const defaultFiles = getTexts(profile, "Default TDL Files").filter((name) => !isRemotePath(name)).flatMap((name) => {
        const fullName = path.isAbsolute(name) ? name
            : searchFolders.map((folder) => path.join(folder, name)).find((candidate) => fs.existsSync(candidate));
        return fullName ?? [];
    });
    const files = resolveRealPaths(defaultFiles);
    const [homeFolder] = resolveRealPaths([os.homedir()]);
    const folders = [
        ...resolveRealPaths(defaultFiles.map((fileName) => path.dirname(fileName))),
        ...resolveRealPaths(searchFolders).filter((folder) => homeFolder === undefined || !isPathInside(folder, homeFolder)),
        // a default display may be a link to a file in another folder
        ...files.map((fileName) => path.dirname(fileName)),
    ];
    // The search path "./" is the whole disk for a service that was started in "/". That is never meant.
    return { files, folders: folders.filter((folder) => path.dirname(folder) !== folder) };
};

// --------------------------- paths ---------------------------

const isLink = (fileName: string): boolean => {
    return fs.lstatSync(fileName, { throwIfNoEntry: false })?.isSymbolicLink() === true;
};

/**
 * Where a file really is. All links are followed, in the same way as when the file is opened: ".." after a link is
 * the parent of the folder that the link points to. The names at the end that do not exist yet stay as they are.
 *
 * @returns undefined if the file cannot be reached
 */
const resolveRealPath = (fileName: string): string | undefined => {
    // on Windows "a.json::$DATA" is another name for a.json
    const isWindowsStream = process.platform === "win32" && fileName.slice(2).includes(":");
    if (fileName.trim() === "" || isWindowsStream) {
        return undefined;
    }
    let existing = path.isAbsolute(fileName) ? fileName : `${process.cwd()}${path.sep}${fileName}`;
    const newNames: string[] = [];
    for (; ;) {
        try {
            // the native function also returns the upper and lower case letters as they are on the disk
            return path.join(fs.realpathSync.native(existing), ...newNames);
        } catch (e) {
            const name = path.basename(existing);
            const parent = path.dirname(existing);
            const isMissing = (e as NodeJS.ErrnoException).code === "ENOENT";
            // to write to a link without a target creates a file at another place
            if (!isMissing || name === ".." || parent === existing || isLink(`${parent}${path.sep}${name}`)) {
                return undefined;
            }
            newNames.unshift(name);
            existing = parent;
        }
    }
};

const resolveRealPaths = (fileNames: string[]): string[] => {
    return fileNames.map(resolveRealPath).filter((fileName) => fileName !== undefined);
};

/**
 * Equal for all names of one file. Real paths can still differ: a file can have hard links, and on macOS
 * /System/Volumes/Data/Users is the same folder as /Users.
 */
const getFileId = (realPath: string): string => {
    try {
        const { dev, ino } = fs.statSync(realPath, { bigint: true });
        // some network disks have no numbers for their files
        return ino === 0n ? realPath : `${dev}:${ino}`;
    } catch {
        // it does not exist yet
        return realPath;
    }
};

/** For example the keys in .ssh, if the home folder is a search path. */
const isHidden = (folder: string, fileName: string): boolean => {
    return path.relative(folder, fileName).split(path.sep).some((name) => name.startsWith("."));
};

/**
 * @param place address of a folder with "/" at its end, or of a display in the folder
 */
const isInRemoteFolder = (place: string, fileName: string): boolean => {
    try {
        const folderUrl = new URL(".", place);
        const fileUrl = new URL(fileName);
        // URL resolves "..", but not when the slash is written as %2f
        const names = decodeURIComponent(fileUrl.pathname).split(/[\\/]/);
        return fileUrl.origin === folderUrl.origin && fileUrl.pathname.startsWith(folderUrl.pathname) && !names.includes("..");
    } catch {
        return false;
    }
};

const isRemoteFileAllowed = (profile: Profile, fileName: string): boolean => {
    const defaultFiles = getTexts(profile, "Default TDL Files").filter(isRemotePath);
    const folders = [...getBookmarks(profile).map(({ name }) => name), ...getTexts(profile, "Default Search Paths")].filter(isRemotePath);
    return defaultFiles.includes(fileName)
        || defaultFiles.some((defaultFile) => isInRemoteFolder(defaultFile, fileName))
        || folders.some((folder) => isInRemoteFolder(folder.endsWith("/") ? folder : `${folder}/`, fileName));
};

// ------------------------- decision --------------------------

/**
 * Whether a file or folder can be used for the windows, see the top of this file.
 *
 * This is TDM's point of view. It does not check the permission in the file system.
 *
 * @param fileName complete name. A relative one is meant from the folder where TDM was started, as in the file system
 */
export const isFileAllowed = (fileName: string, access: type_fileAccess): boolean => {
    if (fileAccessLimit === undefined) {
        return true;
    }
    const profile = fileAccessLimit.getProfile();
    if (profile === undefined) {
        return false;
    }
    if (isRemotePath(fileName)) {
        return access === "read" && isRemoteFileAllowed(profile, fileName);
    }

    const file = resolveRealPath(fileName);
    if (file === undefined) {
        return false;
    }
    // renaming a folder changes everything in it
    const changesOrIs = (other: string) => file === other || (access === "write" && isPathInside(file, other));
    const profilesFile = resolveRealPath(fileAccessLimit.getProfilesFileName());
    if (profilesFile !== undefined && (changesOrIs(profilesFile) || getFileId(file) === getFileId(profilesFile))) {
        return false;
    }

    let isReadOnly = false;
    for (const { name, isWritable } of getBookmarks(profile)) {
        const bookmark = resolveRealPath(name);
        if (bookmark === undefined) {
            continue;
        }
        if (isPathInside(bookmark, file)) {
            if (access === "read" || isWritable) {
                return true;
            }
            isReadOnly = true;
        } else if (!isWritable && changesOrIs(bookmark)) {
            isReadOnly = true;
        }
    }
    if (isReadOnly) {
        // a bookmark without write permission also protects the displays in it
        return false;
    }

    const { files, folders } = getDisplayPlaces(profile);
    if (access === "write" && folders.some((folder) => isPathInside(file, folder))) {
        // Nobody can rename these folders or what is around them: the default displays would be gone, or their names
        // would lead to another place.
        return false;
    }
    return files.includes(file) || folders.some((folder) => isPathInside(folder, file) && !isHidden(folder, file));
};

const refusalName = "NotAllowedError";

/**
 * @param shownName the name that the user knows, if it is not the complete one
 *
 * @returns the message for the user, `undefined` if the file can be used. It is the same whether the file exists or not.
 */
export const getFileRefusal = (fileName: string, access: type_fileAccess, shownName: string = fileName): string | undefined => {
    if (isFileAllowed(fileName, access)) {
        return undefined;
    }
    return access === "read"
        ? `You are not allowed to open ${shownName}. This web server only shows the files in its display folders and File Browser bookmarks.`
        : `You are not allowed to write ${shownName}. This web server only writes to its display folders and to File Browser bookmarks with write permission.`;
};

/**
 * @throws when the file cannot be used, see `isRefusal()`
 */
export const requireFileAccess = (fileName: string, access: type_fileAccess, shownName: string = fileName): void => {
    const refusal = getFileRefusal(fileName, access, shownName);
    if (refusal !== undefined) {
        const error = new Error(refusal);
        error.name = refusalName;
        throw error;
    }
};

/** Whether this error comes from `requireFileAccess()`, its message is for the user */
export const isRefusal = (error: unknown): error is Error => {
    return error instanceof Error && error.name === refusalName;
};

/**
 * What the visitors can use, for the log.
 */
export const getAllowedFolders = (profile: Profile): string[] => {
    const { files, folders } = getDisplayPlaces(profile);
    return [...new Set([
        ...getBookmarks(profile).map(({ name }) => name),
        ...getTexts(profile, "Default TDL Files").filter(isRemotePath),
        ...files,
        ...folders,
    ])];
};
