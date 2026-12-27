import type { type_single_file_folder } from "../../../common/types/IpcEventArgType";

/** The files that TDM can open. */
const displayFileKinds: Record<string, string> = {
    ".tdl": "TDM Display File",
    ".bob": "CSS Phoebus Display File",
    ".db": "EPICS Database File",
    ".template": "EPICS Template File",
    ".edl": "EDM Display File",
    ".stp": "StripTool File",
    ".plt": "CSS Phoebus Data Browser File",
};

const getDisplayFileExtension = (fileName: string): string | undefined => {
    return Object.keys(displayFileKinds).find(extension => fileName.toLowerCase().endsWith(extension));
};

/** Whether this is a file for TDM. Only the name is tested, it does not tell a file from a folder. */
export const isDisplayFile = (fileName: string): boolean => {
    return getDisplayFileExtension(fileName) !== undefined;
};

/** Whether TDM can open the file. A .json file can be a display, but most of them are not, so they are not listed as such. */
export const isOpenableFile = (fileName: string): boolean => {
    return isDisplayFile(fileName) || fileName.toLowerCase().endsWith(".json");
};

/** The text in the "Kind" column. */
export const getFileKind = (fileName: string, type: type_single_file_folder["type"]): string => {
    if (type === "folder") {
        return "Folder";
    }
    const extension = getDisplayFileExtension(fileName);
    return extension === undefined ? "File" : displayFileKinds[extension];
};

/**
 * Upper and lower case are only distinguished between names that are otherwise the same, so that these
 * names keep their places, too.
 */
export const compareNames = (a: string, b: string): number => {
    const lowerCaseA = a.toLowerCase();
    const lowerCaseB = b.toLowerCase();
    if (lowerCaseA !== lowerCaseB) {
        return lowerCaseA > lowerCaseB ? 1 : -1;
    }
    return a === b ? 0 : a > b ? 1 : -1;
};

/**
 * The first free name of the form `<prefix><number><suffix>`. Upper and lower case count as equal,
 * as they do on many disks.
 */
export const getFreeName = (existingNames: string[], prefix: string, suffix: string): string => {
    const usedNames = new Set(existingNames.map(name => name.toLowerCase()));
    let index = 1;
    while (usedNames.has(`${prefix}${index}${suffix}`.toLowerCase())) {
        index++;
    }
    return `${prefix}${index}${suffix}`;
};
